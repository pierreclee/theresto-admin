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
import { ContentModerationConfirmModal } from '@/components/moderation/ContentModerationConfirmModal';
import { ContentModerationValue, latestCapture } from '@/components/moderation/ContentModerationTargetDialog';
import { useAcknowledgeModeratedChange, useModeratedChanges, useModerationTarget } from '@/lib/hooks/useContentModeration';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { formatInstant } from '@/lib/utils/restaurantAlerts';
import { targetLabel, captureEmptyLabel } from '@/lib/utils/contentModeration';
import type { ModeratedChangeItem, ModerationTargetRef } from '@/lib/types/contentModeration';

function MaskingBadge({ item }: { item: ModeratedChangeItem }) {
  return <Badge label={item.hasDecision ? 'Masquage décidé' : 'Masquage conservatoire'} variant="gray" size="sm" />;
}

/** Ancienne valeur (capture au signalement) et valeur actuelle, lues sur la fiche (journalisée). */
function ChangeComparison({ target }: { target: ModerationTargetRef }) {
  const { data, error, isPending } = useModerationTarget(target);
  if (error) return <p role="alert" className="text-xs text-red-600">{actionErrorMessage(error, 'Impossible de charger la fiche.')}</p>;
  if (isPending || !data) return <p className="text-xs text-gray-400">Chargement…</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2" data-testid="moderation-change-comparison">
      <div>
        <p className="text-xs text-gray-400 mb-1">Ancienne valeur (capture)</p>
        <ContentModerationValue value={latestCapture(data)} empty={captureEmptyLabel(data.reports.length)} />
      </div>
      <div>
        <p className="text-xs text-gray-400 mb-1">Valeur actuelle</p>
        <ContentModerationValue value={data.content} empty="Contenu indisponible." />
      </div>
    </div>
  );
}

/**
 * Onglet « À revoir » : contenus masqués que le restaurant a modifiés (masquage levé, nouveau
 * contenu en ligne), pas encore vus par un admin. Identifiants et dates seulement : l'ancienne et
 * la nouvelle valeur se lisent sur la fiche (journalisée).
 */
export function ContentModerationReviewList({
  restaurantId = null,
  onOpen,
}: {
  restaurantId?: string | null;
  onOpen: (target: ModerationTargetRef) => void;
}) {
  const [page, setPage] = useState(1);
  const { data, error, isPending, isFetching, isPlaceholderData } = useModeratedChanges(page, restaurantId);
  const acknowledge = useAcknowledgeModeratedChange();
  const [compared, setCompared] = useState<string | null>(null);
  const [toAck, setToAck] = useState<ModeratedChangeItem | null>(null);
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const last = data && !isPlaceholderData ? lastModerationPage(total, page) : page;
  if (last !== page) setPage(last);

  return (
    <>
      <div className="p-4 md:p-5">
        <p className="text-xs text-gray-500 mb-3">
          Le restaurant a modifié un contenu masqué : le nouveau contenu est en ligne. Vérifiez-le, puis marquez-le comme vu
          (modifications des 30 derniers jours).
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
                {compared === item.moderatedContentId && <ChangeComparison target={item.target} />}
                <div className="flex flex-wrap justify-end gap-2">
                  <ContentModerationOpenButton
                    label={compared === item.moderatedContentId ? 'Masquer la comparaison' : 'Comparer'}
                    onClick={() => setCompared(compared === item.moderatedContentId ? null : item.moderatedContentId)}
                  />
                  <ContentModerationOpenButton label="Rouvrir la fiche" onClick={() => onOpen(item.target)} />
                  <ContentModerationOpenButton label="Vu" onClick={() => setToAck(item)} />
                </div>
              </li>
            ))}
          </ul>
        </ContentModerationListState>
      </div>
      <ContentModerationPager page={page} total={total} disabled={isPlaceholderData} onPage={setPage} />
      {toAck && (
        <ContentModerationConfirmModal
          title="Marquer comme vu"
          warning="Le nouveau contenu reste en ligne. Pour le masquer de nouveau, il faut un signalement ou un masquage conservatoire depuis la fiche."
          confirmLabel="Vu"
          onConfirm={async (totpCode) => {
            await acknowledge.mutateAsync({ moderatedContentId: toAck.moderatedContentId, totpCode });
          }}
          onClose={() => setToAck(null)}
        />
      )}
    </>
  );
}
