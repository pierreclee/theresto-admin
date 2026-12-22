// Recompression des photos déjà déposées, dans le navigateur, une photo à la fois : téléchargement
// de l'image publique, même réduction qu'au dépôt (compressImage), dépôt d'un nouveau fichier
// (uploadListingFile : jamais de remplacement), puis URL de la fiche remplacée au même rang
// (replaceListingPhotoAction, TOTP de moins de 5 min). Une erreur sur une photo n'arrête pas les
// autres ; un code TOTP expiré en cours de route est redemandé (requestNewCode), puis la photo
// reprend à l'enregistrement.
import type { ActionResult } from '@/lib/supabase/invokeFunction';
import type { ListingFileKind } from '@/lib/types/listings';
import { readImageDimensions, type PreparedFile } from '@/lib/listings/compressImage';
import {
  needsOptimization, type ListingPhotoRef, type PhotoOutcome, type PhotoSlot,
} from '@/lib/listings/photoOptimization';

export interface PhotoProbe { bytes: number; width?: number | null; height?: number | null }

export interface OptimizerDeps {
  probe: (url: string) => Promise<PhotoProbe | null>;
  fetchImage: (url: string) => Promise<Blob>;
  compress: (file: File, kind: ListingFileKind) => Promise<PreparedFile>;
  upload: (restaurantId: string, kind: ListingFileKind, file: File)
    => Promise<ActionResult<{ kind: ListingFileKind; path: string; publicUrl: string | null }>>;
  replace: (input: { restaurantId: string; slot: PhotoSlot; index: number; oldUrl: string; newPath: string })
    => Promise<ActionResult<{ publicUrl: string }>>;
}

export type PhotoCandidate = ListingPhotoRef & { bytes: number };

/**
 * Poids d'une photo publique par HEAD (content-length, en-tête lisible en CORS) ; sous 500 Ko
 * ou sans en-tête, image téléchargée pour son poids et ses dimensions. null si illisible.
 */
export async function probePhotoInBrowser(url: string): Promise<PhotoProbe | null> {
  const head = await fetch(url, { method: 'HEAD', cache: 'no-store' });
  if (!head.ok) return null;
  const length = Number(head.headers.get('content-length'));
  if (Number.isFinite(length) && length > 0 && needsOptimization({ bytes: length })) return { bytes: length };
  const blob = await fetchPublicImage(url);
  const dims = await readImageDimensions(blob);
  return { bytes: blob.size, width: dims?.width ?? null, height: dims?.height ?? null };
}

/** Image publique téléchargée (photo de notre bucket). */
export async function fetchPublicImage(url: string): Promise<Blob> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

/** `fn` sur chaque élément, `limit` à la fois ; résultats dans l'ordre des éléments. */
export async function mapWithConcurrency<T, R>(
  items: T[], limit: number, fn: (item: T) => Promise<R>, onEach?: (done: number) => void,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
      done += 1;
      onEach?.(done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Photos à traiter : poids lu par HEAD (content-length) ; sous 500 Ko, image lue pour ses
 * dimensions. Une photo illisible est laissée de côté (comptée dans `unreadable`).
 */
export async function findPhotosToOptimize(
  refs: ListingPhotoRef[], probe: OptimizerDeps['probe'], onProgress?: (done: number, total: number) => void,
): Promise<{ candidates: PhotoCandidate[]; unreadable: number }> {
  let unreadable = 0;
  const probes = await mapWithConcurrency(refs, 4, async (ref) => {
    try {
      return await probe(ref.url);
    } catch {
      return null;
    }
  }, (done) => onProgress?.(done, refs.length));
  const candidates: PhotoCandidate[] = [];
  probes.forEach((p, i) => {
    if (!p) unreadable += 1;
    else if (needsOptimization(p)) candidates.push({ ...refs[i], bytes: p.bytes });
  });
  return { candidates, unreadable };
}

const fileNameOf = (url: string) => url.split('/').pop() || 'photo';

/**
 * Traite les photos une par une. `requestNewCode` : nouveau code TOTP saisi et vérifié (vrai),
 * ou abandon (faux : les photos restantes sont sautées).
 */
export async function optimizeListingPhotos(
  candidates: PhotoCandidate[],
  deps: Omit<OptimizerDeps, 'probe'> & { requestNewCode: () => Promise<boolean> },
  onProgress?: (done: number, total: number, outcome: PhotoOutcome) => void,
): Promise<PhotoOutcome[]> {
  const outcomes: PhotoOutcome[] = [];
  // Même photo citée deux fois sur une fiche : réduite et déposée une seule fois.
  const done = new Map<string, { path: string; afterBytes: number; beforeBytes: number }>();
  let stopped = false;

  const record = (o: PhotoOutcome) => {
    outcomes.push(o);
    onProgress?.(outcomes.length, candidates.length, o);
  };

  for (const ref of candidates) {
    if (stopped) {
      record({ status: 'skipped', ref, reason: 'Optimisation interrompue.' });
      continue;
    }
    try {
      const key = `${ref.restaurantId}|${ref.url}`;
      let prepared = done.get(key);
      const reused = !!prepared;
      if (!prepared) {
        let blob: Blob;
        try {
          blob = await deps.fetchImage(ref.url);
        } catch {
          record({ status: 'failed', ref, error: 'Téléchargement de la photo impossible.' });
          continue;
        }
        const reduced = await deps.compress(new File([blob], fileNameOf(ref.url), { type: blob.type }), 'photo');
        if (!reduced.ok) {
          record({ status: 'failed', ref, error: reduced.error });
          continue;
        }
        if (!reduced.compressed) {
          record({ status: 'skipped', ref, reason: 'Déjà optimisée.' });
          continue;
        }
        const up = await deps.upload(ref.restaurantId, 'photo', reduced.file);
        if (!up.ok) {
          record({ status: 'failed', ref, error: up.error });
          continue;
        }
        prepared = { path: up.data.path, afterBytes: reduced.file.size, beforeBytes: blob.size };
        done.set(key, prepared);
      }

      const input = { restaurantId: ref.restaurantId, slot: ref.slot, index: ref.index, oldUrl: ref.url, newPath: prepared.path };
      let r = await deps.replace(input);
      while (!r.ok && r.code === 'mfa-required') {
        if (!(await deps.requestNewCode())) {
          stopped = true;
          break;
        }
        r = await deps.replace(input);
      }
      if (stopped) {
        record({ status: 'skipped', ref, reason: 'Optimisation interrompue.' });
      } else if (r.ok) {
        // Fichier déjà compté pour une autre place de la même fiche : poids comptés une fois.
        record({
          status: 'optimized', ref, beforeBytes: reused ? 0 : prepared.beforeBytes, afterBytes: reused ? 0 : prepared.afterBytes,
        });
      } else if (r.code === 'conflict' || r.code === 'not-listed') {
        record({ status: 'skipped', ref, reason: r.error });
      } else {
        record({ status: 'failed', ref, error: r.error });
      }
    } catch {
      record({ status: 'failed', ref, error: 'Action impossible. Réessayez.' });
    }
  }
  return outcomes;
}
