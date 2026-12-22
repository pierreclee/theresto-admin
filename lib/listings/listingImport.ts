'use client';

import { invokeEdgeFunctionFromBrowser } from '@/lib/supabase/invokeFunctionFromBrowser';
import type { EdgeFunctionResult } from '@/lib/supabase/edgeFunctionResult';

// Import CSV des fiches non partenaires par l'Edge Function listing-import (contrat :
// docs/features/restaurant-listings.md § 5, dépôt theresto_app). Appelée depuis le navigateur,
// jamais par une action serveur : un fichier de 2 Mo dépasse le corps par défaut d'une action
// (1 Mo) et l'analyse peut géocoder jusqu'à 60 s. L'Edge Function vérifie l'admin (TOTP de
// moins de 2 h pour l'analyse, de moins de 5 min pour l'import) et écrit le journal
// (analyze_listing_import ; import_listings par la RPC admin_apply_listing_import).

/**
 * Colonnes de supabase/functions/_shared/listing-csv.ts (obligatoires puis facultatives), à
 * garder alignées. Obligatoires : ref, nom, adresse ; telephone est la première facultative.
 */
export const LISTING_CSV_COLUMNS = [
  'ref', 'nom', 'adresse',
  'telephone', 'latitude', 'longitude', 'email', 'site_web', 'instagram', 'facebook', 'tiktok', 'lien_carte',
  'cuisines', 'type', 'quartier', 'horaires', 'note_google', 'nb_avis_google', 'lien_google',
  'note_tripadvisor', 'nb_avis_tripadvisor', 'lien_tripadvisor', 'date_releve',
] as const;

/** LISTING_CSV_MAX_BYTES de listing-csv.ts (octets UTF-8). */
export const LISTING_CSV_MAX_BYTES = 2 * 1024 * 1024;
export const LISTING_CSV_MAX_ROWS = 2000;
export const LISTING_IMPORT_TEMPLATE_PATH = '/modele-import-fiches.csv';

export type ImportAction = 'create' | 'update' | 'blocked' | 'invalid';

export interface ImportRow {
  line: number;
  /** null pour une ligne invalide dont la ref ou le nom manque. */
  ref: string | null;
  name: string | null;
  action: ImportAction;
  errors: string[];
  warnings: string[];
  latitude: number | null;
  longitude: number | null;
}

export interface ImportAnalysis {
  fileErrors: string[];
  rows: ImportRow[];
  counts: Record<ImportAction, number>;
}

export interface ImportResult {
  created: number;
  updated: number;
  /** Refs ignorées (fiche devenue partenaire ou retirée entre l'analyse et l'import). */
  skipped: string[];
  /** Refs en conflit d'unicité, seules annulées. */
  errors: string[];
  invalid: number;
}

export type ImportCoordinates = Record<string, [number, number]>;

const TOO_BIG = 'Fichier vide ou trop lourd (2 Mo au plus).';

function csvTooBig(csv: string): boolean {
  return csv.length === 0 || new TextEncoder().encode(csv).length > LISTING_CSV_MAX_BYTES;
}

/** Lecture du fichier choisi : 2 Mo au plus, UTF-8 strict (BOM retiré). */
export async function readCsvFile(file: File): Promise<{ ok: true; csv: string } | { ok: false; error: string }> {
  if (file.size > LISTING_CSV_MAX_BYTES) return { ok: false, error: 'Fichier trop lourd (2 Mo au plus).' };
  let csv: string;
  try {
    csv = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return { ok: false, error: 'Enregistrez le fichier en UTF-8 puis réessayez.' };
  }
  if (csv.trim().length === 0) return { ok: false, error: 'Fichier vide.' };
  return { ok: true, csv };
}

/**
 * Analyse sans écriture. [coordinates] : positions d'une analyse précédente du même fichier,
 * pour ne géocoder que le reste (géocodage interrompu au-delà de 60 s).
 */
export async function analyzeListingImport(
  csv: string,
  coordinates?: ImportCoordinates,
): Promise<EdgeFunctionResult<ImportAnalysis>> {
  if (csvTooBig(csv)) return { ok: false, code: 'invalid-argument', error: TOO_BIG };
  return invokeEdgeFunctionFromBrowser<ImportAnalysis>('listing-import', {
    action: 'analyze', csv, ...(coordinates ? { coordinates } : {}),
  });
}

/** Import (TOTP de moins de 5 min, vérifié avant par verifyTotpCode), sans géocodage. */
export async function applyListingImport(
  csv: string,
  coordinates: ImportCoordinates,
): Promise<EdgeFunctionResult<ImportResult>> {
  if (csvTooBig(csv)) return { ok: false, code: 'invalid-argument', error: TOO_BIG };
  return invokeEdgeFunctionFromBrowser<ImportResult>('listing-import', { action: 'apply', csv, coordinates });
}

/**
 * Positions trouvées par l'analyse, renvoyées à l'import (qui ne géocode pas) et à une
 * nouvelle analyse : lignes à créer ou à mettre à jour qui ont une position. Celles qui
 * figuraient déjà dans le CSV sont ignorées par l'Edge Function.
 */
export function coordinatesOf(rows: ImportRow[]): ImportCoordinates {
  const out: ImportCoordinates = {};
  for (const r of rows) {
    if (!r.ref || (r.action !== 'create' && r.action !== 'update')) continue;
    if (typeof r.latitude === 'number' && typeof r.longitude === 'number') out[r.ref] = [r.latitude, r.longitude];
  }
  return out;
}

export function importableCount(counts: ImportAnalysis['counts']): number {
  return counts.create + counts.update;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

/** « 12 créées, 30 mises à jour, 3 ignorées » (+ conflits et invalides s'il y en a). */
export function importSummary(r: ImportResult): string {
  const parts = [
    plural(r.created, 'créée', 'créées'),
    plural(r.updated, 'mise à jour', 'mises à jour'),
    plural(r.skipped.length, 'ignorée', 'ignorées'),
  ];
  if (r.errors.length) parts.push(`${r.errors.length} en conflit`);
  if (r.invalid) parts.push(plural(r.invalid, 'invalide', 'invalides'));
  return parts.join(', ');
}
