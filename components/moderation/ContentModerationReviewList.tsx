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
import { useModeratedChanges } from '@/lib/hooks/useContentModeration';
import { formatInstant } from '@/lib/utils/restaurantAlerts';
import { targetLabel } from '@/lib/utils/contentModeration';
import type { ModeratedChangeItem, ModerationTargetRef } from '@/lib/types/contentModeration';

function MaskingBadge({ item }: { item: ModeratedChangeItem }) {
  return <Badge label={item.hasDecision ? 'Masquage décidé' : 'Masquage conservatoire'} variant="gray" size="sm" />;
}

/**
 * Onglet « À revoir » : contenus masqués que le restaurant a modifiés (masquage levé, nouveau
 * contenu en ligne), pas encore vus par un admin. Identifiants et dates seulement : l'ancienne et
 * la nouvelle valeur se lisent sur la fiche (journalisée).
 */
export function ContentModerationReviewList({ onOpen }: { onOpen: (target: ModerationTargetRef) => void }) {
  const [page, setPage] = useState(1);
  const { data, error, isPending, isFetching, isPlaceholderData } = useModeratedChanges(page);
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const last = data && !isPlaceholderData ? lastModerationPage(total, page) : page;
  if (last !== page) setPage(last);

  return (
    <>
      <div className="p-4 md:p-5">
        <p className="text-xs text-gray-500 mb-3">
          Le restaurant a modifié un contenu masqué : le nouveau contenu est en ligne. Vérifiez-le, puis marquez-le comme vu.
        </p>
        <ContentModerationListState
          error={error}
          isPending={isPending}
          isEmpty={items.length === 0}
          isFetching={isFetching}
          emptyText="Aucun contenu à revoir."
          errorText="Impossible de charger les contenus à revoir."
        >
          <ul aria-label="Contenus à revoir" className="space-y-3">
            {items.map((item) => (
              <li
                key={item.moderatedContentId}
                data-testid="moderation-review-item"
                className="rounded-xl border border-gray-100 p-4 space-y-2 text-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">{targetLabel(item.target)}</p>
                    <ContentModerationRestaurantLink id={item.restaurantId} name={item.restaurantName} />
                  </div>
                  <MaskingBadge item={item} />
                </div>
                <p className="text-xs text-gray-500">
                  Masqué le {formatInstant(item.hiddenAt)} · modifié le {formatInstant(item.liftedAt)}
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <ContentModerationOpenButton label="Rouvrir la fiche" onClick={() => onOpen(item.target)} />
                </div>
              </li>
            ))}
          </ul>
        </ContentModerationListState>
      </div>
      <ContentModerationPager page={page} total={total} disabled={isPlaceholderData} onPage={setPage} />
    </>
  );
}
