'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createAudienceLinkAction,
  decideListingRemovalAction,
  deleteListingMenuAction,
  delistListingAction,
  getListingAction,
  listingAudienceAction,
  listingAudienceRankingAction,
  listListingRemovalsAction,
  listListingsAction,
  listStaleListingRatingsAction,
  mergeListingAction,
  releaseClaimedListingAction,
  saveListingAction,
  saveListingMenuAction,
  searchPartnerRestaurantsAction,
} from '@/lib/actions/listings';
import { ActionError, shouldRetryQuery, unwrapAction, type ActionOutcome } from '@/lib/api/actionResult';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { MFA_REQUIRED_CODE } from '@/lib/utils/recentMfa';
import type { AudienceDays, ListingInput, ListingRemovalStatus } from '@/lib/types/listings';

// Fiches de restaurants non partenaires (actions de lib/actions/listings.ts). La liste, la fiche
// et l'audience sont journalisées à chaque lecture (platform_logs) : pas de relecture au retour
// sur l'onglet, seulement à l'ouverture, au changement de filtre et après une écriture de l'admin.
// Les messages des actions sont déjà en français ; une exception de l'action elle-même (masquée
// par Next.js en production) devient un message de repli.

export type ListingsFilter = 'listed' | 'delisted' | 'pending' | 'all';

export const listingKeys = {
  all: ['listings'] as const,
  list: (status: ListingsFilter, search: string) => ['listings', 'list', status, search] as const,
  one: (id: string) => ['listings', 'one', id] as const,
  audience: (id: string, days: AudienceDays) => ['listings', 'audience', id, days] as const,
  ranking: (days: AudienceDays) => ['listings', 'ranking', days] as const,
  removals: (status: ListingRemovalStatus | 'all') => ['listings', 'removals', status] as const,
  staleRatings: ['listings', 'staleRatings'] as const,
  partners: (query: string) => ['listings', 'partners', query] as const,
};

const READ_FALLBACK = 'Impossible de charger les fiches. Rechargez la page.';
const WRITE_FALLBACK = 'L’opération a échoué. Rechargez la page puis réessayez.';

async function settle<T>(promise: Promise<ActionOutcome<T>>, fallback: string, code?: string): Promise<T> {
  try {
    return await unwrapAction(promise);
  } catch (e) {
    if (e instanceof ActionError) throw e;
    console.error('[fiches] action impossible', e);
    throw new ActionError(fallback, code);
  }
}

// Exception de l'action elle-même : le plus souvent une session expirée, d'où le code
// `unauthenticated` (aucune relance automatique, comme la modération).
const read = <T,>(promise: Promise<ActionOutcome<T>>) => settle(promise, READ_FALLBACK, 'unauthenticated');

/** Code TOTP saisi (TotpCodeField) vérifié d'abord : actions qui exigent un second facteur de moins de 5 min. */
async function withTotp<T>(totpCode: string, run: () => Promise<ActionOutcome<T>>): Promise<T> {
  try {
    await verifyTotpCode(totpCode);
  } catch (e) {
    throw new ActionError(e instanceof Error ? e.message : 'Code de vérification invalide', 'totp-invalid');
  }
  return settle(run(), WRITE_FALLBACK);
}

/** Refus faute de second facteur récent : la page rouvre la saisie du code (TotpCodeField). */
export function isMfaRequiredError(error: unknown): boolean {
  return error instanceof ActionError && (error.code === MFA_REQUIRED_CODE || error.code === 'totp-invalid');
}

const readOptions = {
  retry: (count: number, e: Error) => shouldRetryQuery(count, e),
  refetchOnWindowFocus: false,
  // Chaque lecture écrit une ligne de journal : pas de relecture au retour du réseau non plus.
  refetchOnReconnect: false,
  staleTime: 30 * 1000,
} as const;

export function useListings(status: ListingsFilter, search: string) {
  return useQuery({
    queryKey: listingKeys.list(status, search),
    queryFn: () => read(listListingsAction({ status, search })),
    ...readOptions,
  });
}

/** Fiche et demandes d'espace rattachées (`{ listing, claims }`). */
export function useListing(id: string) {
  return useQuery({
    queryKey: listingKeys.one(id),
    queryFn: () => read(getListingAction(id)),
    enabled: !!id,
    ...readOptions,
  });
}

/** Audience d'un restaurant ; la période précédente reste affichée pendant le changement de période. */
export function useListingAudience(id: string, days: AudienceDays) {
  return useQuery({
    queryKey: listingKeys.audience(id, days),
    queryFn: () => read(listingAudienceAction(id, days)),
    enabled: !!id,
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === id ? previous : undefined),
    ...readOptions,
    staleTime: 60 * 1000,
  });
}

export function useAudienceRanking(days: AudienceDays) {
  return useQuery({
    queryKey: listingKeys.ranking(days),
    queryFn: () => read(listingAudienceRankingAction(days)),
    ...readOptions,
    staleTime: 60 * 1000,
  });
}

export function useListingRemovals(status: ListingRemovalStatus | 'all') {
  return useQuery({
    queryKey: listingKeys.removals(status),
    queryFn: () => read(listListingRemovalsAction(status)),
    ...readOptions,
  });
}

/** Fiches dont une note a plus de 6 mois (filtre « notes » de la liste). */
export function useStaleListingRatings() {
  return useQuery({
    queryKey: listingKeys.staleRatings,
    queryFn: () => read(listStaleListingRatingsAction()),
    ...readOptions,
  });
}

/** Restaurants partenaires cibles d'une fusion (2 caractères au moins ; une ligne de journal par recherche). */
export function usePartnerRestaurantSearch(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: listingKeys.partners(q),
    queryFn: () => read(searchPartnerRestaurantsAction(q)),
    enabled: q.length >= 2,
    ...readOptions,
    staleTime: 60 * 1000,
  });
}

/** Fiche relue (demandes rattachées comprises), ex. après une invitation liée. */
export function useRefreshListing() {
  const queryClient = useQueryClient();
  return (id: string) => queryClient.invalidateQueries({ queryKey: listingKeys.one(id) });
}

/** Lectures relues après une écriture : jamais l'audience ni le classement (une ligne de journal par lecture). */
const REFRESHED_AFTER_WRITE = new Set(['list', 'one', 'removals', 'staleRatings']);

export function isRefreshedAfterWrite(queryKey: readonly unknown[]): boolean {
  return queryKey[0] === listingKeys.all[0] && REFRESHED_AFTER_WRITE.has(queryKey[1] as string);
}

/** Mutation qui relit la liste, les fiches, les retraits et les notes anciennes après une écriture réussie. */
function useListingsMutation<V, T>(run: (vars: V) => Promise<T>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => queryClient.invalidateQueries({ predicate: (q) => isRefreshedAfterWrite(q.queryKey) }),
  });
}

/** Création (sans id) ou modification ; rend `{ id }`. */
export const useSaveListing = () =>
  useListingsMutation((input: ListingInput) => settle(saveListingAction(input), WRITE_FALLBACK));

/** Retrait de la fiche (second facteur de moins de 5 min). */
export const useDelistListing = () =>
  useListingsMutation(({ id, totpCode }: { id: string; totpCode: string }) =>
    withTotp(totpCode, () => delistListingAction(id)));

/** Fusion dans un restaurant partenaire approuvé (second facteur de moins de 5 min). */
export const useMergeListing = () =>
  useListingsMutation(({ listingId, targetId, totpCode }: { listingId: string; targetId: string; totpCode: string }) =>
    withTotp(totpCode, () => mergeListingAction(listingId, targetId)));

/** Fiche réclamée jamais approuvée rendue à la liste (second facteur de moins de 5 min). */
export const useReleaseClaimedListing = () =>
  useListingsMutation(({ id, totpCode }: { id: string; totpCode: string }) =>
    withTotp(totpCode, () => releaseClaimedListingAction(id)));

/** Carte relue enregistrée ; rend `{ menuId }`. */
export const useSaveListingMenu = () =>
  useListingsMutation(({ id, menu }: { id: string; menu: unknown }) => settle(saveListingMenuAction(id, menu), WRITE_FALLBACK));

export const useDeleteListingMenu = () =>
  useListingsMutation((id: string) => settle(deleteListingMenuAction(id), WRITE_FALLBACK));

/**
 * Décision sur une demande de retrait (second facteur de moins de 5 min). `reason` : motif d'un
 * refus seulement, envoyé au demandeur par e-mail.
 */
export const useDecideRemoval = () =>
  useListingsMutation((
    { requestId, decision, reason, totpCode }:
    { requestId: string; decision: 'removed' | 'declined'; reason?: string; totpCode: string },
  ) => withTotp(totpCode, () => decideListingRemovalAction(requestId, decision, reason)));

/** Lien signé de 30 jours vers la page d'audience du Hub (second facteur de moins de 5 min) ; rien à relire. */
export function useCreateAudienceLink() {
  return useMutation({
    mutationFn: ({ id, totpCode }: { id: string; totpCode: string }) => withTotp(totpCode, () => createAudienceLinkAction(id)),
  });
}
