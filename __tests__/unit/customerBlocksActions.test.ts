/**
 * @jest-environment node
 *
 * Clients bloqués (liste noire du CRM) : RPC admin_customer_blocks et admin_lift_customer_block
 * appelées après requireAdmin() avec l'admin de la session ; jamais de logAdminAction en plus
 * (les RPC journalisent dans leur transaction) ; réponse réduite aux champs du contrat ;
 * PT409 et PT404 traduits, jamais le message brut.
 */
const rpc = jest.fn();
const logInsert = jest.fn();
const getSession = jest.fn();

jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn() }));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@theresto.fr' }),
  createClient: jest.fn(async () => ({ auth: { getSession } })),
  getAdminClient: jest.fn(async () => ({
    rpc,
    from: (table: string) => {
      if (table === 'platform_logs') return { insert: logInsert };
      throw new Error(`table inattendue : ${table}`);
    },
  })),
}));

import { requireAdmin } from '@/lib/supabase/server';
import { liftCustomerBlockAction, listCustomerBlocksAction } from '@/lib/actions/customerBlocks';

const RID = '11111111-2222-4333-8444-555555555555';
const CID = '22222222-2222-4333-8444-555555555555';
// Microsecondes : la levée doit renvoyer la valeur telle que reçue.
const BLOCKED_AT = '2026-12-09T10:00:00.123456+00:00';
const UNTIL = '2027-03-09T10:00:00.123456+00:00';

const item = (over: Record<string, unknown> = {}) => ({
  customer_id: CID, restaurant_id: RID, restaurant_name: 'Chez Paul', customer_name: 'Jean Martin',
  customer_email: 'jean@example.com', customer_phone: '+33612345678', has_account: true, reason: 'no_show',
  note: 'Trois absences', blocked_at: BLOCKED_AT, blocked_until: UNTIL, blocked_by_role: 'owner',
  no_show_count: 3, cancelled_count: 1, blocked_by: 'NE-DOIT-PAS-SORTIR', ...over,
});

const jwt = (claims: Record<string, unknown>) =>
  `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
const now = () => Math.floor(Date.now() / 1000);
const freshSession = () => ({ data: { session: { access_token: jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: now() - 30 }] }) } } });
const staleSession = () => ({ data: { session: { access_token: jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: now() - 3600 }] }) } } });

beforeEach(() => {
  getSession.mockReset();
  getSession.mockResolvedValue(freshSession());
  rpc.mockReset();
  logInsert.mockReset();
  (requireAdmin as jest.Mock).mockClear();
});

afterEach(() => {
  // Les RPC admin_* journalisent elles-mêmes : jamais de ligne écrite par l'admin.
  expect(logInsert).not.toHaveBeenCalled();
});

describe('liste', () => {
  it('admin de la session, arguments du contrat, champs du contrat seulement', async () => {
    rpc.mockResolvedValue({ data: { total: 1, items: [item()] }, error: null });
    const result = await listCustomerBlocksAction(null, 0);
    expect(requireAdmin).toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('admin_customer_blocks', {
      p_search: null, p_restaurant_id: null, p_limit: 50, p_offset: 0, p_admin_id: 'admin-1', p_admin_email: 'admin@theresto.fr',
    });
    expect(result).toEqual({
      ok: true,
      data: {
        total: 1,
        items: [{
          customer_id: CID, restaurant_id: RID, restaurant_name: 'Chez Paul', customer_name: 'Jean Martin',
          customer_email: 'jean@example.com', customer_phone: '+33612345678', has_account: true, reason: 'no_show',
          note: 'Trois absences', blocked_at: BLOCKED_AT, blocked_until: UNTIL, blocked_by_role: 'owner',
          no_show_count: 3, cancelled_count: 1,
        }],
      },
    });
    expect(JSON.stringify(result)).not.toContain('NE-DOIT-PAS-SORTIR');
  });

  it('recherche nettoyée, page et restaurant passés à la RPC', async () => {
    rpc.mockResolvedValue({ data: { total: 0, items: [] }, error: null });
    await listCustomerBlocksAction('  martin  ', 50, RID);
    expect(rpc).toHaveBeenCalledWith('admin_customer_blocks', expect.objectContaining({
      p_search: 'martin', p_restaurant_id: RID, p_offset: 50,
    }));
  });

  it('recherche vide → null ; page invalide → 0', async () => {
    rpc.mockResolvedValue({ data: { total: 0, items: [] }, error: null });
    await listCustomerBlocksAction('   ', -3);
    expect(rpc).toHaveBeenCalledWith('admin_customer_blocks', expect.objectContaining({ p_search: null, p_offset: 0 }));
  });

  it('restaurant invalide : refus sans appel', async () => {
    await expect(listCustomerBlocksAction(null, 0, 'pas-un-uuid')).resolves.toMatchObject({ ok: false, code: 'not-found' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('motif et auteur inconnus ramenés à null, compteurs absents à 0', async () => {
    rpc.mockResolvedValue({
      data: { total: 1, items: [item({ reason: 'autre-chose', blocked_by_role: 'admin', no_show_count: null, cancelled_count: undefined, note: null })] },
      error: null,
    });
    const result = await listCustomerBlocksAction();
    expect(result).toMatchObject({
      ok: true,
      data: { items: [{ reason: null, blocked_by_role: null, no_show_count: 0, cancelled_count: 0, note: null }] },
    });
  });

  it('erreur de la RPC (journal impossible compris) : refus, sans message brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied for table platform_logs' } });
    const result = await listCustomerBlocksAction();
    expect(result).toMatchObject({ ok: false, error: 'Impossible de charger les clients bloqués.' });
    expect(JSON.stringify(result)).not.toContain('permission denied');
  });
});

describe('levée', () => {
  it('code TOTP de plus de 5 minutes, ou sans session : refus sans appel', async () => {
    getSession.mockResolvedValue(staleSession());
    await expect(liftCustomerBlockAction({ customerId: CID, expectedBlockedAt: BLOCKED_AT }))
      .resolves.toMatchObject({ ok: false, code: 'mfa-required' });
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(liftCustomerBlockAction({ customerId: CID, expectedBlockedAt: BLOCKED_AT }))
      .resolves.toMatchObject({ ok: false, code: 'mfa-required' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('arguments du contrat : blocked_at renvoyé tel quel', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(liftCustomerBlockAction({ customerId: CID, expectedBlockedAt: BLOCKED_AT }))
      .resolves.toEqual({ ok: true, data: { customerId: CID } });
    expect(requireAdmin).toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('admin_lift_customer_block', {
      p_customer_id: CID, p_expected_blocked_at: BLOCKED_AT, p_admin_id: 'admin-1', p_admin_email: 'admin@theresto.fr',
    });
  });

  it('PT409 : blocage changé, message lisible', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PT409', message: 'Ce blocage a changé : rechargez la page.' } });
    await expect(liftCustomerBlockAction({ customerId: CID, expectedBlockedAt: BLOCKED_AT }))
      .resolves.toEqual({ ok: false, code: 'conflict', error: 'Ce blocage a changé : rechargez la page.' });
  });

  it('PT404 : fiche introuvable', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PT404', message: 'Fiche client introuvable' } });
    await expect(liftCustomerBlockAction({ customerId: CID, expectedBlockedAt: BLOCKED_AT }))
      .resolves.toMatchObject({ ok: false, code: 'not-found', error: expect.stringMatching(/^Fiche client introuvable/) });
  });

  it('autre erreur : message générique, sans message brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '22023', message: 'p_admin_id required' } });
    const result = (await liftCustomerBlockAction({ customerId: CID, expectedBlockedAt: BLOCKED_AT })) as { error: string };
    expect(result).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(result.error).not.toContain('p_admin_id');
  });

  it('id invalide ou date absente : refus sans appel', async () => {
    await expect(liftCustomerBlockAction({ customerId: 'x', expectedBlockedAt: BLOCKED_AT })).resolves.toMatchObject({ ok: false, code: 'not-found' });
    await expect(liftCustomerBlockAction({ customerId: CID, expectedBlockedAt: '' })).resolves.toMatchObject({ ok: false, code: 'conflict' });
    expect(rpc).not.toHaveBeenCalled();
  });
});
