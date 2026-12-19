'use client';

// « Inviter le restaurateur » depuis une fiche non partenaire : même choix que la page des
// demandes d'espace (invitation par e-mail ou parcours accompagné), avec la fiche liée. À
// l'étape 1 de l'onboarding, la fiche devient le restaurant du compte invité (contrat :
// docs/features/restaurant-listings.md de l'app, « Invitation liée à une fiche »).

import { useState } from 'react';
import { Handshake, Mail } from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { InviteRestaurantModal } from '@/components/restaurants/InviteRestaurantModal';
import { AccompaniedOnboardingModal } from '@/components/restaurants/AccompaniedOnboardingModal';
import type { LinkedListing } from '@/components/restaurants/LinkedListingNotice';

export function InviteListingOwner({
  listing,
  onClose,
  onInvited,
}: {
  listing: LinkedListing;
  onClose: () => void;
  onInvited?: () => void;
}) {
  const [mode, setMode] = useState<'choose' | 'email' | 'accompanied'>('choose');

  if (mode === 'email') return <InviteRestaurantModal onClose={onClose} onInvited={onInvited} listing={listing} />;
  if (mode === 'accompanied') return <AccompaniedOnboardingModal onClose={onClose} onInvited={onInvited} listing={listing} />;

  return (
    <Modal isOpen onClose={onClose} title="Inviter le restaurateur" size="sm">
      <div className="space-y-2">
        <p className="text-sm text-gray-600 mb-3">
          Invitation liée à la fiche « {listing.name ?? 'fiche non partenaire'} » : à son inscription, la fiche devient
          son restaurant. Vous saisirez son adresse e-mail à l’étape suivante.
        </p>
        <button
          type="button"
          onClick={() => setMode('email')}
          className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85f2d] rounded-xl transition-colors"
        >
          <Mail size={15} />
          Invitation par e-mail (7 jours)
        </button>
        <button
          type="button"
          onClick={() => setMode('accompanied')}
          className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#FF6B35] bg-white hover:bg-orange-50 border border-[#FF6B35]/40 rounded-xl transition-colors"
        >
          <Handshake size={15} />
          Parcours accompagné (2 heures, lien et QR code)
        </button>
      </div>
    </Modal>
  );
}
