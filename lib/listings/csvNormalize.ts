// Mise au bon format, avant l'envoi à listing-import, des valeurs telles qu'Excel les écrit :
// dates (21/12/2026, numéro de série), nombres d'avis (1 234, 1.234), notes (4,5/5), liens
// sans https://, horaires (15h30, 24:00, Lun., tirets longs). Fonctions pures. Une valeur n'est corrigée que si son sens est sûr ; sinon
// elle reste telle quelle et le serveur la refuse (règles de listing-csv.ts, dépôt theresto_app).

export const COUNT_COLUMNS = ['nb_avis_google', 'nb_avis_tripadvisor'] as const;
export const RATING_COLUMNS = ['note_google', 'note_tripadvisor'] as const;
export const DATE_COLUMNS = ['date_releve'] as const;
export const HOURS_COLUMNS = ['horaires'] as const;
export const LINK_COLUMNS = [
  'site_web', 'lien_carte', 'instagram', 'facebook', 'tiktok', 'lien_google', 'lien_tripadvisor',
] as const;

/** En-tête comparé comme le serveur : en minuscules, sans espaces autour. */
export function headerKey(h: string): string {
  return h.trim().toLowerCase();
}

const SPACES = '[\\s\\u00A0\\u202F]';

/** « 1 234 », « 1.234 », « (1 234 avis) », « 1234,0 » → « 1234 » ; sinon null. */
export function normalizeCount(raw: string): string | null {
  let s = raw.trim();
  const stripAvis = () => { s = s.replace(new RegExp(`${SPACES}*avis$`, 'i'), '').trim(); };
  stripAvis();
  const paren = /^\((.*)\)$/.exec(s);
  if (paren) { s = paren[1].trim(); stripAvis(); }
  if (/^\d+$/.test(s)) return s;
  // Milliers : groupes de 3 chiffres exactement, même séparateur partout, puis zéros décimaux
  // facultatifs avec l'autre séparateur (« 1.234,00 »).
  const thousands = new RegExp(`^(\\d{1,3})((?:([.,]|${SPACES})\\d{3})(?:\\3\\d{3})*)(?:([.,])0+)?$`).exec(s);
  if (thousands && thousands[4] !== thousands[3]) {
    return thousands[1] + thousands[2].replace(/[^\d]/g, '');
  }
  const zeros = /^(\d+)[.,]0+$/.exec(s);
  if (zeros) return zeros[1];
  return null;
}

/** « 4,5/5 », « 4.5 ★ », « 4,5 étoiles » → « 4,5 » / « 4.5 » ; sinon null. */
export function normalizeRating(raw: string): string | null {
  const s = raw
    .replace(/\/\s*5\s*$/, '')
    .replace(/★/g, '')
    .replace(/étoiles?/gi, '')
    .replace(new RegExp(SPACES, 'g'), '');
  return /^\d+([.,]\d+)?$/.test(s) ? s : null;
}

function isoDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

/** Date d'Excel → AAAA-MM-JJ, jour avant le mois (jamais mois/jour) ; date impossible : null. */
export function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  const time = '(?:[ T]\\d{1,2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?)?';
  let m = new RegExp(`^(\\d{4})([-/])(\\d{1,2})\\2(\\d{1,2})${time}$`).exec(s);
  if (m) return isoDate(Number(m[1]), Number(m[3]), Number(m[4]));
  m = new RegExp(`^(\\d{1,2})([/.-])(\\d{1,2})\\2(\\d{4}|\\d{2})${time}$`).exec(s);
  if (m) {
    const year = m[4].length === 2 ? 2000 + Number(m[4]) : Number(m[4]);
    return isoDate(year, Number(m[3]), Number(m[1]));
  }
  // Numéro de série d'Excel (cellule au format Nombre) : jours depuis le 1899-12-30.
  m = /^(\d{5})(?:[.,]0+)?$/.exec(s);
  if (m) {
    const n = Number(m[1]);
    if (n < 30000 || n > 80000) return null;
    return new Date(EXCEL_EPOCH + n * 86_400_000).toISOString().slice(0, 10);
  }
  return null;
}

// Nom de domaine : au moins un point, des lettres dans le dernier élément, ni espace, ni @, ni port.
const DOMAIN = /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.[\p{L}\p{N}-]*\p{L}[\p{L}\p{N}-]*$/u;

/** Lien : https:// ajouté ou imposé, schéma en minuscules, « @compte » pour Instagram et TikTok. */
export function normalizeLink(column: string, raw: string): string | null {
  const s = raw.trim();
  const handle = /^@([A-Za-z0-9._]{1,30})$/.exec(s);
  if (handle && column === 'instagram') return `https://www.instagram.com/${handle[1]}`;
  if (handle && column === 'tiktok') return `https://www.tiktok.com/@${handle[1]}`;
  const scheme = /^(https?):\/\//i.exec(s);
  if (scheme) return `https://${s.slice(scheme[0].length)}`;
  if (/\s/.test(s)) return null;
  const slash = s.indexOf('/');
  const host = slash < 0 ? s : s.slice(0, slash);
  return DOMAIN.test(host) ? `https://${s}` : null;
}

const HOURS_DAYS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];

/** « 15h », « 15h30 », « 9:00 », « 9h » → « HH:MM » ; « 24:00 » (fin seulement) → « 00:00 ». */
function hoursTime(raw: string, isEnd: boolean): string | null {
  const m = /^(\d{1,2})(?:[hH](\d{2})?|:(\d{2}))$/.exec(raw);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? m[3] ?? '0');
  if (min > 59) return null;
  if (h === 24) return isEnd && min === 0 ? '00:00' : null;
  if (h > 23) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Jour « Lun. », « LUN », « lun » → « lun » (abréviations de listing-csv.ts seulement) ; sinon null. */
function hoursDay(raw: string): string | null {
  const d = raw.replace(/\.$/, '').toLowerCase();
  return HOURS_DAYS.includes(d) ? d : null;
}

/**
 * Horaires au format de listing-csv.ts (« lun-ven 12:00-14:00,19:00-22:30 ; sam 19:00-23:00 ») :
 * tirets longs → « - », espaces autour de « - », « , » et « ; » retirés, jours en minuscules
 * sans point, heures « 15h », « 15h30 », « 9:00 » → « HH:MM », « 24:00 » en fin → « 00:00 »
 * (minuit, fin < début = passage de minuit). Jours inconnus (« lundi »), heure sans « h » ni
 * « : », 24:00 en début ou fin égale au début : null (cellule gardée, le serveur la refuse).
 */
export function normalizeOpeningHours(raw: string): string | null {
  const s = raw.replace(/[–—]/g, '-').replace(new RegExp(SPACES, 'g'), ' ');
  const parts = s.split(';').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const out: string[] = [];
  for (const part of parts) {
    const m = /^([A-Za-z]{3}\.?)(?:\s*-\s*([A-Za-z]{3}\.?))?\s+(.+)$/.exec(part);
    if (!m) return null;
    const from = hoursDay(m[1]);
    const to = m[2] === undefined ? null : hoursDay(m[2]);
    if (!from || (m[2] !== undefined && !to)) return null;
    const spans: string[] = [];
    for (const span of m[3].split(',').map((x) => x.trim())) {
      const times = span.split('-').map((x) => x.trim());
      if (times.length !== 2) return null;
      const start = hoursTime(times[0], false);
      const end = hoursTime(times[1], true);
      if (!start || !end || start === end) return null;
      spans.push(`${start}-${end}`);
    }
    out.push(`${to ? `${from}-${to}` : from} ${spans.join(',')}`);
  }
  return out.join(' ; ');
}

/** Valeur corrigée d'une cellule, ou la valeur telle quelle si rien n'est sûr. */
export function normalizeListingCell(column: string, value: string): string {
  const key = headerKey(column);
  if (value.trim() === '') return value;
  let fixed: string | null = null;
  if ((COUNT_COLUMNS as readonly string[]).includes(key)) fixed = normalizeCount(value);
  else if ((RATING_COLUMNS as readonly string[]).includes(key)) fixed = normalizeRating(value);
  else if ((DATE_COLUMNS as readonly string[]).includes(key)) fixed = normalizeDate(value);
  else if ((LINK_COLUMNS as readonly string[]).includes(key)) fixed = normalizeLink(key, value);
  else if ((HOURS_COLUMNS as readonly string[]).includes(key)) fixed = normalizeOpeningHours(value);
  // Rien de changé hors des espaces autour (que le serveur retire déjà) : cellule gardée.
  return fixed === null || fixed === value.trim() ? value : fixed;
}

/** Corrige les colonnes connues de toutes les lignes sauf l'en-tête. `fixes` : cellules corrigées par colonne. */
export function normalizeListingCsv(rows: string[][]): { rows: string[][]; fixes: Record<string, number> } {
  if (rows.length === 0) return { rows, fixes: {} };
  const header = rows[0].map(headerKey);
  const fixes: Record<string, number> = {};
  const out = [rows[0], ...rows.slice(1).map((cells) => cells.map((cell, i) => {
    const column = header[i];
    if (!column) return cell;
    const fixed = normalizeListingCell(column, cell);
    if (fixed !== cell) fixes[column] = (fixes[column] ?? 0) + 1;
    return fixed;
  }))];
  return { rows: out, fixes };
}

const FIX_GROUPS: { label: string; columns: readonly string[] }[] = [
  { label: 'dates', columns: DATE_COLUMNS },
  { label: 'liens', columns: LINK_COLUMNS },
  { label: 'nombres d’avis', columns: COUNT_COLUMNS },
  { label: 'notes', columns: RATING_COLUMNS },
  { label: 'horaires', columns: HOURS_COLUMNS },
];

/** « 37 valeurs mises au bon format : dates (12), liens (20), nombres d’avis (5). » ; '' si aucune. */
export function fixesSummary(fixes: Record<string, number>): string {
  const parts: string[] = [];
  let total = 0;
  for (const g of FIX_GROUPS) {
    const n = g.columns.reduce((sum, c) => sum + (fixes[c] ?? 0), 0);
    if (n > 0) { parts.push(`${g.label} (${n})`); total += n; }
  }
  if (total === 0) return '';
  return `${total} valeur${total > 1 ? 's' : ''} mise${total > 1 ? 's' : ''} au bon format : ${parts.join(', ')}.`;
}
