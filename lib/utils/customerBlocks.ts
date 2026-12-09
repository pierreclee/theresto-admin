// Libellés et règles d'affichage des clients bloqués (sans dépendance serveur).
// Contrat : migration 20261222110000_crm_customer_blocklist.sql du dépôt theresto_app, section 7.
import type { CustomerBlockAuthorRole, CustomerBlockReason } from '@/lib/types/customerBlocks';

/** Blocages par page (la RPC accepte 1 à 200, 50 par défaut). */
export const CUSTOMER_BLOCKS_PAGE_SIZE = 50;

/** Recherche (nom, e-mail, restaurant) : longueur gardée, le reste est coupé. */
export const CUSTOMER_BLOCKS_SEARCH_MAX = 100;

export const CUSTOMER_BLOCK_REASON_LABELS: Record<CustomerBlockReason, string> = {
  no_show: 'No-show répétés',
  late_cancellation: 'Annulations tardives répétées',
  behavior: 'Comportement inapproprié',
  unpaid: 'Impayé',
  other: 'Autre',
};

const REASONS = Object.keys(CUSTOMER_BLOCK_REASON_LABELS) as CustomerBlockReason[];

/** Motif connu de la base, sinon null (« Motif non précisé »). */
export function toBlockReason(value: unknown): CustomerBlockReason | null {
  return typeof value === 'string' && (REASONS as string[]).includes(value) ? (value as CustomerBlockReason) : null;
}

export function blockReasonLabel(reason: CustomerBlockReason | null | undefined): string {
  return reason ? CUSTOMER_BLOCK_REASON_LABELS[reason] ?? 'Motif non précisé' : 'Motif non précisé';
}

export function toBlockAuthorRole(value: unknown): CustomerBlockAuthorRole | null {
  return value === 'owner' || value === 'staff' ? value : null;
}

export function blockAuthorLabel(role: CustomerBlockAuthorRole | null | undefined): string {
  if (role === 'owner') return 'Propriétaire';
  if (role === 'staff') return 'Équipe';
  return 'Inconnu';
}

/** Date d'un blocage en français, heure de Paris (« 9 déc. 2026, 14:30 ») ; « — » si illisible. */
export function formatBlockDate(iso: string | null | undefined, withTime = true): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    timeZone: 'Europe/Paris',
  });
}

/** Recherche envoyée à la RPC : espaces retirés, bornée, null si vide. */
export function normalizeBlockSearch(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, CUSTOMER_BLOCKS_SEARCH_MAX).trim();
  return trimmed ? trimmed : null;
}

/** Début de la dernière page qui existe si [offset] la dépasse (liste raccourcie par une levée). */
export function lastBlocksPageOffset(total: number, offset: number, pageSize: number = CUSTOMER_BLOCKS_PAGE_SIZE): number {
  if (offset < total || offset === 0) return offset;
  return Math.max(0, Math.floor((total - 1) / pageSize) * pageSize);
}

/** Messages des refus de la levée (codes de la base). */
export const CUSTOMER_BLOCK_CONFLICT_MESSAGE = 'Ce blocage a changé : rechargez la page.';
export const CUSTOMER_BLOCK_NOT_FOUND_MESSAGE = 'Fiche client introuvable : elle a peut-être été supprimée. Rechargez la page.';
