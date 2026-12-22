// Recompression des photos déjà déposées sur les fiches non partenaires (page « Optimiser les
// photos ») : sélection des photos à traiter, remplacement d'une URL à son rang, résumé. Logique
// pure, partagée par la page et par replaceListingPhotoAction (contrôle du rang côté serveur).
import type { Listing } from '@/lib/types/listings';

/** Au-delà, une photo est réduite (comme une photo plus grande que MAX_SIDE.photo). */
export const OPTIMIZE_MIN_BYTES = 500 * 1024;
export const OPTIMIZE_MAX_SIDE = 1600;

export type PhotoSlot = 'main' | 'extra';

/** Une photo d'une fiche : photo principale (index 0) ou rang dans photo_urls. */
export interface ListingPhotoRef {
  restaurantId: string;
  restaurantName: string;
  slot: PhotoSlot;
  index: number;
  url: string;
}

/** Préfixe public des photos d'une fiche dans notre bucket (`<url du projet>/storage/v1/object/public/restaurant-images/restaurants/<id>/`). */
export function listingPhotoPrefix(supabaseUrl: string, restaurantId: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/restaurant-images/restaurants/${restaurantId.toLowerCase()}/`;
}

/** Vrai pour une photo de cette fiche hébergée dans notre bucket ; jamais une URL externe. */
export function isOwnListingPhoto(url: string, supabaseUrl: string, restaurantId: string): boolean {
  if (typeof url !== 'string' || !supabaseUrl) return false;
  const prefix = listingPhotoPrefix(supabaseUrl, restaurantId);
  return url.startsWith(prefix) && url.length > prefix.length && !/[?#\s]|\.\./.test(url.slice(prefix.length));
}

/** Photos des fiches `listed` (jamais retirées, réclamées ni partenaires) hébergées chez nous. */
export function listingPhotoRefs(listings: Listing[], supabaseUrl: string): ListingPhotoRef[] {
  const refs: ListingPhotoRef[] = [];
  for (const l of listings) {
    if (l.approval_status !== 'listed') continue;
    const base = { restaurantId: l.id, restaurantName: l.name };
    if (l.main_photo_url && isOwnListingPhoto(l.main_photo_url, supabaseUrl, l.id)) {
      refs.push({ ...base, slot: 'main', index: 0, url: l.main_photo_url });
    }
    (l.photo_urls ?? []).forEach((url, index) => {
      if (url && isOwnListingPhoto(url, supabaseUrl, l.id)) refs.push({ ...base, slot: 'extra', index, url });
    });
  }
  return refs;
}

/** Photo à réduire : plus de 500 Ko, ou plus grande que 1 600 px (dimensions lues seulement sous 500 Ko). */
export function needsOptimization(p: { bytes: number; width?: number | null; height?: number | null }): boolean {
  if (p.bytes > OPTIMIZE_MIN_BYTES) return true;
  return Math.max(p.width ?? 0, p.height ?? 0) > OPTIMIZE_MAX_SIDE;
}

/**
 * Nouvelles valeurs de la fiche après remplacement de `oldUrl` par `newUrl` à son rang, ou null
 * si la photo n'y est plus (fiche modifiée entre-temps : photo sautée). Les autres photos restent
 * à leur place.
 */
export function replacePhotoAtSlot(
  current: { mainPhotoUrl: string | null; photoUrls: string[] | null },
  slot: PhotoSlot, index: number, oldUrl: string, newUrl: string,
): { mainPhotoUrl: string } | { photoUrls: string[] } | null {
  if (slot === 'main') return current.mainPhotoUrl === oldUrl ? { mainPhotoUrl: newUrl } : null;
  const urls = current.photoUrls ?? [];
  if (!Number.isInteger(index) || index < 0 || urls[index] !== oldUrl) return null;
  return { photoUrls: urls.map((u, i) => (i === index ? newUrl : u)) };
}

export type PhotoOutcome =
  | { status: 'optimized'; ref: ListingPhotoRef; beforeBytes: number; afterBytes: number }
  | { status: 'skipped'; ref: ListingPhotoRef; reason: string }
  | { status: 'failed'; ref: ListingPhotoRef; error: string };

export interface OptimizationSummary { optimized: number; skipped: number; failed: number; beforeBytes: number; afterBytes: number }

export function summarizeOutcomes(outcomes: PhotoOutcome[]): OptimizationSummary {
  const s: OptimizationSummary = { optimized: 0, skipped: 0, failed: 0, beforeBytes: 0, afterBytes: 0 };
  for (const o of outcomes) {
    if (o.status === 'optimized') {
      s.optimized += 1;
      s.beforeBytes += o.beforeBytes;
      s.afterBytes += o.afterBytes;
    } else if (o.status === 'skipped') s.skipped += 1;
    else s.failed += 1;
  }
  return s;
}

const MB = 1024 * 1024;

/** « 118 Mo », « 0,4 Mo » (une décimale sous 10 Mo). */
export function formatMegabytes(bytes: number): string {
  const mb = bytes / MB;
  const digits = mb < 10 ? 1 : 0;
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(mb)} Mo`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** « 40 photos optimisées, 118 Mo → 9 Mo » (puis sautées et en échec s'il y en a). */
export function formatSummary(s: OptimizationSummary): string {
  const parts = [`${plural(s.optimized, 'photo optimisée', 'photos optimisées')}, ${formatMegabytes(s.beforeBytes)} → ${formatMegabytes(s.afterBytes)}`];
  if (s.skipped) parts.push(plural(s.skipped, 'sautée', 'sautées'));
  if (s.failed) parts.push(plural(s.failed, 'en échec', 'en échec'));
  return parts.join(' · ');
}
