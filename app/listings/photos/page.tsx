'use client';

// Recompression des photos déjà déposées sur les fiches non partenaires en ligne (photos de plus
// de 500 Ko ou de plus de 1 600 px), dans le navigateur, après un code TOTP de moins de 5 min.

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { ListingPhotoOptimizer } from '@/components/listings/ListingPhotoOptimizer';

export default function ListingPhotosPage() {
  return (
    <div className="space-y-5">
      <div className="min-w-0">
        <Link href="/listings" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
          <ChevronLeft size={15} />
          Fiches non partenaires
        </Link>
        <h2 className="text-xl font-bold text-gray-900 mt-1">Optimiser les photos</h2>
        <p className="text-sm text-gray-500 mt-0.5">
          Photos des fiches en ligne réduites à 1 600 px et converties en WebP, sans métadonnées.
        </p>
      </div>
      <ListingPhotoOptimizer />
    </div>
  );
}
