'use client';

// Fiabilité d'un compte client (contrat : migration 20261222120000_customer_reliability.sql du
// dépôt theresto_app, section 5). Lue seulement au clic sur « Afficher la fiabilité » : chaque
// lecture est inscrite au journal d'administration. « Écarter » / « Réintégrer » demandent une
// confirmation, puis la fiabilité est relue.

import { useEffect, useState } from 'react';
import NextLink from 'next/link';
import { Gauge } from 'lucide-react';
import { Badge } from '@/components/shared/Badge';
import { Modal } from '@/components/shared/Modal';
import { useToast } from '@/components/shared/Toaster';
import { useCustomerReliability, useSetReliabilityExclusion } from '@/lib/hooks/useCustomerReliability';
import { actionErrorMessage } from '@/lib/api/actionResult';
import {
  lateCancellationText,
  RELIABILITY_TIER_VARIANTS,
  reliabilityTierLabel,
} from '@/lib/utils/customerReliability';
import type { ReliabilityEvent } from '@/lib/types/customerReliability';
import { formatDay, plural } from './crmFormat';

interface Props {
  userId: string;
  /** Prévient la fiche quand la confirmation s'ouvre ou se ferme (Échap ferme d'abord la confirmation). */
  onDialogChange?: (open: boolean) => void;
}

const eventText = (e: ReliabilityEvent) => (e.kind === 'no_show' ? 'No-show' : lateCancellationText(e.hours_before));

export function ReliabilitySection({ userId, onDialogChange }: Props) {
  const [requested, setRequested] = useState(false);
  const [selected, setSelected] = useState<ReliabilityEvent | null>(null);
  const [actionError, setActionError] = useState('');
  const { data, isFetching, error, refetch } = useCustomerReliability(userId, requested);
  const setExclusion = useSetReliabilityExclusion(userId);
  const toast = useToast();

  useEffect(() => {
    onDialogChange?.(selected !== null);
  }, [selected, onDialogChange]);

  const close = () => {
    setSelected(null);
    setActionError('');
  };

  const confirm = async (event: ReliabilityEvent) => {
    setActionError('');
    const excluded = !event.excluded;
    try {
      await setExclusion.mutateAsync({ bookingId: event.booking_id, excluded });
      close();
      toast(excluded ? 'Réservation écartée' : 'Réservation réintégrée');
    } catch (e) {
      setActionError(actionErrorMessage(e, excluded ? 'Impossible d’écarter cette réservation.' : 'Impossible de réintégrer cette réservation.'));
    }
  };

  return (
    <div>
      <p className="text-xs font-medium text-gray-600 uppercase tracking-wide mb-2">Fiabilité</p>

      {!requested ? (
        <div className="px-3 py-2.5 bg-gray-50 rounded-lg border border-gray-100 space-y-2">
          <p className="text-xs text-gray-500">
            No-shows et annulations tardives des 12 derniers mois, dans TheResto App. La consultation est inscrite au
            journal d’administration.
          </p>
          <button
            type="button"
            onClick={() => setRequested(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg transition-colors"
          >
            <Gauge size={13} />
            Afficher la fiabilité
          </button>
        </div>
      ) : isFetching && !data ? (
        <div className="h-20 bg-gray-50 rounded-lg border border-gray-100 animate-pulse" />
      ) : error && !data ? (
        <div className="px-3 py-2 bg-red-50 border border-red-100 rounded-lg space-y-2">
          <p role="alert" className="text-xs text-red-600">
            {actionErrorMessage(error, 'Impossible de charger la fiabilité de ce compte.')}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-2.5 py-1 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg"
          >
            Réessayer
          </button>
        </div>
      ) : data ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-gray-50 rounded-lg border border-gray-100">
            <Badge
              label={reliabilityTierLabel(data.tier)}
              variant={data.tier ? RELIABILITY_TIER_VARIANTS[data.tier] : 'gray'}
            />
            <p className="text-xs text-gray-500 text-right">
              {data.window_months} derniers mois : {plural(data.honored, 'honorée', 'honorées')}
              {' · '}{data.no_shows} no-show
              {' · '}{plural(data.late_cancellations, 'annulation tardive', 'annulations tardives')}
            </p>
          </div>
          <p className="text-[11px] text-gray-400 px-1">
            Réservations écartées non comptées. Nouveau client : moins de 3 réservations passées.
          </p>

          {data.events.length === 0 ? (
            <p className="text-xs text-gray-400 px-1">Aucun no-show ni annulation tardive.</p>
          ) : (
            <ul aria-label="No-shows et annulations tardives" className="space-y-1.5">
              {data.events.map((e) => (
                <li
                  key={e.booking_id}
                  className="flex items-center justify-between gap-3 px-3 py-2 bg-gray-50 rounded-lg border border-gray-100"
                >
                  <div className="min-w-0">
                    <p className={`text-sm truncate ${e.excluded ? 'text-gray-400 line-through' : 'text-gray-700'}`}>
                      {e.restaurant_id ? (
                        <NextLink href={`/restaurants/${e.restaurant_id}`} className="hover:underline">
                          {e.restaurant_name || 'Restaurant sans nom'}
                        </NextLink>
                      ) : (
                        e.restaurant_name || 'Restaurant inconnu'
                      )}
                    </p>
                    <p className="text-xs text-gray-400">
                      {formatDay(e.booking_date)} · {eventText(e)}
                    </p>
                    {e.excluded && (
                      <span className="inline-block mt-1">
                        <Badge size="sm" label="Écarté" variant="gray" />
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelected(e)}
                    disabled={setExclusion.isPending}
                    aria-label={`${e.excluded ? 'Réintégrer' : 'Écarter'} : ${eventText(e)} du ${formatDay(e.booking_date)}`}
                    className="flex-shrink-0 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {e.excluded ? 'Réintégrer' : 'Écarter'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {selected && (
        <Modal
          isOpen
          onClose={close}
          title={selected.excluded ? 'Réintégrer cette réservation ?' : 'Écarter cette réservation ?'}
          size="sm"
          footer={
            <>
              <button
                onClick={close}
                disabled={setExclusion.isPending}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                onClick={() => confirm(selected)}
                disabled={setExclusion.isPending}
                className="px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85f2d] rounded-xl disabled:opacity-50"
              >
                {setExclusion.isPending ? 'Enregistrement…' : selected.excluded ? 'Réintégrer' : 'Écarter'}
              </button>
            </>
          }
        >
          <p className="text-sm text-gray-600">
            {eventText(selected)} du {formatDay(selected.booking_date)} chez «{' '}
            {selected.restaurant_name || 'ce restaurant'} ».{' '}
            {selected.excluded
              ? 'Elle comptera de nouveau dans la fiabilité de ce client, montrée aux restaurants.'
              : 'Déclarée à tort : elle ne comptera plus dans la fiabilité de ce client, montrée aux restaurants. La réservation elle-même ne change pas.'}{' '}
            Le changement est inscrit au journal d’administration.
          </p>
          {actionError && (
            <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mt-3">
              {actionError}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
