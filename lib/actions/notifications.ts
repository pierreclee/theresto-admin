'use server';

// Cloche « à traiter » de l'en-tête. Contrat : docs/features/admin-notifications.md du dépôt
// theresto_app (migration 20261213100000_admin_notification_feed.sql). RPC exécutables par
// service_role seul : appelées avec la clé service, toujours après requireAdmin(), avec l'id de
// l'admin de la session (jamais une valeur reçue du navigateur).
//
// Journal : pas de logAdminAction. La réponse ne porte aucune donnée personnelle et elle est
// relue toutes les 60 s (une ligne par minute noierait le journal) ; l'écran de destination
// journalise lui-même ses lectures. Décision documentée côté base (§5 du contrat).

import { getAdminClient, requireAdmin } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/supabase/invokeFunction';
import { NOTIFICATIONS_LIMIT, safeHref } from '@/lib/utils/notifications';
import type { NotificationCounts, NotificationFeed, NotificationItem } from '@/lib/types/notifications';

type DbError = { code?: string; message?: string } | null;
type Json = Record<string, unknown>;

const FEED_UNAVAILABLE = 'Notifications indisponibles.';

function dbFailure(error: DbError, message: string): { ok: false; code: string; error: string } {
  // Code seulement : jamais le message brut de la base.
  console.error('[notifications] refus de la base :', error?.code ?? 'erreur');
  const code = error?.code === '22023' ? 'invalid-argument'
    : error?.code === '42501' ? 'permission-denied'
      : (error?.code ?? 'internal');
  return { ok: false, code, error: message };
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});

function pickItem(raw: Json): NotificationItem {
  const kind = str(raw.kind) ?? 'unknown';
  const subkind = str(raw.subkind);
  const refId = str(raw.ref_id);
  return {
    kind,
    subkind,
    severity: str(raw.severity) ?? 'info',
    occurredAt: str(raw.occurred_at),
    dueAt: str(raw.due_at),
    restaurantId: str(raw.restaurant_id),
    restaurantName: str(raw.restaurant_name),
    refId,
    key: str(raw.key) ?? [kind, subkind ?? '', refId ?? ''].join(':'),
    count: Math.max(1, num(raw.count)),
    href: safeHref(raw.href),
    unseen: raw.unseen === true,
  };
}

function pickCounts(raw: unknown): NotificationCounts {
  const c = obj(raw);
  return {
    items: num(c.items),
    critical: num(c.critical),
    warning: num(c.warning),
    info: num(c.info),
    unseen: num(c.unseen),
    byKind: Object.fromEntries(Object.entries(obj(c.by_kind)).map(([k, v]) => [k, num(v)])),
  };
}

/** Liste « à traiter » de l'admin de la session, avec la pastille des nouveautés. */
export async function getNotificationFeedAction(): Promise<ActionResult<NotificationFeed>> {
  const admin = await requireAdmin();
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_notification_feed', { p_admin: admin.id, p_limit: NOTIFICATIONS_LIMIT });
  if (error) return dbFailure(error, FEED_UNAVAILABLE);
  const json = obj(data);
  const computedAt = str(json.computed_at);
  if (!computedAt) return { ok: false, code: 'internal', error: FEED_UNAVAILABLE };
  const items = Array.isArray(json.items)
    ? json.items.filter((i): i is Json => !!i && typeof i === 'object').map(pickItem)
    : [];
  return {
    ok: true,
    data: {
      items,
      counts: pickCounts(json.counts),
      lastSeenAt: str(json.last_seen_at),
      unseenCount: num(json.unseen_count),
      computedAt,
      alertsComputedAt: str(json.alerts_computed_at),
      alertsTruncated: json.alerts_truncated === true,
      degraded: Array.isArray(json.degraded) ? json.degraded.filter((k): k is string => typeof k === 'string') : [],
    },
  };
}

const MAX_SEEN_KEYS = 500;
const MAX_KEY_LENGTH = 300;

/**
 * Pose le repère « vu jusqu'à » de l'admin de la session à `seenAt`, le `computedAt` de la
 * liste affichée, transmis tel quel (une conversion en Date perdrait les microsecondes), avec
 * les clés des éléments affichés : un élément arrivé entre la lecture et l'ouverture reste
 * nouveau. Monotone et borné à now() par la base. Renvoie le repère enregistré.
 */
export async function markNotificationsSeenAction(
  seenAt: string,
  seenKeys: string[],
): Promise<ActionResult<string | null>> {
  const admin = await requireAdmin();
  if (typeof seenAt !== 'string' || seenAt.length > 64 || Number.isNaN(Date.parse(seenAt))) {
    return { ok: false, code: 'invalid-argument', error: 'Date invalide.' };
  }
  if (
    !Array.isArray(seenKeys) || seenKeys.length > MAX_SEEN_KEYS
    || !seenKeys.every((k) => typeof k === 'string' && k.length > 0 && k.length <= MAX_KEY_LENGTH)
  ) {
    return { ok: false, code: 'invalid-argument', error: 'Liste invalide.' };
  }
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_mark_notifications_seen', {
    p_admin: admin.id,
    p_seen_at: seenAt,
    p_seen_keys: [...new Set(seenKeys)],
  });
  if (error) return dbFailure(error, 'Impossible de marquer les notifications comme vues.');
  return { ok: true, data: str(data) };
}
