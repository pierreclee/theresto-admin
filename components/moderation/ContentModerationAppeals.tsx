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
import { ContentModerationOutcomeBadge } from '@/components/moderation/ContentModerationHistory';
import { useModerationAppeals } from '@/lib/hooks/useContentModeration';
import { formatInstant } from '@/lib/utils/restaurantAlerts';
import {
  APPEAL_CHANNEL_LABELS,
  appealRoleLabel,
  isAppealOverdue,
  sanctionLabel,
  targetLabel,
} from '@/lib/utils/contentModeration';
import type { AppealListItem, AppealStatus } from '@/lib/types/contentModeration';

const STATUSES: { value: AppealStatus; label: string }[] = [
  { value: 'open', label: 'Ouvertes' },
  { value: 'decided', label: 'Traitées' },
];

function ContestedDecision({ item }: { item: AppealListItem }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <ContentModerationOutcomeBadge outcome={item.decisionOutcome} />
      {item.decisionSanction !== 'none' && <span className="text-gray-700">{sanctionLabel(item.decisionSanction)}</span>}
    </span>
  );
}

function TargetCell({ item }: { item: AppealListItem }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="font-medium text-gray-900">{targetLabel(item.target)}</span>
      {isAppealOverdue(item) && <Badge label="En retard" variant="error" size="sm" />}
    </span>
  );
}

/**
 * Onglet « Contestations » (art. 20 DSA) : ouvertes (plus anciennes d'abord) ou traitées (plus
 * récentes d'abord). Ni explication ni identité : la fiche (journalisée) s'ouvre par [onOpen].
 */
export function ContentModerationAppeals({ onOpen }: { onOpen: (appealId: string) => void }) {
  const [status, setStatus] = useState<AppealStatus>('open');
  const [page, setPage] = useState(1);
  const { data, error, isPending, isFetching, isPlaceholderData } = useModerationAppeals(status, page);
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const last = data && !isPlaceholderData ? lastModerationPage(total, page) : page;
  if (last !== page) setPage(last);
  const decided = status === 'decided';
  const actionLabel = decided ? 'Voir' : 'Examiner';

  const select = (next: AppealStatus) => {
    setStatus(next);
    setPage(1);
  };

  return (
    <>
      <div className="p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Contestations ouvertes ou traitées">
          {STATUSES.map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={status === s.value}
              onClick={() => select(s.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                status === s.value
                  ? 'border-gray-800 bg-gray-800 text-white'
                  : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <ContentModerationListState
          error={error}
          isPending={isPending}
          isEmpty={items.length === 0}
          isFetching={isFetching}
          emptyText={decided ? 'Aucune contestation traitée.' : 'Aucune contestation à examiner.'}
          errorText="Impossible de charger les contestations."
        >
          <ul aria-label="Contestations" className="md:hidden space-y-3">
            {items.map((item) => (
              <li key={item.appealId} className="rounded-xl border border-gray-100 p-4 space-y-2 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <TargetCell item={item} />
                    <div><ContentModerationRestaurantLink id={item.restaurantId} name={item.restaurantName} /></div>
                  </div>
                  {decided && item.finalOutcome && <ContentModerationOutcomeBadge outcome={item.finalOutcome} />}
                </div>
                <p className="text-gray-700">
                  {appealRoleLabel(item.role)} · {APPEAL_CHANNEL_LABELS[item.channel]}
                </p>
                <p className="text-xs text-gray-500 flex flex-wrap items-center gap-1.5">
                  Décision contestée : <ContestedDecision item={item} />
                </p>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-gray-500">
                    Reçue le {formatInstant(item.createdAt)}
                    {decided && item.decidedAt ? ` · traitée le ${formatInstant(item.decidedAt)}` : ''}
                  </p>
                  <ContentModerationOpenButton label={actionLabel} onClick={() => onOpen(item.appealId)} />
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full min-w-[820px] lg:min-w-0 text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-400">
                  <th className="font-medium py-2 pr-4">Reçue le</th>
                  <th className="font-medium py-2 pr-4">Contenu</th>
                  <th className="font-medium py-2 pr-4">Restaurant</th>
                  <th className="font-medium py-2 pr-4">Contestataire</th>
                  <th className="font-medium py-2 pr-4">Canal</th>
                  <th className="font-medium py-2 pr-4">Décision contestée</th>
                  {decided && <th className="font-medium py-2 pr-4">Issue</th>}
                  <th className="font-medium py-2" />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.appealId} data-testid="moderation-appeal-row" className="border-t border-gray-50 align-top">
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatInstant(item.createdAt)}</td>
                    <td className="py-2.5 pr-4"><TargetCell item={item} /></td>
                    <td className="py-2.5 pr-4">
                      <ContentModerationRestaurantLink id={item.restaurantId} name={item.restaurantName} />
                    </td>
                    <td className="py-2.5 pr-4 text-gray-700">{appealRoleLabel(item.role)}</td>
                    <td className="py-2.5 pr-4 text-gray-700">{APPEAL_CHANNEL_LABELS[item.channel]}</td>
                    <td className="py-2.5 pr-4"><ContestedDecision item={item} /></td>
                    {decided && (
                      <td className="py-2.5 pr-4">
                        {item.finalOutcome ? <ContentModerationOutcomeBadge outcome={item.finalOutcome} /> : '—'}
                      </td>
                    )}
                    <td className="py-2.5 text-right">
                      <ContentModerationOpenButton label={actionLabel} onClick={() => onOpen(item.appealId)} />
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
