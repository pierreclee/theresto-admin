'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminApi } from '@/lib/api/admin';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { useToast } from '@/components/shared/Toaster';
import type { UpdateRestaurantInput } from '@/lib/types/restaurant';
import type { SubscriptionPlanKey } from '@/lib/utils/subscriptionPlan';
import { unwrapAction } from '@/lib/api/actionResult';
import { NOTIFICATIONS_QUERY_KEY } from '@/lib/utils/notifications';

export function useRestaurants(
  filters?: { status?: string | string[]; subscription?: string; search?: string },
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: ['restaurants', filters],
    enabled,
    queryFn: () => adminApi.getRestaurants(filters),
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

export function useRestaurantDetail(restaurantId: string) {
  return useQuery({
    queryKey: ['restaurant', restaurantId],
    queryFn: () => adminApi.getRestaurantDetail(restaurantId),
    enabled: !!restaurantId,
    staleTime: 5 * 60 * 1000,
  });
}

export function useUpdateRestaurant() {
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ restaurantId, updates }: { restaurantId: string; updates: UpdateRestaurantInput }) =>
      adminApi.updateRestaurant(restaurantId, updates),
    onSuccess: ({ restaurant, auditLogged }) => {
      queryClient.invalidateQueries({ queryKey: ['restaurants'] });
      queryClient.setQueryData(['restaurant', restaurant.id], restaurant);
      if (!auditLogged) {
        toast("Restaurant mis à jour, mais la modification n'a pas pu être journalisée. Prévenez l'équipe technique.", 'error');
      } else {
        toast('Restaurant mis à jour');
      }
    },
    onError: () => toast('Erreur lors de la mise à jour', 'error'),
  });
}

export function useApproveRestaurant() {
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      restaurantId,
      status,
      reason,
      correctionMode,
    }: {
      restaurantId: string;
      status: 'approved' | 'rejected' | 'suspended';
      reason?: string;
      correctionMode?: 'correction_required' | 'permanent';
    }) => {
      const result = await adminApi.approveRestaurant(restaurantId, status, reason, correctionMode);
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: (result, vars) => {
      queryClient.invalidateQueries({ queryKey: ['restaurants'] });
      queryClient.invalidateQueries({ queryKey: ['restaurant', vars.restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['platformStats'] });
      // Suspension : écrite par l'admin, journal en échec signalé (approbation et refus : Edge Function).
      if (result.auditLogged === false) {
        toast("Statut mis à jour, mais la modification n'a pas pu être journalisée. Prévenez l'équipe technique.", 'error');
      } else {
        toast('Statut du restaurant mis à jour');
      }
    },
    onError: (error) => toast(`Erreur lors de la mise à jour du statut : ${error.message}`, 'error'),
  });
}

export function useUpdateSubscription() {
  const toast = useToast();
  const queryClient = useQueryClient();
  // Le plan fixe le taux de commission en ligne : code TOTP vérifié avant l'action,
  // revérifié côté serveur (session AAL2 récente). Les erreurs sont affichées par la modale.
  return useMutation({
    mutationFn: async ({
      restaurantId,
      plan,
      totpCode,
    }: {
      restaurantId: string;
      plan: SubscriptionPlanKey;
      totpCode: string;
    }) => {
      await verifyTotpCode(totpCode);
      const result = await adminApi.updateSubscriptionPlan(restaurantId, plan);
      if (!result.success) throw new Error(result.error);
      return result;
    },
    onSuccess: ({ auditLogged }, vars) => {
      queryClient.invalidateQueries({ queryKey: ['restaurants'] });
      queryClient.invalidateQueries({ queryKey: ['restaurant', vars.restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['platformStats'] });
      if (!auditLogged) {
        toast("Abonnement mis à jour, mais la modification n'a pas pu être journalisée. Prévenez l'équipe technique.", 'error');
      } else {
        toast('Abonnement mis à jour');
      }
    },
  });
}

/** « Kbis vérifié » : fiche, listes et cloche relues (l'élément « Kbis à vérifier » disparaît). */
export function useSetRestaurantDemo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ restaurantId, isDemo }: { restaurantId: string; isDemo: boolean }) =>
      unwrapAction(adminApi.setRestaurantDemo(restaurantId, isDemo)),
    onSuccess: (_data, { restaurantId }) => {
      queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['restaurants'] });
    },
  });
}

export function useMarkKbisVerified() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (restaurantId: string) => unwrapAction(adminApi.markKbisVerified(restaurantId)),
    onSuccess: (_data, restaurantId) => {
      queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['restaurants'] });
      queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    },
  });
}
