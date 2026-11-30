'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addPrelaunchTesterAction,
  listPrelaunchTestersAction,
  removePrelaunchTesterAction,
  updatePlatformLaunchAction,
} from '@/lib/actions/platformStatusSettings';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { useToast } from '@/components/shared/Toaster';
import { ActionError } from '@/lib/api/actionResult';
import { isNetworkFailure, PLATFORM_STATUS_NETWORK_MESSAGE } from '@/lib/utils/platformStatus';
import {
  isUnknownAction,
  OUTDATED_FUNCTION_MESSAGE,
  platformLaunchErrorMessage,
  prelaunchTesterErrorMessage,
} from '@/lib/utils/prelaunch';
import type { PlatformLaunchInput, PrelaunchTester, PrelaunchTesterInput } from '@/lib/types/platformStatus';

// Même clé que usePlatformStatus : la réponse de updateLaunch remplace l'état affiché.
const STATUS_KEY = ['platformStatus'];
const TESTERS_KEY = ['prelaunchTesters'];

/** Coupure réseau → message en français ; toute autre erreur telle quelle. */
function rethrow(e: unknown): never {
  if (!(e instanceof ActionError) && isNetworkFailure(e)) {
    throw new ActionError(PLATFORM_STATUS_NETWORK_MESSAGE, 'network');
  }
  throw e;
}

/**
 * Ouverture ou fermeture de l'App client : code TOTP vérifié d'abord (l'Edge Function exige un
 * second facteur de moins de 5 min), puis updateLaunch. L'état est relu même en cas d'erreur.
 */
export function useUpdatePlatformLaunch() {
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ totpCode, input }: { totpCode: string; input: PlatformLaunchInput }) => {
      try {
        await verifyTotpCode(totpCode);
        const result = await updatePlatformLaunchAction(input);
        if (!result.ok) throw new ActionError(platformLaunchErrorMessage(result.code, result.error), result.code);
        return result.data;
      } catch (e) {
        return rethrow(e);
      }
    },
    onSuccess: (data, { input }) => {
      if (data?.status) queryClient.setQueryData(STATUS_KEY, data.status);
      toast(input.launched ? 'App client ouverte au public' : 'App client fermée');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: STATUS_KEY }),
  });
}

/**
 * Liste des testeurs : chaque lecture est journalisée par la fonction (consultation
 * d'adresses e-mail), d'où une lecture seulement à la demande ([enabled]) et sans relecture
 * automatique.
 */
export function usePrelaunchTesters(enabled: boolean) {
  return useQuery({
    queryKey: TESTERS_KEY,
    enabled,
    queryFn: async () => {
      const result = await listPrelaunchTestersAction().catch(() => null);
      if (!result?.ok) {
        throw new ActionError(
          result?.code === 'audit-log-failed'
            ? result.error
            : isUnknownAction(result?.code, result?.ok === false ? result.error : undefined)
              ? OUTDATED_FUNCTION_MESSAGE
            : result?.code === 'unauthenticated'
              ? 'Session expirée. Reconnectez-vous puis rechargez la page.'
              : 'Impossible de charger la liste des testeurs.',
          result?.code,
        );
      }
      return result.data.testers;
    },
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** Ajout d'un testeur : code TOTP vérifié d'abord, puis addPrelaunchTester ; liste relue. */
export function useAddPrelaunchTester() {
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ totpCode, input }: { totpCode: string; input: PrelaunchTesterInput }) => {
      try {
        await verifyTotpCode(totpCode);
        const result = await addPrelaunchTesterAction(input);
        if (!result.ok) throw new ActionError(prelaunchTesterErrorMessage(result.code, result.error), result.code);
        return result.data;
      } catch (e) {
        return rethrow(e);
      }
    },
    // Liste mise à jour avec la réponse, sans relecture (chaque lecture est journalisée).
    onSuccess: (data) => {
      if (data?.tester) {
        queryClient.setQueryData<PrelaunchTester[]>(TESTERS_KEY, (list) =>
          list ? [data.tester, ...list.filter((t) => t.id !== data.tester.id)] : list);
      }
      toast('Testeur ajouté');
    },
  });
}

/** Retrait d'un testeur : code TOTP vérifié d'abord, puis removePrelaunchTester ; liste relue. */
export function useRemovePrelaunchTester() {
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ totpCode, id }: { totpCode: string; id: string }) => {
      try {
        await verifyTotpCode(totpCode);
        const result = await removePrelaunchTesterAction(id);
        if (!result.ok) throw new ActionError(prelaunchTesterErrorMessage(result.code, result.error), result.code);
        return result.data;
      } catch (e) {
        return rethrow(e);
      }
    },
    // Liste mise à jour sans relecture ; un testeur déjà retiré ailleurs (404) en sort aussi.
    onSuccess: (data, { id }) => {
      const removedId = data?.removedId ?? id;
      queryClient.setQueryData<PrelaunchTester[]>(TESTERS_KEY, (list) => list?.filter((t) => t.id !== removedId));
      toast('Testeur retiré');
    },
    onError: (error, { id }) => {
      if (error instanceof ActionError && error.code === 'not-found') {
        queryClient.setQueryData<PrelaunchTester[]>(TESTERS_KEY, (list) => list?.filter((t) => t.id !== id));
      }
    },
  });
}
