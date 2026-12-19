import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createAudienceLinkAction,
  decideListingRemovalAction,
  delistListingAction,
  listingAudienceAction,
  listListingsAction,
  saveListingAction,
} from '@/lib/actions/listings';
import {
  isMfaRequiredError,
  listingKeys,
  useCreateAudienceLink,
  useDecideRemoval,
  useDelistListing,
  useListingAudience,
  useListings,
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

it('enregistrement : relit les fiches', async () => {
  const client = newClient();
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  (saveListingAction as jest.Mock).mockResolvedValue({ ok: true, data: { id: ID } });
  const { result } = renderHook(() => useSaveListing(), { wrapper: wrapperWith(client) });
  const input = { name: 'Chez Paul' } as ListingInput;
  await act(async () => {
    await expect(result.current.mutateAsync(input)).resolves.toEqual({ id: ID });
  });
  expect(saveListingAction).toHaveBeenCalledWith(input);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: listingKeys.all });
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
  (decideListingRemovalAction as jest.Mock).mockResolvedValue({ ok: false, code: 'mfa-required', error: 'Vérification expirée.' });
  const { result } = renderHook(() => useDecideRemoval(), { wrapper: wrapperWith(newClient()) });
  let error: unknown;
  await act(async () => {
    error = await result.current.mutateAsync({ requestId: ID, decision: 'declined', reason: 'Fiche exacte.' }).catch((e) => e);
  });
  expect(decideListingRemovalAction).toHaveBeenCalledWith(ID, 'declined', 'Fiche exacte.');
  expect(verifyTotpCode).not.toHaveBeenCalled();
  expect(isMfaRequiredError(error)).toBe(true);
  expect(isMfaRequiredError(new ActionError('Autre', 'invalid'))).toBe(false);
});

it('lien d’audience : rendu sans relecture', async () => {
  const client = newClient();
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  (createAudienceLinkAction as jest.Mock).mockResolvedValue({ ok: true, data: { url: 'https://hub/audience/x', expiresAt: '2027-01-18' } });
  const { result } = renderHook(() => useCreateAudienceLink(), { wrapper: wrapperWith(client) });
  await act(async () => {
    await expect(result.current.mutateAsync({ id: ID })).resolves.toEqual({ url: 'https://hub/audience/x', expiresAt: '2027-01-18' });
  });
  expect(invalidate).not.toHaveBeenCalled();
});
