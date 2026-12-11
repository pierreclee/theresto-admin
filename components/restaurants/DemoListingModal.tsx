'use client';

import { useState } from 'react';
import { Modal } from '@/components/shared/Modal';
import { useSetRestaurantDemo } from '@/lib/hooks/useRestaurants';
import { actionErrorMessage } from '@/lib/api/actionResult';

/**
 * Restaurant de démonstration (démo de prospection, compte des relecteurs des stores) : absent
 * de la liste, de la carte, des offres et du widget de l'App ; son Hub ne change pas.
 */
export function DemoListingModal({
  restaurantId,
  isDemo,
  onClose,
}: {
  restaurantId: string;
  isDemo: boolean;
  onClose: () => void;
}) {
  const setDemo = useSetRestaurantDemo();
  const [error, setError] = useState('');
  const next = !isDemo;

  const close = () => {
    if (setDemo.isPending) return;
    onClose();
  };

  const confirm = async () => {
    setError('');
    try {
      await setDemo.mutateAsync({ restaurantId, isDemo: next });
      onClose();
    } catch (e) {
      setError(actionErrorMessage(e, 'Impossible d’enregistrer le réglage. Réessayez.'));
    }
  };

  return (
    <Modal
      isOpen
      onClose={close}
      title={next ? 'Marquer comme restaurant de démo ?' : 'Remettre dans la vitrine ?'}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={close}
            disabled={setDemo.isPending}
            className="px-4 py-2 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={setDemo.isPending}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-[#FF6B35] hover:bg-[#e85d2a] disabled:opacity-50"
          >
            {setDemo.isPending ? 'Enregistrement…' : 'Confirmer'}
          </button>
        </div>
      }
    >
      {next ? (
        <p className="text-sm text-gray-700">
          Le restaurant disparaîtra de la liste, de la carte, des offres et du widget de l’App. Son
          Hub reste utilisable par son équipe, et un client qui y a déjà réservé retrouve sa réservation.
        </p>
      ) : (
        <p className="text-sm text-gray-700">
          Le restaurant redeviendra visible de tous les clients dans l’App et dans son widget, s’il
          est approuvé.
        </p>
      )}
      {error && <p role="alert" className="text-sm text-red-600 mt-3">{error}</p>}
    </Modal>
  );
}
