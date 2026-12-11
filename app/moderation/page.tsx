'use client';

import { Suspense, useId, useRef, useState, type KeyboardEvent } from 'react';
import { RotateCw } from 'lucide-react';
import NextLink from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ContentModerationQueue } from '@/components/moderation/ContentModerationQueue';
import { ContentModerationHistory } from '@/components/moderation/ContentModerationHistory';
import { ContentModerationReviewList } from '@/components/moderation/ContentModerationReviewList';
import { ContentModerationAppeals } from '@/components/moderation/ContentModerationAppeals';
import { ContentModerationAppealDialog } from '@/components/moderation/ContentModerationAppealDialog';
import { ContentModerationConfirmModal } from '@/components/moderation/ContentModerationConfirmModal';
import { ContentModerationTargetDialog, RETRY_WARNING } from '@/components/moderation/ContentModerationTargetDialog';
import {
  useModeratedChanges,
  useModerationAppeals,
  useModerationOpenSummary,
  useRetryHeldFiles,
} from '@/lib/hooks/useContentModeration';
import { useAdminBadgesEnabled } from '@/lib/hooks/useNotifications';
import {
  isTargetKind,
  MODERATION_TAB_PARAMS,
  moderationTabFromParam,
  OUTCOME_FILTER_LABELS,
  OUTCOME_FILTER_PARAMS,
  outcomeFilterFromParam,
  TARGET_KIND_LABELS,
  TARGET_KINDS,
  type ModerationPageTab,
} from '@/lib/utils/contentModeration';
import type { ModerationOutcome, ModerationTargetRef, TargetKind } from '@/lib/types/contentModeration';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TABS: { value: ModerationPageTab; label: string }[] = [
  { value: 'open', label: 'À traiter' },
  { value: 'review', label: 'À revoir' },
  { value: 'history', label: 'Historique' },
  { value: 'appeals', label: 'Contestations' },
];

/** Résultats proposés par le filtre de l'historique. */
const HISTORY_OUTCOMES: readonly ModerationOutcome[] = ['hidden', 'rejected', 'restored'];

/**
 * Modération des contenus (DSA). `?onglet=revoir|historique|contestations` (liens de la cloche),
 * `?restaurant=<id>` (contenus d'un restaurant seul), `?resultat=masque|rejete|retabli` (historique
 * filtré par résultat), `?type=<type de contenu>` (filtre Type de « À traiter » et de l'historique).
 * Les contestations (art. 20 DSA) ne se filtrent ni par type ni par restaurant.
 */
export default function ModerationPage() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-400 py-8 text-center">Chargement…</p>}>
      <ModerationContent />
    </Suspense>
  );
}

function ModerationContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tabParam = searchParams.get('onglet');
  const restaurantParam = searchParams.get('restaurant');
  const restaurantId = restaurantParam && UUID.test(restaurantParam) ? restaurantParam.toLowerCase() : null;
  const outcome = outcomeFilterFromParam(searchParams.get('resultat'));
  // Type tiré de l'adresse (`?type=offer`) ; valeur inconnue ignorée.
  const typeParam = searchParams.get('type');
  const kind: TargetKind | null = isTargetKind(typeParam) ? typeParam : null;

  // Onglet tiré de l'adresse ; un nouveau lien (cloche) le change même si la page est déjà ouverte.
  const [tab, setTab] = useState<ModerationPageTab>(() => moderationTabFromParam(tabParam));
  const [seenParam, setSeenParam] = useState(tabParam);
  if (tabParam !== seenParam) {
    setSeenParam(tabParam);
    setTab(moderationTabFromParam(tabParam));
  }

  const [selected, setSelected] = useState<ModerationTargetRef | null>(null);
  const [selectedAppeal, setSelectedAppeal] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const retry = useRetryHeldFiles();
  const kindId = useId();
  const outcomeId = useId();
  const tabsId = useId();
  const tabRefs = useRef<Partial<Record<ModerationPageTab, HTMLButtonElement | null>>>({});

  const badgesEnabled = useAdminBadgesEnabled();
  const open = useModerationOpenSummary(badgesEnabled);
  const { data: changes } = useModeratedChanges(1, restaurantId);
  const reviewCount = changes?.total ?? 0;
  // Contestations ouvertes : même requête que la première page de l'onglet (sans journal).
  const { data: openAppeals } = useModerationAppeals('open', 1, badgesEnabled);
  const appealCount = openAppeals?.total ?? 0;

  const replaceParams = (update: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString());
    update(params);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const selectTab = (next: ModerationPageTab) => {
    setTab(next);
    replaceParams((params) => {
      const value = MODERATION_TAB_PARAMS[next];
      if (value) params.set('onglet', value);
      else params.delete('onglet');
      // Le filtre par résultat ne vaut que pour l'historique.
      if (next !== 'history') params.delete('resultat');
    });
  };

  const selectKind = (next: TargetKind | null) => {
    replaceParams((params) => {
      if (next) params.set('type', next);
      else params.delete('type');
    });
  };

  const selectOutcome = (next: ModerationOutcome | null) => {
    replaceParams((params) => {
      if (next) params.set('resultat', OUTCOME_FILTER_PARAMS[next]);
      else params.delete('resultat');
    });
  };

  /** Flèches gauche et droite, Début et Fin : onglet voisin, sélectionné et focalisé. */
  const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.findIndex((t) => t.value === tab);
    const next = e.key === 'ArrowRight' ? (index + 1) % TABS.length
      : e.key === 'ArrowLeft' ? (index - 1 + TABS.length) % TABS.length
        : e.key === 'Home' ? 0
          : e.key === 'End' ? TABS.length - 1
            : -1;
    if (next < 0) return;
    e.preventDefault();
    selectTab(TABS[next].value);
    tabRefs.current[TABS[next].value]?.focus();
  };
  const tabId = (value: ModerationPageTab) => `${tabsId}-tab-${value}`;
  const panelId = `${tabsId}-panel`;

  // « Tous les restaurants » garde l'onglet ouvert.
  const tabParamValue = MODERATION_TAB_PARAMS[tab];
  const allRestaurantsHref = tabParamValue ? `/moderation?onglet=${tabParamValue}` : '/moderation';

  const listKey = `${kind ?? 'all'}:${restaurantId ?? 'all'}`;
  const historyKey = `${listKey}:${outcome ?? 'all'}`;

  return (
    <div className="space-y-5">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-xl font-bold text-gray-900">Modération des contenus</h2>
          <button
            type="button"
            onClick={() => setRetrying(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50"
          >
            <RotateCw size={13} aria-hidden="true" />
            Reprendre fichiers et e-mails
          </button>
        </div>
        <p className="text-sm text-gray-500 mt-0.5">
          Signalements des contenus publics (DSA) : TheResto décide de masquer ou non, avec un exposé des motifs envoyé à
          l&apos;auteur. Jamais d&apos;action automatique ; l&apos;identité d&apos;un signaleur ne s&apos;affiche qu&apos;à la demande.
        </p>
        {restaurantId && (
          <p className="text-sm text-gray-700 mt-2" data-testid="moderation-restaurant-filter">
            Contenus d&apos;
            <NextLink href={`/restaurants/${restaurantId}`} className="text-[#FF6B35] hover:underline">un restaurant</NextLink>
            {' · '}
            <NextLink href={allRestaurantsHref} className="text-gray-500 hover:underline">Tous les restaurants</NextLink>
          </p>
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Onglets de la modération">
            {TABS.map((t) => (
              <button
                key={t.value}
                ref={(el) => {
                  tabRefs.current[t.value] = el;
                }}
                id={tabId(t.value)}
                type="button"
                role="tab"
                aria-selected={tab === t.value}
                aria-controls={panelId}
                tabIndex={tab === t.value ? 0 : -1}
                onKeyDown={onTabKeyDown}
                onClick={() => selectTab(t.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-1.5 ${
                  tab === t.value ? 'bg-[#FF6B35] text-white' : 'text-gray-600 bg-gray-50 hover:bg-gray-100'
                }`}
              >
                {t.label}
                {t.value === 'open' && open.total > 0 && (
                  <span
                    data-urgent={open.hasUrgent ? 'true' : 'false'}
                    className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full ${
                      open.hasUrgent ? 'bg-red-500 text-white' : 'bg-gray-200 text-gray-700'
                    }`}
                  >
                    <span aria-hidden="true">{open.total > 99 ? '99+' : open.total}</span>
                    <span className="sr-only">
                      {open.hasUrgent ? `${open.total} à traiter, dont au moins un urgent` : `${open.total} à traiter`}
                    </span>
                  </span>
                )}
                {t.value === 'review' && reviewCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-gray-200 text-gray-700">
                    <span aria-hidden="true">{reviewCount > 99 ? '99+' : reviewCount}</span>
                    <span className="sr-only">{`${reviewCount} à revoir`}</span>
                  </span>
                )}
                {t.value === 'appeals' && appealCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-gray-200 text-gray-700">
                    <span aria-hidden="true">{appealCount > 99 ? '99+' : appealCount}</span>
                    <span className="sr-only">
                      {`${appealCount} ${appealCount > 1 ? 'contestations' : 'contestation'} à examiner`}
                    </span>
                  </span>
                )}
              </button>
            ))}
          </div>

          {(tab === 'open' || tab === 'history') && (
            <div className="flex flex-wrap items-center gap-2">
              {tab === 'history' && (
                <>
                  <label htmlFor={outcomeId} className="text-xs text-gray-500">Résultat</label>
                  <select
                    id={outcomeId}
                    value={outcome ? OUTCOME_FILTER_PARAMS[outcome] : ''}
                    onChange={(e) => selectOutcome(outcomeFilterFromParam(e.target.value))}
                    className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
                  >
                    <option value="">Tous</option>
                    {HISTORY_OUTCOMES.map((o) => (
                      <option key={o} value={OUTCOME_FILTER_PARAMS[o]}>{OUTCOME_FILTER_LABELS[o]}</option>
                    ))}
                  </select>
                </>
              )}
              <label htmlFor={kindId} className="text-xs text-gray-500">Type</label>
              <select
                id={kindId}
                value={kind ?? ''}
                onChange={(e) => selectKind(isTargetKind(e.target.value) ? e.target.value : null)}
                className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
              >
                <option value="">Tous</option>
                {TARGET_KINDS.map((k) => (
                  <option key={k} value={k}>{TARGET_KIND_LABELS[k]}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div role="tabpanel" id={panelId} aria-labelledby={tabId(tab)}>
          {tab === 'open' && (
            <ContentModerationQueue key={listKey} kind={kind} restaurantId={restaurantId} onOpen={setSelected} />
          )}
          {tab === 'review' && (
            <ContentModerationReviewList key={restaurantId ?? 'all'} restaurantId={restaurantId} onOpen={setSelected} />
          )}
          {tab === 'history' && (
            <ContentModerationHistory
              key={historyKey}
              kind={kind}
              restaurantId={restaurantId}
              outcome={outcome}
              onOpen={setSelected}
            />
          )}
          {tab === 'appeals' && <ContentModerationAppeals onOpen={setSelectedAppeal} />}
        </div>
      </div>

      {selected && (
        <ContentModerationTargetDialog
          key={`${selected.kind}:${selected.id}:${selected.key}`}
          target={selected}
          onClose={() => setSelected(null)}
        />
      )}

      {selectedAppeal && (
        <ContentModerationAppealDialog
          key={selectedAppeal}
          appealId={selectedAppeal}
          onClose={() => setSelectedAppeal(null)}
          onOpenTarget={(target) => {
            setSelectedAppeal(null);
            setSelected(target);
          }}
        />
      )}

      {retrying && (
        <ContentModerationConfirmModal
          title="Reprendre fichiers et e-mails"
          warning={RETRY_WARNING}
          confirmLabel="Reprendre"
          onConfirm={async (totpCode) => {
            await retry.mutateAsync({ totpCode });
          }}
          onClose={() => setRetrying(false)}
        />
      )}
    </div>
  );
}
