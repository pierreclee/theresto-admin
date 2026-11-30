/**
 * @jest-environment node
 *
 * Cloche « à traiter » : RPC appelées après requireAdmin(), avec l'id de l'admin de la session
 * (jamais une valeur du navigateur) ; réponse filtrée et typée ; erreurs renvoyées en résultat,
 * sans le message brut de la base ; aucune ligne de journal (pas de donnée personnelle).
 */
const rpc = jest.fn();
const logInsert = jest.fn();

jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn() }));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@theresto.fr' }),
  createClient: jest.fn(),
  getAdminClient: jest.fn(async () => ({ rpc, from: () => ({ insert: logInsert }) })),
}));

import { requireAdmin } from '@/lib/supabase/server';
import { getNotificationFeedAction, markNotificationsSeenAction } from '@/lib/actions/notifications';

const T0 = '2026-11-30T09:12:00+00:00';

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('getNotificationFeedAction', () => {
  it('appelle la RPC avec l admin de la session et type la réponse', async () => {
    rpc.mockResolvedValue({
      data: {
        items: [
          {
            kind: 'booking_dispute', subkind: 'needs_response', severity: 'critical',
            occurred_at: '2026-11-28T10:00:00+00:00', due_at: '2026-12-01T09:00:00+00:00',
            restaurant_id: 'r1', restaurant_name: 'Le Rouennais', ref_id: 'du_1', key: 'booking_dispute:needs_response:du_1', count: 1,
            href: '/disputes', unseen: true,
          },
          { kind: 'new_accounts', subkind: null, severity: 'info', occurred_at: T0, count: 5, href: '//evil.example', unseen: false },
        ],
        counts: { items: 2, critical: 1, warning: 0, info: 1, unseen: 1, by_kind: { booking_dispute: 1, new_accounts: 5 } },
        last_seen_at: '2026-11-30T08:00:00+00:00',
        unseen_count: 1,
        computed_at: T0,
        alerts_computed_at: '2026-11-30T09:10:00+00:00',
        alerts_truncated: true,
        degraded: ['restaurant_alert', 42],
      },
      error: null,
    });
    const result = await getNotificationFeedAction();
    expect(requireAdmin).toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('admin_notification_feed', { p_admin: 'admin-1', p_limit: 50 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.unseenCount).toBe(1);
    expect(result.data.computedAt).toBe(T0);
    expect(result.data.alertsComputedAt).toBe('2026-11-30T09:10:00+00:00');
    expect(result.data.degraded).toEqual(['restaurant_alert']);
    expect(result.data.lastSeenAt).toBe('2026-11-30T08:00:00+00:00');
    expect(result.data.counts.byKind).toEqual({ booking_dispute: 1, new_accounts: 5 });
    expect(result.data.items[0]).toEqual({
      kind: 'booking_dispute', subkind: 'needs_response', severity: 'critical',
      occurredAt: '2026-11-28T10:00:00+00:00', dueAt: '2026-12-01T09:00:00+00:00',
      restaurantId: 'r1', restaurantName: 'Le Rouennais', refId: 'du_1', key: 'booking_dispute:needs_response:du_1',
      count: 1, href: '/disputes', unseen: true,
    });
    // Lien externe refusé : ramené au tableau de bord.
    expect(result.data.items[1].href).toBe('/');
    expect(result.data.items[1].count).toBe(5);
    // Clé absente (ancienne réponse) : recalculée comme la base.
    expect(result.data.items[1].key).toBe('new_accounts::');
    expect(result.data.alertsTruncated).toBe(true);
    expect(logInsert).not.toHaveBeenCalled();
  });

  it('erreur de la base : résultat ok:false, sans le message brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '22023', message: 'admin inconnu 1234' } });
    const result = await getNotificationFeedAction();
    expect(result).toEqual({ ok: false, code: 'invalid-argument', error: 'Notifications indisponibles.' });
  });

  it('compte non admin (42501) : refus d authentification', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'x' } });
    expect(await getNotificationFeedAction()).toMatchObject({ ok: false, code: 'permission-denied' });
  });

  it('réponse sans computed_at : refusée', async () => {
    rpc.mockResolvedValue({ data: { items: [] }, error: null });
    expect((await getNotificationFeedAction()).ok).toBe(false);
  });

  it('sans session admin : aucune lecture', async () => {
    (requireAdmin as jest.Mock).mockRejectedValueOnce(new Error('Unauthorized'));
    await expect(getNotificationFeedAction()).rejects.toThrow('Unauthorized');
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('markNotificationsSeenAction', () => {
  it('pose le repère de l admin de la session : date telle quelle (microsecondes) et clés affichées', async () => {
    rpc.mockResolvedValue({ data: '2026-11-30T09:12:00+00:00', error: null });
    const precise = '2026-11-30T09:12:00.123456+00:00';
    const result = await markNotificationsSeenAction(precise, ['a:b:c', 'new_accounts::', 'a:b:c']);
    expect(rpc).toHaveBeenCalledWith('admin_mark_notifications_seen', {
      p_admin: 'admin-1',
      p_seen_at: precise,
      p_seen_keys: ['a:b:c', 'new_accounts::'],
    });
    expect(result).toEqual({ ok: true, data: '2026-11-30T09:12:00+00:00' });
    expect(logInsert).not.toHaveBeenCalled();
  });

  it('date illisible : refusée sans appel', async () => {
    expect(await markNotificationsSeenAction('pas une date', [])).toEqual({
      ok: false, code: 'invalid-argument', error: 'Date invalide.',
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('clés invalides : refusées sans appel', async () => {
    for (const keys of [null, [42], [''], ['x'.repeat(301)], Array.from({ length: 501 }, (_, i) => `k${i}`)]) {
      expect(await markNotificationsSeenAction(T0, keys as unknown as string[])).toMatchObject({ ok: false, code: 'invalid-argument' });
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it('erreur de la base : résultat ok:false', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'denied' } });
    const result = await markNotificationsSeenAction(T0, []);
    expect(result).toEqual({ ok: false, code: 'permission-denied', error: 'Impossible de marquer les notifications comme vues.' });
  });

  it('sans session admin : aucune écriture', async () => {
    (requireAdmin as jest.Mock).mockRejectedValueOnce(new Error('Unauthorized'));
    await expect(markNotificationsSeenAction(T0, [])).rejects.toThrow('Unauthorized');
    expect(rpc).not.toHaveBeenCalled();
  });
});
