'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Download, FileUp } from 'lucide-react';
import { ImportPreview } from '@/components/listings/ImportPreview';
import { ListingTotpModal } from '@/components/listings/ListingTotpModal';
import { useToast } from '@/components/shared/Toaster';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { listingKeys } from '@/lib/hooks/useListings';
import {
  analyzeListingImport, applyListingImport, coordinatesOf, importableCount, importSummary,
  LISTING_CSV_MAX_ROWS, LISTING_IMPORT_TEMPLATE_PATH, readCsvFile,
  type ImportAnalysis, type ImportCoordinates, type ImportResult,
} from '@/lib/listings/listingImport';

/** Message d'un refus de listing-import pour l'écran. */
function refusalMessage(code: string | undefined, error: string, fallback: string): string {
  if (code === 'unauthenticated') return 'Session expirée. Reconnectez-vous puis réessayez.';
  if (code === 'permission-denied') return 'Second facteur trop ancien ou accès refusé : reconnectez-vous puis réessayez.';
  return error || fallback;
}

/**
 * Import CSV des fiches non partenaires : choix du fichier, analyse (aucune écriture, adresses
 * géocodées), aperçu, puis import des lignes à créer ou à mettre à jour après un code TOTP.
 * Le fichier part directement du navigateur vers l'Edge Function listing-import (2 Mo au plus).
 */
export default function ListingImportPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [csv, setCsv] = useState('');
  const [fileError, setFileError] = useState('');
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  // Positions déjà trouvées pour ce fichier : une nouvelle analyse ne géocode que le reste.
  const [coordinates, setCoordinates] = useState<ImportCoordinates>({});
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const onFile = async (file: File | undefined) => {
    setAnalysis(null);
    setResult(null);
    setAnalyzeError('');
    setCoordinates({});
    setCsv('');
    setFileName(file?.name ?? '');
    setFileError('');
    if (!file) return;
    const read = await readCsvFile(file);
    if (read.ok) setCsv(read.csv);
    else setFileError(read.error);
  };

  const analyze = async () => {
    if (!csv || analyzing) return;
    setAnalyzing(true);
    setAnalyzeError('');
    setResult(null);
    try {
      const r = await analyzeListingImport(csv, Object.keys(coordinates).length ? coordinates : undefined);
      if (!r.ok) {
        setAnalyzeError(refusalMessage(r.code, r.error, 'Analyse impossible. Réessayez.'));
        return;
      }
      setAnalysis(r.data);
      setCoordinates((prev) => ({ ...prev, ...coordinatesOf(r.data.rows) }));
    } finally {
      setAnalyzing(false);
    }
  };

  const apply = async (totpCode: string) => {
    if (!analysis) return;
    await verifyTotpCode(totpCode);
    const r = await applyListingImport(csv, { ...coordinates, ...coordinatesOf(analysis.rows) });
    if (!r.ok) {
      // Lot refusé : les lots précédents sont écrits ; la liste est relue quand même.
      if (r.details) void queryClient.invalidateQueries({ queryKey: listingKeys.all });
      throw new Error(refusalMessage(r.code, r.error, 'Import impossible. Réessayez.'));
    }
    setResult(r.data);
    setAnalysis(null);
    void queryClient.invalidateQueries({ queryKey: listingKeys.all });
    toast(importSummary(r.data));
  };

  const importable = analysis ? importableCount(analysis.counts) : 0;

  return (
    <div className="space-y-5">
      <Link href="/listings" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-700">
        <ChevronLeft size={15} />
        Retour aux fiches
      </Link>
      <div>
        <h2 className="text-xl font-bold text-gray-900">Importer des fiches</h2>
        <p className="text-sm text-gray-500 mt-0.5">
          Fichier CSV en UTF-8, séparateur point-virgule, {LISTING_CSV_MAX_ROWS} lignes et 2 Mo au plus.
          Une référence déjà importée met sa fiche à jour. Photos et cartes s’ajoutent ensuite, fiche par fiche.
        </p>
      </div>

      <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            aria-label="Fichier CSV"
            onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={analyzing}
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50"
          >
            <FileUp size={15} />
            Choisir un fichier
          </button>
          <span className="text-sm text-gray-500 truncate max-w-xs">{fileName || 'Aucun fichier choisi'}</span>
          <a
            href={LISTING_IMPORT_TEMPLATE_PATH}
            download
            className="flex items-center gap-1.5 text-sm text-[#FF6B35] hover:underline sm:ml-auto"
          >
            <Download size={15} />
            Télécharger le modèle
          </a>
        </div>
        {fileError && (
          <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{fileError}</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={analyze}
            disabled={!csv || analyzing}
            className="px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg disabled:opacity-40"
          >
            {analyzing ? 'Analyse en cours…' : analysis ? 'Relancer l’analyse' : 'Analyser'}
          </button>
          {analyzing && (
            <span className="text-xs text-gray-500">
              Recherche des adresses, jusqu’à une minute. Rien n’est encore enregistré.
            </span>
          )}
        </div>
        {analyzeError && (
          <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{analyzeError}</p>
        )}
      </div>

      {result && (
        <div className="p-4 rounded-xl bg-green-50 border border-green-100 text-sm text-green-800 space-y-1">
          <p className="font-semibold">Import terminé : {importSummary(result)}.</p>
          {result.skipped.length > 0 && (
            <p className="text-xs">Ignorées (fiche retirée ou devenue partenaire) : {result.skipped.join(', ')}</p>
          )}
          {result.errors.length > 0 && (
            <p className="text-xs">En conflit, non importées : {result.errors.join(', ')}</p>
          )}
          <Link href="/listings" className="inline-block text-[#FF6B35] font-medium hover:underline">
            Voir les fiches
          </Link>
        </div>
      )}

      {analysis && <ImportPreview analysis={analysis} onImport={() => setConfirming(true)} busy={analyzing} />}

      {confirming && analysis && (
        <ListingTotpModal
          title={`Importer ${importable} fiche${importable > 1 ? 's' : ''}`}
          warning="Les fiches créées sont publiées dans l’App ; une fiche mise à jour reprend les valeurs du fichier (une cellule vide efface la valeur)."
          confirmLabel="Importer"
          onClose={() => setConfirming(false)}
          onConfirm={apply}
        />
      )}
    </div>
  );
}
