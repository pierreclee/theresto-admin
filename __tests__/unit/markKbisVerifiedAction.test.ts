/**
 * @jest-environment node
 *
 * « Kbis vérifié » : requireAdmin(), journal verify_kbis écrit AVANT la RPC (sans journal, rien
 * n'est enregistré : refus typé audit-log-failed), RPC avec l'admin de la session.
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

import { markKbisVerifiedAction } from '@/lib/actions/admin';

const RID = '11111111-2222-4333-8444-555555555555';

beforeEach(() => {
  jest.clearAllMocks();
  order.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  insert.mockResolvedValue({ error: null });
});

describe('markKbisVerifiedAction', () => {
  it('journal puis RPC avec l’admin de la session', async () => {
    rpc.mockResolvedValue({ data: '2026-12-07T09:00:00+00:00', error: null });
    const result = await markKbisVerifiedAction(RID);
    expect(order).toEqual(['log', 'rpc']);
    expect(insert.mock.calls[0][0]).toMatchObject({ action: 'verify_kbis', target_type: 'kbis', target_id: RID });
    expect(rpc).toHaveBeenCalledWith('admin_mark_kbis_verified', { p_restaurant: RID, p_admin: 'admin-1' });
    expect(result).toEqual({ ok: true, data: { verifiedAt: '2026-12-07T09:00:00+00:00' } });
  });

  it('réponse en objet : date lue', async () => {
    rpc.mockResolvedValue({ data: { kbis_verified_at: '2026-12-07T09:00:00+00:00' }, error: null });
    expect(await markKbisVerifiedAction(RID)).toEqual({ ok: true, data: { verifiedAt: '2026-12-07T09:00:00+00:00' } });
  });

  it('journal en échec : refus typé, aucune RPC', async () => {
    insert.mockResolvedValue({ error: { message: 'down' } });
    const result = await markKbisVerifiedAction(RID);
    expect(result).toMatchObject({ ok: false, code: 'audit-log-failed' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('identifiant invalide : ni journal ni RPC', async () => {
    expect(await markKbisVerifiedAction('x')).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(insert).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['PT404', 'not-found', 'Restaurant introuvable.'],
    ['PT409', 'conflict', 'Aucun Kbis déposé pour ce restaurant.'],
    ['42501', 'permission-denied', 'Compte administrateur requis.'],
    ['XX000', 'XX000', 'Impossible d’enregistrer la vérification. Réessayez.'],
  ])('refus %s de la base : résultat ok:false sans le message brut', async (dbCode, code, error) => {
    rpc.mockResolvedValue({ data: null, error: { code: dbCode, message: 'brut 123' } });
    expect(await markKbisVerifiedAction(RID)).toEqual({ ok: false, code, error });
  });
});
