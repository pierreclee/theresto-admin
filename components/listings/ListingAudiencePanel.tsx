'use client';

import { useState } from 'react';
import { Copy, Link2 } from 'lucide-react';
import { DailyBars, PeriodTabs, Shares, type ShareEntry } from '@/components/shared/StatBars';
import { ListingTotpModal } from '@/components/listings/ListingTotpModal';
import { useToast } from '@/components/shared/Toaster';
import { useCreateAudienceLink, useListingAudience } from '@/lib/hooks/useListings';
import { actionErrorMessage } from '@/lib/api/actionResult';
import type { AudienceDays } from '@/lib/types/listings';

const nf = new Intl.NumberFormat('fr-FR');
const PERIODS: readonly AudienceDays[] = [30, 90, 365];

export const ORIGIN_LABELS: Record<string, string> = {
  home: 'Accueil', search_name: 'Recherche par nom', search_filter: 'Recherche par filtre', map: 'Carte',
  offers: 'Offres', direct: 'Lien direct',
};
export const PLATFORM_LABELS: Record<string, string> = { android: 'Android', ios: 'iPhone', web: 'Web' };
export const MENU_KIND_LABELS: Record<string, string> = { theresto: 'Carte TheResto', file: 'Fichier', link: 'Lien' };

/** Compteurs affichés en tête (claim_request = ouvertures de la feuille, jamais des « demandes »). */
const TILES: [string, string][] = [
  ['page_view', 'Visites de la fiche'],
  ['impressions', 'Apparitions (liste et carte)'],
  ['call_click', 'Appels'],
  ['menu_click', 'Ouvertures de la carte'],
  ['directions_click', 'Itinéraires'],
  ['website_click', 'Site web'],
  ['favorite_add', 'Ajouts aux favoris'],
  ['claim_request', 'Intérêt pour la réclamation'],
];

function entries(map: Record<string, number> | undefined): ShareEntry[] {
  return Object.entries(map ?? {}).filter(([, n]) => n > 0).map(([key, hits]) => ({ key, hits })).sort((a, b) => b.hits - a.hits);
}
const sum = (map: Record<string, number> | undefined) => Object.values(map ?? {}).reduce((a, b) => a + b, 0);

/** Date d'expiration lisible (« 18 janvier 2027 »). */
function longDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * Audience d'une fiche (admin_listing_audience, journalisée à chaque lecture) : compteurs,
 * visites et apparitions par jour (par semaine sur 365 jours), origine et plateforme des visites,
 * type de carte ouverte, comparaison au quartier (médiane réservée à l'admin), et lien signé de
 * 30 jours vers la page d'audience du Hub (à envoyer au restaurateur).
 */
export function ListingAudiencePanel({ restaurantId, canShareLink = true }: { restaurantId: string; canShareLink?: boolean }) {
  const [days, setDays] = useState<AudienceDays>(30);
  const { data, isPending, error } = useListingAudience(restaurantId, days);
  const createLink = useCreateAudienceLink();
  const toast = useToast();
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const unit = days === 365 ? 'semaine' : 'jour';

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      toast('Lien copié');
    } catch {
      toast('Copie impossible : sélectionnez le lien.', 'error');
    }
  };

  const totals = data?.totals ?? {};
  const value = (key: string) => (key === 'impressions'
    ? (totals.list_impression ?? 0) + (totals.map_impression ?? 0)
    : (totals[key] ?? 0));
  const n = data?.neighbourhood;

  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4 sm:p-5 space-y-5" aria-labelledby="listing-audience-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="listing-audience-title" className="text-sm font-semibold text-gray-900">Audience</h3>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodTabs value={days} onChange={setDays} options={PERIODS} />
          {canShareLink && (
            <button
              type="button"
              onClick={() => { setLink(null); setLinkOpen(true); }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-600 border border-gray-200 rounded-lg hover:text-[#FF6B35] hover:border-[#FF6B35]/30"
            >
              <Link2 size={13} />
              Lien de la page d’audience
            </button>
          )}
        </div>
      </div>

      {error ? (
        <p className="text-sm text-red-600">{actionErrorMessage(error, 'Impossible de charger l’audience.')}</p>
      ) : isPending || !data ? (
        <p className="text-sm text-gray-400">Chargement…</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {TILES.map(([key, label]) => (
              <div key={key} className="rounded-lg bg-gray-50 px-3 py-2.5">
                <dt className="text-[11px] text-gray-500">{label}</dt>
                <dd className="text-lg font-bold text-gray-900 tabular-nums">{nf.format(value(key))}</dd>
              </div>
            ))}
          </dl>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div>
              <h4 className="text-xs font-semibold text-gray-700 mb-2">Visites par {unit}</h4>
              <DailyBars
                points={data.series.map((s) => ({ day: s.start, value: s.views }))}
                unit={unit}
                valueLabel="visite(s)"
                ariaLabel={`Visites de la fiche par ${unit}`}
              />
            </div>
            <div>
              <h4 className="text-xs font-semibold text-gray-700 mb-2">Apparitions par {unit}</h4>
              <DailyBars
                points={data.series.map((s) => ({ day: s.start, value: s.impressions }))}
                unit={unit}
                valueLabel="apparition(s)"
                ariaLabel={`Apparitions dans la liste et sur la carte par ${unit}`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <Shares title="Origine des visites" entries={entries(data.byOrigin)} total={sum(data.byOrigin)} labelOf={(k) => ORIGIN_LABELS[k] ?? k} />
            <Shares title="Plateforme" entries={entries(data.byPlatform)} total={sum(data.byPlatform)} labelOf={(k) => PLATFORM_LABELS[k] ?? k} />
            <Shares title="Carte ouverte" entries={entries(data.byMenuKind)} total={sum(data.byMenuKind)} labelOf={(k) => MENU_KIND_LABELS[k] ?? k} />
          </div>

          <div className="text-sm text-gray-600 border-t border-gray-50 pt-4">
            <h4 className="text-xs font-semibold text-gray-700 mb-1">Comparaison au quartier</h4>
            {n && n.percentile !== null ? (
              <p>
                Plus consultée que {n.percentile} % des {nf.format(n.peers)} restaurants voisins
                {n.median !== null && <> ; médiane du quartier : {nf.format(n.median)} visite(s)</>}.
              </p>
            ) : (
              <p className="text-gray-400">Moins de 5 restaurants voisins : comparaison indisponible.</p>
            )}
          </div>
        </>
      )}

      {linkOpen && (
        <ListingTotpModal
          title="Lien de la page d’audience"
          warning="Lien valable 30 jours, sans connexion : toute personne qui le reçoit voit l’audience de la fiche."
          confirmLabel="Créer le lien"
          keepOpenOnSuccess
          onClose={() => setLinkOpen(false)}
          onConfirm={async (totpCode) => {
            try {
              setLink(await createLink.mutateAsync({ id: restaurantId, totpCode }));
            } catch (e) {
              throw new Error(actionErrorMessage(e, 'Création du lien impossible.'));
            }
          }}
        >
          {link && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input readOnly value={link.url} aria-label="Adresse du lien" onFocus={(e) => e.target.select()} className="flex-1 min-w-0 border border-gray-200 rounded-lg px-3 py-2 text-xs font-mono" />
                <button type="button" onClick={copy} className="flex items-center gap-1 px-3 py-2 text-xs font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg">
                  <Copy size={13} />
                  Copier
                </button>
              </div>
              <p className="text-xs text-gray-500">Expire le {longDate(link.expiresAt)}.</p>
            </div>
          )}
        </ListingTotpModal>
      )}
    </section>
  );
}
