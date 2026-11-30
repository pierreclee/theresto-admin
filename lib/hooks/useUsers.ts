'use client';

import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { usersApi } from '@/lib/api/users';
import { useToast } from '@/components/shared/Toaster';
import type { ModerationAction } from '@/lib/types/user';

export function useUsers(filters: { roleFilter?: string; statusFilter?: string }) {
  const [cursor, setCursor] = useState<Parameters<typeof usersApi.listUsers>[0]['cursor']>(undefined);
  const [allPages, setAllPages] = useState<Awaited<ReturnType<typeof usersApi.listUsers>>[]>([]);

  const query = useQuery({
    queryKey: ['users', filters, cursor ? 'paged' : 'first'],
    queryFn: () => usersApi.listUsers({ ...filters, cursor }),
    staleTime: 2 * 60 * 1000,
  });

  const users = useMemo(() => {
    const current = query.data?.users ?? [];
    const previous = allPages.flatMap((p) => p.users);
    const ids = new Set(previous.map((u) => u.id));
    return [...previous, ...current.filter((u) => !ids.has(u.id))];
  }, [query.data, allPages]);

  const loadMore = () => {
    if (query.data?.cursor) {
      setAllPages((prev) => [...prev, query.data!]);
      setCursor(query.data.cursor);
    }
  };

  const reset = () => {
    setAllPages([]);
    setCursor(undefined);
  };

  return {
    users,
    isPending: query.isPending,
    error: query.error,
    hasMore: !!query.data?.cursor,
    loadMore,
    reset,
  };
}

export function useUserCrmProfile(userId: string | null) {
  return useQuery({
    queryKey: ['userCrm', userId],
    queryFn: () => usersApi.getCrmProfile(userId!),
    enabled: !!userId,
    staleTime: 5 * 60 * 1000,
  });
}

// Détails de la fiche client, lus à la demande (clic) : chaque lecture est journalisée.
export function useUserBookingDetail(userId: string, bookingId: string | null) {
  return useQuery({
    queryKey: ['userBooking', userId, bookingId],
    queryFn: () => usersApi.getBookingDetail(userId, bookingId!),
    enabled: !!bookingId,
    staleTime: 5 * 60 * 1000,
  });
}

export function useUserPrivatizationDetail(userId: string, privatizationId: string | null) {
  return useQuery({
    queryKey: ['userPrivatization', userId, privatizationId],
    queryFn: () => usersApi.getPrivatizationDetail(userId, privatizationId!),
    enabled: !!privatizationId,
    staleTime: 5 * 60 * 1000,
  });
}

/** Conversation : lue seulement quand enabled (bouton « Afficher la conversation »). */
export function usePrivatizationConversation(userId: string, privatizationId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['privatizationChat', userId, privatizationId],
    queryFn: () => usersApi.getPrivatizationConversation(userId, privatizationId),
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

export function useModerateUser() {
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      userId,
      action,
      reason,
    }: {
      userId: string;
      action: ModerationAction;
      reason?: string;
    }) => usersApi.moderateUser(userId, action, reason),
    onSuccess: ({ auditLogged }, vars) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['userCrm', vars.userId] });
      if (!auditLogged) {
        toast("Compte mis à jour, mais la modération n'a pas pu être journalisée. Prévenez l'équipe technique.", 'error');
      } else {
        toast('Compte utilisateur mis à jour');
      }
    },
    onError: () => toast('Erreur lors de la modération', 'error'),
  });
}
