'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Table } from '@/components/shared/Table';
import { Badge } from '@/components/shared/Badge';
import { ImportRowEditor } from '@/components/listings/ImportRowEditor';
import {
  importableCount, type ImportAction, type ImportAnalysis, type ImportRow,
} from '@/lib/listings/listingImport';

const ACTION_LABELS: Record<ImportAction, string> = {
  create: 'À créer',
  update: 'À mettre à jour',
  blocked: 'Bloquée',
  invalid: 'Invalide',
};

const ACTION_VARIANTS: Record<ImportAction, 'success' | 'primary' | 'gray' | 'error'> = {
  create: 'success',
  update: 'primary',
  blocked: 'gray',
  invalid: 'error',
};

const FILTERS: { value: ImportAction | 'all'; label: string }[] = [
  { value: 'all', label: 'Toutes' },
  { value: 'create', label: 'À créer' },
  { value: 'update', label: 'À mettre à jour' },
  { value: 'blocked', label: 'Bloquées' },
  { value: 'invalid', label: 'Invalides' },
];

type PreviewRow = ImportRow & { key: number };

/** Correction des lignes invalides dans le CSV gardé par la page (absent : aperçu en lecture seule). */
export interface ImportPreviewEditor {
  header: string[];
  cellOf: (line: number, column: string) => string | null;
  onCommit: (line: number, column: string, value: string) => void;
}

function positionLabel(row: ImportRow): string {
  if (typeof row.latitude === 'number' && typeof row.longitude === 'number') return 'Position trouvée';
  // Ref déjà connue sans coordonnées dans le fichier : la fiche garde sa position.
  if (row.action === 'update') return 'Position actuelle gardée';
  // Ligne bloquée ou invalide : pas importée, sa position importe peu.
  if (row.action === 'blocked' || row.action === 'invalid') return '—';
  return 'Position introuvable';
}

/**
 * Aperçu d'une analyse de listing-import : compteurs, lignes filtrables par action, erreurs
 * (rouge) et avertissements (orange), champs de correction sous les erreurs d'une ligne
 * invalide, bouton d'import des lignes à créer ou à mettre à jour. [locked] : le fichier a
 * changé depuis l'analyse, l'import attend une nouvelle analyse (le CSV importé doit être
 * celui qui a été vu).
 */
export function ImportPreview({
  analysis,
  onImport,
  busy,
  editor,
  locked,
}: {
  analysis: ImportAnalysis;
  onImport: () => void;
  busy?: boolean;
  editor?: ImportPreviewEditor;
  locked?: boolean;
}) {
  const [filter, setFilter] = useState<ImportAction | 'all'>('all');
  const rows = useMemo<PreviewRow[]>(
    () => analysis.rows
      .filter((r) => filter === 'all' || r.action === filter)
      // Ligne invalide : l'Edge Function ne renvoie ni ref ni nom ; on les lit dans le fichier.
      .map((r) => ({
        ...r,
        ref: r.ref ?? (editor?.cellOf(r.line, 'ref') || null),
        name: r.name ?? (editor?.cellOf(r.line, 'nom') || null),
        key: r.line,
      })),
    [analysis.rows, filter, editor],
  );

  if (analysis.fileErrors.length) {
    return (
      <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-100 text-sm text-red-700 space-y-1">
        <p className="font-semibold">Fichier refusé :</p>
        <ul className="list-disc pl-5">
          {analysis.fileErrors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      </div>
    );
  }

  const importable = importableCount(analysis.counts);
  const countOf = (value: ImportAction | 'all') => (value === 'all' ? analysis.rows.length : analysis.counts[value]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {(Object.keys(ACTION_LABELS) as ImportAction[]).map((a) => (
          <div key={a} className="p-3 rounded-xl border border-gray-100 bg-white">
            <p className="text-xs text-gray-400">{ACTION_LABELS[a]}</p>
            <p className="text-xl font-bold text-gray-900">{analysis.counts[a]}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              aria-pressed={filter === f.value}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                filter === f.value
                  ? 'bg-[#FF6B35] text-white border-[#FF6B35]'
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
              }`}
            >
              {f.label} ({countOf(f.value)})
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onImport}
          disabled={busy || locked || importable === 0}
          title={locked ? 'Relancez l’analyse avant d’importer.' : undefined}
          className="px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg disabled:opacity-40"
        >
          {`Importer ${importable} fiche${importable > 1 ? 's' : ''}`}
        </button>
      </div>

      {analysis.counts.blocked > 0 && (
        <p className="flex gap-2 text-xs text-gray-500">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          Les lignes bloquées (fiche retirée, ou restaurant devenu partenaire) ne seront pas importées.
        </p>
      )}

      <div className="bg-white rounded-xl border border-gray-100">
        <Table<PreviewRow>
          keyField="key"
          data={rows}
          minWidthClassName="min-w-[760px] lg:min-w-0"
          columns={[
            { key: 'line', label: 'Ligne', width: 'w-16' },
            { key: 'ref', label: 'Référence', render: (v) => <span className="font-mono text-xs">{(v as string | null) ?? '—'}</span> },
            { key: 'name', label: 'Nom', render: (v) => (v as string | null) ?? '—' },
            {
              key: 'action',
              label: 'Action',
              render: (v) => <Badge size="sm" label={ACTION_LABELS[v as ImportAction]} variant={ACTION_VARIANTS[v as ImportAction]} />,
            },
            {
              key: 'errors',
              label: 'Remarques',
              render: (_v, row) => (
                <div className="space-y-0.5 text-xs">
                  {row.errors.map((e) => <p key={`e-${e}`} className="text-red-600">{e}</p>)}
                  {row.warnings.map((w) => <p key={`w-${w}`} className="text-orange-600">{w}</p>)}
                  {editor && row.action === 'invalid' && (
                    <ImportRowEditor
                      line={row.line}
                      errors={row.errors}
                      header={editor.header}
                      cellOf={(column) => editor.cellOf(row.line, column)}
                      onCommit={(column, value) => editor.onCommit(row.line, column, value)}
                      disabled={busy}
                    />
                  )}
                  {row.errors.length === 0 && row.warnings.length === 0 && <span className="text-gray-300">—</span>}
                </div>
              ),
            },
            {
              key: 'latitude',
              label: 'Position',
              render: (_v, row) => <span className="text-xs text-gray-500">{positionLabel(row)}</span>,
            },
          ]}
        />
        {rows.length === 0 && <p className="px-5 py-6 text-sm text-gray-400 text-center">Aucune ligne.</p>}
      </div>
    </div>
  );
}
