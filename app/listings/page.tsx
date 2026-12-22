'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, Flag, ImageDown, Plus, Search, Upload } from 'lucide-react';
import { Table } from '@/components/shared/Table';
import { Badge } from '@/components/shared/Badge';
import { PeriodTabs } from '@/components/shared/StatBars';
import { useAudienceRanking, useListings, useStaleListingRatings, type ListingsFilter } from '@/lib/hooks/useListings';
import { useNotifications } from '@/lib/hooks/useNotifications';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { formatPhone, LISTING_STATUS_LABELS, menuKindLabel, shortDate } from '@/lib/listings/listingDisplay';
import { isRatingDateOld, oldestRatingDate } from '@/lib/listings/listingFormValues';
import type { AudienceDays, AudienceRankingRow, Listing, StaleListingRatings } from '@/lib/types/listings';

const nf = new Intl.NumberFormat('fr-FR');
const STATUS_TABS: { value: Exclude<ListingsFilter, 'all'>; label: string }[] = [
  { value: 'listed', label: 'En ligne' },
  { value: 'pending', label: 'En cours d’inscription' },
  { value: 'delisted', label: 'Retirées' },
];
const PERIODS: readonly AudienceDays[] = [30, 90, 365];

function tabClass(active: boolean) {
  return `px-3 py-1.5 text-sm font-medium rounded-lg whitespace-nowrap ${active ? 'bg-[#FF6B35] text-white' : 'text-gray-600 hover:bg-gray-100'}`;
}

export default function ListingsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-400 py-8 text-center">Chargement…</p>}>
      <ListingsContent />
    </Suspense>
  );
}

function ListingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Lien de la cloche : fiches dont un relevé de note a plus de 6 mois (listing_ratings_stale).
  const staleOnly = searchParams.get('filtre') === 'notes';
  const [view, setView] = useState<'fiches' | 'audience'>(searchParams.get('vue') === 'audience' ? 'audience' : 'fiches');
  const [status, setStatus] = useState<Exclude<ListingsFilter, 'all'>>('listed');
  // Demandes de retrait en attente lues dans la cloche (déjà chargée, sans nouvelle lecture
  // journalisée) : somme des `count` des éléments listing_removal (un par fiche). Cloche coupée
  // ou en erreur : lien sans nombre.
  const feed = useNotifications().data;
  const pendingRemovals = feed
    ? feed.items.filter((i) => i.kind === 'listing_removal').reduce((n, i) => n + Math.max(1, i.count), 0)
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-gray-900">Fiches non partenaires</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Restaurants présentés dans l’App à partir d’informations publiques, sans réservation.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/listings/removals"
            className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium border rounded-lg ${
              pendingRemovals ? 'text-red-700 border-red-200 bg-red-50 hover:bg-red-100' : 'text-gray-700 border-gray-200 hover:bg-gray-50'
            }`}
          >
            <Flag size={15} />
            {pendingRemovals === null ? 'Demandes de retrait' : `Demandes de retrait (${pendingRemovals})`}
          </Link>
          <Link
            href="/listings/photos"
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50"
          >
            <ImageDown size={15} />
            Optimiser les photos
          </Link>
          <Link
            href="/listings/import"
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50"
          >
            <Upload size={15} />
            Importer un CSV
          </Link>
          <Link
            href="/listings/new"
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg"
          >
            <Plus size={15} />
            Nouvelle fiche
          </Link>
        </div>
      </div>

      <div role="tablist" aria-label="Vue" className="flex gap-1 border-b border-gray-100 pb-2">
        <button type="button" role="tab" aria-selected={view === 'fiches'} onClick={() => setView('fiches')} className={tabClass(view === 'fiches')}>
          Fiches
        </button>
        <button type="button" role="tab" aria-selected={view === 'audience'} onClick={() => setView('audience')} className={tabClass(view === 'audience')}>
          Audience
        </button>
      </div>

      {view === 'audience' ? (
        <AudienceRanking onOpen={(id) => router.push(`/listings/${id}`)} />
      ) : staleOnly ? (
        <StaleRatingsList onOpen={(id) => router.push(`/listings/${id}`)} />
      ) : (
        <>
          <div role="tablist" aria-label="Statut des fiches" className="flex gap-1 overflow-x-auto">
            {STATUS_TABS.map((t) => (
              <button key={t.value} type="button" role="tab" aria-selected={status === t.value} onClick={() => setStatus(t.value)} className={tabClass(status === t.value)}>
                {t.label}
              </button>
            ))}
          </div>
          <ListingsTable status={status} onOpen={(id) => router.push(`/listings/${id}`)} />
        </>
      )}
    </div>
  );
}

function listingColumns(showStatus: boolean) {
  return [
    {
      key: 'name' as const,
      label: 'Nom',
      render: (_: unknown, row: Listing) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-gray-900">{row.name}</span>
          {showStatus && <Badge size="sm" {...LISTING_STATUS_LABELS[row.approval_status]} />}
        </span>
      ),
    },
    { key: 'district' as const, label: 'Quartier', render: (v: unknown) => (v ? String(v) : '—') },
    { key: 'phone_number' as const, label: 'Téléphone', render: (v: unknown) => <span className="whitespace-nowrap">{formatPhone(v as string | null)}</span> },
    { key: 'menu_url' as const, label: 'Carte', render: (_: unknown, row: Listing) => menuKindLabel(row) },
    {
      key: 'external_ratings' as const,
      label: 'Notes',
      render: (_: unknown, row: Listing) => {
        const oldest = oldestRatingDate(row.external_ratings);
        if (!oldest) return <span className="text-gray-400">Aucune</span>;
        const old = isRatingDateOld(oldest);
        return (
          <span className={old ? 'text-orange-600 font-medium' : 'text-gray-600'} title={old ? 'Relevé de plus de 6 mois' : undefined}>
            {row.external_ratings.length} · relevé du {shortDate(oldest)}
          </span>
        );
      },
    },
    { key: 'listing_source' as const, label: 'Source', render: (v: unknown) => (v === 'csv' ? 'CSV' : v === 'manuel' ? 'Manuel' : '—') },
  ];
}

function ListingsTable({ status, onOpen }: { status: Exclude<ListingsFilter, 'all'>; onOpen: (id: string) => void }) {
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  const { data, isPending, error } = useListings(status, search);

  return (
    <div className="space-y-3">
      <div className="relative max-w-sm">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Rechercher par nom"
          aria-label="Rechercher par nom"
          className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20"
        />
      </div>
      {error ? (
        <ErrorBox message={actionErrorMessage(error, 'Impossible de charger les fiches.')} />
      ) : (
        <div className="bg-white rounded-xl border border-gray-100">
          <Table<Listing>
            columns={listingColumns(status === 'pending')}
            data={data ?? []}
            keyField="id"
            loading={isPending}
            onRowClick={(row) => onOpen(row.id)}
            minWidthClassName="min-w-[760px] lg:min-w-0"
          />
          {data && data.length >= 2000 && (
            <p className="px-5 py-3 text-xs text-gray-400 border-t border-gray-50">2 000 premières fiches : affinez la recherche.</p>
          )}
        </div>
      )}
    </div>
  );
}

function StaleRatingsList({ onOpen }: { onOpen: (id: string) => void }) {
  // Lignes de listing_ratings_stale telles quelles (toutes les fiches concernées, sans la limite de la liste).
  const { data, isPending, error } = useStaleListingRatings();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-orange-50 border border-orange-100 rounded-lg text-sm text-orange-800">
        <span>Fiches dont une note a été relevée il y a plus de 6 mois : relevez-la de nouveau ou retirez-la.</span>
        <Link href="/listings" className="font-medium underline">Voir toutes les fiches</Link>
      </div>
      {error ? (
        <ErrorBox message={actionErrorMessage(error, 'Impossible de charger les fiches.')} />
      ) : (
        <div className="bg-white rounded-xl border border-gray-100">
          <Table<StaleListingRatings>
            columns={[
              { key: 'name', label: 'Nom', render: (v) => <span className="font-medium text-gray-900">{String(v)}</span> },
              {
                key: 'oldest_captured_at',
                label: 'Relevé le plus ancien',
                render: (v) => <span className="text-orange-600 font-medium">{shortDate(v as string | null)}</span>,
              },
              { key: 'ratings', label: 'Notes', render: (v) => nf.format(Array.isArray(v) ? v.length : 0) },
            ]}
            data={data ?? []}
            keyField="restaurant_id"
            loading={isPending}
            onRowClick={(row) => onOpen(row.restaurant_id)}
            minWidthClassName="min-w-[480px] lg:min-w-0"
          />
        </div>
      )}
    </div>
  );
}

function AudienceRanking({ onOpen }: { onOpen: (id: string) => void }) {
  const [days, setDays] = useState<AudienceDays>(30);
  const { data, isPending, error } = useAudienceRanking(days);
  const num = (v: unknown) => <span className="tabular-nums">{nf.format(Number(v ?? 0))}</span>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-500">Fiches en ligne les plus vues (500 au plus).</p>
        <PeriodTabs value={days} onChange={setDays} options={PERIODS} />
      </div>
      {error ? (
        <ErrorBox message={actionErrorMessage(error, 'Impossible de charger le classement.')} />
      ) : (
        <div className="bg-white rounded-xl border border-gray-100">
          <Table<AudienceRankingRow>
            columns={[
              { key: 'name', label: 'Nom', render: (v) => <span className="font-medium text-gray-900">{String(v)}</span> },
              { key: 'district', label: 'Quartier', render: (v) => (v ? String(v) : '—') },
              { key: 'views', label: 'Visites', render: num },
              { key: 'impressions', label: 'Apparitions', render: num },
              { key: 'calls', label: 'Appels', render: num },
              { key: 'menu', label: 'Carte', render: num },
            ]}
            data={data ?? []}
            keyField="restaurant_id"
            loading={isPending}
            onRowClick={(row) => onOpen(row.restaurant_id)}
          />
        </div>
      )}
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm flex items-center gap-2">
      <AlertTriangle size={15} />
      {message}
    </div>
  );
}
