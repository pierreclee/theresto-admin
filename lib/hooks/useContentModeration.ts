'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  acknowledgeModeratedChange,
  decideModeration,
  getModerationTarget,
  listModeratedChanges,
  listModerationQueue,
  provisionalHide,
  retryHeldFiles,
  revealReporterIdentity,
} from '@/lib/actions/contentModeration';
import { ActionError, unwrapAction, type ActionOutcome } from '@/lib/api/actionResult';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { useToast } from '@/components/shared/Toaster';
import {
  decisionToast,
  provisionalHideToast,
  retryHeldFilesToast,
} from '@/lib/utils/contentModeration';
import type { ModerationQueueTab, RetryHeldFilesResult, ModerationTargetRef, TargetKind } from '@/lib/types/contentModeration';

// Modération des contenus (DSA), lot 2b. Lectures par les actions de lib/actions/contentModeration.ts ;
// la fiche et l'identité d'un signaleur sont journalisées par leur RPC à chaque appel : jamais de
// relecture automatique (focus, intervalle) qui écrirait des lignes de journal sans clic de l'admin.

export const CONTENT_MODERATION_QUERY_KEY = ['contentModeration'] as const;

/** Exception de l'action serveur elle-même (session expirée…) : message lisible, jamais le brut. */
function readFailure(error: unknown): never {
  if (error instanceof ActionError) throw error;
  console.error('[moderation] lecture impossible', error);
  throw new ActionError('Session expirée. Reconnectez-vous puis rechargez la page.', 'unauthenticated');
}

const queueKey = (tab: ModerationQueueTab, kind: TargetKind | null, restaurantId: string | null, page: number) =>
  [...CONTENT_MODERATION_QUERY_KEY, 'queue', tab, kind, restaurantId, page] as const;

/** Onglets « À traiter » (`open`) et « Historique » (`history`), pages à partir de 1. */
export function useModerationQueue(
  tab: ModerationQueueTab,
  page: number,
  kind: TargetKind | null = null,
  restaurantId: string | null = null,
) {
  return useQuery({
    queryKey: queueKey(tab, kind, restaurantId, page),
    queryFn: () => unwrapAction(listModerationQueue({ tab, page, kind, restaurantId })).catch(readFailure),
    staleTime: 30 * 1000,
    // Page précédente gardée seulement pendant un changement de page du même onglet et des mêmes filtres.
    placeholderData: (previous, previousQuery) => {
      const k = previousQuery?.queryKey;
      return k && k[2] === tab && k[3] === kind && k[4] === restaurantId ? keepPreviousData(previous) : undefined;
    },
  });
}

/**
 * Cibles à traiter (urgentes et normales) et présence d'un urgent (les urgents sont en tête de la
 * première page) ; aucune requête hors session admin. Même requête que la première page de la file.
 */
export function useModerationOpenSummary(enabled: boolean): { total: number; hasUrgent: boolean } {
  const { data } = useQuery({
    queryKey: queueKey('open', null, null, 1),
    enabled,
    queryFn: () => unwrapAction(listModerationQueue({ tab: 'open', page: 1 })).catch(readFailure),
    staleTime: 60 * 1000,
  });
  const first = data?.tab === 'open' ? data.items[0] : undefined;
  return { total: data?.total ?? 0, hasUrgent: first?.urgent === true };
}

/** Compteur de la barre latérale (« Modération »). */
export function useModerationOpenCount(enabled: boolean): number {
  return useModerationOpenSummary(enabled).total;
}

/** Onglet « À revoir » : masquages levés par une modification du restaurant, pas encore vus. */
export function useModeratedChanges(page: number) {
  return useQuery({
    queryKey: [...CONTENT_MODERATION_QUERY_KEY, 'changes', page],
    queryFn: () => unwrapAction(listModeratedChanges({ page })).catch(readFailure),
    staleTime: 30 * 1000,
    placeholderData: keepPreviousData,
  });
}

/** Fiche d'une cible (journalisée par la RPC) : relue seulement à l'ouverture et après une écriture. */
export function useModerationTarget(target: ModerationTargetRef | null) {
  return useQuery({
    queryKey: [...CONTENT_MODERATION_QUERY_KEY, 'target', target?.kind ?? null, target?.id ?? null, target?.key ?? null],
    queryFn: () => unwrapAction(getModerationTarget(target!)).catch(readFailure),
    enabled: !!target,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}

/** « Voir l'identité » d'un signaleur : un appel par clic (journalisé), jamais mis en cache. */
export function useRevealReporterIdentity() {
  return useMutation({
    mutationFn: (reportId: string) =>
      unwrapAction(revealReporterIdentity(reportId)).catch(readFailure),
  });
}

/** Refus d'une écriture de modération (`code` : conflict, already-exists, mfa-required…). */
export class ContentModerationWriteError extends ActionError {
  constructor(message: string, code?: string) {
    super(message, code);
    this.name = 'ContentModerationWriteError';
  }
}

/**
 * Écriture : code TOTP vérifié dans le navigateur (session AAL2, facteur récent), puis action
 * serveur, qui revérifie le facteur de moins de 5 minutes. File, fiche et cloche rechargées
 * ensuite, même en cas d'erreur (un conflit = fiche périmée).
 */
function useModerationMutation<I, R>(
  run: (input: I) => Promise<ActionOutcome<R>>,
  success: (data: R, input: I) => string,
) {
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ totpCode, ...input }: I & { totpCode: string }) => {
      await verifyTotpCode(totpCode);
      const result: ActionOutcome<R> = await run(input as unknown as I).catch((error: unknown) => {
        console.error('[moderation] écriture impossible', error);
        return { ok: false as const, code: 'internal', error: "L'action a échoué. Rechargez la page puis réessayez." };
      });
      if (!result.ok) throw new ContentModerationWriteError(result.error, result.code);
      return result.data;
    },
    onSuccess: (data, input) => toast(success(data, input as unknown as I)),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: CONTENT_MODERATION_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      ]),
  });
}

export function useProvisionalHide() {
  return useModerationMutation(provisionalHide, (data) => provisionalHideToast(data));
}

export function useDecideModeration() {
  return useModerationMutation(decideModeration, (data) => decisionToast(data));
}

export function useAcknowledgeModeratedChange() {
  return useModerationMutation(
    ({ moderatedContentId }: { moderatedContentId: string }) => acknowledgeModeratedChange(moderatedContentId),
    () => 'Modification marquée comme vue.',
  );
}

export function useRetryHeldFiles() {
  return useModerationMutation<object, RetryHeldFilesResult>(() => retryHeldFiles(), (data) => retryHeldFilesToast(data));
}
