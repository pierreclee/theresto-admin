'use client';

import { useMemo, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRestaurants } from '@/lib/hooks/useRestaurants';
import { useRestaurantAlerts } from '@/lib/hooks/useRestaurantAlerts';
import type { RestaurantAlert } from '@/lib/types/restaurantAlerts';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { RestaurantTable } from '@/components/restaurants/RestaurantTable';
import { InviteRestaurantModal } from '@/components/restaurants/InviteRestaurantModal';
import { AccompaniedOnboardingModal } from '@/components/restaurants/AccompaniedOnboardingModal';
import { Handshake, Search, SlidersHorizontal, UserPlus } from 'lucide-react';
import { LISTED_STATUSES } from '@/lib/constants/approval';

function RestaurantsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') ?? '');
  const [showInvite, setShowInvite] = useState(false);
  const [showAccompanied, setShowAccompanied] = useState(false);

  const { data, isPending, error } = useRestaurants({
    search: search || undefined,
    status: status || LISTED_STATUSES,
  });
  // Alertes de tous les restaurants en une lecture (badge rouge de la liste).
  const alerts = useRestaurantAlerts();
  const alertsByRestaurant = useMemo(() => {
    const map = new Map<string, RestaurantAlert[]>();
    for (const alert of alerts.data?.alerts ?? []) {
      map.set(alert.restaurantId, [...(map.get(alert.restaurantId) ?? []), alert]);
    }
    return map;
  }, [alerts.data]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Restaurants</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            {data ? `${data.total} restaurant${data.total !== 1 ? 's' : ''}` : 'Chargement…'}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            onClick={() => setShowAccompanied(true)}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[#FF6B35] bg-white hover:bg-orange-50 border border-[#FF6B35]/40 rounded-xl transition-colors"
          >
            <Handshake size={15} />
            Parcours accompagné
          </button>
          <button
            onClick={() => setShowInvite(true)}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85f2d] rounded-xl transition-colors"
          >
            <UserPlus size={15} />
            Inviter un restaurant
          </button>
        </div>
      </div>

      {showInvite && <InviteRestaurantModal onClose={() => setShowInvite(false)} />}
      {showAccompanied && <AccompaniedOnboardingModal onClose={() => setShowAccompanied(false)} />}

      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="flex flex-wrap gap-3 px-4 md:px-5 py-4 border-b border-gray-50">
          <div className="relative flex-1 min-w-[12rem]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Rechercher un restaurant…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6B35]/30 focus:border-[#FF6B35]"
            />
          </div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={15} className="text-gray-400" />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#FF6B35]/30 focus:border-[#FF6B35] bg-white"
            >
              <option value="">Tous les statuts</option>
              <option value="approved">Approuvés</option>
              <option value="suspended">Suspendus</option>
            </select>
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-4 p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm">
            {actionErrorMessage(error, 'Erreur de chargement des restaurants')}
          </div>
        )}

        {alerts.error && (
          <div className="mx-5 mt-4 p-3 bg-amber-50 border border-amber-100 text-amber-800 rounded-lg text-xs">
            Alertes non affichées : {actionErrorMessage(alerts.error, 'impossible de charger les alertes.')}
          </div>
        )}

        <RestaurantTable
          alertsByRestaurant={alertsByRestaurant}
          restaurants={data?.restaurants ?? []}
          loading={isPending}
          onRowClick={(restaurant) => router.push(`/restaurants/${restaurant.id}`)}
        />
      </div>
    </div>
  );
}

export default function RestaurantsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-gray-400">Chargement…</div>}>
      <RestaurantsContent />
    </Suspense>
  );
}
