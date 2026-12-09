// Fiabilité d'un compte client (no-shows et annulations tardives des 12 derniers mois).
// Contrat : migration 20261222120000_customer_reliability.sql du dépôt theresto_app, section 5
// (RPC admin_customer_reliability et admin_set_reliability_exclusion, clé service seulement).

export type ReliabilityTier = 'new' | 'reliable' | 'watch' | 'unreliable';
export type ReliabilityEventKind = 'no_show' | 'late_cancellation';

/** Réservation qui fait baisser la fiabilité (écartée comprise). */
export interface ReliabilityEvent {
  booking_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  /** Jour du repas (AAAA-MM-JJ). */
  booking_date: string;
  kind: ReliabilityEventKind;
  /** Annulation tardive : heures entre l'annulation et le repas (négatif : après l'heure). */
  hours_before: number | null;
  /** Écartée du calcul par TheResto (déclarée à tort). */
  excluded: boolean;
}

export interface CustomerReliability {
  /** null : niveau inconnu de l'admin (valeur hors contrat). */
  tier: ReliabilityTier | null;
  honored: number;
  no_shows: number;
  late_cancellations: number;
  window_months: number;
  events: ReliabilityEvent[];
}
