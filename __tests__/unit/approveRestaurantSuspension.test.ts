/**
 * @jest-environment node
 *
 * Suspension d'un restaurant : le motif exigé par ApprovalModal est écrit dans
 * restaurants.moderation_reason (clé service) avec le statut, jamais recopié au journal
 * (hasReason seulement) ; effacé à la levée (approbation réussie par admin-onboarding).
 */
const insert = jest.fn();
const invoke = jest.fn();
const calls: { table: string; values: unknown; filters: unknown[][] }[] = [];
const writeResult: { error: { message: string } | null } = { error: null };

function chain(entry: { filters: unknown[][] }): unknown {
  return new Proxy({}, {
    get: (_t, prop) => {
      if (prop === 'then') return (resolve: (v: unknown) => unknown) => Promise.resolve(writeResult).then(resolve);
      return (...args: unknown[]) => { entry.filters.push([prop, ...args]); return chain(entry); };
    },
  });
}

jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn() }));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@theresto.fr' }),
  createClient: jest.fn(async () => ({ functions: { invoke } })),
  getAdminClient: jest.fn(async () => ({
    from: (table: string) => (table === 'platform_logs'
      ? { insert }
      : {
          update: (values: unknown) => {
            const entry = { table, values, filters: [] as unknown[][] };
            calls.push(entry);
            return chain(entry);
          },
        }),
  })),
}));

import { approveRestaurantAction } from '@/lib/actions/admin';

const RID = '11111111-2222-4333-8444-555555555555';
const logged = () => insert.mock.calls.map(([row]) => row);

beforeEach(() => {
  jest.clearAllMocks();
  calls.length = 0;
  writeResult.error = null;
  insert.mockResolvedValue({ error: null });
  invoke.mockResolvedValue({ data: { data: { auditLogged: true } }, error: null });
});

describe('approveRestaurantAction : motif de suspension', () => {
  it('suspension : motif écrit avec le statut, journal sans le texte', async () => {
    const result = await approveRestaurantAction(RID, 'suspended', '  Plaintes répétées de Jean Dupont  ');
    expect(result).toEqual({ ok: true, auditLogged: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      table: 'restaurants',
      values: expect.objectContaining({ approval_status: 'suspended', moderation_reason: 'Plaintes répétées de Jean Dupont' }),
    });
    expect(calls[0].filters).toContainEqual(['eq', 'id', RID]);
    expect(logged()).toEqual([expect.objectContaining({
      action: 'suspend_restaurant', target_type: 'restaurant', target_id: RID, details: { hasReason: true },
    })]);
    expect(JSON.stringify(logged())).not.toMatch(/Dupont|Plaintes/);
  });

  it('motif borné à 1000 caractères', async () => {
    await approveRestaurantAction(RID, 'suspended', 'x'.repeat(1500));
    expect((calls[0].values as { moderation_reason: string }).moderation_reason).toHaveLength(1000);
  });

  it.each([undefined, '', '   '])('motif absent (%p) : refus, rien écrit ni journalisé', async (reason) => {
    const result = await approveRestaurantAction(RID, 'suspended', reason);
    expect(result).toEqual({ ok: false, error: 'Indiquez le motif de la suspension.' });
    expect(calls).toHaveLength(0);
    expect(insert).not.toHaveBeenCalled();
  });

  it('suspension refusée par la base : erreur, rien journalisé', async () => {
    writeResult.error = { message: 'refus' };
    expect(await approveRestaurantAction(RID, 'suspended', 'Motif')).toEqual({ ok: false, error: 'refus' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('levée (approbation) : motif effacé après admin-onboarding, restaurant approuvé seulement', async () => {
    const result = await approveRestaurantAction(RID, 'approved');
    expect(result).toEqual({ ok: true, auditLogged: true });
    expect(invoke).toHaveBeenCalledWith('admin-onboarding', {
      body: { action: 'approveOnboardingRestaurant', restaurantId: RID },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ table: 'restaurants', values: { moderation_reason: null } });
    expect(calls[0].filters).toEqual(expect.arrayContaining([
      ['eq', 'id', RID],
      ['eq', 'approval_status', 'approved'],
      ['not', 'moderation_reason', 'is', null],
    ]));
    // Journal écrit par l'Edge Function, pas ici.
    expect(insert).not.toHaveBeenCalled();
  });

  it('levée : effacement en échec, erreur lisible (approbation rejouable)', async () => {
    writeResult.error = { message: 'down' };
    const result = await approveRestaurantAction(RID, 'approved');
    expect(result).toEqual({
      ok: false,
      error: "Restaurant approuvé, mais le motif de suspension n'a pas pu être effacé. Réessayez.",
    });
  });

  it('approbation refusée par admin-onboarding : motif non touché', async () => {
    invoke.mockResolvedValue({ data: null, error: { message: 'refus' } });
    expect(await approveRestaurantAction(RID, 'approved')).toEqual({ ok: false, error: 'refus' });
    expect(calls).toHaveLength(0);
  });

  it('refus : motif de suspension non touché', async () => {
    await approveRestaurantAction(RID, 'rejected', 'Kbis illisible', 'correction_required');
    expect(calls).toHaveLength(0);
  });
});
