/**
 * @jest-environment node
 *
 * « Restaurant de démo » : requireAdmin(), journal set_restaurant_demo écrit AVANT la RPC (sans
 * journal, rien n'est enregistré : refus typé audit-log-failed), RPC avec l'admin de la session.
 */
const rpc = jest.fn();
const insert = jest.fn();
const order: string[] = [];

jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn() }));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@theresto.fr' }),
  createClient: jest.fn(),
  getAdminClient: jest.fn(async () => ({
    rpc: (...args: unknown[]) => { order.push('rpc'); return rpc(...args); },
    from: () => ({ insert: (row: unknown) => { order.push('log'); return insert(row); } }),
  })),
}));

import { setRestaurantDemoAction } from '@/lib/actions/admin';

const RID = '11111111-2222-4333-8444-555555555555';

beforeEach(() => {
  jest.clearAllMocks();
  order.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  insert.mockResolvedValue({ error: null });
});

describe('setRestaurantDemoAction', () => {
  it.each([true, false])('journal puis RPC avec l’admin de la session (%s)', async (isDemo) => {
    rpc.mockResolvedValue({ data: { restaurant_id: RID, is_demo: isDemo }, error: null });
    const result = await setRestaurantDemoAction(RID, isDemo);
    expect(order).toEqual(['log', 'rpc']);
    expect(insert.mock.calls[0][0]).toMatchObject({
      action: 'set_restaurant_demo', target_type: 'restaurant', target_id: RID, details: { is_demo: isDemo },
    });
    expect(rpc).toHaveBeenCalledWith('admin_set_restaurant_demo', { p_restaurant: RID, p_is_demo: isDemo, p_admin: 'admin-1' });
    expect(result).toEqual({ ok: true, data: { isDemo } });
  });

  it('journal en échec : refus typé, aucune RPC', async () => {
    insert.mockResolvedValue({ error: { message: 'down' } });
    expect(await setRestaurantDemoAction(RID, true)).toMatchObject({ ok: false, code: 'audit-log-failed' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('identifiant ou valeur invalide : ni journal ni RPC', async () => {
    expect(await setRestaurantDemoAction('x', true)).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(await setRestaurantDemoAction(RID, 'oui' as unknown as boolean)).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(insert).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['PT404', 'not-found', 'Restaurant introuvable.'],
    ['42501', 'permission-denied', 'Compte administrateur requis.'],
    ['XX000', 'XX000', 'Impossible d’enregistrer le réglage. Réessayez.'],
  ])('refus %s de la base : résultat ok:false sans le message brut', async (dbCode, code, error) => {
    rpc.mockResolvedValue({ data: null, error: { code: dbCode, message: 'brut 123' } });
    expect(await setRestaurantDemoAction(RID, true)).toEqual({ ok: false, code, error });
  });
});
