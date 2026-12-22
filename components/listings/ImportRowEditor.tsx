'use client';

import { normalizeListingCell } from '@/lib/listings/csvNormalize';
import { placeholderOf, rowErrorColumns } from '@/lib/listings/importEdits';

/**
 * Champs de correction d'une ligne invalide de l'aperçu : un par colonne citée dans ses
 * erreurs, prérempli avec la cellule du fichier. La valeur est mise au bon format et écrite
 * dans le CSV gardé par la page à la sortie du champ (ou sur Entrée).
 */
export function ImportRowEditor({
  line,
  errors,
  header,
  cellOf,
  onCommit,
  disabled,
}: {
  line: number;
  errors: string[];
  /** En-tête du fichier (minuscules, sans espaces autour). */
  header: string[];
  cellOf: (column: string) => string | null;
  onCommit: (column: string, value: string) => void;
  disabled?: boolean;
}) {
  const columns = rowErrorColumns(errors);
  if (columns.length === 0) return null;
  const present = columns.filter((c) => header.includes(c));
  const missing = columns.filter((c) => !header.includes(c));

  return (
    <div className="mt-1.5 space-y-1.5">
      {present.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {present.map((column) => {
            const value = cellOf(column) ?? '';
            const commit = (raw: string) => {
              const next = normalizeListingCell(column, raw);
              if (next !== value) onCommit(column, next);
            };
            return (
              <label key={column} className="flex flex-col gap-0.5 min-w-[9rem]">
                <span className="font-mono text-[11px] text-gray-500">{column}</span>
                <input
                  // Remonté avec la nouvelle valeur après écriture (valeur mise au bon format affichée).
                  key={value}
                  type="text"
                  defaultValue={value}
                  placeholder={placeholderOf(column)}
                  aria-label={`${column}, ligne ${line}`}
                  disabled={disabled}
                  onBlur={(e) => commit(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                  className="px-2 py-1 text-xs text-gray-900 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#FF6B35]/30 focus:border-[#FF6B35] disabled:opacity-50"
                />
              </label>
            );
          })}
        </div>
      )}
      {missing.map((column) => (
        <p key={column} className="text-gray-500">Ajoutez la colonne {column} au fichier.</p>
      ))}
    </div>
  );
}
