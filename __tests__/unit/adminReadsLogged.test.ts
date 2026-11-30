/**
 * @jest-environment node
 *
 * RGPD-29 (lot 9 ; D1, D2, D3) : chaque consultation d'une fiche, d'une liste ou du Kbis
 * écrit une ligne de platform_logs, sans donnée personnelle ; si le journal échoue, la
 * consultation est refusée par un résultat { ok: false } (une exception serait masquée en production).
 */
const insert = jest.fn();
const createSignedUrl = jest.fn();
const tables: Record<string, unknown> = {};
// Résultat d'une table : valeur fixe, ou fonction des appels de la requête ([méthode, ...args]).
type Calls = unknown[][];
function chain(result: unknown, calls: Calls = []): unknown {
  return new Proxy({}, {
    get: (_t, prop) => (prop === 'then'
      ? (resolve: (v: unknown) => unknown) =>
        Promise.resolve(typeof result === 'function' ? result(calls) : result).then(resolve)
      : (...args: unknown[]) => chain(result, [...calls, [prop, ...args]])),
  });
}
const from = jest.fn((table: string) => (table === 'platform_logs' ? { insert } : chain(tables[table])));
jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn() }));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@theresto.fr' }),
  createClient: jest.fn(),
  getAdminClient: jest.fn(async () => ({
    from,
    storage: { from: () => ({ createSignedUrl }) },
  })),
}));

import {
  getChatFileUrlAction, getCrmProfileAction, getPrivatizationConversationAction, getUserAction,
  getUserBookingDetailAction, getUserPrivatizationDetailAction, listUsersAction,
} from '@/lib/actions/users';
import { getKbisUrlAction, getRestaurantDetailAction, getRestaurantsAction } from '@/lib/actions/admin';

const logged = () => insert.mock.calls.map(([row]) => row);
const CHAT = '11111111-2222-4333-8444-555555555555';
const FILE = `https://x.supabase.co/storage/v1/object/public/chat-files/chat_attachments/${CHAT}/f/devis.pdf`;
const single = (calls: Calls) => calls.some(([m]) => m === 'maybeSingle');

describe('consultations journalisées', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    insert.mockResolvedValue({ error: null });
    createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://signed' }, error: null });
    Object.assign(tables, {
      users: { data: { id: 'u1', email: 'client@exemple.fr', name: 'Client', roles: ['customer'] }, error: null },
      user_stats: { data: null, error: null },
      bookings: (calls: Calls) => (single(calls)
        ? { data: { id: 'b1', user_id: 'u1', status: 'cancelled', cancellation_reason: 'Motif privé' }, error: null }
        : { data: [], error: null, count: 0 }),
      user_favorites: { data: [], error: null },
      privatizations: (calls: Calls) => (single(calls)
        ? { data: { id: 'p1', organizer_user_id: 'u1', restaurant_id: 'r1', chat_id: CHAT, organizer_email: 'client@exemple.fr' }, error: null }
        : { data: [], error: null }),
      chats: { data: [{ id: CHAT }], error: null },
      messages: { data: [{ id: 'm1', sender_id: 'u1', content: 'Bonjour client@exemple.fr', deleted_for_all: false }], error: null },
      reviews: { data: [], error: null },
      restaurants: { data: { id: 'r1', name: 'Chez Paul', kbis_path: 'r1/kbis.pdf' }, error: null, count: 1 },
    });
  });

  it.each([
    ['getCrmProfileAction', () => getCrmProfileAction('u1'), 'view_user_profile', 'user', 'u1'],
    ['getUserAction', () => getUserAction('u1'), 'view_user', 'user', 'u1'],
    ['getRestaurantDetailAction', () => getRestaurantDetailAction('r1'), 'view_restaurant', 'restaurant', 'r1'],
    ['getKbisUrlAction', () => getKbisUrlAction('r1'), 'view_kbis', 'kbis', 'r1'],
    ['getUserBookingDetailAction', () => getUserBookingDetailAction('u1', 'b1'), 'view_user_booking', 'booking', 'b1'],
    ['getUserPrivatizationDetailAction', () => getUserPrivatizationDetailAction('u1', 'p1'), 'view_user_privatization', 'privatization', 'p1'],
    ['getPrivatizationConversationAction', () => getPrivatizationConversationAction('u1', 'p1'), 'view_privatization_chat', 'privatization', 'p1'],
    ['getChatFileUrlAction', () => getChatFileUrlAction('u1', 'p1', FILE), 'view_chat_file', 'privatization', 'p1'],
  ])('%s', async (_name, run, action, targetType, targetId) => {
    await expect(run()).resolves.toMatchObject({ ok: true });
    expect(logged()).toEqual([expect.objectContaining({ action, target_type: targetType, target_id: targetId, performed_by: 'admin-1' })]);
    expect(JSON.stringify(logged())).not.toContain('client@exemple.fr');
    expect(JSON.stringify(logged())).not.toMatch(/Motif privé|Bonjour/);
  });

  it('fiche CRM : favoris lus dans user_favorites, visites honorées comptées par restaurant', async () => {
    tables.user_favorites = {
      data: [
        { restaurant_id: 'r1', restaurants: { name: 'Chez Paul' } },
        { restaurant_id: 'r2', restaurants: [{ name: 'Le Rouennais' }] },
        { restaurant_id: 'r3', restaurants: null },
        { restaurant_id: 'r4', restaurants: { name: 'Compte illisible' } },
      ],
      error: null,
    };
    const counts: Record<string, number> = { r1: 1, r2: 1500, r3: 0 };
    const countQueries: Calls[] = [];
    tables.bookings = (calls: Calls) => {
      const head = calls.find(([m]) => m === 'select')?.[2] as { head?: boolean } | undefined;
      if (!head?.head) return { data: [], error: null };
      const rid = calls.find(([m, col]) => m === 'eq' && col === 'restaurant_id')?.[2] as string;
      if (!rid) return { count: 0, error: null }; // statistiques de la fiche
      countQueries.push(calls);
      return rid === 'r4' ? { count: null, error: { message: 'timeout' } } : { count: counts[rid], error: null };
    };
    const result = await getCrmProfileAction('u1');
    expect(from).toHaveBeenCalledWith('user_favorites');
    expect(from).not.toHaveBeenCalledWith('favorite_restaurants');
    // Plus visités d'abord (au-delà de 1000 compris), compte illisible en dernier, jamais 0.
    expect(result.ok && result.data.favoriteRestaurants).toEqual([
      { restaurantId: 'r2', restaurantName: 'Le Rouennais', bookingCount: 1500 },
      { restaurantId: 'r1', restaurantName: 'Chez Paul', bookingCount: 1 },
      { restaurantId: 'r3', restaurantName: '', bookingCount: 0 },
      { restaurantId: 'r4', restaurantName: 'Compte illisible', bookingCount: null },
    ]);
    expect(countQueries).toHaveLength(4);
    for (const q of countQueries) {
      expect(q).toContainEqual(['select', 'id', { count: 'exact', head: true }]);
      expect(q).toContainEqual(['eq', 'user_id', 'u1']);
      expect(q).toContainEqual(['eq', 'status', 'completed']);
    }
  });

  it('fiche CRM : favoris illisibles, null (« Illisible ») sans bloquer la fiche', async () => {
    tables.user_favorites = { data: null, error: { message: 'boom' } };
    const result = await getCrmProfileAction('u1');
    expect(result.ok).toBe(true);
    expect(result.ok ? result.data.favoriteRestaurants : 'refus').toBeNull();
  });

  it('utilisateur introuvable : rien de consulté, rien de journalisé', async () => {
    tables.users = { data: null, error: null };
    await expect(getUserAction('u404')).resolves.toEqual({ ok: true, data: null });
    expect(insert).not.toHaveBeenCalled();
  });

  it('Kbis absent : rien de consulté, rien de journalisé', async () => {
    tables.restaurants = { data: { kbis_path: null }, error: null };
    await expect(getKbisUrlAction('r1')).resolves.toEqual({ ok: false, error: 'Aucun Kbis déposé' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('Kbis à l ancienne URL publique : journalisé aussi', async () => {
    tables.restaurants = { data: { kbis_path: 'https://ancien/kbis.pdf' }, error: null };
    await expect(getKbisUrlAction('r1')).resolves.toEqual({ ok: true, url: 'https://ancien/kbis.pdf' });
    expect(logged()).toEqual([expect.objectContaining({ action: 'view_kbis', target_id: 'r1' })]);
  });

  it('listes : filtres et nombre, jamais les personnes ni le texte cherché', async () => {
    tables.users = { data: [{ id: 'u1', email: 'client@exemple.fr' }], error: null };
    tables.restaurants = { data: [{ id: 'r1', name: 'Chez Paul' }], error: null, count: 1 };
    await expect(listUsersAction({ statusFilter: 'banned', roleFilter: 'restaurateur' }))
      .resolves.toMatchObject({ ok: true, data: { users: [expect.objectContaining({ id: 'u1' })], cursor: null } });
    await expect(getRestaurantsAction({ status: 'approved', search: 'Chez' }))
      .resolves.toMatchObject({ ok: true, data: { total: 1 } });
    expect(logged()).toEqual([
      expect.objectContaining({ action: 'list_users', target_type: 'user', target_id: null, details: { roleFilter: 'restaurateur', statusFilter: 'banned', offset: 0, count: 1 } }),
      expect.objectContaining({
        action: 'list_restaurants', target_type: 'restaurant', target_id: null,
        details: { status: 'approved', subscription: null, search: true, offset: 0, count: 1 },
      }),
    ]);
    expect(JSON.stringify(logged())).not.toMatch(/client@exemple\.fr|Chez/);
  });

  it('journal en échec : fiches et listes refusées, Kbis refusé sans lien signé (D2)', async () => {
    insert.mockResolvedValue({ error: { code: '42501' } });
    const refused = { ok: false, code: 'audit-log-failed', error: expect.stringMatching(/^Consultation impossible : le journal/) };
    await expect(getCrmProfileAction('u1')).resolves.toEqual(refused);
    await expect(getUserAction('u1')).resolves.toEqual(refused);
    await expect(getRestaurantDetailAction('r1')).resolves.toEqual(refused);
    await expect(listUsersAction({})).resolves.toEqual(refused);
    await expect(getRestaurantsAction({})).resolves.toEqual(refused);
    await expect(getKbisUrlAction('r1')).resolves.toEqual({ ok: false, error: expect.stringMatching(/journal/) });
    await expect(getUserBookingDetailAction('u1', 'b1')).resolves.toEqual(refused);
    await expect(getUserPrivatizationDetailAction('u1', 'p1')).resolves.toEqual(refused);
    await expect(getPrivatizationConversationAction('u1', 'p1')).resolves.toEqual(refused);
    await expect(getChatFileUrlAction('u1', 'p1', FILE)).resolves.toEqual(refused);
    expect(createSignedUrl).not.toHaveBeenCalled();
  });
});
