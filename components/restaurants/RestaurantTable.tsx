'use client';

import { normalizeSubscriptionPlan } from '@/lib/utils/subscriptionPlan';
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Restaurant } from '@/lib/types/restaurant';
import { Table } from '@/components/shared/Table';
import { SubscriptionModal } from '@/components/restaurants/SubscriptionModal';
import { RestaurantAlertDot } from '@/components/alerts/RestaurantAlertDot';
import type { RestaurantAlert } from '@/lib/types/restaurantAlerts';

const approvalLabel: Record<string, { label: string; className: string }> = {
  approved: { label: 'Approuvé', className: 'bg-green-50 text-green-700 border-green-100' },
  pending:  { label: 'En attente', className: 'bg-orange-50 text-orange-700 border-orange-100' },
  pending_admin_review: { label: 'Revue manuelle', className: 'bg-amber-50 text-amber-700 border-amber-100' },
  rejected: { label: 'Rejeté', className: 'bg-red-50 text-red-700 border-red-100' },
  suspended:{ label: 'Suspendu', className: 'bg-gray-100 text-gray-600 border-gray-200' },
};

const planLabel: Record<string, { label: string; className: string }> = {
  liberte:    { label: 'Liberté', className: 'bg-purple-50 text-purple-700 border-purple-100' },
  croissance: { label: 'Croissance', className: 'bg-blue-50 text-blue-700 border-blue-100' },
  essentiel:  { label: 'Essentiel', className: 'bg-gray-50 text-gray-500 border-gray-100' },
  premium:    { label: 'Premium', className: 'bg-yellow-50 text-yellow-700 border-yellow-100' },
};

function StatusBadge({ value, map }: { value: string; map: typeof approvalLabel }) {
  const cfg = map[value] ?? { label: value, className: 'bg-gray-50 text-gray-500 border-gray-100' };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${cfg.className}`}>
      {cfg.label}
    </span>
  );
}

const formatRevenue = (v: unknown) =>
  ((v as number) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

/** Formule cliquable (ouvre la modale d'abonnement sans ouvrir la fiche). */
function PlanButton({ restaurant, onEdit }: { restaurant: Restaurant; onEdit: (r: Restaurant) => void }) {
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onEdit(restaurant); }}
      className="group/plan inline-flex items-center gap-1"
      title="Modifier l'abonnement"
    >
      <StatusBadge value={normalizeSubscriptionPlan(restaurant.subscription_plan as string | null)} map={planLabel} />
      <span className="text-xs text-gray-300 group-hover/plan:text-gray-500 transition-colors">✎</span>
    </button>
  );
}

function RestaurantName({ restaurant, alerts }: { restaurant: Restaurant; alerts?: RestaurantAlert[] }) {
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="break-words">{String(restaurant.name ?? '')}</span>
      <RestaurantAlertDot alerts={alerts} />
    </span>
  );
}

interface RestaurantTableProps {
  restaurants: Restaurant[];
  loading: boolean;
  onRowClick: (restaurant: Restaurant) => void;
  /** Alertes par restaurant (admin_restaurant_alerts), chargées une fois pour toute la liste. */
  alertsByRestaurant?: Map<string, RestaurantAlert[]>;
  /**
   * Sur téléphone (sous `md`), une liste de cartes à la place du tableau (mêmes actions :
   * clic sur la carte = clic sur la ligne, formule modifiable).
   */
  mobileCards?: boolean;
}

export function RestaurantTable({ restaurants, loading, onRowClick, alertsByRestaurant, mobileCards = false }: RestaurantTableProps) {
  const [subscriptionTarget, setSubscriptionTarget] = useState<Restaurant | null>(null);

  return (
    <>
      {mobileCards && (
        <ul aria-label="Restaurants" className="md:hidden divide-y divide-gray-50">
          {loading
            ? Array.from({ length: 3 }).map((_, i) => (
              <li key={i} className="px-4 py-4 animate-pulse">
                <div className="h-4 bg-gray-100 rounded w-1/2 mb-2" />
                <div className="h-3 bg-gray-100 rounded w-3/4" />
              </li>
            ))
            : restaurants.length === 0
              ? <li className="py-12 text-center text-sm text-gray-400">Aucune donnée</li>
              : restaurants.map((r) => (
                // La carte entière ouvre la fiche (comme la ligne) ; le bouton du nom la rend
                // accessible au clavier, la formule garde son propre bouton.
                <li key={r.id} onClick={() => onRowClick(r)} className="px-4 py-3.5 cursor-pointer hover:bg-gray-50/70">
                  <div className="flex items-start justify-between gap-3">
                    <button type="button" className="min-w-0 text-left">
                      <span className="block text-sm font-medium text-gray-900">
                        <RestaurantName restaurant={r} alerts={alertsByRestaurant?.get(r.id)} />
                      </span>
                      <span className="block text-xs text-gray-500 mt-0.5 break-all">{r.email}</span>
                    </button>
                    <ChevronRight size={14} className="text-gray-300 flex-shrink-0 mt-1" />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                    <StatusBadge value={String(r.approval_status)} map={approvalLabel} />
                    <PlanButton restaurant={r} onEdit={setSubscriptionTarget} />
                    <span className="ml-auto">{formatRevenue(r.monthly_revenue)}</span>
                  </div>
                </li>
              ))}
        </ul>
      )}
      <Table<Restaurant>
        className={mobileCards ? 'hidden md:block' : ''}
        columns={[
          {
            key: 'name',
            label: 'Restaurant',
            width: 'w-1/4',
            render: (_v, row) => <RestaurantName restaurant={row} alerts={alertsByRestaurant?.get(row.id)} />,
          },
          { key: 'email', label: 'Email', width: 'w-1/4' },
          {
            key: 'approval_status',
            label: 'Statut',
            render: (v) => <StatusBadge value={String(v)} map={approvalLabel} />,
          },
          {
            key: 'subscription_plan',
            label: 'Plan',
            render: (_v, row) => <PlanButton restaurant={row} onEdit={setSubscriptionTarget} />,
          },
          {
            key: 'monthly_revenue',
            label: 'Revenu (MTD)',
            render: (v) => formatRevenue(v),
          },
        ]}
        data={restaurants}
        keyField="id"
        loading={loading}
        onRowClick={onRowClick}
      />

      {subscriptionTarget && (
        <SubscriptionModal
          restaurantId={subscriptionTarget.id}
          restaurantName={subscriptionTarget.name}
          currentPlan={normalizeSubscriptionPlan(subscriptionTarget.subscription_plan ?? subscriptionTarget.subscriptionPlan)}
          onClose={() => setSubscriptionTarget(null)}
        />
      )}
    </>
  );
}
