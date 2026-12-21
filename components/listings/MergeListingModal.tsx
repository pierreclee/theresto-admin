'use client';

// Fusion d'une fiche non partenaire dans un restaurant partenaire (admin_merge_listing, contrat :
// docs/features/restaurant-listings.md de l'app, « Fusion ») : audience additionnée, réclamations,
// redirections et favoris reportés, fiche retirée, son adresse redirigée vers le partenaire.
// Second facteur de moins de 5 min (useMergeListing).

import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { ListingTotpModal } from '@/components/listings/ListingTotpModal';
import { useMergeListing, usePartnerRestaurantSearch } from '@/lib/hooks/useListings';
import { actionErrorMessage } from '@/lib/api/actionResult';
import type { PartnerRestaurant } from '@/lib/actions/listings';

export const MERGE_WARNING =
  'L’audience de la fiche est ajoutée à celle du restaurant, puis la fiche est retirée et ses liens mènent au restaurant. Action définitive.';

export function MergeListingModal({
  listing,
  onClose,
  onMerged,
}: {
  listing: { id: string; name: string; address: string | null };
  onClose: () => void;
  /** Appelé après la fusion (la fiche est retirée). */
  onMerged?: (target: PartnerRestaurant) => void;
}) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [target, setTarget] = useState<PartnerRestaurant | null>(null);
  const merge = useMergeListing();
  const search = usePartnerRestaurantSearch(debounced);

  // Une ligne de journal par recherche : pas de requête à chaque touche.
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  const results = (search.data ?? []).filter((r) => r.id !== listing.id);

  return (
    <ListingTotpModal
      title="Fusionner avec un restaurant partenaire"
      warning={MERGE_WARNING}
      confirmLabel="Fusionner"
      danger
      confirmDisabled={!target}
      onClose={onClose}
      onConfirm={async (totpCode) => {
        if (!target) throw new Error('Choisissez le restaurant partenaire.');
        try {
          await merge.mutateAsync({ listingId: listing.id, targetId: target.id, totpCode });
        } catch (e) {
          throw new Error(actionErrorMessage(e, 'Fusion impossible.'));
        }
        onMerged?.(target);
      }}
    >
      <div className="space-y-3">
        <label className="block text-xs font-medium text-gray-600">
          Restaurant partenaire
          <span className="relative mt-1 block">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setTarget(null); }}
              placeholder="Nom du restaurant"
              className="w-full border border-gray-200 rounded-lg pl-8 pr-2.5 py-1.5 text-sm focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20"
            />
          </span>
        </label>

        {debounced.length >= 2 && (
          search.error ? (
            <p role="alert" className="text-xs text-red-600">{actionErrorMessage(search.error, 'Recherche impossible.')}</p>
          ) : search.isPending ? (
            <p className="text-xs text-gray-400">Recherche…</p>
          ) : results.length === 0 ? (
            <p className="text-xs text-gray-400">Aucun restaurant partenaire à ce nom.</p>
          ) : (
            <ul aria-label="Restaurants partenaires" className="max-h-48 overflow-y-auto divide-y divide-gray-50 border border-gray-100 rounded-lg">
              {results.map((r) => (
                <li key={r.id}>
                  <label className="flex items-start gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50">
                    <input
                      type="radio"
                      name="merge-target"
                      checked={target?.id === r.id}
                      onChange={() => setTarget(r)}
                      className="mt-1 accent-[#FF6B35]"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium text-gray-900 break-words">{r.name}</span>
                      <span className="block text-xs text-gray-500 break-words">{r.address ?? '—'}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )
        )}

        {target && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs" aria-label="Fusion">
            <div className="p-2.5 rounded-lg bg-gray-50 border border-gray-100">
              <dt className="font-semibold text-gray-500 uppercase tracking-wide">Fiche (retirée)</dt>
              <dd className="mt-1 text-gray-900 font-medium break-words">{listing.name}</dd>
              <dd className="text-gray-500 break-words">{listing.address ?? '—'}</dd>
            </div>
            <div className="p-2.5 rounded-lg bg-orange-50 border border-orange-100">
              <dt className="font-semibold text-gray-500 uppercase tracking-wide">Restaurant partenaire (gardé)</dt>
              <dd className="mt-1 text-gray-900 font-medium break-words">{target.name}</dd>
              <dd className="text-gray-500 break-words">{target.address ?? '—'}</dd>
            </div>
          </dl>
        )}
      </div>
    </ListingTotpModal>
  );
}
