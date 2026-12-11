/**
 * @jest-environment node
 *
 * Modération des contenus (DSA), lot 2b : lectures par les RPC admin_moderation_* (clé service,
 * après requireAdmin, avec l'admin de la session), écritures par l'Edge Function
 * content-moderation (session de l'admin) ; jamais de logAdminAction en plus (les RPC et la
 * fonction journalisent) ; écritures refusées sans code TOTP de moins de 5 minutes ; codes
 * traduits en français, jamais le message brut ; jeton de concurrence renvoyé tel quel.
 */
const rpc = jest.fn();
const logInsert = jest.fn();
const getSession = jest.fn();
const invokeEdgeFunction = jest.fn();
const tableCalls: unknown[][] = [];
let tableResult: unknown = { data: [], error: null, count: 0 };

function chain(calls: unknown[][]): unknown {
  return new Proxy({}, {
    get: (_t, prop) => (prop === 'then'
      ? (resolve: (v: unknown) => unknown) => Promise.resolve(tableResult).then(resolve)
      : (...args: unknown[]) => { calls.push([prop, ...args]); return chain(calls); }),
  });
}

jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn() }));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@theresto.fr' }),
  createClient: jest.fn(async () => ({ auth: { getSession } })),
  getAdminClient: jest.fn(async () => ({
    rpc,
    from: (table: string) => {
      if (table === 'platform_logs') return { insert: logInsert };
      tableCalls.push(['from', table]);
      return chain(tableCalls);
    },
  })),
}));
jest.mock('@/lib/supabase/invokeFunction', () => ({ invokeEdgeFunction: (...a: unknown[]) => invokeEdgeFunction(...a) }));

import { requireAdmin } from '@/lib/supabase/server';
import { MfaRequiredError } from '@/lib/utils/recentMfa';
import {
  acknowledgeModeratedChange,
  decideModeration,
  getModerationTarget,
  listModeratedChanges,
  listModerationQueue,
  provisionalHide,
  retryHeldFiles,
  revealReporterIdentity,
  viewModerationFile,
} from '@/lib/actions/contentModeration';
import { ADMIN_LOG_FAILED_MESSAGE } from '@/lib/audit/messages';
import { RECENT_MFA_REQUIRED_MESSAGE } from '@/lib/utils/recentMfa';
import type { DecideModerationInput } from '@/lib/types/contentModeration';

const RID = '11111111-2222-4333-8444-555555555555';
const TID = '22222222-2222-4333-8444-555555555555';
const REPORT_ID = '33333333-2222-4333-8444-555555555555';
const MC_ID = '44444444-2222-4333-8444-555555555555';
const T0 = '2026-12-10T10:00:00.123+00:00';
/** Jeton de moderation_open_token : microsecondes, jamais reconverti en Date. */
const TOKEN = '2026-12-10 10:00:00.123456+00:2';
const ADMIN = { p_admin_id: 'admin-1', p_admin_email: 'admin@theresto.fr' };

function jwt(claims: Record<string, unknown>) {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'none' })}.${b64(claims)}.sig`;
}
const now = () => Math.floor(Date.now() / 1000);
const freshSession = () => ({ data: { session: { access_token: jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: now() - 30 }] }) } } });
const staleSession = () => ({ data: { session: { access_token: jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: now() - 600 }] }) } } });

const decision = (over: Partial<DecideModerationInput> = {}): DecideModerationInput => ({
  kind: 'review',
  id: TID,
  key: '',
  outcome: 'hidden',
  ground: 'illegal',
  groundDetail: 'Diffamation ou injure',
  statement: '  Ce contenu a été masqué car il constitue une diffamation, contraire à la loi.  ',
  sanction: 'none',
  expectedToken: TOKEN,
  ...over,
});

beforeEach(() => {
  rpc.mockReset();
  logInsert.mockReset();
  invokeEdgeFunction.mockReset();
  getSession.mockReset();
  getSession.mockResolvedValue(freshSession());
  tableCalls.length = 0;
  tableResult = { data: [], error: null, count: 0 };
  (requireAdmin as jest.Mock).mockClear();
});

afterEach(() => {
  // Les RPC et l'Edge Function journalisent elles-mêmes : jamais de ligne écrite par l'admin.
  expect(logInsert).not.toHaveBeenCalled();
});

describe('refus sans admin', () => {
  it.each([
    ['file', () => listModerationQueue({ tab: 'open', page: 1 })],
    ['à revoir', () => listModeratedChanges({ page: 1 })],
    ['fiche', () => getModerationTarget({ kind: 'review', id: TID, key: '' })],
    ['identité', () => revealReporterIdentity(REPORT_ID)],
    ['fichier', () => viewModerationFile({ kind: 'review_photo', id: TID, key: '' })],
    ['vu', () => acknowledgeModeratedChange(MC_ID)],
    ['masquage', () => provisionalHide({ kind: 'review', id: TID, key: '' })],
    ['décision', () => decideModeration(decision())],
    ['reprise', () => retryHeldFiles()],
  ])('%s : session périmée, refus typé sans exception, rien n est appelé', async (_name, run) => {
    (requireAdmin as jest.Mock).mockRejectedValueOnce(new Error('Unauthorized: No user session found on server'));
    await expect(run()).resolves.toMatchObject({ ok: false, code: 'unauthenticated' });
    expect(rpc).not.toHaveBeenCalled();
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
    expect(tableCalls).toEqual([]);
  });

  it('second facteur à refaire : code mfa-required', async () => {
    (requireAdmin as jest.Mock).mockRejectedValueOnce(new MfaRequiredError('AAL2 requis'));
    await expect(listModerationQueue({ tab: 'open', page: 1 })).resolves.toMatchObject({ ok: false, code: 'mfa-required' });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('file « À traiter » et « Historique »', () => {
  it('à traiter : arguments du contrat, 25 par page, champs du contrat seulement', async () => {
    rpc.mockResolvedValue({
      data: {
        total: 30,
        items: [{
          target_kind: 'review', target_id: TID, target_key: '', restaurant_id: RID, restaurant_name: 'Chez Paul',
          report_count: 2, oldest_at: T0, newest_at: T0, reasons: ['hate'], families: ['illegal'], urgent: true,
          masked: true, provisional: true, hidden_at: T0, reporter_email: 'NE-DOIT-PAS-SORTIR',
        }],
      },
      error: null,
    });
    const result = await listModerationQueue({ tab: 'open', page: 2, kind: 'review', restaurantId: RID });
    expect(rpc).toHaveBeenCalledWith('admin_moderation_queue', {
      p_tab: 'open', p_limit: 25, p_offset: 25, p_kind: 'review', p_restaurant_id: RID, ...ADMIN,
    });
    expect(result).toEqual({
      ok: true,
      data: {
        tab: 'open',
        total: 30,
        items: [{
          target: { kind: 'review', id: TID, key: '' }, restaurantId: RID, restaurantName: 'Chez Paul', reportCount: 2,
          oldestAt: T0, newestAt: T0, reasons: ['hate'], families: ['illegal'], urgent: true, masked: true,
          provisional: true, hiddenAt: T0,
        }],
      },
    });
    expect(getSession).not.toHaveBeenCalled();
  });

  it('historique : décisions, restaurant anonymisé (nom NULL) gardé tel quel', async () => {
    rpc.mockResolvedValue({
      data: {
        total: 1,
        items: [{
          decision_id: 'd1', target_kind: 'offer', target_id: TID, target_key: '', restaurant_id: RID, restaurant_name: null,
          outcome: 'hidden', ground: 'terms', ground_detail: 'Article 13.4', sanction: 'restaurant_suspended',
          provisional_hidden_at: null, has_author: false, target_gone: false, decided_by_email: 'admin@theresto.fr',
          created_at: T0, report_count: 3, statement: 'NE-DOIT-PAS-SORTIR',
        }],
      },
      error: null,
    });
    const result = await listModerationQueue({ tab: 'history', page: 1 });
    expect(rpc).toHaveBeenCalledWith('admin_moderation_queue', {
      p_tab: 'history', p_limit: 25, p_offset: 0, p_kind: null, p_restaurant_id: null, ...ADMIN, p_outcome: null,
    });
    expect(result).toMatchObject({
      ok: true,
      data: { tab: 'history', total: 1, items: [{ decisionId: 'd1', restaurantName: null, sanction: 'restaurant_suspended', reportCount: 3 }] },
    });
    expect(JSON.stringify(result)).not.toContain('NE-DOIT-PAS-SORTIR');
  });

  it('historique filtré par résultat : p_outcome en dernier ; jamais pour « À traiter »', async () => {
    rpc.mockResolvedValue({ data: { total: 0, items: [] }, error: null });
    await listModerationQueue({ tab: 'history', page: 1, outcome: 'rejected' });
    const args = rpc.mock.calls[0][1] as Record<string, unknown>;
    expect(args).toEqual(expect.objectContaining({ p_tab: 'history', p_outcome: 'rejected' }));
    expect(Object.keys(args).at(-1)).toBe('p_outcome');
    rpc.mockClear();
    await listModerationQueue({ tab: 'open', page: 1, outcome: 'hidden' });
    expect(rpc.mock.calls[0][1]).not.toHaveProperty('p_outcome');
    rpc.mockClear();
    await expect(listModerationQueue({ tab: 'history', page: 1, outcome: 'autre' as never }))
      .resolves.toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('onglet, type ou restaurant invalides : refus sans appel ; page invalide → 1', async () => {
    await expect(listModerationQueue({ tab: 'revoir' as never, page: 1 })).resolves.toMatchObject({ ok: false, code: 'invalid-argument' });
    await expect(listModerationQueue({ tab: 'open', page: 1, kind: 'user' as never })).resolves.toMatchObject({ ok: false, code: 'invalid-argument' });
    await expect(listModerationQueue({ tab: 'open', page: 1, restaurantId: 'x' })).resolves.toMatchObject({ ok: false, code: 'not-found' });
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: { total: 0, items: [] }, error: null });
    await listModerationQueue({ tab: 'open', page: -3 });
    expect(rpc).toHaveBeenCalledWith('admin_moderation_queue', expect.objectContaining({ p_offset: 0 }));
  });

  it('erreur de la RPC : message français, jamais le brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied for function admin_moderation_queue' } });
    const result = await listModerationQueue({ tab: 'open', page: 1 });
    expect(result).toEqual({ ok: false, code: 'internal', error: 'Impossible de charger la file de modération.' });
  });
});

describe('« À revoir »', () => {
  it('masquages levés par une modification, non vus ; jamais held_value', async () => {
    tableResult = {
      data: [{
        id: MC_ID, target_kind: 'dish', target_id: TID, target_key: '', restaurant_id: RID, provisional: false,
        decision_id: 'd1', hidden_at: T0, lifted_at: T0, restaurants: { name: 'Chez Paul', anonymized_at: null },
      }],
      error: null,
      count: 1,
    };
    const result = await listModeratedChanges({ page: 1 });
    expect(tableCalls[0]).toEqual(['from', 'moderated_contents']);
    const select = tableCalls.find((c) => c[0] === 'select')!;
    expect(String(select[1])).not.toContain('held_value');
    expect(tableCalls).toEqual(expect.arrayContaining([
      ['eq', 'lifted_reason', 'changed'],
      ['is', 'change_reviewed_at', null],
      ['range', 0, 24],
    ]));
    // Levés depuis 30 jours au plus, comme la cloche ; pas de filtre de restaurant sans `restaurantId`.
    const since = tableCalls.find((c) => c[0] === 'gt' && c[1] === 'lifted_at')!;
    const days = (Date.now() - Date.parse(String(since[2]))) / (24 * 3600 * 1000);
    expect(days).toBeGreaterThan(29.99);
    expect(days).toBeLessThan(30.01);
    expect(tableCalls.some((c) => c[0] === 'eq' && c[1] === 'restaurant_id')).toBe(false);
    expect(result).toEqual({
      ok: true,
      data: {
        total: 1,
        items: [{
          moderatedContentId: MC_ID, target: { kind: 'dish', id: TID, key: '' }, restaurantId: RID, restaurantName: 'Chez Paul',
          provisional: false, hasDecision: true, hiddenAt: T0, liftedAt: T0,
        }],
      },
    });
  });

  it('?restaurant=<id> : contenus de ce restaurant seul ; identifiant invalide refusé sans lecture', async () => {
    tableResult = { data: [], error: null, count: 0 };
    await listModeratedChanges({ page: 1, restaurantId: RID });
    expect(tableCalls).toEqual(expect.arrayContaining([['eq', 'restaurant_id', RID]]));
    tableCalls.length = 0;
    await expect(listModeratedChanges({ page: 1, restaurantId: 'x' })).resolves.toMatchObject({ ok: false, code: 'not-found' });
    expect(tableCalls).toHaveLength(0);
  });

  it('restaurant anonymisé : pas de nom ; erreur : message français', async () => {
    tableResult = {
      data: [{ id: MC_ID, target_kind: 'dish', target_id: TID, target_key: '', restaurant_id: RID, provisional: true,
        decision_id: null, hidden_at: T0, lifted_at: T0, restaurants: { name: 'Ancien nom', anonymized_at: T0 } }],
      error: null,
      count: 1,
    };
    await expect(listModeratedChanges({ page: 1 })).resolves.toMatchObject({ ok: true, data: { items: [{ restaurantName: null, hasDecision: false }] } });
    tableResult = { data: null, error: { code: '42P01', message: 'relation does not exist' }, count: null };
    const failed = await listModeratedChanges({ page: 1 });
    expect(failed).toEqual({ ok: false, code: 'internal', error: 'Impossible de charger les contenus à revoir.' });
  });
});

describe('fiche et identité', () => {
  const targetRow = {
    target: { kind: 'review', id: TID, key: '' },
    restaurant: { id: RID, name: 'Chez Paul' },
    author_user_id: 'u1',
    side: 'client',
    exists: true,
    online: false,
    content: { text: 'Texte', rating: 1 },
    changed_since_capture: false,
    masking: { moderated_content_id: MC_ID, provisional: true, hidden_at: T0, decision_id: null, held_value: { is_hidden: false },
      held_files: [{ bucket: 'restaurant-images', path: 'restaurants/x/reviews/a.jpg', held_path: 'restaurant-images/restaurants/x/reviews/a.jpg', state: 'failed', attempts: 2 }] },
    reports: [{ id: REPORT_ID, reason: 'defamation', family: 'illegal', priority: 'normal', explanation: 'Faux', channel: 'web',
      created_at: T0, status: 'open', decision_id: null, snapshot: { text: 'Texte' },
      reporter_email: 'NE-DOIT-PAS-SORTIR', reporter_name: 'NE-DOIT-PAS-SORTIR', reporter_user_id: 'NE-DOIT-PAS-SORTIR' }],
    pending_files: [{ bucket: 'dish-images', path: 'restaurants/x/a.jpg', held_path: 'dish-images/restaurants/x/a.jpg',
      state: 'delete_pending', attempts: 1, was: 'held', moderated_content_id: 'mc-old', lifted_reason: 'erased',
      held_value: { image_url: 'NE-DOIT-PAS-SORTIR' } }],
    open_report_count: 1,
    expected_last_report_at: T0,
    expected_token: TOKEN,
    decisions: [],
    conversation: [],
  };

  it('fiche : arguments du contrat, jeton gardé tel quel, aucune identité de signaleur', async () => {
    rpc.mockResolvedValue({ data: targetRow, error: null });
    const result = await getModerationTarget({ kind: 'review', id: TID, key: '' });
    expect(rpc).toHaveBeenCalledWith('admin_moderation_target', { p_kind: 'review', p_id: TID, p_key: '', ...ADMIN });
    expect(result).toMatchObject({
      ok: true,
      data: {
        expectedToken: TOKEN,
        authorUserId: 'u1',
        masking: { moderatedContentId: MC_ID, provisional: true, heldFiles: [{ state: 'failed', attempts: 2, was: null }] },
        pendingFiles: [{
          bucket: 'dish-images', path: 'restaurants/x/a.jpg', heldPath: 'dish-images/restaurants/x/a.jpg', state: 'delete_pending',
          attempts: 1, was: 'held', moderatedContentId: 'mc-old', liftedReason: 'erased',
        }],
        reports: [{ id: REPORT_ID, reason: 'defamation', channel: 'web' }],
      },
    });
    expect(JSON.stringify(result)).not.toContain('NE-DOIT-PAS-SORTIR');
    // held_value (texte retiré) jamais repris dans la réponse.
    expect(JSON.stringify(result)).not.toContain('is_hidden');
    expect(result.ok && result.data.masking).not.toHaveProperty('heldValue');
  });

  it('clé d une photo de la fiche (URL) transmise ; cible invalide refusée sans appel', async () => {
    rpc.mockResolvedValue({ data: targetRow, error: null });
    const url = 'https://x.supabase.co/storage/v1/object/public/restaurant-images/restaurants/r/a.jpg';
    await getModerationTarget({ kind: 'restaurant_photo', id: RID, key: url });
    expect(rpc).toHaveBeenCalledWith('admin_moderation_target', expect.objectContaining({ p_kind: 'restaurant_photo', p_key: url }));
    rpc.mockClear();
    await expect(getModerationTarget({ kind: 'user' as never, id: TID, key: '' })).resolves.toMatchObject({ ok: false, code: 'not-found' });
    await expect(getModerationTarget({ kind: 'review', id: 'pas-un-uuid', key: '' })).resolves.toMatchObject({ ok: false, code: 'not-found' });
    await expect(getModerationTarget({ kind: 'restaurant_photo', id: RID, key: 'x'.repeat(2049) })).resolves.toMatchObject({ ok: false, code: 'not-found' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('décision anonymisée (lot 4) : exposé à null, pas de chaîne vide ni "null"', async () => {
    rpc.mockResolvedValue({ data: { ...targetRow, decisions: [{ decision_id: 'd1', outcome: 'rejected', ground: null,
      ground_detail: null, statement: null, sanction: 'none', provisional_hidden_at: null, target_gone: false,
      target_side: 'client', decided_by_email: null, created_at: T0, report_count: 1 }] }, error: null });
    const result = await getModerationTarget({ kind: 'review', id: TID, key: '' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.decisions[0].statement).toBeNull();
  });

  it('fiche introuvable (PT404 / P0Y04) : not-found, jamais le message brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PT404', hint: 'P0Y04', message: "Ce contenu n'existe plus." } });
    const result = await getModerationTarget({ kind: 'review', id: TID, key: '' });
    expect(result).toEqual({ ok: false, code: 'not-found', error: 'Contenu introuvable ou déjà traité : rechargez la file.' });
  });

  it('journal impossible (fiche refusée) : refus sans message brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied for table platform_logs' } });
    const result = await getModerationTarget({ kind: 'review', id: TID, key: '' });
    expect(result).toMatchObject({ ok: false, code: 'internal' });
    expect(JSON.stringify(result)).not.toContain('permission denied');
  });

  it('identité : RPC journalisée, sans TOTP ; id invalide refusé sans appel', async () => {
    rpc.mockResolvedValue({ data: { report_id: REPORT_ID, reporter_user_id: null, reporter_name: 'Jeanne', reporter_email: 'j@x.fr', channel: 'web' }, error: null });
    await expect(revealReporterIdentity(REPORT_ID)).resolves.toEqual({
      ok: true, data: { reportId: REPORT_ID, reporterUserId: null, reporterName: 'Jeanne', reporterEmail: 'j@x.fr', channel: 'web' },
    });
    expect(rpc).toHaveBeenCalledWith('admin_moderation_reporter_identity', { p_report_id: REPORT_ID, ...ADMIN });
    expect(getSession).not.toHaveBeenCalled();
    rpc.mockClear();
    await expect(revealReporterIdentity('x')).resolves.toMatchObject({ ok: false, code: 'not-found' });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('« Voir le fichier »', () => {
  const SIGNED = 'https://x.supabase.co/storage/v1/object/sign/moderation-held/a.jpg?token=t';

  it('Edge Function viewFile, session de l admin sans TOTP ; URL et durée renvoyées', async () => {
    getSession.mockResolvedValue(staleSession());
    invokeEdgeFunction.mockResolvedValue({ ok: true, data: { url: SIGNED, expiresIn: 60 } });
    await expect(viewModerationFile({ kind: 'review_photo', id: TID, key: '', path: 'restaurants/r/reviews/a.jpg' }))
      .resolves.toEqual({ ok: true, data: { url: SIGNED, expiresIn: 60 } });
    expect(invokeEdgeFunction).toHaveBeenCalledWith('content-moderation', {
      action: 'viewFile', targetKind: 'review_photo', targetId: TID, targetKey: '', path: 'restaurants/r/reviews/a.jpg',
    });
    expect(getSession).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sans chemin : contenu actuel, pas de clé path ; clé d une photo de la fiche transmise', async () => {
    invokeEdgeFunction.mockResolvedValue({ ok: true, data: { url: SIGNED, expiresIn: 60 } });
    const url = 'https://x.supabase.co/storage/v1/object/public/restaurant-images/restaurants/r/a.jpg';
    await viewModerationFile({ kind: 'restaurant_photo', id: RID, key: url });
    expect(invokeEdgeFunction).toHaveBeenCalledWith('content-moderation', {
      action: 'viewFile', targetKind: 'restaurant_photo', targetId: RID, targetKey: url,
    });
  });

  it('cible ou chemin invalides : refus sans appel', async () => {
    await expect(viewModerationFile({ kind: 'user' as never, id: TID, key: '' })).resolves.toMatchObject({ ok: false, code: 'not-found' });
    for (const path of ['../a.jpg', '/restaurants/a.jpg', 'a/../../b', 'x'.repeat(1025), '']) {
      await expect(viewModerationFile({ kind: 'dish_photo', id: TID, key: '', path })).resolves.toMatchObject({ ok: false, code: 'invalid-argument' });
    }
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });

  it('sans fichier (404 not-found) : message du fichier ; pas admin : accès refusé', async () => {
    invokeEdgeFunction.mockResolvedValue({ ok: false, code: 'not-found', error: 'not found' });
    await expect(viewModerationFile({ kind: 'message', id: TID, key: '' })).resolves.toEqual({
      ok: false, code: 'not-found', error: 'Fichier introuvable : il a peut-être été supprimé ou déplacé. Rechargez la fiche.',
    });
    invokeEdgeFunction.mockResolvedValue({ ok: false, code: 'permission-denied', error: 'x' });
    await expect(viewModerationFile({ kind: 'message', id: TID, key: '' })).resolves.toMatchObject({
      ok: false, code: 'permission-denied', error: "Accès refusé : session d'administration requise.",
    });
  });

  it('URL autre que https ou erreur interne : message générique, jamais le brut', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    invokeEdgeFunction.mockResolvedValue({ ok: true, data: { url: 'javascript:alert(1)', expiresIn: 60 } });
    await expect(viewModerationFile({ kind: 'dish_photo', id: TID, key: '' })).resolves.toEqual({
      ok: false, code: 'internal', error: "Impossible d'ouvrir ce fichier. Réessayez.",
    });
    invokeEdgeFunction.mockResolvedValue({ ok: false, code: 'internal', error: 'bucket moderation-held denied' });
    const failed = await viewModerationFile({ kind: 'dish_photo', id: TID, key: '' });
    expect(failed).toEqual({ ok: false, code: 'internal', error: "Impossible d'ouvrir ce fichier. Réessayez." });
  });
});

describe('écritures : TOTP de moins de 5 minutes', () => {
  const writes: [string, () => Promise<unknown>][] = [
    ['vu', () => acknowledgeModeratedChange(MC_ID)],
    ['masquage conservatoire', () => provisionalHide({ kind: 'review', id: TID, key: '' })],
    ['décision', () => decideModeration(decision())],
    ['reprise des fichiers', () => retryHeldFiles()],
  ];

  it.each(writes)('%s : code TOTP trop ancien, refus sans appel', async (_name, run) => {
    getSession.mockResolvedValue(staleSession());
    await expect(run()).resolves.toEqual({ ok: false, code: 'mfa-required', error: RECENT_MFA_REQUIRED_MESSAGE });
    expect(rpc).not.toHaveBeenCalled();
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });

  it.each(writes)('%s : sans session, refus sans appel', async (_name, run) => {
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(run()).resolves.toMatchObject({ ok: false, code: 'mfa-required' });
    expect(rpc).not.toHaveBeenCalled();
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });
});

describe('« Vu »', () => {
  it('RPC admin_ack_moderated_change avec l admin de la session', async () => {
    rpc.mockResolvedValue({ data: { moderated_content_id: MC_ID, change_reviewed_at: T0 }, error: null });
    await expect(acknowledgeModeratedChange(MC_ID)).resolves.toEqual({ ok: true, data: { moderatedContentId: MC_ID, changeReviewedAt: T0 } });
    expect(rpc).toHaveBeenCalledWith('admin_ack_moderated_change', { p_moderated_content_id: MC_ID, ...ADMIN });
  });

  it('masquage non levé par une modification (22023) : état, sans message brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '22023', message: "Ce masquage n'a pas été levé par une modification." } });
    await expect(acknowledgeModeratedChange(MC_ID)).resolves.toMatchObject({ ok: false, code: 'invalid-state' });
    rpc.mockResolvedValue({ data: null, error: { code: 'PT404', hint: 'P0Y04', message: 'Masquage introuvable.' } });
    await expect(acknowledgeModeratedChange(MC_ID)).resolves.toMatchObject({ ok: false, code: 'not-found' });
  });
});

describe('masquage conservatoire', () => {
  it('Edge Function content-moderation, corps du contrat', async () => {
    invokeEdgeFunction.mockResolvedValue({
      ok: true, data: { moderatedContentId: MC_ID, hiddenAt: T0, filesHeld: 1, filesFailed: 0, filesDeferred: 1 },
    });
    await expect(provisionalHide({ kind: 'review_photo', id: TID, key: '' })).resolves.toEqual({
      ok: true, data: { moderatedContentId: MC_ID, hiddenAt: T0, filesHeld: 1, filesFailed: 0, filesDeferred: 1 },
    });
    expect(invokeEdgeFunction).toHaveBeenCalledWith('content-moderation', {
      action: 'provisionalHide', targetKind: 'review_photo', targetId: TID, targetKey: '',
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('déjà masqué (P0Y09 → already-exists) traduit', async () => {
    invokeEdgeFunction.mockResolvedValue({ ok: false, code: 'already-exists', error: 'Ce contenu est déjà masqué.' });
    await expect(provisionalHide({ kind: 'review', id: TID, key: '' })).resolves.toEqual({
      ok: false, code: 'already-exists', error: 'Ce contenu est déjà masqué.',
    });
  });
});

describe('décision', () => {
  it('corps du contrat : exposé et précision sans espaces de bord, jeton tel quel', async () => {
    invokeEdgeFunction.mockResolvedValue({
      ok: true,
      data: {
        decisionId: 'd1', outcome: 'hidden', sanction: 'none', targetGone: false, moderatedContentId: MC_ID, filesHeld: 1,
        filesRestored: 0, filesFailed: 0, filesDeferred: 0, authorNotified: true, reportersNotified: 2,
      },
    });
    const result = await decideModeration(decision({ groundDetail: '  Diffamation ou injure ' }));
    expect(invokeEdgeFunction).toHaveBeenCalledWith('content-moderation', {
      action: 'decide', targetKind: 'review', targetId: TID, targetKey: '', outcome: 'hidden', ground: 'illegal',
      groundDetail: 'Diffamation ou injure',
      statement: 'Ce contenu a été masqué car il constitue une diffamation, contraire à la loi.',
      sanction: 'none', expectedToken: TOKEN,
    });
    expect(result).toMatchObject({ ok: true, data: { decisionId: 'd1', outcome: 'hidden', authorNotified: true, reportersNotified: 2 } });
  });

  it('rejet : ni fondement, ni précision, ni sanction transmis', async () => {
    invokeEdgeFunction.mockResolvedValue({ ok: true, data: { decisionId: 'd2', outcome: 'rejected', filesRestored: 1 } });
    await decideModeration(decision({ outcome: 'rejected', ground: null, groundDetail: null, statement: 'Signalement non retenu.' }));
    expect(invokeEdgeFunction).toHaveBeenCalledWith('content-moderation', expect.objectContaining({
      outcome: 'rejected', ground: null, groundDetail: null, sanction: 'none',
    }));
  });

  it.each([
    ['masqué sans fondement', { ground: null }, 'Choisissez le fondement de la décision.'],
    ['masqué sans précision du fondement', { groundDetail: '   ' }, 'Précisez le fondement : catégorie de contenu illicite ou article des conditions.'],
    ['précision trop longue', { groundDetail: 'x'.repeat(201) }, 'Précision du fondement : 200 caractères au plus.'],
    ['exposé trop court', { statement: ' court ' }, 'Exposé des motifs : entre 10 et 4 000 caractères.'],
    ['exposé trop long', { statement: 'x'.repeat(4001) }, 'Exposé des motifs : entre 10 et 4 000 caractères.'],
    ['rejet avec sanction', { outcome: 'rejected', ground: null, groundDetail: null, sanction: 'user_warning' }, "Un rejet n'a ni fondement ni sanction."],
    ['rejet avec fondement', { outcome: 'rejected', groundDetail: null }, "Un rejet n'a ni fondement ni sanction."],
    ['sanction inconnue', { sanction: 'prison' }, 'Sanction inconnue.'],
    ['issue inconnue', { outcome: 'restored' }, 'Décision inconnue : masquer ou rejeter.'],
    ['jeton absent', { expectedToken: '' }, 'Fiche périmée : rouvrez-la avant de décider.'],
    ['jeton trop long', { expectedToken: 'x'.repeat(101) }, 'Fiche périmée : rouvrez-la avant de décider.'],
  ])('%s : refus sans appel', async (_name, over, message) => {
    await expect(decideModeration(decision(over as Partial<DecideModerationInput>))).resolves.toEqual({
      ok: false, code: 'invalid-argument', error: message,
    });
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });

  it.each([
    ['conflict', 'Un nouveau signalement est arrivé : rouvrez la fiche.', 'conflict', 'Un nouveau signalement est arrivé : rouvrez la fiche.'],
    ['not-found', 'Rien à décider pour ce contenu.', 'not-found', 'Contenu introuvable ou déjà traité : rechargez la file.'],
    ['permission-denied', 'A recent two-factor verification is required', 'permission-denied', RECENT_MFA_REQUIRED_MESSAGE],
    ['unauthenticated', 'Invalid token', 'unauthenticated', 'Session expirée. Reconnectez-vous puis réessayez.'],
    ['audit-log-failed', ADMIN_LOG_FAILED_MESSAGE, 'audit-log-failed', ADMIN_LOG_FAILED_MESSAGE],
    // P0Y18 (lot 4) : contenu mis de côté purgé par la conservation, il ne peut plus être remis.
    ['failed-precondition', 'texte brut', 'failed-precondition',
      "Contenu supprimé à l'issue de sa durée de conservation : il ne peut plus être remis."],
    ['internal', 'duplicate key value violates unique constraint "x"', 'internal', "La décision n'a pas pu être enregistrée. Réessayez."],
    [undefined, 'Edge Function returned a non-2xx status code', 'internal', "La décision n'a pas pu être enregistrée. Réessayez."],
  ])('refus %s de la fonction traduit', async (code, raw, expectedCode, expectedMessage) => {
    invokeEdgeFunction.mockResolvedValue({ ok: false, code, error: raw });
    await expect(decideModeration(decision())).resolves.toEqual({ ok: false, code: expectedCode, error: expectedMessage });
  });

  it('invalid-argument : message connu du contrat repris, tout autre remplacé', async () => {
    invokeEdgeFunction.mockResolvedValue({ ok: false, code: 'invalid-argument', error: 'Aucun compte auteur à sanctionner pour ce contenu.' });
    await expect(decideModeration(decision({ sanction: 'user_banned' }))).resolves.toEqual({
      ok: false, code: 'invalid-argument', error: 'Aucun compte auteur à sanctionner pour ce contenu.',
    });
    invokeEdgeFunction.mockResolvedValue({ ok: false, code: 'invalid-argument', error: 'invalid input syntax for type uuid: "x"' });
    const result = await decideModeration(decision());
    expect(result).toEqual({ ok: false, code: 'invalid-argument', error: 'Saisie refusée : vérifiez la décision puis réessayez.' });
  });
});

describe('reprise des fichiers et des e-mails', () => {
  it('Edge Function, action seule ; nombres renvoyés', async () => {
    invokeEdgeFunction.mockResolvedValue({ ok: true, data: { contents: 2, filesDone: 3, filesFailed: 1, filesDeferred: 0, noticesSent: 4, appealNoticesSent: 3 } });
    await expect(retryHeldFiles()).resolves.toEqual({
      ok: true, data: { contents: 2, filesDone: 3, filesFailed: 1, filesDeferred: 0, noticesSent: 4, appealNoticesSent: 3 },
    });
    expect(invokeEdgeFunction).toHaveBeenCalledWith('content-moderation', { action: 'retryHeldFiles' });
  });

  it('journal impossible (503) : refus explicite', async () => {
    invokeEdgeFunction.mockResolvedValue({ ok: false, code: 'audit-log-failed', error: ADMIN_LOG_FAILED_MESSAGE });
    await expect(retryHeldFiles()).resolves.toEqual({ ok: false, code: 'audit-log-failed', error: ADMIN_LOG_FAILED_MESSAGE });
  });
});

describe('garde statique', () => {
  it('toute écriture (Edge Function, RPC hors lectures) exige un code TOTP récent', async () => {
    const { readFileSync } = await import('fs');
    const { join } = await import('path');
    const source = readFileSync(join(process.cwd(), 'lib/actions/contentModeration.ts'), 'utf8');
    const reads = new Set([
      'admin_moderation_queue', 'admin_moderation_target', 'admin_moderation_reporter_identity',
      'admin_moderation_appeals', 'admin_moderation_appeal',
    ]);
    // Lecture par l'Edge Function (session de l'admin seulement, journalisée par la base).
    const edgeReads = new Set(['viewModerationFile']);
    const bodies = source.split('\nexport async function ').slice(1);
    expect(bodies.length).toBe(12);
    const unguarded: string[] = [];
    let writes = 0;
    for (const body of bodies) {
      const name = body.slice(0, body.indexOf('('));
      const rpcs = [...body.matchAll(/rpc\('([a-z_]+)'/g)].map((m) => m[1]);
      const writesData = rpcs.some((r) => !reads.has(r)) || (body.includes('invokeEdgeFunction') && !edgeReads.has(name));
      if (writesData) {
        writes += 1;
        if (!body.includes('await recentTotpRefusal()')) unguarded.push(name);
      }
    }
    expect(unguarded).toEqual([]);
    expect(writes).toBe(5);
  });
});

// ─── Contestations (lot 3) ──────────────────────────────────────────────────

import {
  decideModerationAppeal,
  getModerationAppeal,
  listModerationAppeals,
} from '@/lib/actions/contentModeration';
import type { DecideAppealInput } from '@/lib/types/contentModeration';

describe('contestations', () => {
  const APPEAL_ID = '55555555-2222-4333-8444-555555555555';
  const NOT_FOUND = 'Contestation introuvable : rechargez la liste.';

  it.each([
    ['liste', () => listModerationAppeals({ status: 'open', page: 1 })],
    ['fiche', () => getModerationAppeal(APPEAL_ID)],
  ])('%s : session périmée, refus typé, rien n est appelé', async (_name, run) => {
    (requireAdmin as jest.Mock).mockRejectedValueOnce(new Error('Unauthorized'));
    await expect(run()).resolves.toMatchObject({ ok: false, code: 'unauthenticated' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('liste : RPC clé service, champs du contrat seulement, sans journal', async () => {
    rpc.mockResolvedValueOnce({ data: { total: 1, items: [{ appeal_id: APPEAL_ID, decision_id: TID, target_kind: 'review',
      target_id: TID, target_key: '', restaurant_id: RID, restaurant_name: 'Chez Paul', role: 'author', channel: 'app',
      status: 'open', created_at: T0, decided_at: null, decision_outcome: 'hidden', decision_sanction: 'user_suspended',
      final_outcome: null, explanation: 'ne doit pas passer', email: 'x@y.fr' }] }, error: null });
    const r = await listModerationAppeals({ status: 'open', page: 2 });
    expect(rpc).toHaveBeenCalledWith('admin_moderation_appeals', { p_status: 'open', p_limit: 25, p_offset: 25, ...ADMIN });
    expect(r).toEqual({ ok: true, data: { total: 1, items: [{
      appealId: APPEAL_ID, decisionId: TID, target: { kind: 'review', id: TID, key: '' }, restaurantId: RID,
      restaurantName: 'Chez Paul', role: 'author', channel: 'app', status: 'open', createdAt: T0, decidedAt: null,
      decisionOutcome: 'hidden', decisionSanction: 'user_suspended', finalOutcome: null,
    }] } });
    expect(JSON.stringify(r)).not.toContain('ne doit pas passer');
    expect(JSON.stringify(r)).not.toContain('x@y.fr');
  });

  it('liste : contestations traitées, issue « rétabli »', async () => {
    rpc.mockResolvedValueOnce({ data: { total: 1, items: [{ appeal_id: APPEAL_ID, decision_id: TID, target_kind: 'review',
      target_id: TID, target_key: null, restaurant_id: null, restaurant_name: null, role: 'reporter', channel: 'email',
      status: 'decided', created_at: T0, decided_at: T0, decision_outcome: 'rejected', decision_sanction: 'none',
      final_outcome: 'restored' }] }, error: null });
    const r = await listModerationAppeals({ status: 'decided', page: 1 });
    expect(rpc).toHaveBeenCalledWith('admin_moderation_appeals', { p_status: 'decided', p_limit: 25, p_offset: 0, ...ADMIN });
    expect(r.ok && r.data.items[0]).toEqual(expect.objectContaining({
      role: 'reporter', channel: 'email', status: 'decided', finalOutcome: 'restored', target: { kind: 'review', id: TID, key: '' },
    }));
  });

  it('liste : statut inconnu refusé sans appel', async () => {
    const r = await listModerationAppeals({ status: 'all' as never, page: 1 });
    expect(r).toEqual({ ok: false, code: 'invalid-argument', error: 'Onglet inconnu.' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('fiche : journalisée par la RPC, jamais logAdminAction ; champs du contrat', async () => {
    rpc.mockResolvedValueOnce({ data: {
      appeal: { id: APPEAL_ID, role: 'author', channel: 'email', status: 'open', explanation: 'Mon avis est exact.',
        created_at: T0, decided_at: null, final_decision_id: null, final_outcome: null, final_statement: null,
        final_reporter_statement: 'Votre signalement est retenu.', final_sanction_lifted: false, email: 'x@y.fr', user_id: RID },
      decision: { id: TID, outcome: 'hidden', ground: 'terms', ground_detail: 'CGU 10.3', statement: 'Propos injurieux.',
        sanction: 'user_suspended', sanction_active: true, target_gone: false, report_count: 2, appeal_of: null,
        provisional_hidden_at: null, decided_by_email: 'admin@theresto.fr', created_at: T0 },
      target: { kind: 'review', id: TID, key: '' }, restaurant: { id: RID, name: 'Chez Paul' },
      masking: { moderated_content_id: MC_ID, active: true, lifted_reason: null, hidden_at: T0, held_value: 'secret' },
      other_open_appeals: 1, same_admin: true,
    }, error: null });
    const r = await getModerationAppeal(APPEAL_ID);
    expect(rpc).toHaveBeenCalledWith('admin_moderation_appeal', { p_appeal_id: APPEAL_ID, ...ADMIN });
    expect(r).toEqual({ ok: true, data: {
      appeal: { id: APPEAL_ID, role: 'author', channel: 'email', status: 'open', explanation: 'Mon avis est exact.',
        createdAt: T0, decidedAt: null, finalDecisionId: null, finalOutcome: null, finalStatement: null,
        finalReporterStatement: 'Votre signalement est retenu.', finalSanctionLifted: false },
      decision: { id: TID, outcome: 'hidden', ground: 'terms', groundDetail: 'CGU 10.3', statement: 'Propos injurieux.',
        sanction: 'user_suspended', sanctionActive: true, targetGone: false, reportCount: 2, appealOf: null,
        provisionalHiddenAt: null, decidedByEmail: 'admin@theresto.fr', createdAt: T0 },
      target: { kind: 'review', id: TID, key: '' },
      restaurant: { id: RID, name: 'Chez Paul' },
      masking: { moderatedContentId: MC_ID, active: true, liftedReason: null, hiddenAt: T0 },
      otherOpenAppeals: 1,
      sameAdmin: true,
    } });
    expect(JSON.stringify(r)).not.toContain('x@y.fr');
    expect(JSON.stringify(r)).not.toContain('secret');
  });

  it('fiche anonymisée (lot 4) : explication et exposé à null, pas de chaîne vide ni "null"', async () => {
    rpc.mockResolvedValueOnce({ data: {
      appeal: { id: APPEAL_ID, role: 'reporter', channel: 'app', status: 'decided', explanation: null,
        created_at: T0, decided_at: T0, final_decision_id: null, final_outcome: 'confirmed', final_statement: null,
        final_reporter_statement: null, final_sanction_lifted: false },
      decision: { id: TID, outcome: 'rejected', ground: null, ground_detail: null, statement: null,
        sanction: 'none', sanction_active: false, target_gone: false, report_count: 1, appeal_of: null,
        provisional_hidden_at: null, decided_by_email: null, created_at: T0 },
      target: { kind: 'review', id: TID, key: '' }, restaurant: null, masking: null,
      other_open_appeals: 0, same_admin: false,
    }, error: null });
    const r = await getModerationAppeal(APPEAL_ID);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.appeal.explanation).toBeNull();
    expect(r.data.decision.statement).toBeNull();
  });

  it('fiche : identifiant invalide → introuvable sans appel ; P0Y04 → introuvable', async () => {
    await expect(getModerationAppeal('x')).resolves.toEqual({ ok: false, code: 'not-found', error: NOT_FOUND });
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PT404', hint: 'P0Y04', message: 'Contestation introuvable.' } });
    await expect(getModerationAppeal(APPEAL_ID)).resolves.toEqual({ ok: false, code: 'not-found', error: NOT_FOUND });
  });

  const appealDecision = (over: Partial<DecideAppealInput> = {}): DecideAppealInput => ({
    appealId: APPEAL_ID, role: 'author', outcome: 'overturned', ground: null, groundDetail: '',
    statement: '  Avis conforme après réexamen.  ', liftSanction: false, sameAdminConfirmed: false, ...over,
  });

  it('décision : Edge Function, motivation nettoyée, résultat lu', async () => {
    invokeEdgeFunction.mockResolvedValueOnce({ ok: true, data: { decisionId: 'n1', appealOf: APPEAL_ID, appealIds: [APPEAL_ID],
      role: 'author', outcome: 'overturned', decisionOutcome: 'restored', sanctionLifted: true, sameAdmin: false,
      targetGone: false, moderatedContentId: MC_ID, filesHeld: 0, filesRestored: 1, filesFailed: 0, filesDeferred: 0,
      appellantsNotified: 1, authorNotified: false, reportersNotified: 2 } });
    const r = await decideModerationAppeal(appealDecision());
    expect(invokeEdgeFunction).toHaveBeenCalledWith('content-moderation', { action: 'decideAppeal', appealId: APPEAL_ID,
      outcome: 'overturned', ground: null, groundDetail: null, statement: 'Avis conforme après réexamen.',
      liftSanction: false, sameAdminConfirmed: false });
    expect(r).toEqual({ ok: true, data: { decisionId: 'n1', decisionOutcome: 'restored', role: 'author', sanctionLifted: true,
      sameAdmin: false, targetGone: false, moderatedContentId: MC_ID, filesHeld: 0, filesRestored: 1, filesFailed: 0,
      filesDeferred: 0, appellantsNotified: 1, authorNotified: false, reportersNotified: 2 } });
  });

  it('décision : signaleur masqué avec fondement ; levée de sanction réservée à « auteur + maintenue »', async () => {
    invokeEdgeFunction.mockResolvedValue({ ok: true, data: { decisionId: 'n2', decisionOutcome: 'hidden' } });
    await decideModerationAppeal(appealDecision({ role: 'reporter', outcome: 'overturned', ground: 'terms',
      groundDetail: ' CGU 10.3 ', liftSanction: true, sameAdminConfirmed: true,
      reporterStatement: '  Votre signalement est retenu après réexamen.  ' }));
    expect(invokeEdgeFunction).toHaveBeenLastCalledWith('content-moderation', expect.objectContaining({
      outcome: 'overturned', ground: 'terms', groundDetail: 'CGU 10.3', liftSanction: false, sameAdminConfirmed: true,
      reporterStatement: 'Votre signalement est retenu après réexamen.' }));
    await decideModerationAppeal(appealDecision({ outcome: 'upheld', liftSanction: true,
      reporterStatement: 'Jamais envoyée pour une contestation de l’auteur.' }));
    expect(invokeEdgeFunction).toHaveBeenLastCalledWith('content-moderation', expect.objectContaining({
      outcome: 'upheld', ground: null, groundDetail: null, liftSanction: true }));
    // Contestation de l'auteur : pas de motivation pour le signaleur (refusée par la base).
    expect(invokeEdgeFunction.mock.calls.at(-1)?.[1]).not.toHaveProperty('reporterStatement');
  });

  it('décision : saisie invalide refusée sans appel', async () => {
    await expect(decideModerationAppeal(appealDecision({ role: 'reporter', outcome: 'overturned' })))
      .resolves.toEqual({ ok: false, code: 'invalid-argument', error: 'Choisissez le fondement de la décision.' });
    await expect(decideModerationAppeal(appealDecision({ role: 'reporter', outcome: 'upheld' })))
      .resolves.toEqual({ ok: false, code: 'invalid-argument', error: 'Motivation pour le signaleur : entre 10 et 2 000 caractères.' });
    await expect(decideModerationAppeal(appealDecision({ outcome: 'autre' as never })))
      .resolves.toEqual({ ok: false, code: 'invalid-argument', error: 'Issue inconnue : maintenue ou annulée.' });
    await expect(decideModerationAppeal(appealDecision({ appealId: 'x' })))
      .resolves.toEqual({ ok: false, code: 'not-found', error: NOT_FOUND });
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });

  it('décision : TOTP de plus de 5 minutes refusé', async () => {
    getSession.mockResolvedValue(staleSession());
    const r = await decideModerationAppeal(appealDecision());
    expect(r).toEqual(expect.objectContaining({ ok: false, error: RECENT_MFA_REQUIRED_MESSAGE }));
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });

  it.each([
    ['conflict', 'Cette contestation a déjà été traitée : rechargez la liste.'],
    ['failed-precondition', 'Vous avez pris la décision contestée : cochez la confirmation pour la réexaminer vous-même.'],
    ['not-found', NOT_FOUND],
    ['content-purged', "Contenu supprimé à l'issue de sa durée de conservation : il ne peut plus être remis."],
    ['permission-denied', RECENT_MFA_REQUIRED_MESSAGE],
    ['audit-log-failed', ADMIN_LOG_FAILED_MESSAGE],
  ])('décision : refus %s traduit', async (code, message) => {
    invokeEdgeFunction.mockResolvedValueOnce({ ok: false, code, error: 'message brut' });
    const r = await decideModerationAppeal(appealDecision());
    expect(r).toEqual({ ok: false, code, error: message });
  });

  it('décision : message de saisie connu repris, autre texte remplacé, panne générique', async () => {
    invokeEdgeFunction.mockResolvedValueOnce({ ok: false, code: 'invalid-argument',
      error: "Aucune sanction à lever sur la contestation d'un signaleur." });
    await expect(decideModerationAppeal(appealDecision())).resolves.toEqual({ ok: false, code: 'invalid-argument',
      error: "Aucune sanction à lever sur la contestation d'un signaleur." });
    invokeEdgeFunction.mockResolvedValueOnce({ ok: false, code: 'invalid-argument', error: 'violates check constraint' });
    await expect(decideModerationAppeal(appealDecision())).resolves.toEqual({ ok: false, code: 'invalid-argument',
      error: 'Saisie refusée : vérifiez la décision puis réessayez.' });
    invokeEdgeFunction.mockResolvedValueOnce({ ok: false, code: 'internal', error: 'boom' });
    await expect(decideModerationAppeal(appealDecision())).resolves.toEqual({ ok: false, code: 'internal',
      error: "La décision n'a pas pu être enregistrée. Réessayez." });
  });

  it('historique : résultat « rétabli » accepté', async () => {
    rpc.mockResolvedValueOnce({ data: { total: 1, items: [{ decision_id: TID, target_kind: 'review', target_id: TID,
      target_key: '', outcome: 'restored', sanction: 'none', created_at: T0 }] }, error: null });
    const r = await listModerationQueue({ tab: 'history', page: 1, outcome: 'restored' });
    expect(rpc).toHaveBeenCalledWith('admin_moderation_queue', expect.objectContaining({ p_outcome: 'restored' }));
    expect(r.ok && r.data.tab === 'history' && r.data.items[0].outcome).toBe('restored');
  });
});
