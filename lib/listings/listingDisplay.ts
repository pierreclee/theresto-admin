// Libellés et formats d'affichage des fiches non partenaires (pages /listings).
import type { Listing, ListingStatus } from '@/lib/types/listings';

type BadgeVariant = 'primary' | 'success' | 'warning' | 'error' | 'gray';

/** Fiche réclamée par l'onboarding, en cours de validation : publiée comme une fiche jusqu'à l'approbation. */
export const CLAIMED_STATUSES: readonly ListingStatus[] = ['pending', 'pending_admin_review', 'rejected'];

export const LISTING_STATUS_LABELS: Record<ListingStatus, { label: string; variant: BadgeVariant }> = {
  listed: { label: 'En ligne', variant: 'success' },
  pending: { label: 'En cours d’inscription', variant: 'warning' },
  pending_admin_review: { label: 'En cours d’inscription', variant: 'warning' },
  rejected: { label: 'Inscription refusée', variant: 'warning' },
  approved: { label: 'Partenaire', variant: 'primary' },
  delisted: { label: 'Retirée', variant: 'gray' },
};

export const CLAIM_STATUS_LABELS: Record<string, string> = {
  pending: 'En attente', invited: 'Invitée', declined: 'Refusée',
};

/** Motif d'une demande de retrait (listing_removal_requests.reason). */
export const REMOVAL_REASON_LABELS: Record<'owner_request' | 'closed' | 'wrong_information' | 'other', string> = {
  owner_request: 'Demande du responsable',
  closed: 'Restaurant fermé',
  wrong_information: 'Informations erronées',
  other: 'Autre',
};

/** Fiche visible dans l'App (listée, ou réclamée et pas encore approuvée). */
export function isPublicListing(status: ListingStatus): boolean {
  return status === 'listed' || CLAIMED_STATUSES.includes(status);
}

/** « +33235000001 » → « 02 35 00 00 01 » ; autre numéro rendu tel quel. */
export function formatPhone(phone: string | null): string {
  if (!phone) return '—';
  const m = /^\+33([1-9]\d{8})$/.exec(phone);
  return m ? `0${m[1]}`.replace(/(\d{2})(?=\d)/g, '$1 ') : phone;
}

/** Carte que l'App ouvrira (même ordre que listingMenuTarget : TheResto, fichier, lien). */
export function menuKindLabel(l: Pick<Listing, 'has_theresto_menu' | 'menu_file_path' | 'menu_url'>): string {
  if (l.has_theresto_menu) return 'TheResto';
  if (l.menu_file_path) return 'Fichier';
  if (l.menu_url) return 'Lien';
  return 'Aucune';
}

/** Adresse de la fiche dans l'App de l'environnement ouvert (prod ou staging). */
export function listingAppUrl(slug: string, env: 'production' | 'staging'): string {
  const base = env === 'production' ? 'https://app.theresto.fr' : 'https://staging.theresto-client.pages.dev';
  return `${base}/r/${encodeURIComponent(slug)}`;
}

/** « 12 janv. 2026 » */
export function shortDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}
