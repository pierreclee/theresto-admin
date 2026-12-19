'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ExternalLink, GitMerge, RotateCcw, Trash2, UserPlus } from 'lucide-react';
import { Badge } from '@/components/shared/Badge';
import { Loading } from '@/components/shared/Loading';
import { useToast } from '@/components/shared/Toaster';
import { ListingForm } from '@/components/listings/ListingForm';
import { ListingAudiencePanel } from '@/components/listings/ListingAudiencePanel';
import { ListingTotpModal } from '@/components/listings/ListingTotpModal';
import { MergeListingModal } from '@/components/listings/MergeListingModal';
import { InviteListingOwner } from '@/components/listings/InviteListingOwner';
import { ListingMenuImport } from '@/components/listings/ListingMenuImport';
import {
  useDelistListing, useListing, useRefreshListing, useReleaseClaimedListing, useSaveListing,
} from '@/lib/hooks/useListings';
import { actionErrorMessage } from '@/lib/api/actionResult';
import {
  CLAIM_STATUS_LABELS,
  CLAIMED_STATUSES,
  isPublicListing,
  LISTING_STATUS_LABELS,
  listingAppUrl,
  shortDate,
} from '@/lib/listings/listingDisplay';
import { getClientEnvironment } from '@/lib/supabase/client';
import type { ListingInput } from '@/lib/types/listings';

export default function ListingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, isPending, error } = useListing(id);
  const save = useSaveListing();
  const delist = useDelistListing();
  const release = useReleaseClaimedListing();
  const toast = useToast();
  const refreshListing = useRefreshListing();
  const [confirm, setConfirm] = useState<'delist' | 'release' | 'merge' | 'invite' | null>(null);
  // Le formulaire n'est remonté (valeurs relues du serveur) qu'après une sauvegarde faite ici :
  // jamais sur une autre relecture, qui effacerait une saisie en cours.
  const [formVersion, setFormVersion] = useState(0);

  const back = (
    <Link href="/listings" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-700">
      <ChevronLeft size={15} />
      Retour aux fiches
    </Link>
  );

  if (isPending) return <Loading />;
  if (error || !data) {
    return (
      <div className="space-y-4">
        {back}
        <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm">
          {actionErrorMessage(error, 'Impossible de charger cette fiche.')}
        </div>
      </div>
    );
  }

  const { listing, claims } = data;
  const status = LISTING_STATUS_LABELS[listing.approval_status];
  const editable = listing.approval_status === 'listed';
  const claimed = CLAIMED_STATUSES.includes(listing.approval_status);
  const isPublic = isPublicListing(listing.approval_status);

  const onSubmit = async (input: ListingInput) => {
    try {
      // La mutation attend la relecture de la fiche avant de rendre la main (invalidateQueries).
      await save.mutateAsync(input);
      setFormVersion((v) => v + 1);
      toast('Fiche enregistrée');
    } catch (e) {
      throw new Error(actionErrorMessage(e, 'Enregistrement impossible. Réessayez.'));
    }
  };

  return (
    <div className="space-y-5">
      {back}

      <div className="bg-white rounded-xl border border-gray-100 p-4 sm:p-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-gray-900 break-words">{listing.name}</h2>
            <Badge label={status.label} variant={status.variant} />
          </div>
          <p className="text-sm text-gray-500 break-words">{listing.address ?? '—'}</p>
          {isPublic && listing.slug && (
            <a
              href={listingAppUrl(listing.slug, getClientEnvironment())}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm text-[#FF6B35] hover:underline"
            >
              Voir dans l’App
              <ExternalLink size={13} />
            </a>
          )}
          <Link
            href={`/listings/removals?fiche=${listing.id}`}
            className="block text-xs text-gray-500 hover:text-[#FF6B35] hover:underline"
          >
            Demandes de retrait de cette fiche
          </Link>
          {listing.approval_status === 'delisted' && listing.delisted_at && (
            <p className="text-xs text-gray-400">Retirée le {shortDate(listing.delisted_at)} : nom, adresse, position et référence gardés 3 ans (opposition au réimport).</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && (
            <>
              <button
                type="button"
                onClick={() => setConfirm('invite')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg"
              >
                <UserPlus size={13} />
                Inviter le restaurateur
              </button>
              <button
                type="button"
                onClick={() => setConfirm('merge')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50"
              >
                <GitMerge size={13} />
                Fusionner avec un restaurant partenaire
              </button>
              <button
                type="button"
                onClick={() => setConfirm('delist')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-600 border border-red-100 rounded-lg hover:bg-red-50"
              >
                <Trash2 size={13} />
                Retirer la fiche
              </button>
            </>
          )}
          {claimed && (
            <button
              type="button"
              onClick={() => setConfirm('release')}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50"
            >
              <RotateCcw size={13} />
              Rendre à la liste
            </button>
          )}
        </div>
      </div>

      {!editable && (
        <p className="text-sm text-gray-600 bg-gray-50 border border-gray-100 rounded-lg px-4 py-3">
          Cette fiche n’est plus modifiable (restaurant en cours d’inscription ou retiré).
          {claimed && ' Elle reste affichée dans l’App comme une fiche, sans réservation, jusqu’à l’approbation.'}
        </p>
      )}

      <ListingForm
        key={formVersion}
        initial={listing}
        restaurantId={listing.id}
        readOnly={!editable}
        onSubmit={onSubmit}
      />

      {editable && <ListingMenuImport restaurantId={listing.id} hasTheRestoMenu={listing.has_theresto_menu} />}

      {isPublic && <ListingAudiencePanel restaurantId={listing.id} canShareLink={editable} />}

      <section className="bg-white rounded-xl border border-gray-100 p-4 sm:p-5 space-y-3" aria-labelledby="listing-claims-title">
        <h3 id="listing-claims-title" className="text-sm font-semibold text-gray-900">Demandes d’espace rattachées</h3>
        {claims.length === 0 ? (
          <p className="text-xs text-gray-400">Aucune demande pour cette fiche.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-400 border-b border-gray-50">
                  <th className="py-2 pr-4 font-medium">Statut</th>
                  <th className="py-2 pr-4 font-medium">Date</th>
                  <th className="py-2 pr-4 font-medium">Restaurant indiqué</th>
                  <th className="py-2 pr-4 font-medium">Ville</th>
                  <th className="py-2 font-medium"><span className="sr-only">Inviter</span></th>
                </tr>
              </thead>
              <tbody>
                {claims.map((c) => (
                  <tr key={c.id} className="border-b border-gray-50 last:border-0">
                    <td className="py-2 pr-4">{CLAIM_STATUS_LABELS[c.status] ?? c.status}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{shortDate(c.created_at)}</td>
                    <td className="py-2 pr-4">{c.restaurant_name}</td>
                    <td className="py-2 pr-4">{c.city}</td>
                    <td className="py-2 text-right whitespace-nowrap">
                      {/* L'adresse du compte n'est lue que sur la page des demandes (journalisée là). */}
                      {c.status === 'pending' && editable && (
                        <Link href="/access-requests" className="text-xs font-medium text-[#FF6B35] hover:underline">
                          Inviter depuis les demandes
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {confirm === 'delist' && (
        <ListingTotpModal
          title="Retirer la fiche"
          warning="La fiche disparaît de l’App. Téléphone, liens, notes, photos, carte, horaires et audience sont effacés ; nom, adresse, position et référence sont gardés 3 ans pour ne pas la réimporter."
          confirmLabel="Retirer la fiche"
          danger
          onClose={() => setConfirm(null)}
          onConfirm={async (totpCode) => {
            try {
              await delist.mutateAsync({ id: listing.id, totpCode });
              toast('Fiche retirée');
            } catch (e) {
              throw new Error(actionErrorMessage(e, 'Retrait impossible.'));
            }
          }}
        />
      )}
      {confirm === 'invite' && (
        <InviteListingOwner
          listing={{ id: listing.id, name: listing.name }}
          onClose={() => setConfirm(null)}
          onInvited={() => refreshListing(listing.id)}
        />
      )}
      {confirm === 'merge' && (
        <MergeListingModal
          listing={{ id: listing.id, name: listing.name, address: listing.address }}
          onClose={() => setConfirm(null)}
          onMerged={(target) => toast(`Fiche fusionnée avec « ${target.name} »`)}
        />
      )}
      {confirm === 'release' && (
        <ListingTotpModal
          title="Rendre à la liste"
          warning="La fiche redevient une fiche non partenaire avec sa vitrine d’origine ; le compte qui l’a réclamée en est délié et ce qu’il a ajouté est supprimé."
          confirmLabel="Rendre à la liste"
          danger
          onClose={() => setConfirm(null)}
          onConfirm={async (totpCode) => {
            try {
              await release.mutateAsync({ id: listing.id, totpCode });
              toast('Fiche rendue à la liste');
            } catch (e) {
              throw new Error(actionErrorMessage(e, 'Action impossible.'));
            }
          }}
        />
      )}
    </div>
  );
}
