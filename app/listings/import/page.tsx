'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Download, FileDown, FileUp, Pencil } from 'lucide-react';
import { ImportPreview, type ImportPreviewEditor } from '@/components/listings/ImportPreview';
import { ListingTotpModal } from '@/components/listings/ListingTotpModal';
import { useToast } from '@/components/shared/Toaster';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { listingKeys } from '@/lib/hooks/useListings';
import { downloadBlob } from '@/lib/links/browserFiles';
import type { CsvTable } from '@/lib/listings/csvTable';
import { fixesSummary } from '@/lib/listings/csvNormalize';
import { cellAt, correctedFileName, headerOf, prepareImportCsv, setCell } from '@/lib/listings/importEdits';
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
 * À la lecture, les valeurs écrites par Excel (dates, nombres d'avis, notes, liens) sont mises
 * au bon format et le CSV réécrit (importEdits) : c'est lui qui est analysé, corrigé ligne par
 * ligne dans l'aperçu, téléchargé et importé.
 */
export default function ListingImportPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [csv, setCsv] = useState('');
  // Table du CSV réécrit (null : fichier envoyé tel quel), valeurs corrigées à la lecture.
  const [table, setTable] = useState<CsvTable | null>(null);
  const [fixes, setFixes] = useState('');
  // Lignes corrigées dans l'aperçu depuis la dernière analyse : l'import attend une nouvelle analyse.
  const [editedLines, setEditedLines] = useState<number[]>([]);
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
    setTable(null);
    setFixes('');
    setEditedLines([]);
    setFileName(file?.name ?? '');
    setFileError('');
    if (!file) return;
    const read = await readCsvFile(file);
    if (!read.ok) {
      setFileError(read.error);
      return;
    }
    const prepared = prepareImportCsv(read.csv);
    setCsv(prepared.csv);
    setTable(prepared.table);
    setFixes(fixesSummary(prepared.fixes));
  };

  const editor: ImportPreviewEditor | undefined = table ? {
    header: headerOf(table),
    cellOf: (line, column) => cellAt(table, line, column),
    onCommit: (line, column, value) => {
      const next = setCell(table, line, column, value);
      setTable(next.table);
      setCsv(next.csv);
      setEditedLines((prev) => (prev.includes(line) ? prev : [...prev, line]));
    },
  } : undefined;

  const downloadCorrected = () => {
    downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), correctedFileName(fileName));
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
      setEditedLines([]);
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
          Les dates, nombres d’avis, notes et liens écrits par Excel sont mis au bon format d’office ;
          une ligne refusée se corrige dans l’aperçu.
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
          {csv && (
            <button
              type="button"
              onClick={downloadCorrected}
              className="flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900 hover:underline"
            >
              <FileDown size={15} />
              Télécharger le fichier corrigé
            </button>
          )}
          <a
            href={LISTING_IMPORT_TEMPLATE_PATH}
            download
            className="flex items-center gap-1.5 text-sm text-[#FF6B35] hover:underline sm:ml-auto"
          >
            <Download size={15} />
            Télécharger le modèle
          </a>
        </div>
        {fixes && <p className="text-xs text-gray-500">{fixes}</p>}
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

      {analysis && editedLines.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-orange-50 border border-orange-100">
          <p className="flex items-center gap-2 text-sm text-orange-800">
            <Pencil size={14} className="shrink-0" />
            {editedLines.length} ligne{editedLines.length > 1 ? 's' : ''} modifiée{editedLines.length > 1 ? 's' : ''}.
            Relancez l’analyse pour {editedLines.length > 1 ? 'les' : 'la'} vérifier.
          </p>
          <button
            type="button"
            onClick={analyze}
            disabled={analyzing}
            className="px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg disabled:opacity-40"
          >
            {analyzing ? 'Analyse en cours…' : 'Relancer l’analyse'}
          </button>
        </div>
      )}

      {analysis && (
        <ImportPreview
          analysis={analysis}
          onImport={() => setConfirming(true)}
          busy={analyzing}
          editor={editor}
          locked={editedLines.length > 0}
        />
      )}

      {confirming && analysis && editedLines.length === 0 && (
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
