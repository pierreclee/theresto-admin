'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getCustomerReliabilityAction, setReliabilityExclusionAction } from '@/lib/actions/customerReliability';
import { ActionError, unwrapAction } from '@/lib/api/actionResult';

export const CUSTOMER_RELIABILITY_QUERY_KEY = ['customerReliability'] as const;

/** Exception de l'action serveur elle-même (session expirée…) : message lisible, jamais le brut. */
function failure(error: unknown): never {
  if (error instanceof ActionError) throw error;
  console.error('[fiabilité] action impossible', error);
  throw new ActionError('Session expirée. Reconnectez-vous puis rechargez la page.', 'unauthenticated');
}

/**
 * Fiabilité d'un compte, lue seulement quand [enabled] (bouton « Afficher la fiabilité ») :
 * chaque lecture est journalisée, d'où aucune relecture automatique (fenêtre, réseau, montage).
 */
export function useCustomerReliability(userId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...CUSTOMER_RELIABILITY_QUERY_KEY, userId],
    queryFn: () => unwrapAction(getCustomerReliabilityAction(userId)).catch(failure),
    enabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** Écarte ou réintègre une réservation ; la fiabilité du compte est relue ensuite, même en cas d'erreur. */
export function useSetReliabilityExclusion(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { bookingId: string; excluded: boolean }) =>
      unwrapAction(setReliabilityExclusionAction(input)).catch(failure),
    onSettled: () => queryClient.invalidateQueries({ queryKey: [...CUSTOMER_RELIABILITY_QUERY_KEY, userId] }),
  });
}
