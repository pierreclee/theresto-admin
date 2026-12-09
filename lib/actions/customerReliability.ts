'use server';

// Fiabilité d'un compte client : niveau, compteurs des 12 derniers mois et réservations qui la
// font baisser (no-shows, annulations tardives), et exclusion d'une réservation déclarée à tort.
// Contrat : migration 20261222120000_customer_reliability.sql du dépôt theresto_app, section 5.
// RPC SECURITY DEFINER exécutables par service_role seul : appelées avec la clé service,
// toujours après requireAdmin(), avec l'id et l'e-mail de l'admin de la session.
//
// Journal : chaque RPC écrit ELLE-MÊME sa ligne de platform_logs, dans la même transaction
// (customer_reliability_viewed, customer_reliability_exclusion_set ; identifiants et nombres
// seulement) : ces actions n'appellent donc pas logAdminAction (entrées EXEMPT de
// actionsLogged.test.ts). Si le journal ne s'écrit pas, la RPC échoue entière.
//
// Exclusion : en plus de requireAdmin (AAL2, TOTP de moins de 2 h), un code TOTP vérifié il y a
// moins de 5 minutes est exigé, comme pour la levée d'un blocage (elle annule l'effet d'une
// déclaration d'un restaurant).

import { createClient, getAdminClient, requireAdmin } from '@/lib/supabase/server';
import { hasRecentTotp, MFA_REQUIRED_CODE, RECENT_MFA_REQUIRED_MESSAGE } from '@/lib/utils/recentMfa';
import type { ActionResult } from '@/lib/supabase/invokeFunction';
import {
  RELIABILITY_NOT_FOUND_MESSAGE,
  toReliabilityEventKind,
  toReliabilityTier,
} from '@/lib/utils/customerReliability';
import type { CustomerReliability, ReliabilityEvent } from '@/lib/types/customerReliability';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVALID_MESSAGE = 'Valeurs invalides. Rechargez la page puis réessayez.';

type DbError = { code?: string; message?: string } | null;
type Failure = { ok: false; code: string; error: string };

function dbFailure(error: DbError, fallback: string): Failure {
  // Code seulement : jamais le message brut (en anglais, parfois avec des valeurs).
  console.error('[fiabilité] refus de la base :', error?.code ?? 'erreur');
  if (error?.code === 'PT404') return { ok: false, code: 'not-found', error: RELIABILITY_NOT_FOUND_MESSAGE };
  if (error?.code === '22023' || error?.code === '22P02') {
    return { ok: false, code: 'invalid-argument', error: INVALID_MESSAGE };
  }
  return { ok: false, code: error?.code ?? 'internal', error: fallback };
}

// ─── Réponse réduite aux champs du contrat (défense en profondeur) ─────────────

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const count = (v: unknown) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
};
const numberOrNull = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function pickEvent(raw: unknown): ReliabilityEvent | null {
  const e = (raw ?? {}) as Record<string, unknown>;
  const kind = toReliabilityEventKind(e.kind);
  if (!kind || typeof e.booking_id !== 'string' || !UUID.test(e.booking_id)) return null;
  return {
    booking_id: e.booking_id,
    restaurant_id: str(e.restaurant_id),
    restaurant_name: str(e.restaurant_name),
    booking_date: typeof e.booking_date === 'string' ? e.booking_date : '',
    kind,
    hours_before: kind === 'late_cancellation' ? numberOrNull(e.hours_before) : null,
    excluded: e.excluded === true,
  };
}

function pickReliability(raw: unknown): CustomerReliability {
  const r = (raw ?? {}) as Record<string, unknown>;
  const events = Array.isArray(r.events)
    ? r.events.map(pickEvent).filter((e): e is ReliabilityEvent => e !== null)
    : [];
  return {
    tier: toReliabilityTier(r.tier),
    honored: count(r.honored),
    no_shows: count(r.no_shows),
    late_cancellations: count(r.late_cancellations),
    window_months: count(r.window_months) || 12,
    events,
  };
}

// ─── Lecture ────────────────────────────────────────────────────────────────

/** Fiabilité d'un compte. Journalisée par la RPC (customer_reliability_viewed). */
export async function getCustomerReliabilityAction(userId: string): Promise<ActionResult<CustomerReliability>> {
  const admin = await requireAdmin();
  if (typeof userId !== 'string' || !UUID.test(userId)) {
    return { ok: false, code: 'not-found', error: 'Compte introuvable.' };
  }
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_customer_reliability', {
    p_user_id: userId,
    p_admin_id: admin.id,
    p_admin_email: admin.email ?? null,
  });
  if (error) return dbFailure(error, 'Impossible de charger la fiabilité de ce compte.');
  return { ok: true, data: pickReliability(data) };
}

// ─── Écriture ───────────────────────────────────────────────────────────────

/**
 * Écarte (excluded = true) ou réintègre une réservation du calcul de fiabilité.
 * Journalisée par la RPC (customer_reliability_exclusion_set).
 */
export async function setReliabilityExclusionAction(input: {
  bookingId: string;
  excluded: boolean;
}): Promise<ActionResult<{ bookingId: string; excluded: boolean }>> {
  const admin = await requireAdmin();
  if (typeof input?.bookingId !== 'string' || !UUID.test(input.bookingId)) {
    return { ok: false, code: 'not-found', error: RELIABILITY_NOT_FOUND_MESSAGE };
  }
  if (typeof input.excluded !== 'boolean') {
    return { ok: false, code: 'invalid-argument', error: INVALID_MESSAGE };
  }
  // Code TOTP de moins de 5 minutes (après requireAdmin), sinon refus sans appel.
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!hasRecentTotp(session?.access_token)) {
    return { ok: false, code: MFA_REQUIRED_CODE, error: RECENT_MFA_REQUIRED_MESSAGE };
  }
  const db = await getAdminClient();
  const { error } = await db.rpc('admin_set_reliability_exclusion', {
    p_booking_id: input.bookingId,
    p_excluded: input.excluded,
    p_admin_id: admin.id,
    p_admin_email: admin.email ?? null,
  });
  if (error) {
    return dbFailure(
      error,
      input.excluded ? 'Impossible d’écarter cette réservation.' : 'Impossible de réintégrer cette réservation.',
    );
  }
  return { ok: true, data: { bookingId: input.bookingId, excluded: input.excluded } };
}
