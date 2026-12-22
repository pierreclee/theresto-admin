// Lecture et écriture du CSV de l'import des fiches dans l'admin. parseCsvTable est le portage
// exact de scanCsv (supabase/functions/_shared/listing-csv.ts, dépôt theresto_app) : mêmes
// règles, mêmes numéros de ligne physiques, mêmes lignes vides ignorées. À garder alignés : le
// serveur renvoie ses erreurs avec ces numéros de ligne, que l'aperçu retrouve dans la table.

export interface CsvTable {
  rows: string[][];
  /** Numéro de ligne physique du début de chaque ligne gardée (cellules multilignes et lignes vides comprises). */
  lines: number[];
  /** Ligne du guillemet resté ouvert, sinon null. */
  unclosedLine: number | null;
}

/** CSV à point-virgule (RFC 4180 : guillemets doublés), BOM et fins de ligne CRLF. Le mode
 *  guillemets ne s'ouvre qu'en début de cellule ; ailleurs un guillemet est un caractère ordinaire. */
export function parseCsvTable(text: string): CsvTable {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let cell = '';
  let cellStart = true;
  let quoted = false;
  let quoteLine = 0;
  let line = 1;
  let rowLine = 1;
  const endRow = () => {
    row.push(cell);
    if (row.some((v) => v.trim() !== '')) { rows.push(row); lines.push(rowLine); }
    row = []; cell = ''; cellStart = true;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else {
        if (c === '\n' || (c === '\r' && src[i + 1] !== '\n')) line++;
        cell += c;
      }
    } else if (c === '"' && cellStart) {
      quoted = true; quoteLine = line; cellStart = false;
    } else if (c === ';') { row.push(cell); cell = ''; cellStart = true; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      endRow(); line++; rowLine = line;
    } else { cell += c; cellStart = false; }
  }
  if (cell !== '' || row.length > 0) endRow();
  return { rows, lines, unclosedLine: quoted ? quoteLine : null };
}

/** Cellule entre guillemets si parseCsvTable ne la relirait pas telle quelle sinon. */
function needsQuotes(cell: string): boolean {
  return /[;"\r\n]/.test(cell) || /^\s|\s$/.test(cell);
}

/** Point-virgule, CRLF, guillemets doublés ; les cellules en trop d'une ligne sont gardées. */
export function serializeCsvTable(rows: string[][]): string {
  return rows
    .map((row) => row.map((c) => (needsQuotes(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(';'))
    .join('\r\n');
}
