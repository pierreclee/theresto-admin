'use client';

import { useEffect, useRef } from 'react';
import NextLink from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { MODERATION_PAGE_SIZE } from '@/lib/utils/contentModeration';

// Morceaux communs aux onglets de /moderation (cartes sur téléphone, tableau sur bureau).

export function ContentModerationRestaurantLink({ id, name }: { id: string | null; name: string | null }) {
  if (!id) return <span className="text-gray-400">—</span>;
  return (
    <NextLink href={`/restaurants/${id}`} className="text-[#FF6B35] hover:underline break-words">
      {name || 'Restaurant anonymisé'}
    </NextLink>
  );
}

export function ContentModerationOpenButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex-shrink-0 px-3 py-1.5 text-xs font-medium text-gray-600 border border-gray-200 rounded-lg hover:text-[#FF6B35] hover:border-[#FF6B35]/30 hover:bg-orange-50"
    >
      {label}
    </button>
  );
}

/** État d'une liste : erreur, chargement, vide, ou le contenu (atténué pendant une relecture). */
export function ContentModerationListState({
  error,
  isPending,
  isEmpty,
  isFetching,
  emptyText,
  errorText,
  children,
}: {
  error: unknown;
  isPending: boolean;
  isEmpty: boolean;
  isFetching: boolean;
  emptyText: string;
  errorText: string;
  children: React.ReactNode;
}) {
  if (error) {
    return (
      <p role="alert" className="text-sm text-red-600 py-8 text-center flex items-center justify-center gap-2">
        <AlertTriangle size={15} />
        {actionErrorMessage(error, errorText)}
      </p>
    );
  }
  if (isPending) return <p className="text-sm text-gray-400 py-8 text-center">Chargement…</p>;
  if (isEmpty) return <p className="text-sm text-gray-500 py-8 text-center">{emptyText}</p>;
  return <div className={isFetching ? 'opacity-60' : ''}>{children}</div>;
}

/** Pagination (pages à partir de 1, MODERATION_PAGE_SIZE lignes). */
export function ContentModerationPager({
  page,
  total,
  disabled,
  onPage,
}: {
  page: number;
  total: number;
  disabled?: boolean;
  onPage: (page: number) => void;
}) {
  if (total <= MODERATION_PAGE_SIZE) return null;
  const from = (page - 1) * MODERATION_PAGE_SIZE + 1;
  const to = Math.min(page * MODERATION_PAGE_SIZE, total);
  return (
    <div className="px-5 py-3 border-t border-gray-50 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
      <span>{from}–{to} sur {total}</span>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={page <= 1 || disabled}
          onClick={() => onPage(page - 1)}
          className="px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40"
        >
          Précédent
        </button>
        <button
          type="button"
          disabled={to >= total || disabled}
          onClick={() => onPage(page + 1)}
          className="px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40"
        >
          Suivant
        </button>
      </div>
    </div>
  );
}

/** Dernière page qui existe pour `total` lignes (au moins 1). */
export function lastModerationPage(total: number, page: number): number {
  const last = Math.max(1, Math.ceil(total / MODERATION_PAGE_SIZE));
  return Math.min(page, last);
}

/**
 * Focus d'une fenêtre : placé sur elle à l'ouverture (élément `tabIndex={-1}`), rendu à l'élément
 * qui l'avait à la fermeture s'il est encore dans la page (bouton « Examiner », « Masquer »…).
 */
export function useDialogFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return ref;
}
