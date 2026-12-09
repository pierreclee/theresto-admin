// Libellés et règles d'affichage de la fiabilité d'un compte (sans dépendance serveur).
// Contrat : migration 20261222120000_customer_reliability.sql du dépôt theresto_app, section 5.
import type { ReliabilityEventKind, ReliabilityTier } from '@/lib/types/customerReliability';

export const RELIABILITY_TIER_LABELS: Record<ReliabilityTier, string> = {
  new: 'Nouveau client',
  reliable: 'Fiable',
  watch: 'À surveiller',
  unreliable: 'Peu fiable',
};

export const RELIABILITY_TIER_VARIANTS: Record<ReliabilityTier, 'primary' | 'success' | 'warning' | 'error'> = {
  new: 'primary',
  reliable: 'success',
  watch: 'warning',
  unreliable: 'error',
};

export const RELIABILITY_NOT_FOUND_MESSAGE = 'Réservation introuvable. Rechargez la fiabilité puis réessayez.';

const TIERS = Object.keys(RELIABILITY_TIER_LABELS) as ReliabilityTier[];

export function toReliabilityTier(value: unknown): ReliabilityTier | null {
  return typeof value === 'string' && (TIERS as string[]).includes(value) ? (value as ReliabilityTier) : null;
}

export function toReliabilityEventKind(value: unknown): ReliabilityEventKind | null {
  return value === 'no_show' || value === 'late_cancellation' ? value : null;
}

export function reliabilityTierLabel(tier: ReliabilityTier | null): string {
  return tier ? RELIABILITY_TIER_LABELS[tier] : 'Niveau inconnu';
}

/** « Annulée 5 h avant le repas », « moins d'1 h avant », « après l'heure du repas ». */
export function lateCancellationText(hoursBefore: number | null): string {
  if (hoursBefore === null || !Number.isFinite(hoursBefore)) return 'Annulation tardive';
  if (hoursBefore < 0) return 'Annulation tardive, après l’heure du repas';
  if (hoursBefore < 1) return 'Annulation tardive, moins d’1 h avant le repas';
  const h = Math.floor(hoursBefore);
  return `Annulation tardive, ${h} h avant le repas`;
}
