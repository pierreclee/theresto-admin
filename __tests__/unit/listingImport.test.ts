/**
 * @jest-environment node
 *
 * Import CSV des fiches : appel direct de l'Edge Function listing-import depuis le navigateur
 * (fichier de 2 Mo au plus, au-delà du corps par défaut d'une action serveur ; analyse
 * jusqu'à 60 s de géocodage), modèle public aligné sur les colonnes de listing-csv.ts.
 */
import fs from 'fs';
import path from 'path';
import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js';

const invoke = jest.fn();
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ functions: { invoke } }) }));

import {
  analyzeListingImport, applyListingImport, coordinatesOf, importSummary, LISTING_CSV_COLUMNS,
  LISTING_CSV_MAX_BYTES, readCsvFile,
} from '@/lib/listings/listingImport';
import { ADMIN_LOG_FAILED_MESSAGE } from '@/lib/audit/messages';

// Colonnes de supabase/functions/_shared/listing-csv.ts (REQUIRED puis OPTIONAL, dépôt theresto_app).
const EDGE_COLUMNS = [
  'ref', 'nom', 'adresse', 'telephone',
  'latitude', 'longitude', 'email', 'site_web', 'instagram', 'facebook', 'tiktok', 'lien_carte',
  'cuisines', 'type', 'quartier', 'horaires', 'note_google', 'nb_avis_google', 'lien_google',
  'note_tripadvisor', 'nb_avis_tripadvisor', 'lien_tripadvisor', 'date_releve',
];

function httpError(status: number, body: unknown) {
  return new FunctionsHttpError(new Response(JSON.stringify(body), { status }));
}

/** jsdom n'a pas Blob.text() : fichier factice qui ne porte que ce que lit readCsvFile. */
function fakeFile(bytes: Uint8Array | string, size?: number): File {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  return {
    size: size ?? data.length,
    arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
  } as unknown as File;
}

beforeEach(() => invoke.mockReset());

describe('modèle', () => {
  it('en-têtes du modèle public = colonnes de listing-csv.ts', () => {
    const text = fs.readFileSync(path.resolve(__dirname, '../../public/modele-import-fiches.csv'), 'utf8');
    expect(text.split(/\r?\n/)[0].split(';')).toEqual(EDGE_COLUMNS);
    expect([...LISTING_CSV_COLUMNS]).toEqual(EDGE_COLUMNS);
    expect(LISTING_CSV_MAX_BYTES).toBe(2 * 1024 * 1024);
  });
});

describe('readCsvFile', () => {
  it('fichier trop lourd refusé sans lecture', async () => {
    await expect(readCsvFile(fakeFile('x', LISTING_CSV_MAX_BYTES + 1)))
      .resolves.toEqual({ ok: false, error: 'Fichier trop lourd (2 Mo au plus).' });
  });

  it('octets hors UTF-8 : demande d’enregistrer en UTF-8', async () => {
    await expect(readCsvFile(fakeFile(new Uint8Array([0x72, 0x65, 0x66, 0xe9, 0x0a]))))
      .resolves.toEqual({ ok: false, error: 'Enregistrez le fichier en UTF-8 puis réessayez.' });
  });

  it('fichier vide refusé', async () => {
    await expect(readCsvFile(fakeFile(''))).resolves.toEqual({ ok: false, error: 'Fichier vide.' });
  });

  it('texte UTF-8 renvoyé, BOM retiré', async () => {
    await expect(readCsvFile(fakeFile('﻿ref;nom\nA;Café')))
      .resolves.toEqual({ ok: true, csv: 'ref;nom\nA;Café' });
  });
});

describe('appels de listing-import', () => {
  it('analyse : action analyze, coordonnées déjà trouvées renvoyées', async () => {
    invoke.mockResolvedValue({
      data: { data: { fileErrors: [], rows: [], counts: { create: 0, update: 0, blocked: 0, invalid: 0 } } }, error: null,
    });
    const r = await analyzeListingImport('csv', { 'ROU-001': [49.4, 1.1] });
    expect(invoke).toHaveBeenCalledWith('listing-import', {
      body: { action: 'analyze', csv: 'csv', coordinates: { 'ROU-001': [49.4, 1.1] } },
    });
    expect(r.ok).toBe(true);
  });

  it('import : action apply avec les coordonnées', async () => {
    invoke.mockResolvedValue({ data: { data: { created: 1, updated: 2, skipped: ['X'], errors: [], invalid: 0 } }, error: null });
    await expect(applyListingImport('csv', {})).resolves.toEqual({
      ok: true, data: { created: 1, updated: 2, skipped: ['X'], errors: [], invalid: 0 },
    });
    expect(invoke).toHaveBeenCalledWith('listing-import', { body: { action: 'apply', csv: 'csv', coordinates: {} } });
  });

  it('lot refusé : message et détails de l’Edge Function', async () => {
    invoke.mockResolvedValue({
      data: null,
      error: httpError(400, {
        error: { code: 'invalid-argument', message: 'Import interrompu après 500 fiches', details: { created: 500, failedBatch: 2 } },
      }),
    });
    await expect(applyListingImport('csv', {})).resolves.toEqual({
      ok: false, code: 'invalid-argument', error: 'Import interrompu après 500 fiches',
      details: { created: 500, failedBatch: 2 },
    });
  });

  it('journal indisponible : refus audit-log-failed', async () => {
    invoke.mockResolvedValue({ data: null, error: httpError(503, { error: { code: 'audit-log-failed', message: 'x' } }) });
    await expect(analyzeListingImport('csv')).resolves.toEqual({
      ok: false, code: 'audit-log-failed', error: ADMIN_LOG_FAILED_MESSAGE,
    });
  });

  it('panne réseau ou relais en erreur : message français', async () => {
    const expected = {
      ok: false, code: 'unavailable', error: 'Impossible de joindre le serveur. Vérifiez votre connexion puis réessayez.',
    };
    invoke.mockResolvedValueOnce({ data: null, error: new FunctionsFetchError(new TypeError('Failed to fetch')) });
    await expect(analyzeListingImport('csv')).resolves.toEqual(expected);
    invoke.mockResolvedValueOnce({ data: null, error: new FunctionsRelayError({}) });
    await expect(analyzeListingImport('csv')).resolves.toEqual(expected);
    invoke.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(applyListingImport('csv', {})).resolves.toEqual(expected);
  });

  it('fichier trop lourd (octets UTF-8) refusé avant l’appel', async () => {
    const r = await analyzeListingImport('é'.repeat(LISTING_CSV_MAX_BYTES / 2 + 1));
    expect(r).toEqual({ ok: false, code: 'invalid-argument', error: 'Fichier vide ou trop lourd (2 Mo au plus).' });
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('aides', () => {
  it('coordonnées des lignes à créer ou à mettre à jour qui en ont', () => {
    expect(coordinatesOf([
      { line: 2, ref: 'A', name: 'a', action: 'create', errors: [], warnings: [], latitude: 49, longitude: 1 },
      { line: 3, ref: 'B', name: 'b', action: 'update', errors: [], warnings: [], latitude: null, longitude: null },
      { line: 4, ref: 'C', name: 'c', action: 'invalid', errors: ['x'], warnings: [], latitude: 48, longitude: 2 },
      { line: 5, ref: null, name: null, action: 'invalid', errors: ['x'], warnings: [], latitude: 48, longitude: 2 },
    ])).toEqual({ A: [49, 1] });
  });

  it('résumé de l’import', () => {
    expect(importSummary({ created: 12, updated: 30, skipped: ['a', 'b', 'c'], errors: [], invalid: 0 }))
      .toBe('12 créées, 30 mises à jour, 3 ignorées');
    expect(importSummary({ created: 1, updated: 0, skipped: [], errors: ['x'], invalid: 2 }))
      .toBe('1 créée, 0 mise à jour, 0 ignorée, 1 en conflit, 2 invalides');
  });
});
