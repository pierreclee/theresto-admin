'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { ListingForm } from '@/components/listings/ListingForm';
import { useToast } from '@/components/shared/Toaster';
import { useSaveListing } from '@/lib/hooks/useListings';
import { actionErrorMessage } from '@/lib/api/actionResult';
import type { ListingInput } from '@/lib/types/listings';

/** Création d'une fiche à la main ; photos et carte s'ajoutent ensuite, sur la fiche (son dossier n'existe qu'après). */
export default function NewListingPage() {
  const router = useRouter();
  const save = useSaveListing();
  const toast = useToast();

  const onSubmit = async (input: ListingInput) => {
    try {
      const { id } = await save.mutateAsync(input);
      toast('Fiche créée : ajoutez maintenant photos et carte');
      router.push(`/listings/${id}`);
    } catch (e) {
      throw new Error(actionErrorMessage(e, 'Enregistrement impossible. Réessayez.'));
    }
  };

  return (
    <div className="space-y-5">
      <Link href="/listings" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-700">
        <ChevronLeft size={15} />
        Retour aux fiches
      </Link>
      <div>
        <h2 className="text-xl font-bold text-gray-900">Nouvelle fiche</h2>
        <p className="text-sm text-gray-500 mt-0.5">
          Informations publiques seulement. Photos et carte s’ajoutent une fois la fiche enregistrée.
        </p>
      </div>
      <ListingForm onSubmit={onSubmit} />
    </div>
  );
}
