/**
 * @jest-environment node
 *
 * Fiches non partenaires : les RPC admin_* reçoivent l'admin de la session et écrivent
 * elles-mêmes leur journal ; les actions destructrices exigent un TOTP de moins de 5 min ;
 * les refus de la base (HINT P0L0x) sont traduits sans le message brut.
 */
const rpc = jest.fn();
const insert = jest.fn();
const getSession = jest.fn();
const createSignedUploadUrl = jest.fn();
const download = jest.fn();
const remove = jest.fn();
const invokeEdgeFunction = jest.fn();
const tables: Record<string, unknown> = {};
const queries: unknown[][] = [];

type Calls = unknown[][];
function chain(table: string, calls: Calls = []): unknown {
  return new Proxy({}, {
    get: (_t, prop) => (prop === 'then'
      ? (resolve: (v: unknown) => unknown) => {
        queries.push([table, ...calls]);
        const result = tables[table];
        return Promise.resolve(typeof result === 'function' ? result(calls) : result).then(resolve);
      }
      : (...args: unknown[]) => chain(table, [...calls, [prop, ...args]])),
  });
}

jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn() }));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@/lib/supabase/invokeFunction', () => ({
  invokeEdgeFunction: (...args: unknown[]) => invokeEdgeFunction(...args),
}));
jest.mock('@/lib/supabase/server', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@theresto.fr' }),
  createClient: jest.fn(async () => ({ auth: { getSession } })),
  getAdminClient: jest.fn(async () => ({
    rpc: (...args: unknown[]) => rpc(...args),
    from: (table: string) => (table === 'platform_logs' ? { insert } : chain(table)),
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: (...args: unknown[]) => createSignedUploadUrl(bucket, ...args),
        download: (...args: unknown[]) => download(bucket, ...args),
        remove: (...args: unknown[]) => remove(bucket, ...args),
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://abc.supabase.co/storage/v1/object/public/${bucket}/${path}` } }),
      }),
    },
  })),
}));

import {
  createAudienceLinkAction, decideListingRemovalAction, deleteListingMenuAction, delistListingAction, getListingAction,
  listingAudienceAction, listingAudienceRankingAction, listListingRemovalsAction, listListingsAction,
  listStaleListingRatingsAction, mergeListingAction, releaseClaimedListingAction, saveListingAction,
  saveListingMenuAction, createListingUploadAction, confirmListingUploadAction, searchPartnerRestaurantsAction,
  replaceListingPhotoAction,
} from '@/lib/actions/listings';

const RID = '11111111-2222-4333-8444-555555555555';
const PID = '99999999-2222-4333-8444-555555555555';
const ADMIN = { p_admin_id: 'admin-1', p_admin_email: 'admin@theresto.fr' };
const input = {
  name: 'Le Petit Bouchon', address: '12 rue du Gros-Horloge, Rouen', latitude: 49.44, longitude: 1.09,
  phone: '02 35 00 00 01',
};

function jwt(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256' })}.${b64(claims)}.sig`;
}
const now = () => Math.floor(Date.now() / 1000);
const recentTotp = () => getSession.mockResolvedValue({
  data: { session: { access_token: jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: now() }] }) } },
});
const oldTotp = () => getSession.mockResolvedValue({
  data: { session: { access_token: jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: now() - 301 }] }) } },
});
const logged = () => insert.mock.calls.map(([row]) => row);

beforeEach(() => {
  jest.clearAllMocks();
  queries.length = 0;
  for (const k of Object.keys(tables)) delete tables[k];
  jest.spyOn(console, 'error').mockImplementation(() => {});
  insert.mockResolvedValue({ error: null });
  rpc.mockResolvedValue({ data: null, error: null });
  createSignedUploadUrl.mockImplementation(async (_b: string, path: string) => ({ data: { path, token: 'tok', signedUrl: 'https://signed' }, error: null }));
  remove.mockResolvedValue({ error: null });
  recentTotp();
});

describe('saveListingAction', () => {
  it('appelle admin_upsert_listing avec l admin de la session et l objet validé', async () => {
    rpc.mockResolvedValue({ data: RID, error: null });
    expect(await saveListingAction(input)).toEqual({ ok: true, data: { id: RID } });
    expect(rpc).toHaveBeenCalledWith('admin_upsert_listing', {
      p_listing: expect.objectContaining({ name: 'Le Petit Bouchon', phone_number: '+33235000001' }),
      ...ADMIN,
    });
    expect(insert).not.toHaveBeenCalled();
  });

  it('saisie invalide : aucune RPC', async () => {
    expect(await saveListingAction({ ...input, phone: '12' })).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'PT409', hint: 'P0L03' }, 'not-listed'],
    [{ code: 'PT409', hint: 'P0L05' }, 'ref-taken'],
    [{ code: 'PT400', hint: 'P0L04' }, 'invalid-argument'],
    [{ code: 'PT400' }, 'invalid-argument'],
    [{ code: 'PT404' }, 'not-found'],
    [{ code: '42501' }, 'permission-denied'],
  ])('refus %p de la base → %s, sans le message brut', async (error, code) => {
    rpc.mockResolvedValue({ data: null, error: { ...error, message: 'brut 123' } });
    const result = await saveListingAction(input);
    expect(result).toMatchObject({ ok: false, code });
    expect(JSON.stringify(result)).not.toContain('brut');
  });
});

describe('actions sous TOTP récent', () => {
  it.each([
    ['delistListingAction', () => delistListingAction(RID)],
    ['mergeListingAction', () => mergeListingAction(RID, PID)],
    ['releaseClaimedListingAction', () => releaseClaimedListingAction(RID)],
    ['decideListingRemovalAction', () => decideListingRemovalAction(RID, 'removed')],
    ['createAudienceLinkAction', () => createAudienceLinkAction(RID)],
  ])('%s sans TOTP récent : mfa-required, aucun appel', async (_name, run) => {
    oldTotp();
    expect(await run()).toMatchObject({ ok: false, code: 'mfa-required' });
    expect(rpc).not.toHaveBeenCalled();
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });

  it('delistListingAction appelle admin_delist_listing', async () => {
    expect(await delistListingAction(RID)).toEqual({ ok: true, data: null });
    expect(rpc).toHaveBeenCalledWith('admin_delist_listing', { p_restaurant: RID, ...ADMIN });
  });

  it('delistListingAction : P0L03 → not-listed', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PT409', hint: 'P0L03', message: 'x' } });
    expect(await delistListingAction(RID)).toMatchObject({ ok: false, code: 'not-listed' });
  });

  it('mergeListingAction : arguments, partenaire introuvable', async () => {
    await mergeListingAction(RID, PID);
    expect(rpc).toHaveBeenCalledWith('admin_merge_listing', { p_listing: RID, p_target: PID, ...ADMIN });
    rpc.mockResolvedValue({ data: null, error: { code: 'PT404', message: 'x' } });
    expect(await mergeListingAction(RID, PID)).toEqual({
      ok: false, code: 'not-found', error: 'Fiche ou restaurant partenaire introuvable.',
    });
    expect(await mergeListingAction(RID, RID)).toMatchObject({ ok: false, code: 'invalid-argument' });
  });

  it('releaseClaimedListingAction appelle admin_release_claimed_listing', async () => {
    await releaseClaimedListingAction(RID);
    expect(rpc).toHaveBeenCalledWith('admin_release_claimed_listing', { p_restaurant: RID, ...ADMIN });
  });

  it('decideListingRemovalAction : arguments et décision inconnue', async () => {
    await decideListingRemovalAction(RID, 'declined');
    expect(rpc).toHaveBeenCalledWith('admin_decide_listing_removal', {
      p_request: RID, p_decision: 'declined', ...ADMIN, p_reason: null,
    });
    await decideListingRemovalAction(RID, 'removed');
    expect(rpc).toHaveBeenLastCalledWith('admin_decide_listing_removal', { p_request: RID, p_decision: 'removed', ...ADMIN });
    rpc.mockClear();
    expect(await decideListingRemovalAction(RID, 'oui' as 'removed')).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('decideListingRemovalAction : motif rogné pour un refus, refusé ailleurs ou trop long', async () => {
    await decideListingRemovalAction(RID, 'declined', '  Informations exactes et publiques.  ');
    expect(rpc).toHaveBeenCalledWith('admin_decide_listing_removal', expect.objectContaining({
      p_decision: 'declined', p_reason: 'Informations exactes et publiques.',
    }));
    await decideListingRemovalAction(RID, 'declined', '   ');
    expect(rpc).toHaveBeenLastCalledWith('admin_decide_listing_removal', expect.objectContaining({ p_reason: null }));
    rpc.mockClear();
    expect(await decideListingRemovalAction(RID, 'removed', 'motif')).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(await decideListingRemovalAction(RID, 'declined', 'x'.repeat(2001))).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(rpc).not.toHaveBeenCalled();
    expect(await decideListingRemovalAction(RID, 'removed', '  ')).toEqual({ ok: true, data: null });
  });

  it('decideListingRemovalAction : PT400 de la base traduit sans le message brut', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PT400', message: 'Motif trop long brut' } });
    const result = await decideListingRemovalAction(RID, 'declined', 'motif');
    expect(result).toMatchObject({ ok: false, code: 'invalid-argument', error: expect.stringMatching(/motif/) });
    expect(JSON.stringify(result)).not.toContain('brut');
  });

  it('createAudienceLinkAction appelle l Edge Function listing-audience', async () => {
    invokeEdgeFunction.mockResolvedValue({ ok: true, data: { url: 'https://hub/audience/t', expiresAt: '2027-01-17' } });
    expect(await createAudienceLinkAction(RID)).toEqual({ ok: true, data: { url: 'https://hub/audience/t', expiresAt: '2027-01-17' } });
    expect(invokeEdgeFunction).toHaveBeenCalledWith('listing-audience', { action: 'createLink', restaurantId: RID });
  });
});

describe('carte, audience, retraits', () => {
  it('saveListingMenuAction et deleteListingMenuAction', async () => {
    rpc.mockResolvedValue({ data: PID, error: null });
    const menu = { name: 'Carte', categories: [] };
    expect(await saveListingMenuAction(RID, menu)).toEqual({ ok: true, data: { menuId: PID } });
    expect(rpc).toHaveBeenCalledWith('admin_import_listing_menu', { p_restaurant: RID, p_menu: menu, ...ADMIN });
    await deleteListingMenuAction(RID);
    expect(rpc).toHaveBeenCalledWith('admin_delete_listing_menu', { p_restaurant: RID, ...ADMIN });
    rpc.mockClear();
    expect(await saveListingMenuAction(RID, null)).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('listingAudienceAction : période contrôlée avant la RPC', async () => {
    rpc.mockResolvedValue({ data: { bucket: 'day' }, error: null });
    expect(await listingAudienceAction(RID, 90)).toEqual({ ok: true, data: { bucket: 'day' } });
    expect(rpc).toHaveBeenCalledWith('admin_listing_audience', { p_restaurant: RID, p_days: 90, ...ADMIN });
    rpc.mockClear();
    expect(await listingAudienceAction(RID, 7 as 30)).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(await listingAudienceRankingAction(7 as 30)).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('listingAudienceRankingAction et listListingRemovalsAction', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await listingAudienceRankingAction(365);
    expect(rpc).toHaveBeenCalledWith('admin_listing_audience_ranking', { p_days: 365, p_limit: 500, ...ADMIN });
    await listListingRemovalsAction('pending');
    expect(rpc).toHaveBeenCalledWith('admin_listing_removal_requests', { p_status: 'pending', ...ADMIN });
  });

  it('listStaleListingRatingsAction lit listing_ratings_stale', async () => {
    rpc.mockResolvedValue({ data: [{ restaurant_id: RID }], error: null });
    expect(await listStaleListingRatingsAction()).toEqual({ ok: true, data: [{ restaurant_id: RID }] });
    expect(rpc).toHaveBeenCalledWith('listing_ratings_stale', {});
  });
});

describe('lectures journalisées par theresto-admin', () => {
  it('listListingsAction : journal puis lecture', async () => {
    tables.restaurants = { data: [{ id: RID, menus: [{ is_active: false }, { is_active: true }] }, { id: PID, menus: [] }], error: null };
    expect(await listListingsAction({ status: 'pending', search: '50%_off' })).toEqual({
      ok: true, data: [{ id: RID, has_theresto_menu: true }, { id: PID, has_theresto_menu: false }],
    });
    expect(logged()).toEqual([expect.objectContaining({ action: 'list_listings', target_type: 'restaurant', details: { status: 'pending' } })]);
    const calls = queries[0].slice(1) as unknown[][];
    expect(String((calls[0] as unknown[])[1])).toContain('menus(is_active)');
    expect(calls).toContainEqual(['in', 'approval_status', ['pending', 'pending_admin_review', 'rejected']]);
    expect(calls).toContainEqual(['ilike', 'name', '%50\\%\\_off%']);
  });

  it('listListingsAction : journal en échec, rien n est lu', async () => {
    insert.mockResolvedValue({ error: { code: '42501' } });
    expect(await listListingsAction({ status: 'all' })).toMatchObject({ ok: false, code: 'audit-log-failed' });
    expect(queries).toEqual([]);
  });

  it('getListingAction : journal, fiche et demandes rattachées', async () => {
    tables.restaurants = { data: { id: RID, name: 'Le Petit Bouchon' }, error: null };
    rpc.mockResolvedValue({ data: [{ id: 'q1' }], error: null });
    expect(await getListingAction(RID)).toEqual({
      ok: true, data: { listing: { id: RID, name: 'Le Petit Bouchon', has_theresto_menu: false }, claims: [{ id: 'q1' }] },
    });
    expect(rpc).toHaveBeenCalledWith('admin_listing_claims', { p_restaurant: RID });
    expect(logged()).toEqual([expect.objectContaining({ action: 'view_listing', target_id: RID })]);
  });

  it('getListingAction : fiche absente → not-found', async () => {
    tables.restaurants = { data: null, error: null };
    expect(await getListingAction(RID)).toMatchObject({ ok: false, code: 'not-found' });
  });
});

describe('searchPartnerRestaurantsAction (fusion)', () => {
  it('partenaires approuvés, hors clôture et démo, par nom échappé ; journal sans le texte cherché', async () => {
    tables.restaurants = { data: [{ id: PID, name: 'Le Bouchon', address: '1 rue X', slug: 'le-bouchon' }], error: null };
    expect(await searchPartnerRestaurantsAction(' 50%_Bou ')).toEqual({
      ok: true, data: [{ id: PID, name: 'Le Bouchon', address: '1 rue X', slug: 'le-bouchon' }],
    });
    const calls = queries[0].slice(1) as unknown[][];
    expect(calls).toContainEqual(['eq', 'approval_status', 'approved']);
    expect(calls).toContainEqual(['is', 'closure_requested_at', null]);
    expect(calls).toContainEqual(['eq', 'is_demo', false]);
    expect(calls).toContainEqual(['ilike', 'name', '%50\\%\\_Bou%']);
    expect(calls).toContainEqual(['limit', 20]);
    expect(logged()).toEqual([expect.objectContaining({ action: 'search_restaurants', details: { purpose: 'merge_listing' } })]);
    expect(JSON.stringify(logged())).not.toContain('Bou');
  });

  it('moins de 2 caractères : refus sans journal ni lecture', async () => {
    expect(await searchPartnerRestaurantsAction(' a ')).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(queries).toEqual([]);
    expect(insert).not.toHaveBeenCalled();
  });

  it('journal en échec : rien n est lu', async () => {
    insert.mockResolvedValue({ error: { code: '42501' } });
    expect(await searchPartnerRestaurantsAction('Bouchon')).toMatchObject({ ok: false, code: 'audit-log-failed' });
    expect(queries).toEqual([]);
  });
});

describe('dépôt des fichiers par URL signée', () => {
  const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const NAME = '0a1b2c3d-1111-4222-8333-444455556666';
  const MENU_PATH = `${RID}/${NAME}.pdf`;
  const PHOTO_PATH = `restaurants/${RID}/listing/${NAME}.png`;
  const stored = (bytes: Uint8Array) => download.mockResolvedValue({ data: new Blob([bytes as BlobPart]), error: null });

  beforeEach(() => {
    tables.restaurants = { data: { id: RID, approval_status: 'listed' }, error: null };
  });

  it('carte PDF : chemin <id>/<uuid>.pdf tiré ici, sans remplacement, journal avant de signer', async () => {
    const result = await createListingUploadAction(RID, 'menu', 'application/pdf', 2_000_000);
    expect(result).toMatchObject({ ok: true, data: { token: 'tok', signedUrl: 'https://signed' } });
    const [bucket, path, options] = createSignedUploadUrl.mock.calls[0];
    expect(bucket).toBe('listing-menus');
    expect(path).toMatch(new RegExp(`^${RID}/[0-9a-f-]{36}\\.pdf$`));
    expect(options).toEqual({ upsert: false });
    expect(result.ok && result.data.path).toBe(path);
    expect(logged()).toEqual([expect.objectContaining({
      action: 'upload_listing_file', target_type: 'restaurant', target_id: RID,
      details: expect.objectContaining({ kind: 'menu', format: 'pdf', path }),
    })]);
  });

  it('photo PNG : restaurant-images sous restaurants/<id>/listing/', async () => {
    await createListingUploadAction(RID, 'photo', 'image/png', 1000);
    const [bucket, path] = createSignedUploadUrl.mock.calls[0];
    expect(bucket).toBe('restaurant-images');
    expect(path).toMatch(new RegExp(`^restaurants/${RID}/listing/[0-9a-f-]{36}\\.png$`));
  });

  it.each([
    ['photo', 'application/pdf', 1000],
    ['photo', 'image/png', 5 * 1024 * 1024 + 1],
    ['menu', 'image/png', 10 * 1024 * 1024 + 1],
    ['menu', 'text/html', 10],
    ['menu', 'application/pdf', 0],
    ['logo', 'image/png', 10],
  ])('%s %s de %i octets : refus sans URL ni journal', async (kind, type, size) => {
    expect(await createListingUploadAction(RID, kind as 'menu', type, size)).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(createSignedUploadUrl).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('fiche qui n’est plus listed : refus sans URL', async () => {
    tables.restaurants = { data: { id: RID, approval_status: 'approved' }, error: null };
    expect(await createListingUploadAction(RID, 'menu', 'application/pdf', 10)).toMatchObject({ ok: false, code: 'not-listed' });
    expect(createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it('journal en échec : aucune URL signée', async () => {
    insert.mockResolvedValue({ error: { code: '42501' } });
    expect(await createListingUploadAction(RID, 'menu', 'application/pdf', 10)).toMatchObject({ ok: false, code: 'audit-log-failed' });
    expect(createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it('confirmation d’une carte : chemin rendu, pas d’URL publique', async () => {
    stored(PDF);
    expect(await confirmListingUploadAction(RID, MENU_PATH)).toEqual({ ok: true, data: { kind: 'menu', path: MENU_PATH, publicUrl: null } });
    expect(download).toHaveBeenCalledWith('listing-menus', MENU_PATH);
    expect(remove).not.toHaveBeenCalled();
  });

  it('confirmation d’une photo : URL publique', async () => {
    stored(PNG);
    expect(await confirmListingUploadAction(RID, PHOTO_PATH)).toEqual({ ok: true, data: {
      kind: 'photo', path: PHOTO_PATH, publicUrl: `https://abc.supabase.co/storage/v1/object/public/restaurant-images/${PHOTO_PATH}`,
    } });
  });

  it('contenu différent du format du chemin : fichier supprimé, refus journalisé', async () => {
    stored(new TextEncoder().encode('<html>'));
    expect(await confirmListingUploadAction(RID, MENU_PATH)).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(remove).toHaveBeenCalledWith('listing-menus', [MENU_PATH]);
    expect(logged()).toEqual([expect.objectContaining({ action: 'reject_listing_file', details: expect.objectContaining({ removed: true }) })]);
    remove.mockClear();
    stored(PDF);
    expect(await confirmListingUploadAction(RID, PHOTO_PATH)).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(remove).toHaveBeenCalledWith('restaurant-images', [PHOTO_PATH]);
  });

  it('chemin d’un autre restaurant ou hors des préfixes : refus sans lecture', async () => {
    for (const p of [`${PID}/${NAME}.pdf`, `${RID}/../${NAME}.pdf`, `restaurants/${RID}/carte.pdf`, `${RID}/${NAME}.gif`]) {
      expect(await confirmListingUploadAction(RID, p)).toMatchObject({ ok: false, code: 'invalid-argument' });
    }
    expect(download).not.toHaveBeenCalled();
  });

  it('fichier absent du bucket : not-found', async () => {
    download.mockResolvedValue({ data: null, error: { message: 'Object not found' } });
    expect(await confirmListingUploadAction(RID, MENU_PATH)).toMatchObject({ ok: false, code: 'not-found' });
  });
});

describe('replaceListingPhotoAction', () => {
  const PUB = 'https://abc.supabase.co/storage/v1/object/public/restaurant-images/';
  const oldPath = `restaurants/${RID}/listing/aaaaaaaa-1111-4111-8111-111111111111.jpg`;
  const newPath = `restaurants/${RID}/listing/bbbbbbbb-2222-4222-8222-222222222222.webp`;
  const other = `${PUB}restaurants/${RID}/listing/cccccccc-3333-4333-8333-333333333333.png`;
  const row = (patch: Record<string, unknown> = {}) => {
    tables.restaurants = { data: { id: RID, approval_status: 'listed', main_photo_url: other, photo_urls: [other, PUB + oldPath], ...patch }, error: null };
  };
  const call = (patch: Record<string, unknown> = {}) => replaceListingPhotoAction({
    restaurantId: RID, slot: 'extra', index: 1, oldUrl: PUB + oldPath, newPath, ...patch,
  } as Parameters<typeof replaceListingPhotoAction>[0]);

  it('remplace l’URL au même rang par la seule clé photo_urls, journal avant l’écriture', async () => {
    row();
    expect(await call()).toEqual({ ok: true, data: { publicUrl: PUB + newPath } });
    expect(rpc).toHaveBeenCalledWith('admin_upsert_listing', {
      p_listing: { id: RID, photo_urls: [other, PUB + newPath] }, ...ADMIN,
    });
    expect(logged()).toEqual([expect.objectContaining({
      action: 'optimize_listing_photo', target_type: 'restaurant', target_id: RID,
      details: { slot: 'extra', index: 1, path: newPath, previousPath: oldPath },
    })]);
    expect(remove).not.toHaveBeenCalled();
  });

  it('photo principale : seule la clé main_photo_url', async () => {
    row({ main_photo_url: PUB + oldPath });
    await call({ slot: 'main', index: 0 });
    expect(rpc).toHaveBeenCalledWith('admin_upsert_listing', { p_listing: { id: RID, main_photo_url: PUB + newPath }, ...ADMIN });
  });

  it('fiche modifiée entre-temps : conflict, rien d’écrit', async () => {
    row({ photo_urls: [PUB + oldPath, other] });
    expect(await call()).toMatchObject({ ok: false, code: 'conflict' });
    expect(rpc).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('fiche partenaire ou retirée : not-listed, rien d’écrit', async () => {
    row({ approval_status: 'approved' });
    expect(await call()).toMatchObject({ ok: false, code: 'not-listed' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sans TOTP récent : mfa-required, ni lecture ni écriture', async () => {
    oldTotp();
    row();
    expect(await call()).toMatchObject({ ok: false, code: 'mfa-required' });
    expect(rpc).not.toHaveBeenCalled();
    expect(queries).toHaveLength(0);
  });

  it.each([
    ['chemin d’une autre fiche', { newPath: `restaurants/${PID}/listing/bbbbbbbb-2222-4222-8222-222222222222.webp` }],
    ['chemin d’une carte', { newPath: `${RID}/bbbbbbbb-2222-4222-8222-222222222222.webp` }],
    ['rang invalide', { index: -1 }],
    ['photo principale à un rang', { slot: 'main', index: 2 }],
  ])('%s : refusé', async (_label, patch) => {
    row();
    expect(await call(patch)).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('journal impossible : refusé, rien d’écrit', async () => {
    row();
    insert.mockResolvedValue({ error: { message: 'x' } });
    expect(await call()).toMatchObject({ ok: false });
    expect(rpc).not.toHaveBeenCalled();
  });
});
