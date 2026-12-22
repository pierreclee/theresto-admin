// Fichier gardé dans la page d'import : CSV mis au bon format (csvNormalize) puis réécrit
// (csvTable). C'est ce CSV réécrit qui est analysé et importé : les numéros de ligne renvoyés
// par listing-import désignent donc les lignes de cette table, que l'aperçu corrige en place.

import { parseCsvTable, serializeCsvTable, type CsvTable } from './csvTable';
import { headerKey, normalizeListingCell, normalizeListingCsv } from './csvNormalize';

// Colonnes obligatoires de listing-csv.ts (telephone est facultatif).
const REQUIRED = ['ref', 'nom', 'adresse'];

export interface PreparedCsv {
  csv: string;
  /** null : fichier envoyé tel quel (guillemet non fermé, en-tête illisible), le serveur dira pourquoi. */
  table: CsvTable | null;
  fixes: Record<string, number>;
}

export function prepareImportCsv(text: string): PreparedCsv {
  const parsed = parseCsvTable(text);
  const header = parsed.rows[0]?.map(headerKey) ?? [];
  if (parsed.unclosedLine !== null || !REQUIRED.every((c) => header.includes(c))) {
    return { csv: text, table: null, fixes: {} };
  }
  const { rows, fixes } = normalizeListingCsv(parsed.rows);
  const csv = serializeCsvTable(rows);
  return { csv, table: parseCsvTable(csv), fixes };
}

export function headerOf(table: CsvTable): string[] {
  return (table.rows[0] ?? []).map(headerKey);
}

/** Cellule d'une ligne (numéro de ligne physique) et d'une colonne ; null si l'une ou l'autre manque. */
export function cellAt(table: CsvTable, line: number, column: string): string | null {
  const index = table.lines.indexOf(line);
  const col = headerOf(table).indexOf(column);
  if (index <= 0 || col < 0) return null;
  return table.rows[index][col] ?? '';
}

/** Nouvelle valeur d'une cellule (mise au bon format), table et CSV réécrits. */
export function setCell(table: CsvTable, line: number, column: string, value: string): { csv: string; table: CsvTable } {
  const index = table.lines.indexOf(line);
  const col = headerOf(table).indexOf(column);
  if (index <= 0 || col < 0) return { csv: serializeCsvTable(table.rows), table };
  const rows = table.rows.map((r, i) => {
    if (i !== index) return r;
    const next = [...r];
    while (next.length <= col) next.push('');
    next[col] = normalizeListingCell(column, value);
    return next;
  });
  const csv = serializeCsvTable(rows);
  return { csv, table: parseCsvTable(csv) };
}

/**
 * Colonnes citées par une erreur de listing-csv.ts (`colonne : message`, `a, b : message`) ;
 * `note_<source> : note, nombre d'avis et lien ensemble` cite les trois colonnes de la source ;
 * `ligne : …` n'en cite aucune.
 */
export function errorColumns(error: string): string[] {
  const sep = error.indexOf(' : ');
  if (sep < 0) return [];
  const head = error.slice(0, sep);
  if (head === 'ligne') return [];
  const together = /^note_(google|tripadvisor)$/.exec(head);
  if (together && error.slice(sep + 3).includes('ensemble')) {
    return [`note_${together[1]}`, `nb_avis_${together[1]}`, `lien_${together[1]}`];
  }
  return head.split(',').map((c) => c.trim()).filter((c) => /^[a-z_]+$/.test(c));
}

/** Colonnes à corriger pour une ligne, dans l'ordre des erreurs, sans doublon. */
export function rowErrorColumns(errors: string[]): string[] {
  return [...new Set(errors.flatMap(errorColumns))];
}

const PLACEHOLDERS: Record<string, string> = {
  ref: 'ROU-001',
  nom: 'Le Petit Bouchon',
  adresse: '12 rue du Gros-Horloge, 76000 Rouen',
  telephone: '02 35 00 00 01',
  latitude: '49.4405',
  longitude: '1.0920',
  email: 'contact@exemple.fr',
  cuisines: 'française|italienne',
  type: 'restaurant',
  horaires: 'lun-ven 12:00-14:00,19:00-22:30 ; sam 19:00-23:00',
  note_google: '4,5',
  note_tripadvisor: '4,5',
  nb_avis_google: '1234',
  nb_avis_tripadvisor: '1234',
  date_releve: '2026-12-21',
};

export function placeholderOf(column: string): string {
  if (PLACEHOLDERS[column]) return PLACEHOLDERS[column];
  if (['site_web', 'lien_carte', 'instagram', 'facebook', 'tiktok', 'lien_google', 'lien_tripadvisor'].includes(column)) {
    return 'https://…';
  }
  return '';
}

/** `<nom d'origine>-corrige.csv`. */
export function correctedFileName(name: string): string {
  return `${(name || 'fiches').replace(/\.csv$/i, '')}-corrige.csv`;
}
