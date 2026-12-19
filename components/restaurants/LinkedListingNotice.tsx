'use client';

import { Store } from 'lucide-react';

/** Fiche non partenaire liée à une invitation (contrat : docs/features/restaurant-listings.md de l'app). */
export interface LinkedListing {
  id: string;
  /** Nom de la fiche ; null s'il n'est pas connu. */
  name: string | null;
}

/**
 * Rappel affiché dans les fenêtres d'invitation : à l'étape 1 de l'onboarding, la fiche devient
 * le restaurant du compte invité (même adresse dans l'App, audience gardée).
 */
export function LinkedListingNotice({ listing }: { listing: LinkedListing }) {
  return (
    <p className="flex items-start gap-2 text-xs text-gray-700 bg-orange-50 border border-orange-100 rounded-lg px-3 py-2">
      <Store size={14} className="shrink-0 mt-0.5 text-[#FF6B35]" />
      <span>
        Invitation liée à la fiche « {listing.name ?? 'fiche non partenaire'} » : à son inscription, la fiche devient
        son restaurant (même adresse dans l’App, audience gardée). Elle reste affichée comme une fiche, sans
        réservation, jusqu’à l’approbation.
      </span>
    </p>
  );
}
