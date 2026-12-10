// Clients bloqués par un restaurant (liste noire du CRM de l'app).
// Contrat : migration 20261222110000_crm_customer_blocklist.sql du dépôt theresto_app, section 7
// (RPC admin_customer_blocks et admin_lift_customer_block, clé service seulement).

export type CustomerBlockReason = 'no_show' | 'late_cancellation' | 'behavior' | 'unpaid' | 'other';
export type CustomerBlockAuthorRole = 'owner' | 'staff';

/** Blocage en cours, clés de la base. */
export interface CustomerBlock {
  customer_id: string;
  restaurant_id: string;
  restaurant_name: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  /** Fiche liée à un compte TheResto. */
  has_account: boolean;
  /** null : motif non précisé. */
  reason: CustomerBlockReason | null;
  /** Précision du restaurant (200 caractères au plus). */
  note: string | null;
  /** Version du blocage : renvoyée telle quelle à la levée (PT409 si elle a changé). */
  blocked_at: string;
  blocked_until: string;
  /** null : auteur inconnu (compte supprimé). */
  blocked_by_role: CustomerBlockAuthorRole | null;
  no_show_count: number;
  cancelled_count: number;
}

export interface CustomerBlocksPage {
  total: number;
  items: CustomerBlock[];
}
