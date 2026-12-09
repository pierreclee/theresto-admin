'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { liftCustomerBlockAction, listCustomerBlocksAction } from '@/lib/actions/customerBlocks';
import { ActionError, unwrapAction } from '@/lib/api/actionResult';

export const CUSTOMER_BLOCKS_QUERY_KEY = ['customerBlocks'] as const;

/** Exception de l'action serveur elle-même (session expirée…) : message lisible, jamais le brut. */
function failure(error: unknown): never {
  if (error instanceof ActionError) throw error;
  console.error('[clients bloqués] action impossible', error);
  throw new ActionError('Session expirée. Reconnectez-vous puis rechargez la page.', 'unauthenticated');
}

export function useCustomerBlocks(search: string, offset: number) {
  return useQuery({
    queryKey: [...CUSTOMER_BLOCKS_QUERY_KEY, search, offset],
    queryFn: () => unwrapAction(listCustomerBlocksAction(search || null, offset)).catch(failure),
    staleTime: 30 * 1000,
    // Page précédente gardée seulement pendant un changement de page de la même recherche.
    placeholderData: (previous, previousQuery) =>
      previousQuery && previousQuery.queryKey[1] === search ? keepPreviousData(previous) : undefined,
  });
}

/** Levée d'un blocage ; la liste est rechargée ensuite, même en cas d'erreur (blocage changé). */
export function useLiftCustomerBlock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { customerId: string; expectedBlockedAt: string }) =>
      unwrapAction(liftCustomerBlockAction(input)).catch(failure),
    onSettled: () => queryClient.invalidateQueries({ queryKey: CUSTOMER_BLOCKS_QUERY_KEY }),
  });
}
