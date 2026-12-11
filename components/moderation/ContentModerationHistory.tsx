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
import { groundLabel, outcomeLabel, sanctionLabel, targetLabel } from '@/lib/utils/contentModeration';
import type { HistoryItem, ModerationOutcome, ModerationTargetRef, TargetKind } from '@/lib/types/contentModeration';

export function ContentModerationOutcomeBadge({ outcome, targetGone }: { outcome: string; targetGone?: boolean }) {
  if (outcome === 'hidden' && targetGone) return <Badge label="Masqué (déjà supprimé)" variant="gray" size="sm" />;
  return (
    <Badge
      label={outcomeLabel(outcome)}
      variant={outcome === 'hidden' ? 'error' : outcome === 'rejected' ? 'success' : outcome === 'restored' ? 'primary' : 'gray'}
      size="sm"
    />
  );
}

function groundText(item: HistoryItem): string {
  if (item.outcome !== 'hidden') return '—';
  return item.groundDetail ? `${groundLabel(item.ground)} (${item.groundDetail})` : groundLabel(item.ground);
}

/**
 * Onglet « Historique » : décisions, plus récentes d'abord, filtrées par résultat (`outcome`).
 * Ni texte ni identité de personne.
 */
export function ContentModerationHistory({
  kind,
  restaurantId,
  outcome = null,
  onOpen,
}: {
  kind: TargetKind | null;
  restaurantId: string | null;
  outcome?: ModerationOutcome | null;
  onOpen: (target: ModerationTargetRef) => void;
}) {
  const [page, setPage] = useState(1);
  const { data, error, isPending, isFetching, isPlaceholderData } =
    useModerationQueue('history', page, kind, restaurantId, outcome);
  const items = data?.tab === 'history' ? data.items : [];
  const total = data?.total ?? 0;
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
          emptyText={outcome === 'hidden' ? 'Aucun contenu masqué.'
            : outcome === 'rejected' ? 'Aucun signalement rejeté.'
              : outcome === 'restored' ? 'Aucun contenu rétabli.' : 'Aucune décision.'}
          errorText="Impossible de charger l'historique."
        >
          <ul aria-label="Décisions" className="md:hidden space-y-3">
            {items.map((item) => (
              <li key={item.decisionId} className="rounded-xl border border-gray-100 p-4 space-y-2 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">{targetLabel(item.target)}</p>
                    <ContentModerationRestaurantLink id={item.restaurantId} name={item.restaurantName} />
                  </div>
                  <ContentModerationOutcomeBadge outcome={item.outcome} targetGone={item.targetGone} />
                </div>
                <p className="text-gray-700">{groundText(item)}</p>
                {item.sanction !== 'none' && <p className="text-gray-700">{sanctionLabel(item.sanction)}</p>}
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-gray-500 min-w-0 break-words">
                    {formatInstant(item.createdAt)}{item.decidedByEmail ? ` · ${item.decidedByEmail}` : ''}
                  </p>
                  <ContentModerationOpenButton label="Voir la fiche" onClick={() => onOpen(item.target)} />
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full min-w-[820px] lg:min-w-0 text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-400">
                  <th className="font-medium py-2 pr-4">Décision</th>
                  <th className="font-medium py-2 pr-4">Contenu</th>
                  <th className="font-medium py-2 pr-4">Restaurant</th>
                  <th className="font-medium py-2 pr-4">Résultat</th>
                  <th className="font-medium py-2 pr-4">Fondement</th>
                  <th className="font-medium py-2 pr-4">Sanction</th>
                  <th className="font-medium py-2 pr-4">Par</th>
                  <th className="font-medium py-2" />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.decisionId} className="border-t border-gray-50 align-top">
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatInstant(item.createdAt)}</td>
                    <td className="py-2.5 pr-4 font-medium text-gray-900">{targetLabel(item.target)}</td>
                    <td className="py-2.5 pr-4">
                      <ContentModerationRestaurantLink id={item.restaurantId} name={item.restaurantName} />
                    </td>
                    <td className="py-2.5 pr-4">
                      <ContentModerationOutcomeBadge outcome={item.outcome} targetGone={item.targetGone} />
                    </td>
                    <td className="py-2.5 pr-4 text-gray-700">{groundText(item)}</td>
                    <td className="py-2.5 pr-4 text-gray-700">{item.sanction === 'none' ? '—' : sanctionLabel(item.sanction)}</td>
                    <td className="py-2.5 pr-4 text-gray-500 break-words">{item.decidedByEmail ?? '—'}</td>
                    <td className="py-2.5 text-right">
                      <ContentModerationOpenButton label="Voir la fiche" onClick={() => onOpen(item.target)} />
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
