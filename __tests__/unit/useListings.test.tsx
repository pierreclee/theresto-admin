import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createAudienceLinkAction,
  decideListingRemovalAction,
  delistListingAction,
  getListingAction,
  listingAudienceAction,
  listingAudienceRankingAction,
  listListingRemovalsAction,
  listListingsAction,
  mergeListingAction,
  saveListingAction,
} from '@/lib/actions/listings';
import {
  isMfaRequiredError,
  isRefreshedAfterWrite,
  listingKeys,
  useCreateAudienceLink,
  useDecideRemoval,
  useAudienceRanking,
  useDelistListing,
  useListing,
  useListingAudience,
  useListingRemovals,
  useListings,
  useMergeListing,
  useSaveListing,
} from '@/lib/hooks/useListings';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { ActionError } from '@/lib/api/actionResult';
import type { ListingInput } from '@/lib/types/listings';

jest.mock('@/lib/actions/listings', () => ({
  createAudienceLinkAction: jest.fn(),
  decideListingRemovalAction: jest.fn(),
  deleteListingMenuAction: jest.fn(),
  delistListingAction: jest.fn(),
  getListingAction: jest.fn(),
  listingAudienceAction: jest.fn(),
  listingAudienceRankingAction: jest.fn(),
  listListingRemovalsAction: jest.fn(),
  listListingsAction: jest.fn(),
  listStaleListingRatingsAction: jest.fn(),
  mergeListingAction: jest.fn(),
  releaseClaimedListingAction: jest.fn(),
  saveListingAction: jest.fn(),
  saveListingMenuAction: jest.fn(),
}));
jest.mock('@/lib/auth/verifyTotp', () => ({ verifyTotpCode: jest.fn() }));

const ID = 'aaaaaaaa-2222-4333-8444-555555555555';

function wrapperWith(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

it('liste : filtre transmis, refus rendu avec son message', async () => {
  (listListingsAction as jest.Mock).mockResolvedValue({ ok: false, code: 'audit-log-failed', error: 'Journal indisponible.' });
  // Refus de journal : jamais relancé (shouldRetryQuery), une seule lecture.
  const { result } = renderHook(() => useListings('listed', 'pizz'), { wrapper: wrapperWith(newClient()) });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(listListingsAction).toHaveBeenCalledWith({ status: 'listed', search: 'pizz' });
  expect(result.current.error?.message).toBe('Journal indisponible.');
  expect(listListingsAction).toHaveBeenCalledTimes(1);
});

it('exception de l’action : message de repli', async () => {
  (listingAudienceAction as jest.Mock).mockRejectedValue(new Error('An error occurred in the Server Components render'));
  const { result } = renderHook(() => useListingAudience(ID, 365), { wrapper: wrapperWith(newClient()) });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(listingAudienceAction).toHaveBeenCalledWith(ID, 365);
  expect(result.current.error?.message).toBe('Impossible de charger les fiches. Rechargez la page.');
  expect(listingAudienceAction).toHaveBeenCalledTimes(1);
});

it('enregistrement : rend l’id', async () => {
  (saveListingAction as jest.Mock).mockResolvedValue({ ok: true, data: { id: ID } });
  const { result } = renderHook(() => useSaveListing(), { wrapper: wrapperWith(newClient()) });
  const input = { name: 'Chez Paul' } as ListingInput;
  await act(async () => {
    await expect(result.current.mutateAsync(input)).resolves.toEqual({ id: ID });
  });
  expect(saveListingAction).toHaveBeenCalledWith(input);
});

it.each([
  ['fusion', () => useMergeListing(), { listingId: ID, targetId: 'bbbbbbbb-2222-4333-8444-555555555555', totpCode: '123456' }],
  ['retrait', () => useDelistListing(), { id: ID, totpCode: '123456' }],
] as const)('%s : liste, fiche et retraits relus, jamais l’audience ni le classement', async (_label, useWrite, vars) => {
  (listListingsAction as jest.Mock).mockResolvedValue({ ok: true, data: [] });
  (getListingAction as jest.Mock).mockResolvedValue({ ok: true, data: { listing: {}, claims: [] } });
  (listListingRemovalsAction as jest.Mock).mockResolvedValue({ ok: true, data: [] });
  (listingAudienceAction as jest.Mock).mockResolvedValue({ ok: true, data: {} });
  (listingAudienceRankingAction as jest.Mock).mockResolvedValue({ ok: true, data: [] });
  (mergeListingAction as jest.Mock).mockResolvedValue({ ok: true, data: null });
  (delistListingAction as jest.Mock).mockResolvedValue({ ok: true, data: null });
  const { result } = renderHook(() => ({
    list: useListings('all', ''),
    one: useListing(ID),
    removals: useListingRemovals('pending'),
    audience: useListingAudience(ID, 30),
    ranking: useAudienceRanking(30),
    write: useWrite(),
  }), { wrapper: wrapperWith(newClient()) });
  await waitFor(() => {
    expect(result.current.list.isSuccess && result.current.one.isSuccess && result.current.removals.isSuccess).toBe(true);
    expect(result.current.audience.isSuccess && result.current.ranking.isSuccess).toBe(true);
  });
  await act(async () => {
    await (result.current.write.mutateAsync as (v: unknown) => Promise<unknown>)(vars);
  });
  await waitFor(() => {
    expect(listListingsAction).toHaveBeenCalledTimes(2);
    expect(getListingAction).toHaveBeenCalledTimes(2);
    expect(listListingRemovalsAction).toHaveBeenCalledTimes(2);
  });
  expect(listingAudienceAction).toHaveBeenCalledTimes(1);
  expect(listingAudienceRankingAction).toHaveBeenCalledTimes(1);
});

it('retrait : code TOTP vérifié avant l’action', async () => {
  const order: string[] = [];
  (verifyTotpCode as jest.Mock).mockImplementation(async () => { order.push('totp'); });
  (delistListingAction as jest.Mock).mockImplementation(async () => { order.push('action'); return { ok: true, data: null }; });
  const { result } = renderHook(() => useDelistListing(), { wrapper: wrapperWith(newClient()) });
  await act(async () => { await result.current.mutateAsync({ id: ID, totpCode: '123456' }); });
  expect(verifyTotpCode).toHaveBeenCalledWith('123456');
  expect(order).toEqual(['totp', 'action']);
});

it('code TOTP refusé : action jamais appelée, saisie à rouvrir', async () => {
  (verifyTotpCode as jest.Mock).mockRejectedValue(new Error('Code de vérification invalide'));
  const { result } = renderHook(() => useDecideRemoval(), { wrapper: wrapperWith(newClient()) });
  let error: unknown;
  await act(async () => {
    error = await result.current.mutateAsync({ requestId: ID, decision: 'declined', totpCode: '000000' }).catch((e) => e);
  });
  expect(decideListingRemovalAction).not.toHaveBeenCalled();
  expect((error as Error).message).toBe('Code de vérification invalide');
  expect(isMfaRequiredError(error)).toBe(true);
});

it('second facteur expiré côté serveur : reconnu', async () => {
  (verifyTotpCode as jest.Mock).mockResolvedValue(undefined);
  (decideListingRemovalAction as jest.Mock).mockResolvedValue({ ok: false, code: 'mfa-required', error: 'Vérification expirée.' });
  const { result } = renderHook(() => useDecideRemoval(), { wrapper: wrapperWith(newClient()) });
  let error: unknown;
  await act(async () => {
    error = await result.current.mutateAsync({ requestId: ID, decision: 'declined', reason: 'Fiche exacte.', totpCode: '123456' }).catch((e) => e);
  });
  expect(decideListingRemovalAction).toHaveBeenCalledWith(ID, 'declined', 'Fiche exacte.');
  expect(verifyTotpCode).toHaveBeenCalledWith('123456');
  expect(isMfaRequiredError(error)).toBe(true);
  expect(isMfaRequiredError(new ActionError('Autre', 'invalid'))).toBe(false);
});

it('lien d’audience : rendu sans relecture', async () => {
  const client = newClient();
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  (verifyTotpCode as jest.Mock).mockResolvedValue(undefined);
  (createAudienceLinkAction as jest.Mock).mockResolvedValue({ ok: true, data: { url: 'https://hub/audience/x', expiresAt: '2027-01-18' } });
  const { result } = renderHook(() => useCreateAudienceLink(), { wrapper: wrapperWith(client) });
  await act(async () => {
    await expect(result.current.mutateAsync({ id: ID, totpCode: '123456' })).resolves.toEqual({ url: 'https://hub/audience/x', expiresAt: '2027-01-18' });
  });
  expect(invalidate).not.toHaveBeenCalled();
});

it('relu après une écriture : par préfixe de clé', () => {
  expect(isRefreshedAfterWrite(listingKeys.list('all', ''))).toBe(true);
  expect(isRefreshedAfterWrite(listingKeys.one(ID))).toBe(true);
  expect(isRefreshedAfterWrite(listingKeys.removals('all'))).toBe(true);
  expect(isRefreshedAfterWrite(listingKeys.staleRatings)).toBe(true);
  expect(isRefreshedAfterWrite(listingKeys.audience(ID, 30))).toBe(false);
  expect(isRefreshedAfterWrite(listingKeys.ranking(90))).toBe(false);
  expect(isRefreshedAfterWrite(['shortLinks', 'list'])).toBe(false);
});
