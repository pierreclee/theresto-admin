'use client';

// Demandes de retrait des fiches non partenaires (contrat : docs/features/restaurant-listings.md
// de l'app, « Demandes de retrait »). Rien n'est retiré automatiquement : l'admin décide, avec un
// code TOTP de moins de 5 min. « Retirer la fiche » clôt toutes les demandes en attente de la
// fiche ; « Refuser » cette demande seule. La réponse au demandeur part par e-mail depuis la base
// (déclencheur trg_listing_removal_decided) : aucune adresse n'est lue ni affichée ici.

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ChevronLeft, Trash2, XCircle } from 'lucide-react';
import { Table } from '@/components/shared/Table';
import { Badge } from '@/components/shared/Badge';
import { useToast } from '@/components/shared/Toaster';
import { ListingTotpModal } from '@/components/listings/ListingTotpModal';
import { useDecideRemoval, useListingRemovals } from '@/lib/hooks/useListings';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { LISTING_STATUS_LABELS, REMOVAL_REASON_LABELS, shortDate } from '@/lib/listings/listingDisplay';
import type { ListingRemovalRequest, ListingRemovalStatus } from '@/lib/types/listings';

const TABS: { value: ListingRemovalStatus; label: string }[] = [
  { value: 'pending', label: 'À traiter' },
  { value: 'removed', label: 'Retirées' },
  { value: 'declined', label: 'Refusées' },
];

/** Motif d'un refus : 2 000 caractères au plus (admin_decide_listing_removal). */
const REASON_MAX = 2000;

type Decision = { request: ListingRemovalRequest; decision: 'removed' | 'declined' };

function tabClass(active: boolean) {
  return `px-3 py-1.5 text-sm font-medium rounded-lg whitespace-nowrap ${active ? 'bg-[#FF6B35] text-white' : 'text-gray-600 hover:bg-gray-100'}`;
}

export default function ListingRemovalsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-400 py-8 text-center">Chargement…</p>}>
      <RemovalsContent />
    </Suspense>
  );
}

/** Fiche retirée ou en ligne : la décision « Retirer » est permise (déjà retirée : demandes closes). */
const removable = (s: ListingRemovalRequest['restaurant_status']) => s === 'listed' || s === 'delisted';

function RemovalsContent() {
  // `?fiche=<id>` (lien de la page d'une fiche) : demandes de cette seule fiche.
  const fiche = useSearchParams().get('fiche');
  const [status, setStatus] = useState<ListingRemovalStatus>('pending');
  const { data: allRows, isPending, error } = useListingRemovals(status);
  const data = allRows && fiche ? allRows.filter((r) => r.restaurant_id === fiche) : allRows;
  const decide = useDecideRemoval();
  const toast = useToast();
  const [dialog, setDialog] = useState<Decision | null>(null);
  const [reason, setReason] = useState('');

  const open = (request: ListingRemovalRequest, decision: Decision['decision']) => {
    setReason('');
    setDialog({ request, decision });
  };

  const columns = [
    {
      key: 'restaurant_name' as const,
      label: 'Fiche',
      render: (_: unknown, row: ListingRemovalRequest) => {
        const s = LISTING_STATUS_LABELS[row.restaurant_status];
        return (
          <span className="flex flex-wrap items-center gap-2">
            <Link href={`/listings/${row.restaurant_id}`} className="font-medium text-gray-900 hover:underline break-words">
              {row.restaurant_name}
            </Link>
            {row.restaurant_status !== 'listed' && s && <Badge size="sm" label={s.label} variant={s.variant} />}
          </span>
        );
      },
    },
    { key: 'reason' as const, label: 'Motif', render: (v: unknown) => REMOVAL_REASON_LABELS[v as ListingRemovalRequest['reason']] ?? 'Autre' },
    {
      key: 'has_contact' as const,
      label: 'Adresse de contact',
      render: (v: unknown) => (
        <span title={v ? undefined : 'Sans adresse saisie, la réponse part à l’adresse du compte demandeur s’il y en a un.'}>
          {v ? 'oui' : 'non'}
        </span>
      ),
    },
    {
      key: 'created_at' as const,
      label: 'Date',
      render: (_: unknown, row: ListingRemovalRequest) => (
        <span className="whitespace-nowrap">
          {shortDate(row.created_at)}
          {row.decided_at && <span className="block text-xs text-gray-400">décidée le {shortDate(row.decided_at)}</span>}
        </span>
      ),
    },
    ...(status === 'pending'
      ? [{
        key: 'id' as const,
        label: 'Décision',
        render: (_: unknown, row: ListingRemovalRequest) => (
          <span className="flex flex-wrap gap-1.5 justify-end">
            {removable(row.restaurant_status) && (
              <button
                type="button"
                onClick={() => open(row, 'removed')}
                aria-label={`Retirer la fiche ${row.restaurant_name}`}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg"
              >
                <Trash2 size={13} />
                Retirer la fiche
              </button>
            )}
            <button
              type="button"
              onClick={() => open(row, 'declined')}
              aria-label={`Refuser la demande pour ${row.restaurant_name}`}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg"
            >
              <XCircle size={13} />
              Refuser
            </button>
          </span>
        ),
      }]
      : []),
  ];

  return (
    <div className="space-y-5">
      <Link href="/listings" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-700">
        <ChevronLeft size={15} />
        Retour aux fiches
      </Link>

      <div>
        <h2 className="text-xl font-bold text-gray-900">Demandes de retrait</h2>
        <p className="text-sm text-gray-500 mt-0.5 max-w-2xl">
          Demandes faites depuis l’App pour retirer une fiche non partenaire (opposition). Réponse sous un mois : le
          demandeur reçoit la décision par e-mail. Une fiche réclamée ou devenue partenaire ne se retire pas d’ici :
          refusez la demande, ou rendez d’abord la fiche à la liste.
        </p>
      </div>

      {fiche && (
        <p className="text-sm text-gray-600">
          Demandes d’une seule fiche.{' '}
          <Link href="/listings/removals" className="text-[#FF6B35] hover:underline">Toutes les fiches</Link>
        </p>
      )}

      <div role="tablist" aria-label="Statut des demandes" className="flex gap-1 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t.value} type="button" role="tab" aria-selected={status === t.value} onClick={() => setStatus(t.value)} className={tabClass(status === t.value)}>
            {t.label}
          </button>
        ))}
      </div>

      <section className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        {error ? (
          <p role="alert" className="text-sm text-red-600 py-6 text-center">
            {actionErrorMessage(error, 'Impossible de charger les demandes.')}
          </p>
        ) : !isPending && (data ?? []).length === 0 ? (
          <p className="text-sm text-gray-500 py-6 text-center">Aucune demande.</p>
        ) : (
          <Table columns={columns} data={data ?? []} keyField="id" loading={isPending} />
        )}
      </section>
      {(allRows?.length ?? 0) >= 500 && <p className="text-xs text-gray-400">Liste limitée aux 500 demandes les plus récentes.</p>}

      {dialog?.decision === 'removed' && (
        <ListingTotpModal
          title="Retirer la fiche"
          warning={dialog.request.restaurant_status === 'delisted'
            ? 'La fiche est déjà retirée : les demandes en attente seront closes et le demandeur prévenu.'
            : "La fiche disparaît de l’App et toutes ses demandes en attente sont closes. Téléphone, liens, notes, photos, carte, horaires et audience sont effacés ; nom, adresse, position et référence sont gardés 3 ans pour ne pas la réimporter. Le demandeur est prévenu par e-mail."}
          confirmLabel="Retirer la fiche"
          danger
          onClose={() => setDialog(null)}
          onConfirm={async (totpCode) => {
            try {
              await decide.mutateAsync({ requestId: dialog.request.id, decision: 'removed', totpCode });
              toast('Fiche retirée');
            } catch (e) {
              throw new Error(actionErrorMessage(e, 'Décision impossible.'));
            }
          }}
        >
          <p className="text-sm text-gray-700">Fiche « {dialog.request.restaurant_name} ».</p>
        </ListingTotpModal>
      )}
      {dialog?.decision === 'declined' && (
        <ListingTotpModal
          title="Refuser la demande"
          confirmLabel="Refuser la demande"
          confirmDisabled={reason.trim().length > REASON_MAX}
          onClose={() => setDialog(null)}
          onConfirm={async (totpCode) => {
            try {
              const motive = reason.trim();
              await decide.mutateAsync({
                requestId: dialog.request.id, decision: 'declined', totpCode, ...(motive ? { reason: motive } : {}),
              });
              toast('Demande refusée');
            } catch (e) {
              throw new Error(actionErrorMessage(e, 'Décision impossible.'));
            }
          }}
        >
          <div className="space-y-2">
            <p className="text-sm text-gray-700">
              La fiche « {dialog.request.restaurant_name} » reste en ligne. Le demandeur reçoit la décision par e-mail,
              avec le contact rgpd@theresto.fr et son droit de saisir la CNIL.
            </p>
            <label className="block text-xs font-medium text-gray-600">
              Motif (facultatif)
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={4}
                maxLength={REASON_MAX + 200}
                className="mt-1 w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20"
              />
            </label>
            <p className="text-xs text-amber-700">
              Ce motif est envoyé tel quel au demandeur par e-mail : pas de donnée personnelle d’un tiers, pas de
              mention interne.
            </p>
            {reason.trim().length > REASON_MAX && (
              <p role="alert" className="text-xs text-red-600">Motif trop long (2 000 caractères au plus).</p>
            )}
          </div>
        </ListingTotpModal>
      )}
    </div>
  );
}
