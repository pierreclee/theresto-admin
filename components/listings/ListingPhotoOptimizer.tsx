'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ImageDown } from 'lucide-react';
import { ListingTotpModal } from '@/components/listings/ListingTotpModal';
import { listListingsAction, replaceListingPhotoAction } from '@/lib/actions/listings';
import { actionErrorMessage, unwrapAction } from '@/lib/api/actionResult';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { compressImage } from '@/lib/listings/compressImage';
import {
  formatMegabytes, formatSummary, listingPhotoRefs, summarizeOutcomes, type PhotoOutcome,
} from '@/lib/listings/photoOptimization';
import {
  fetchPublicImage, findPhotosToOptimize, optimizeListingPhotos, probePhotoInBrowser,
  type OptimizerDeps, type PhotoCandidate,
} from '@/lib/listings/runPhotoOptimization';
import { uploadListingFile } from '@/lib/listings/uploadListingFile';
import { getClientEnvironment } from '@/lib/supabase/client';
import { getSupabaseCredentials } from '@/lib/supabase/config';
import type { Listing } from '@/lib/types/listings';

export interface PhotoOptimizerDeps extends OptimizerDeps {
  loadListings: () => Promise<Listing[]>;
  supabaseUrl: () => string;
  verifyTotp: (code: string) => Promise<void>;
}

const defaultDeps: PhotoOptimizerDeps = {
  // Lecture journalisée (list_listings), une fois à l'ouverture de la page.
  loadListings: () => unwrapAction(listListingsAction({ status: 'listed' })),
  supabaseUrl: () => getSupabaseCredentials(getClientEnvironment()).url,
  verifyTotp: verifyTotpCode,
  probe: probePhotoInBrowser,
  fetchImage: fetchPublicImage,
  compress: compressImage,
  upload: uploadListingFile,
  replace: replaceListingPhotoAction,
};

type Phase =
  | { kind: 'scanning'; done: number; total: number }
  | { kind: 'ready'; candidates: PhotoCandidate[]; unreadable: number; photos: number }
  | { kind: 'running'; done: number; total: number }
  | { kind: 'done'; outcomes: PhotoOutcome[] }
  | { kind: 'error'; message: string };

const nf = new Intl.NumberFormat('fr-FR');

/**
 * Recompression des photos des fiches en ligne (jamais une fiche retirée, réclamée ni
 * partenaire ; jamais une URL externe) : photos de plus de 500 Ko ou de plus de 1 600 px,
 * traitées une par une dans le navigateur après un code TOTP. Les anciens fichiers restent
 * dans le bucket (aucune suppression de fichier de fiche côté admin).
 */
export function ListingPhotoOptimizer({ deps: overrides }: { deps?: Partial<PhotoOptimizerDeps> }) {
  const depsRef = useRef<PhotoOptimizerDeps>({ ...defaultDeps, ...overrides });
  const [phase, setPhase] = useState<Phase>({ kind: 'scanning', done: 0, total: 0 });
  const [askCode, setAskCode] = useState<'start' | 'renew' | null>(null);
  const renewRef = useRef<((ok: boolean) => void) | null>(null);

  const scan = useCallback(async () => {
    const deps = depsRef.current;
    setPhase({ kind: 'scanning', done: 0, total: 0 });
    try {
      const listings = await deps.loadListings();
      const refs = listingPhotoRefs(listings, deps.supabaseUrl());
      setPhase({ kind: 'scanning', done: 0, total: refs.length });
      const { candidates, unreadable } = await findPhotosToOptimize(
        refs, deps.probe, (done, total) => setPhase({ kind: 'scanning', done, total }),
      );
      setPhase({ kind: 'ready', candidates, unreadable, photos: refs.length });
    } catch (e) {
      setPhase({ kind: 'error', message: actionErrorMessage(e, 'Impossible de lire les fiches. Rechargez la page.') });
    }
  }, []);

  useEffect(() => {
    // Analyse lancée à l'ouverture de la page (setState après l'attente seulement).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void scan();
  }, [scan]);

  const run = async (candidates: PhotoCandidate[]) => {
    const deps = depsRef.current;
    setPhase({ kind: 'running', done: 0, total: candidates.length });
    const outcomes = await optimizeListingPhotos(candidates, {
      ...deps,
      requestNewCode: () => new Promise<boolean>((resolve) => {
        renewRef.current = resolve;
        setAskCode('renew');
      }),
    }, (done, total) => setPhase({ kind: 'running', done, total }));
    setPhase({ kind: 'done', outcomes });
  };

  const closeCodeModal = () => {
    if (askCode === 'renew') renewRef.current?.(false);
    renewRef.current = null;
    setAskCode(null);
  };

  const confirmCode = async (code: string) => {
    await depsRef.current.verifyTotp(code);
    if (askCode === 'renew') {
      const resolve = renewRef.current;
      renewRef.current = null;
      setAskCode(null);
      resolve?.(true);
      return;
    }
    setAskCode(null);
    if (phase.kind === 'ready') void run(phase.candidates);
  };

  return (
    <div className="space-y-4">
      {phase.kind === 'scanning' && (
        <p className="text-sm text-gray-500" role="status">
          {phase.total ? `Analyse des photos… ${nf.format(phase.done)} / ${nf.format(phase.total)}` : 'Lecture des fiches…'}
        </p>
      )}

      {phase.kind === 'error' && (
        <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm flex items-center gap-2" role="alert">
          <AlertTriangle size={15} />
          {phase.message}
        </div>
      )}

      {phase.kind === 'ready' && (
        <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-3">
          {phase.candidates.length === 0 ? (
            <p className="text-sm text-gray-700 flex items-center gap-2">
              <CheckCircle2 size={16} className="text-green-600" />
              Aucune photo à optimiser ({nf.format(phase.photos)} photos analysées).
            </p>
          ) : (
            <>
              <p className="text-sm font-medium text-gray-900">
                {nf.format(phase.candidates.length)} {phase.candidates.length > 1 ? 'photos' : 'photo'} à optimiser
                {' '}({formatMegabytes(phase.candidates.reduce((n, c) => n + c.bytes, 0))})
              </p>
              <p className="text-xs text-gray-500">
                Photos de plus de 500 Ko ou de plus de 1 600 px, sur {nf.format(phase.photos)} photos des fiches en ligne.
                Chacune est réduite, déposée comme nouveau fichier, puis remplacée sur sa fiche à la même place.
                Les anciens fichiers restent dans le stockage.
              </p>
              <button
                type="button"
                onClick={() => setAskCode('start')}
                className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg"
              >
                <ImageDown size={15} />
                Optimiser les photos
              </button>
            </>
          )}
          {phase.unreadable > 0 && (
            <p className="text-xs text-orange-600">
              {nf.format(phase.unreadable)} {phase.unreadable > 1 ? 'photos illisibles laissées' : 'photo illisible laissée'} de côté.
            </p>
          )}
        </div>
      )}

      {phase.kind === 'running' && (
        <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-2">
          <p className="text-sm font-medium text-gray-900" role="status">
            Optimisation en cours… {nf.format(phase.done)} / {nf.format(phase.total)}
          </p>
          <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
            <div className="h-full bg-[#FF6B35]" style={{ width: `${phase.total ? (phase.done / phase.total) * 100 : 0}%` }} />
          </div>
          <p className="text-xs text-gray-500">Gardez cette page ouverte jusqu’à la fin.</p>
        </div>
      )}

      {phase.kind === 'done' && <Results outcomes={phase.outcomes} onRescan={scan} />}

      {askCode && (
        <ListingTotpModal
          title={askCode === 'renew' ? 'Nouveau code requis' : 'Optimiser les photos'}
          warning={askCode === 'renew'
            ? 'Le code précédent a plus de 5 minutes : saisissez-en un nouveau pour continuer.'
            : 'Les photos des fiches en ligne seront remplacées par leur version réduite.'}
          confirmLabel={askCode === 'renew' ? 'Continuer' : 'Optimiser'}
          onConfirm={confirmCode}
          onClose={closeCodeModal}
        />
      )}
    </div>
  );
}

function Results({ outcomes, onRescan }: { outcomes: PhotoOutcome[]; onRescan: () => void }) {
  const summary = summarizeOutcomes(outcomes);
  const problems = outcomes.filter((o) => o.status !== 'optimized');
  return (
    <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-3">
      <p className="text-sm font-medium text-gray-900 flex items-center gap-2" role="status">
        <CheckCircle2 size={16} className="text-green-600" />
        {formatSummary(summary)}
      </p>
      {problems.length > 0 && (
        <ul className="text-xs space-y-1" aria-label="Photos non optimisées">
          {problems.map((o, i) => (
            <li key={i} className={o.status === 'failed' ? 'text-red-600' : 'text-gray-600'}>
              <Link href={`/listings/${o.ref.restaurantId}`} className="font-medium hover:underline">{o.ref.restaurantName}</Link>
              {' '}({o.ref.slot === 'main' ? 'photo principale' : `photo ${o.ref.index + 2}`}) :{' '}
              {o.status === 'failed' ? o.error : o.reason}
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={onRescan}
        className="px-3 py-2 text-sm font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50"
      >
        Analyser de nouveau
      </button>
    </div>
  );
}
