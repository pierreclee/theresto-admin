'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { getNotificationFeedAction, markNotificationsSeenAction } from '@/lib/actions/notifications';
import { ActionError, unwrapAction } from '@/lib/api/actionResult';
import { useAuth } from '@/lib/hooks/useAuth';
import { NOTIFICATIONS_QUERY_KEY, NOTIFICATIONS_REFRESH_MS } from '@/lib/utils/notifications';

/**
 * Lectures de l'en-tête et de la barre latérale (badges, cloche) : jamais sur les pages de
 * connexion ni hors session admin valide (sinon une session expirée renvoie des 500 à chaque essai).
 */
export function useAdminBadgesEnabled(): boolean {
  const pathname = usePathname();
  const { isAdmin, sessionValid } = useAuth();
  return !pathname.startsWith('/auth/') && isAdmin && sessionValid;
}

/**
 * Exception de l'action serveur elle-même (réseau, déploiement, session expirée…) : message
 * lisible, jamais le brut, classée « internal » (la cause n'est pas connue).
 */
function readFailure(error: unknown): never {
  if (error instanceof ActionError) throw error;
  console.error('[notifications] lecture impossible', error);
  throw new ActionError('Notifications indisponibles.', 'internal');
}

/**
 * Liste « à traiter » de la cloche, relue toutes les 60 s (onglet visible seulement : React
 * Query suspend l'intervalle en arrière-plan) et au retour sur l'onglet.
 */
export function useNotifications() {
  const enabled = useAdminBadgesEnabled();
  return useQuery({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: () => unwrapAction(getNotificationFeedAction()).catch(readFailure),
    enabled,
    // Un seul nouvel essai : la liste est relue de toute façon 60 s plus tard.
    retry: 1,
    refetchInterval: enabled ? NOTIFICATIONS_REFRESH_MS : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 30 * 1000,
  });
}

/** Repère « vu jusqu'à » posé au `computedAt` et aux clés de la liste affichée, puis liste relue. */
export function useMarkNotificationsSeen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ seenAt, keys }: { seenAt: string; keys: string[] }) =>
      unwrapAction(markNotificationsSeenAction(seenAt, keys)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY }),
    onError: (error) => console.error('[notifications] repère non enregistré', error),
  });
}
