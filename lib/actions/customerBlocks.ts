'use server';

// Clients bloqués par un restaurant (liste noire du CRM de l'app).
// Contrat : migration 20261222110000_crm_customer_blocklist.sql du dépôt theresto_app,
// section 7. RPC SECURITY DEFINER exécutables par service_role seul : appelées avec la clé
// service, toujours après requireAdmin(), avec l'id et l'e-mail de l'admin de la session.
//
// Journal : chaque RPC écrit ELLE-MÊME sa ligne de platform_logs, dans la même transaction
// (customer_blocks_viewed, customer_block_lifted ; identifiants et nombres seulement) : ces
// actions n'appellent donc pas logAdminAction (entrées EXEMPT de actionsLogged.test.ts). Si le
// journal ne s'écrit pas, la RPC échoue entière et l'action renvoie une erreur.
//
// Levée : en plus de requireAdmin (AAL2, TOTP de moins de 2 h), un code TOTP vérifié il y a
// moins de 5 minutes est exigé, comme pour les décisions onTime (elle annule une décision d'un
// restaurant). Concurrence :
// blocked_at affiché renvoyé tel quel (PT409 si le blocage a été reposé ou levé entre-temps).

import { createClient, getAdminClient, requireAdmin } from '@/lib/supabase/server';
import { hasRecentTotp, MFA_REQUIRED_CODE, RECENT_MFA_REQUIRED_MESSAGE } from '@/lib/utils/recentMfa';
import type { ActionResult } from '@/lib/supabase/invokeFunction';
import {
  CUSTOMER_BLOCK_CONFLICT_MESSAGE,
  CUSTOMER_BLOCK_NOT_FOUND_MESSAGE,
  CUSTOMER_BLOCKS_PAGE_SIZE,
  normalizeBlockSearch,
  toBlockAuthorRole,
  toBlockReason,
} from '@/lib/utils/customerBlocks';
import type { CustomerBlock, CustomerBlocksPage } from '@/lib/types/customerBlocks';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DbError = { code?: string; message?: string } | null;
type Failure = { ok: false; code: string; error: string };

function dbFailure(error: DbError, fallback: string): Failure {
  // Code seulement : jamais le message brut (en anglais, parfois avec des valeurs).
  console.error('[clients bloqués] refus de la base :', error?.code ?? 'erreur');
  if (error?.code === 'PT409') return { ok: false, code: 'conflict', error: CUSTOMER_BLOCK_CONFLICT_MESSAGE };
  if (error?.code === 'PT404') return { ok: false, code: 'not-found', error: CUSTOMER_BLOCK_NOT_FOUND_MESSAGE };
  if (error?.code === '22023') {
    return { ok: false, code: 'invalid-argument', error: 'Valeurs invalides. Rechargez la page puis réessayez.' };
  }
  return { ok: false, code: error?.code ?? 'internal', error: fallback };
}

// ─── Réponse réduite aux champs du contrat (défense en profondeur) ─────────────

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const count = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : 0);

function pickBlock(raw: unknown): CustomerBlock {
  const b = (raw ?? {}) as Record<string, unknown>;
  return {
    customer_id: String(b.customer_id),
    restaurant_id: String(b.restaurant_id),
    restaurant_name: str(b.restaurant_name),
    customer_name: str(b.customer_name),
    customer_email: str(b.customer_email),
    customer_phone: str(b.customer_phone),
    has_account: b.has_account === true,
    reason: toBlockReason(b.reason),
    note: str(b.note),
    // Tel que reçu (microsecondes comprises) : comparé à l'égalité par la levée.
    blocked_at: String(b.blocked_at),
    blocked_until: String(b.blocked_until),
    blocked_by_role: toBlockAuthorRole(b.blocked_by_role),
    no_show_count: count(b.no_show_count),
    cancelled_count: count(b.cancelled_count),
  };
}

// ─── Lecture ────────────────────────────────────────────────────────────────

/**
 * Blocages en cours, du plus récent au plus ancien. [search] : nom ou e-mail du client, nom du
 * restaurant ; [restaurantId] : un seul restaurant. Journalisé par la RPC (customer_blocks_viewed).
 */
export async function listCustomerBlocksAction(
  search: string | null = null,
  offset = 0,
  restaurantId: string | null = null,
): Promise<ActionResult<CustomerBlocksPage>> {
  const admin = await requireAdmin();
  if (restaurantId !== null && (typeof restaurantId !== 'string' || !UUID.test(restaurantId))) {
    return { ok: false, code: 'not-found', error: 'Restaurant introuvable.' };
  }
  const safeOffset = Number.isInteger(offset) && offset >= 0 ? offset : 0;
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_customer_blocks', {
    p_search: normalizeBlockSearch(search),
    p_restaurant_id: restaurantId,
    p_limit: CUSTOMER_BLOCKS_PAGE_SIZE,
    p_offset: safeOffset,
    p_admin_id: admin.id,
    p_admin_email: admin.email ?? null,
  });
  if (error) return dbFailure(error, 'Impossible de charger les clients bloqués.');
  const json = (data ?? {}) as { total?: unknown; items?: unknown };
  const items = Array.isArray(json.items) ? json.items.map(pickBlock) : [];
  return { ok: true, data: { total: count(json.total ?? items.length), items } };
}

// ─── Écriture ───────────────────────────────────────────────────────────────

/** Lève le blocage affiché. Journalisé par la RPC (customer_block_lifted). */
export async function liftCustomerBlockAction(input: {
  customerId: string;
  expectedBlockedAt: string;
}): Promise<ActionResult<{ customerId: string }>> {
  const admin = await requireAdmin();
  if (typeof input?.customerId !== 'string' || !UUID.test(input.customerId)) {
    return { ok: false, code: 'not-found', error: CUSTOMER_BLOCK_NOT_FOUND_MESSAGE };
  }
  if (typeof input.expectedBlockedAt !== 'string' || !input.expectedBlockedAt) {
    return { ok: false, code: 'conflict', error: CUSTOMER_BLOCK_CONFLICT_MESSAGE };
  }
  // Code TOTP de moins de 5 minutes (après requireAdmin), sinon refus sans appel.
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!hasRecentTotp(session?.access_token)) {
    return { ok: false, code: MFA_REQUIRED_CODE, error: RECENT_MFA_REQUIRED_MESSAGE };
  }
  const db = await getAdminClient();
  const { error } = await db.rpc('admin_lift_customer_block', {
    p_customer_id: input.customerId,
    p_expected_blocked_at: input.expectedBlockedAt,
    p_admin_id: admin.id,
    p_admin_email: admin.email ?? null,
  });
  if (error) return dbFailure(error, 'Levée du blocage impossible.');
  return { ok: true, data: { customerId: input.customerId } };
}
