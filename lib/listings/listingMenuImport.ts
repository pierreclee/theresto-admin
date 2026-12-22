'use client';

// Lecture de la carte d'une fiche non partenaire par l'Edge Function import-menu, mode admin
// (contrat : docs/features/restaurant-listings.md et docs/features/menu-import.md de l'app).
// Appel direct depuis le navigateur avec la session de l'admin : les fichiers (jusqu'à 10 Mo)
// ne passent jamais par une action serveur (corps limité à 4,5 Mo par Vercel). L'Edge Function
// vérifie elle-même l'admin (AAL2, TOTP de moins de 2 h), la fiche `listed`, le plafond de
// 100 lectures par 24 h et écrit le journal read_listing_menu. Rien n'est enregistré.

import { invokeEdgeFunctionFromBrowser } from '@/lib/supabase/invokeFunctionFromBrowser';
import type { EdgeFunctionResult } from '@/lib/supabase/edgeFunctionResult';
import { compressImage } from '@/lib/listings/compressImage';

export const MENU_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export const MENU_MAX_FILES = 10;
export const MENU_MAX_BYTES = 10 * 1024 * 1024;
// Anthropic refuse une image de plus de 5 Mo une fois encodée en base64 (+33 %) : 3,5 Mo
// avant encodage au plus. Les photos sont réduites avant (prepareMenuFiles), elles passent.
export const MENU_MAX_IMAGE_BYTES = 3.5 * 1024 * 1024;
export const MENU_FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';

/** Mêmes bornes que l'Edge Function, vérifiées avant l'envoi ; null si les fichiers conviennent. */
export function menuFilesProblem(files: { name: string; type: string; size: number }[]): string | null {
  if (files.length === 0) return 'Ajoutez au moins une photo ou un PDF.';
  if (files.length > MENU_MAX_FILES) return '10 fichiers au plus.';
  let total = 0;
  for (const [i, f] of files.entries()) {
    const type = f.type === 'image/jpg' ? 'image/jpeg' : f.type;
    if (!(MENU_FILE_TYPES as readonly string[]).includes(type)) return `Fichier ${i + 1} : formats acceptés PDF, JPEG, PNG ou WebP.`;
    if (type !== 'application/pdf' && f.size > MENU_MAX_IMAGE_BYTES) return `Fichier ${i + 1} : photo trop lourde (3,5 Mo au plus).`;
    total += f.size;
  }
  return total > MENU_MAX_BYTES ? 'Fichiers trop lourds : 10 Mo au plus en tout.' : null;
}

/**
 * Photos de la carte réduites avant la lecture (2 400 px au plus, WebP ou JPEG, métadonnées
 * retirées) : une photo de téléphone dépasse souvent la limite d'Anthropic. Un PDF passe tel quel.
 */
export async function prepareMenuFiles(files: File[]): Promise<{ files: File[]; errors: string[] }> {
  const out: File[] = [];
  const errors: string[] = [];
  for (const f of files) {
    const type = f.type === 'image/jpg' ? 'image/jpeg' : f.type;
    // PDF tel quel ; format refusé laissé à menuFilesProblem, qui le signale.
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) { out.push(f); continue; }
    const prepared = await compressImage(f, 'menu');
    if (prepared.ok) out.push(prepared.file);
    else errors.push(`${f.name} : ${prepared.error}`);
  }
  return { files: out, errors };
}

/** Contenu d'un fichier en base64 (sans le préfixe « data: »). */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? '');
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('Fichier illisible.'));
    reader.readAsDataURL(file);
  });
}

/** Lecture par Claude : brouillon brut (à passer à parseMenuDraft), ou refus en français. */
export async function readListingMenu(restaurantId: string, files: File[]): Promise<EdgeFunctionResult<{ draft: unknown }>> {
  const problem = menuFilesProblem(files);
  if (problem) return { ok: false, code: 'invalid-argument', error: problem };
  let payload: { mediaType: string; data: string }[];
  try {
    payload = await Promise.all(files.map(async (f) => ({
      mediaType: f.type === 'image/jpg' ? 'image/jpeg' : f.type,
      data: await fileToBase64(f),
    })));
  } catch {
    return { ok: false, code: 'invalid-argument', error: 'Un fichier est illisible.' };
  }
  const result = await invokeEdgeFunctionFromBrowser<{ draft: unknown }>('import-menu', {
    restaurantId, files: payload, asAdmin: true,
  });
  // 403 : fiche qui n'est plus `listed`, ou second facteur de plus de 2 h (même refus du serveur).
  if (!result.ok && result.code === 'permission-denied') {
    return {
      ok: false, code: 'permission-denied',
      error: 'Lecture refusée : la fiche n’est plus une fiche non partenaire, ou votre code de vérification a expiré (reconnectez-vous).',
    };
  }
  return result;
}
