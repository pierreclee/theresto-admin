'use client';

import { useState } from 'react';
import { Badge } from '@/components/shared/Badge';
import {
  ContentModerationListState,
  ContentModerationOpenButton,
  ContentModerationPager,
  ContentModerationRestaurantLink,
  lastModerationPage,
} from '@/components/moderation/ContentModerationParts';
import { useModerationQueue } from '@/lib/hooks/useContentModeration';
import { formatInstant } from '@/lib/utils/restaurantAlerts';
import { isProvisionalHideOverdue, reportReasonLabel, targetLabel } from '@/lib/utils/contentModeration';
import type { ModerationTargetRef, QueueItem, TargetKind } from '@/lib/types/contentModeration';

/** Pastilles d'une cible : urgent, masquage (conservatoire ou décidé), sans décision depuis plus de 72 h. */
function QueueBadges({ item }: { item: QueueItem }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {item.urgent && <Badge label="Urgent" variant="error" size="sm" />}
      {item.masked && <Badge label={item.provisional ? 'Masqué (conservatoire)' : 'Masqué'} variant="warning" size="sm" />}
      {item.masked && isProvisionalHideOverdue(item) && <Badge label="En retard" variant="error" size="sm" />}
    </span>
  );
}

function reasonsText(item: QueueItem): string {
  if (item.reasons.length === 0) return item.reportCount === 0 ? 'Masquage sans signalement ouvert' : '—';
  return item.reasons.map(reportReasonLabel).join(', ');
}

function countText(item: QueueItem): string {
  return item.reportCount > 1 ? `${item.reportCount} signalements` : item.reportCount === 1 ? '1 signalement' : '—';
}

/**
 * Onglet « À traiter » : une ligne par cible (signalements ouverts ou masquage conservatoire sans
 * décision), urgentes d'abord puis la plus ancienne (ordre de la RPC). Ni texte ni identité.
 */
export function ContentModerationQueue({
  kind,
  restaurantId,
  onOpen,
}: {
  kind: TargetKind | null;
  restaurantId: string | null;
  onOpen: (target: ModerationTargetRef) => void;
}) {
  const [page, setPage] = useState(1);
  const { data, error, isPending, isFetching, isPlaceholderData } = useModerationQueue('open', page, kind, restaurantId);
  const items = data?.tab === 'open' ? data.items : [];
  const total = data?.total ?? 0;

  // Page devenue vide (décision sur la dernière cible de la dernière page) : dernière page qui existe.
  const last = data && !isPlaceholderData ? lastModerationPage(total, page) : page;
  if (last !== page) setPage(last);

  return (
    <>
      <div className="p-4 md:p-5">
        <ContentModerationListState
          error={error}
          isPending={isPending}
          isEmpty={items.length === 0}
          isFetching={isFetching}
          emptyText="Aucun contenu à traiter."
          errorText="Impossible de charger la file de modération."
        >
          <ul aria-label="Contenus à traiter" className="md:hidden space-y-3">
            {items.map((item) => (
              <li
                key={`${item.target.kind}:${item.target.id}:${item.target.key}`}
                data-testid="moderation-queue-item"
                className={`rounded-xl border p-4 space-y-2 text-sm ${item.urgent ? 'border-red-200' : 'border-gray-100'}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">{targetLabel(item.target)}</p>
                    <ContentModerationRestaurantLink id={item.restaurantId} name={item.restaurantName} />
                  </div>
                  <QueueBadges item={item} />
                </div>
                <p className="text-gray-700">{reasonsText(item)}</p>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-gray-500 min-w-0">
                    {countText(item)} · depuis le {formatInstant(item.oldestAt)}
                  </p>
                  <ContentModerationOpenButton label="Examiner" onClick={() => onOpen(item.target)} />
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full min-w-[760px] lg:min-w-0 text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-400">
                  <th className="font-medium py-2 pr-4">Contenu</th>
                  <th className="font-medium py-2 pr-4">Restaurant</th>
                  <th className="font-medium py-2 pr-4">Motifs</th>
                  <th className="font-medium py-2 pr-4">Signalements</th>
                  <th className="font-medium py-2 pr-4">Depuis</th>
                  <th className="font-medium py-2 pr-4">État</th>
                  <th className="font-medium py-2" />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={`${item.target.kind}:${item.target.id}:${item.target.key}`}
                    data-testid="moderation-queue-row"
                    className={`border-t border-gray-50 align-top ${item.urgent ? 'bg-red-50/40' : ''}`}
                  >
                    <td className="py-2.5 pr-4 font-medium text-gray-900">{targetLabel(item.target)}</td>
                    <td className="py-2.5 pr-4">
                      <ContentModerationRestaurantLink id={item.restaurantId} name={item.restaurantName} />
                    </td>
                    <td className="py-2.5 pr-4 text-gray-700">{reasonsText(item)}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{countText(item)}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatInstant(item.oldestAt)}</td>
                    <td className="py-2.5 pr-4"><QueueBadges item={item} /></td>
                    <td className="py-2.5 text-right">
                      <ContentModerationOpenButton label="Examiner" onClick={() => onOpen(item.target)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ContentModerationListState>
      </div>
      <ContentModerationPager page={page} total={total} disabled={isPlaceholderData} onPage={setPage} />
    </>
  );
}
