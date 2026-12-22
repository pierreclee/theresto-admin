'use client';

import { useId, useRef, useState } from 'react';
import { FileText, Upload, X } from 'lucide-react';
import { uploadListingFile, LISTING_FILE_BUCKETS } from '@/lib/listings/uploadListingFile';
import { prepareListingFile } from '@/lib/listings/compressImage';
import { createClient } from '@/lib/supabase/client';
import type { ListingFileKind } from '@/lib/types/listings';

const ACCEPT: Record<ListingFileKind, string> = {
  photo: 'image/jpeg,image/png,image/webp',
  menu: 'application/pdf,image/jpeg,image/png,image/webp',
};
const HINT: Record<ListingFileKind, string> = {
  photo: 'JPEG, PNG ou WebP, 30 Mo au plus : réduite à 1 600 px et convertie avant l’envoi.',
  menu: 'PDF (10 Mo au plus), ou image JPEG, PNG ou WebP réduite à 2 400 px avant l’envoi.',
};

/** URL publique d'une carte déposée (bucket public listing-menus), pour l'ouvrir dans un onglet. */
function defaultMenuUrl(path: string): string {
  return createClient().storage.from(LISTING_FILE_BUCKETS.menu).getPublicUrl(path).data.publicUrl;
}

/**
 * Fichier d'une fiche (photo ou carte) déposé directement dans Storage par URL signée
 * (uploadListingFile : jamais par une Server Action, corps limité sur Vercel). Valeur : URL
 * publique d'une photo, chemin d'une carte. « Retirer » vide la valeur sans supprimer le
 * fichier du bucket (supprimé par le retrait de la fiche, la clôture ou la conservation).
 * Rien n'est cité par la fiche avant « Enregistrer ». Une image (photo, carte en image) est
 * d'abord réduite dans le navigateur (prepareListingFile : WebP, sans métadonnées) ; un PDF
 * part tel quel.
 */
export function ListingFileField({
  restaurantId,
  kind,
  label,
  value,
  onChange,
  disabled,
  upload = uploadListingFile,
  prepare = prepareListingFile,
  menuUrlOf = defaultMenuUrl,
}: {
  /** Absent (fiche pas encore créée) : dépôt impossible, la fiche n'a pas de dossier. */
  restaurantId?: string;
  kind: ListingFileKind;
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
  upload?: typeof uploadListingFile;
  prepare?: typeof prepareListingFile;
  menuUrlOf?: (path: string) => string;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<false | 'preparing' | 'uploading'>(false);
  const [error, setError] = useState('');
  const canUpload = !!restaurantId && !disabled;

  const handleFile = async (file: File | undefined) => {
    if (!file || !restaurantId) return;
    setBusy('preparing');
    setError('');
    try {
      const prepared = await prepare(file, kind);
      if (!prepared.ok) {
        setError(prepared.error);
        return;
      }
      setBusy('uploading');
      const r = await upload(restaurantId, kind, prepared.file);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      if (kind === 'photo' && !r.data.publicUrl) {
        setError('Adresse de la photo introuvable : déposez-la de nouveau.');
        return;
      }
      onChange(kind === 'photo' ? r.data.publicUrl : r.data.path);
    } catch {
      setError('Envoi du fichier impossible. Réessayez.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const fileName = value ? value.split('/').pop() : '';

  return (
    <div className="min-w-0">
      <span className="block text-xs font-medium text-gray-600 mb-1.5">{label}</span>
      {value ? (
        <div className="flex items-center gap-3 p-2 border border-gray-100 rounded-lg bg-gray-50/60">
          {kind === 'photo' ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL publique du Storage, taille libre
            <img src={value} alt={label} className="w-16 h-16 object-cover rounded-md flex-shrink-0 bg-gray-100" />
          ) : (
            <FileText size={20} className="text-gray-400 flex-shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            {kind === 'menu' ? (
              <a
                href={menuUrlOf(value)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-[#FF6B35] hover:underline break-all"
              >
                {fileName?.endsWith('.pdf') ? 'Carte PDF' : 'Carte (image)'} · ouvrir
              </a>
            ) : (
              <p className="text-xs text-gray-500 break-all">{fileName}</p>
            )}
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-gray-500 hover:text-red-600 rounded-md"
            >
              <X size={13} />
              Retirer
            </button>
          )}
        </div>
      ) : canUpload ? (
        <div>
          <label
            htmlFor={inputId}
            aria-busy={busy ? true : undefined}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-dashed border-gray-300 rounded-lg text-gray-600 hover:border-[#FF6B35] hover:text-[#FF6B35] cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}
          >
            <Upload size={13} />
            {busy === 'preparing'
              ? (kind === 'photo' ? 'Préparation de la photo…' : 'Préparation du fichier…')
              : busy ? 'Envoi…' : 'Choisir un fichier'}
          </label>
          <input
            id={inputId}
            ref={inputRef}
            type="file"
            accept={ACCEPT[kind]}
            className="sr-only"
            aria-label={label}
            disabled={!!busy}
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          <p className="text-[11px] text-gray-400 mt-1">{HINT[kind]}</p>
        </div>
      ) : (
        <p className="text-xs text-gray-400">
          {restaurantId ? 'Aucun fichier.' : 'Enregistrez d’abord la fiche pour ajouter un fichier.'}
        </p>
      )}
      {error && <p role="alert" className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  );
}
