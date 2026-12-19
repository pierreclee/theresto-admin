// Dépôt d'une photo ou d'une carte de fiche depuis le navigateur, directement dans Storage
// (le fichier ne passe jamais par une Server Action) : URL signée, dépôt sans remplacement,
// puis vérification du contenu par le serveur (fichier refusé supprimé).
import { confirmListingUploadAction, createListingUploadAction } from '@/lib/actions/listings';
import type { ActionResult } from '@/lib/supabase/invokeFunction';
import { createClient } from '@/lib/supabase/client';
import type { ListingFileKind } from '@/lib/types/listings';

export const LISTING_FILE_BUCKETS: Record<ListingFileKind, string> = {
  photo: 'restaurant-images',
  menu: 'listing-menus',
};

/** Rend le chemin et, pour une photo, l'URL publique (mainPhotoUrl, photoUrls ; carte : menuFilePath). */
export async function uploadListingFile(
  restaurantId: string, kind: ListingFileKind, file: File,
): Promise<ActionResult<{ kind: ListingFileKind; path: string; publicUrl: string | null }>> {
  const signed = await createListingUploadAction(restaurantId, kind, file.type, file.size);
  if (!signed.ok) return signed;
  const { error } = await createClient().storage.from(LISTING_FILE_BUCKETS[kind])
    .uploadToSignedUrl(signed.data.path, signed.data.token, file, { contentType: file.type, upsert: false });
  if (error) return { ok: false, code: 'storage', error: 'Envoi du fichier impossible. Réessayez.' };
  return confirmListingUploadAction(restaurantId, signed.data.path);
}
