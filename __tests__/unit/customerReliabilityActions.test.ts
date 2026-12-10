/**
 * @jest-environment node
 *
 * Fiabilité d'un compte client : RPC admin_customer_reliability et admin_set_reliability_exclusion
 * appelées après requireAdmin() avec l'admin de la session ; jamais de logAdminAction en plus
 * (les RPC journalisent dans leur transaction) ; réponse réduite aux champs du contrat ;
 * PT404 traduit, jamais le message brut ; exclusion derrière un code TOTP de moins de 5 minutes.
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
import { getCustomerReliabilityAction, setReliabilityExclusionAction } from '@/lib/actions/customerReliability';
import { lateCancellationText, reliabilityTierLabel } from '@/lib/utils/customerReliability';

const UID = '11111111-2222-4333-8444-555555555555';
const BID = '22222222-2222-4333-8444-555555555555';
const BID2 = '33333333-2222-4333-8444-555555555555';
const RID = '44444444-2222-4333-8444-555555555555';

const jwt = (claims: Record<string, unknown>) =>
  `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
const now = () => Math.floor(Date.now() / 1000);
const freshSession = () => ({ data: { session: { access_token: jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: now() - 30 }] }) } } });
const staleSession = () => ({ data: { session: { access_token: jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: now() - 3600 }] }) } } });

const reliability = (over: Record<string, unknown> = {}) => ({
  tier: 'watch', honored: 8, no_shows: 1, late_cancellations: 2, window_months: 12,
  user_id: 'NE-DOIT-PAS-SORTIR',
  events: [
    { booking_id: BID, restaurant_id: RID, restaurant_name: 'Chez Paul', booking_date: '2026-11-02', kind: 'no_show',
      excluded: false, customer_phone: 'NE-DOIT-PAS-SORTIR' },
    { booking_id: BID2, restaurant_id: RID, restaurant_name: 'Chez Paul', booking_date: '2026-10-01',
      kind: 'late_cancellation', hours_before: 3.5, excluded: true },
  ],
  ...over,
});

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

describe('lecture', () => {
  it('admin de la session, arguments du contrat, champs du contrat seulement', async () => {
    rpc.mockResolvedValue({ data: reliability(), error: null });
    const result = await getCustomerReliabilityAction(UID);
    expect(requireAdmin).toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('admin_customer_reliability', {
      p_user_id: UID, p_admin_id: 'admin-1', p_admin_email: 'admin@theresto.fr',
    });
    expect(result).toEqual({
      ok: true,
      data: {
        tier: 'watch', honored: 8, no_shows: 1, late_cancellations: 2, window_months: 12,
        events: [
          { booking_id: BID, restaurant_id: RID, restaurant_name: 'Chez Paul', booking_date: '2026-11-02',
            kind: 'no_show', hours_before: null, excluded: false },
          { booking_id: BID2, restaurant_id: RID, restaurant_name: 'Chez Paul', booking_date: '2026-10-01',
            kind: 'late_cancellation', hours_before: 3.5, excluded: true },
        ],
      },
    });
    expect(JSON.stringify(result)).not.toContain('NE-DOIT-PAS-SORTIR');
  });

  it('niveau et sorte inconnus : niveau null, événement ignoré ; compteurs absents à 0', async () => {
    rpc.mockResolvedValue({
      data: reliability({
        tier: 'excellent', honored: null, no_shows: undefined, late_cancellations: 'x', window_months: null,
        events: [{ booking_id: BID, booking_date: '2026-11-02', kind: 'autre' }, { booking_id: 'pas-un-uuid', kind: 'no_show' }],
      }),
      error: null,
    });
    await expect(getCustomerReliabilityAction(UID)).resolves.toEqual({
      ok: true,
      data: { tier: null, honored: 0, no_shows: 0, late_cancellations: 0, window_months: 12, events: [] },
    });
  });

  it('id invalide : refus sans appel', async () => {
    await expect(getCustomerReliabilityAction('pas-un-uuid')).resolves.toMatchObject({ ok: false, code: 'not-found' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('erreur de la RPC (journal impossible compris) : refus, sans message brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied for table platform_logs' } });
    const result = await getCustomerReliabilityAction(UID);
    expect(result).toMatchObject({ ok: false, error: 'Impossible de charger la fiabilité de ce compte.' });
    expect(JSON.stringify(result)).not.toContain('permission denied');
  });
});

describe('exclusion', () => {
  it('code TOTP de plus de 5 minutes, ou sans session : refus sans appel', async () => {
    getSession.mockResolvedValue(staleSession());
    await expect(setReliabilityExclusionAction({ bookingId: BID, excluded: true }))
      .resolves.toMatchObject({ ok: false, code: 'mfa-required' });
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(setReliabilityExclusionAction({ bookingId: BID, excluded: false }))
      .resolves.toMatchObject({ ok: false, code: 'mfa-required' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([true, false])('arguments du contrat (excluded = %s)', async (excluded) => {
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(setReliabilityExclusionAction({ bookingId: BID, excluded }))
      .resolves.toEqual({ ok: true, data: { bookingId: BID, excluded } });
    expect(requireAdmin).toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('admin_set_reliability_exclusion', {
      p_booking_id: BID, p_excluded: excluded, p_admin_id: 'admin-1', p_admin_email: 'admin@theresto.fr',
    });
  });

  it('PT404 : réservation introuvable, sans message brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PT404', message: 'Réservation introuvable (brut)' } });
    const result = (await setReliabilityExclusionAction({ bookingId: BID, excluded: true })) as { error: string };
    expect(result).toMatchObject({ ok: false, code: 'not-found', error: expect.stringMatching(/^Réservation introuvable\./) });
    expect(result.error).not.toContain('brut');
  });

  it('autre erreur : message générique, sans message brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'p_admin_id required' } });
    const result = (await setReliabilityExclusionAction({ bookingId: BID, excluded: false })) as { error: string };
    expect(result).toMatchObject({ ok: false, error: 'Impossible de réintégrer cette réservation.' });
    expect(result.error).not.toContain('p_admin_id');
  });

  it('id invalide ou valeur non booléenne : refus sans appel', async () => {
    await expect(setReliabilityExclusionAction({ bookingId: 'x', excluded: true })).resolves.toMatchObject({ ok: false, code: 'not-found' });
    await expect(setReliabilityExclusionAction({ bookingId: BID, excluded: 'oui' as unknown as boolean }))
      .resolves.toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('libellés', () => {
  it('niveaux', () => {
    expect(reliabilityTierLabel('new')).toBe('Nouveau client');
    expect(reliabilityTierLabel('reliable')).toBe('Fiable');
    expect(reliabilityTierLabel('watch')).toBe('À surveiller');
    expect(reliabilityTierLabel('unreliable')).toBe('Peu fiable');
    expect(reliabilityTierLabel(null)).toBe('Niveau inconnu');
  });

  it('heures avant le repas', () => {
    expect(lateCancellationText(5.75)).toBe('Annulation tardive, 5 h avant le repas');
    expect(lateCancellationText(0.4)).toBe('Annulation tardive, moins d’1 h avant le repas');
    expect(lateCancellationText(-2)).toBe('Annulation tardive, après l’heure du repas');
    expect(lateCancellationText(null)).toBe('Annulation tardive');
  });
});
