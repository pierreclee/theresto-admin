'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  acknowledgeModeratedChange,
  decideModeration,
  decideModerationAppeal,
  getModerationAppeal,
  getModerationTarget,
  listModeratedChanges,
  listModerationAppeals,
  listModerationQueue,
  provisionalHide,
  retryHeldFiles,
  revealReporterIdentity,
  viewModerationFile,
} from '@/lib/actions/contentModeration';
import { ActionError, unwrapAction, type ActionOutcome } from '@/lib/api/actionResult';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { useToast } from '@/components/shared/Toaster';
import {
  appealDecisionToast,
  decisionToast,
  provisionalHideToast,
  retryHeldFilesToast,
} from '@/lib/utils/contentModeration';
import type {
  AppealStatus,
  DecideAppealInput,
  DecideAppealResult,
  ModerationOutcome,
  ModerationQueueTab,
  ModerationTargetRef,
  RetryHeldFilesResult,
  TargetKind,
  ViewModerationFileInput,
} from '@/lib/types/contentModeration';

// Modération des contenus (DSA), lot 2b. Lectures par les actions de lib/actions/contentModeration.ts ;
// la fiche et l'identité d'un signaleur sont journalisées par leur RPC à chaque appel : jamais de
// relecture automatique (focus, intervalle, invalidation après une écriture) qui écrirait des lignes
// de journal sans clic de l'admin.

export const CONTENT_MODERATION_QUERY_KEY = ['contentModeration'] as const;

/** Exception de l'action serveur elle-même (session expirée…) : message lisible, jamais le brut. */
function readFailure(error: unknown): never {
  if (error instanceof ActionError) throw error;
  console.error('[moderation] lecture impossible', error);
  throw new ActionError('Session expirée. Reconnectez-vous puis rechargez la page.', 'unauthenticated');
}

const queueKey = (
  tab: ModerationQueueTab,
  kind: TargetKind | null,
  restaurantId: string | null,
  page: number,
  outcome: ModerationOutcome | null = null,
) => [...CONTENT_MODERATION_QUERY_KEY, 'queue', tab, kind, restaurantId, page, outcome] as const;

/**
 * Onglets « À traiter » (`open`) et « Historique » (`history`), pages à partir de 1 ; `outcome` :
 * résultat des décisions de l'historique (ignoré pour `open`).
 */
export function useModerationQueue(
  tab: ModerationQueueTab,
  page: number,
  kind: TargetKind | null = null,
  restaurantId: string | null = null,
  outcome: ModerationOutcome | null = null,
) {
  const result = tab === 'history' ? outcome : null;
  return useQuery({
    queryKey: queueKey(tab, kind, restaurantId, page, result),
    queryFn: () => unwrapAction(listModerationQueue({ tab, page, kind, restaurantId, outcome: result })).catch(readFailure),
    staleTime: 30 * 1000,
    // Page précédente gardée seulement pendant un changement de page du même onglet et des mêmes filtres.
    placeholderData: (previous, previousQuery) => {
      const k = previousQuery?.queryKey;
      return k && k[2] === tab && k[3] === kind && k[4] === restaurantId && k[6] === result
        ? keepPreviousData(previous)
        : undefined;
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

/** Onglet « À revoir » : masquages levés par une modification du restaurant, pas encore vus (30 jours). */
export function useModeratedChanges(page: number, restaurantId: string | null = null) {
  return useQuery({
    queryKey: [...CONTENT_MODERATION_QUERY_KEY, 'changes', restaurantId, page],
    queryFn: () => unwrapAction(listModeratedChanges({ page, restaurantId })).catch(readFailure),
    staleTime: 30 * 1000,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === restaurantId ? keepPreviousData(previous) : undefined,
  });
}

const targetKey = (target: ModerationTargetRef | null) =>
  [...CONTENT_MODERATION_QUERY_KEY, 'target', target?.kind ?? null, target?.id ?? null, target?.key ?? null] as const;

/**
 * Fiche d'une cible (journalisée par la RPC) : lue à l'ouverture, jamais gardée après la
 * fermeture (gcTime 0), jamais relue d'elle-même (focus, reconnexion, invalidation : voir
 * useModerationMutation).
 */
export function useModerationTarget(target: ModerationTargetRef | null) {
  return useQuery({
    queryKey: targetKey(target),
    queryFn: () => unwrapAction(getModerationTarget(target!)).catch(readFailure),
    enabled: !!target,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}

/** « Voir l'identité » d'un signaleur : un appel par clic (journalisé), jamais mis en cache. */
export function useRevealReporterIdentity() {
  return useMutation({
    // Identité retirée du cache des mutations dès que le composant ne l'observe plus.
    gcTime: 0,
    mutationFn: (reportId: string) =>
      unwrapAction(revealReporterIdentity(reportId)).catch(readFailure),
  });
}

/**
 * « Voir le fichier » : URL signée de 60 s, un appel par clic (journalisé par la base), jamais
 * gardée en cache (gcTime 0) ni relue d'elle-même.
 */
export function useViewModerationFile() {
  return useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: (input: ViewModerationFileInput) => unwrapAction(viewModerationFile(input)).catch(readFailure),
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
 * serveur, qui revérifie le facteur de moins de 5 minutes. Ensuite, même en cas d'erreur : file,
 * « À revoir », contestations et cloche rechargées ; fiches (d'une cible, d'une contestation)
 * seulement marquées périmées (`refetchType: 'none'` : leur lecture est journalisée), puis la fiche
 * d'une cible relue une fois, si [refetchTarget] la désigne (masquage conservatoire, reprise des
 * fichiers depuis la fiche, conflit).
 */
function useModerationMutation<I, R>(
  run: (input: I) => Promise<ActionOutcome<R>>,
  success: (data: R, input: I) => string,
  refetchTarget?: (input: I, error: unknown) => ModerationTargetRef | null | undefined,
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
    onSettled: async (_data, error, input) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [...CONTENT_MODERATION_QUERY_KEY, 'queue'] }),
        queryClient.invalidateQueries({ queryKey: [...CONTENT_MODERATION_QUERY_KEY, 'changes'] }),
        queryClient.invalidateQueries({ queryKey: [...CONTENT_MODERATION_QUERY_KEY, 'target'], refetchType: 'none' }),
        queryClient.invalidateQueries({ queryKey: [...CONTENT_MODERATION_QUERY_KEY, 'appeals'] }),
        queryClient.invalidateQueries({ queryKey: [...CONTENT_MODERATION_QUERY_KEY, 'appeal'], refetchType: 'none' }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      ]);
      const target = refetchTarget?.(input as unknown as I, error);
      if (target) await queryClient.refetchQueries({ queryKey: targetKey(target), type: 'active' });
    },
  });
}

const isWriteError = (error: unknown, ...codes: string[]) =>
  error instanceof ContentModerationWriteError && codes.includes(error.code ?? '');

const pickTarget = (input: ModerationTargetRef): ModerationTargetRef => ({ kind: input.kind, id: input.id, key: input.key });

/** Fiche relue après le masquage, ou s'il existait déjà (fiche périmée). */
export function useProvisionalHide() {
  return useModerationMutation(
    provisionalHide,
    (data) => provisionalHideToast(data),
    (input, error) => (!error || isWriteError(error, 'already-exists') ? pickTarget(input) : null),
  );
}

/** Fiche relue seulement après un conflit (un signalement est arrivé) ; sinon elle se ferme. */
export function useDecideModeration() {
  return useModerationMutation(
    decideModeration,
    (data) => decisionToast(data),
    (input, error) => (isWriteError(error, 'conflict') ? pickTarget(input) : null),
  );
}

export function useAcknowledgeModeratedChange() {
  return useModerationMutation(
    ({ moderatedContentId }: { moderatedContentId: string }) => acknowledgeModeratedChange(moderatedContentId),
    () => 'Modification marquée comme vue.',
  );
}

/** Reprise de tous les fichiers et e-mails en attente ; `target` : fiche ouverte, relue ensuite. */
export function useRetryHeldFiles() {
  return useModerationMutation<{ target?: ModerationTargetRef | null }, RetryHeldFilesResult>(
    () => retryHeldFiles(),
    (data) => retryHeldFilesToast(data),
    (input) => (input.target ? pickTarget(input.target) : null),
  );
}

// ─── Contestations (lot 3, art. 20 DSA) ──────────────────────────────────────

const appealKey = (appealId: string | null) => [...CONTENT_MODERATION_QUERY_KEY, 'appeal', appealId] as const;

/** Onglet « Contestations » : ouvertes ou traitées, pages à partir de 1 (sans journal). */
export function useModerationAppeals(status: AppealStatus, page: number, enabled = true) {
  return useQuery({
    queryKey: [...CONTENT_MODERATION_QUERY_KEY, 'appeals', status, page],
    enabled,
    queryFn: () => unwrapAction(listModerationAppeals({ status, page })).catch(readFailure),
    staleTime: 30 * 1000,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[3] === status ? keepPreviousData(previous) : undefined,
  });
}

/**
 * Fiche d'une contestation (journalisée par sa RPC, view_moderation_appeal) : lue à l'ouverture,
 * jamais gardée après la fermeture (gcTime 0), jamais relue d'elle-même.
 */
export function useModerationAppeal(appealId: string | null) {
  return useQuery({
    queryKey: appealKey(appealId),
    queryFn: () => unwrapAction(getModerationAppeal(appealId!)).catch(readFailure),
    enabled: !!appealId,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}

/** Décision sur contestation ; ensuite contestations, file, historique et cloche rechargés. */
export function useDecideModerationAppeal() {
  return useModerationMutation<DecideAppealInput, DecideAppealResult>(
    decideModerationAppeal,
    (data) => appealDecisionToast(data),
  );
}
