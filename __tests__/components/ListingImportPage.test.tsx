import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ImportAnalysis } from '@/lib/listings/listingImport';
import { TextDecoder, TextEncoder } from 'util';

// jsdom n'a ni TextEncoder ni TextDecoder (lecture du fichier, taille du CSV).
Object.assign(globalThis, { TextEncoder, TextDecoder });

// Page « Importer des fiches » : valeurs d'Excel mises au bon format à la lecture (c'est le CSV
// réécrit qui est analysé), fichier corrigé téléchargeable, correction d'une ligne invalide
// dans l'aperçu, import bloqué tant que la correction n'est pas réanalysée.

const analyze = jest.fn();
const download = jest.fn();

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/auth/verifyTotp', () => ({ verifyTotpCode: jest.fn() }));
jest.mock('@/lib/links/browserFiles', () => ({ downloadBlob: (...args: unknown[]) => download(...args) }));
jest.mock('@/lib/listings/listingImport', () => ({
  ...jest.requireActual('@/lib/listings/listingImport'),
  analyzeListingImport: (...args: unknown[]) => analyze(...args),
}));

import ListingImportPage from '@/app/listings/import/page';

const CSV = [
  'ref;nom;adresse;telephone;note_google;nb_avis_google;lien_google;date_releve',
  'ROU-001;Le Petit Bouchon;12 rue X, Rouen;0235000001;4,5/5;1 234;maps.app.goo.gl/abc;21/12/2026',
  'ROU-002;Le Quai;3 quai Y, Rouen;0235000002;4;1,2 k;https://maps.app.goo.gl/def;2026-12-01',
].join('\r\n');

function analysisOf(invalidErrors: string[]): ImportAnalysis {
  return {
    fileErrors: [],
    rows: [
      { line: 2, ref: 'ROU-001', name: 'Le Petit Bouchon', action: 'create', errors: [], warnings: [], latitude: 49.44, longitude: 1.09 },
      {
        line: 3, ref: 'ROU-002', name: 'Le Quai', action: invalidErrors.length ? 'invalid' : 'create',
        errors: invalidErrors, warnings: [], latitude: 49.44, longitude: 1.1,
      },
    ],
    counts: { create: invalidErrors.length ? 1 : 2, update: 0, blocked: 0, invalid: invalidErrors.length ? 1 : 0 },
  };
}

function fakeFile(text: string, name = 'fiches.csv'): File {
  const data = new TextEncoder().encode(text);
  return { name, size: data.length, arrayBuffer: async () => data.buffer } as unknown as File;
}

beforeEach(() => {
  analyze.mockReset();
  download.mockReset();
});

it('met au bon format, analyse le CSV réécrit, corrige une ligne puis réanalyse avant l’import', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ListingImportPage />
    </QueryClientProvider>,
  );
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Fichier CSV'), { target: { files: [fakeFile(CSV)] } });
  });
  expect(await screen.findByText('4 valeurs mises au bon format : dates (1), liens (1), nombres d’avis (1), notes (1).'))
    .toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Télécharger le fichier corrigé' }));
  expect(download).toHaveBeenCalledTimes(1);
  expect(download.mock.calls[0][1]).toBe('fiches-corrige.csv');

  analyze.mockResolvedValueOnce({ ok: true, data: analysisOf(['nb_avis_google : entier positif']) });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Analyser' })); });
  const sent = analyze.mock.calls[0][0] as string;
  expect(sent.split('\r\n')[1]).toBe('ROU-001;Le Petit Bouchon;12 rue X, Rouen;0235000001;4,5;1234;https://maps.app.goo.gl/abc;2026-12-21');

  const field = screen.getByLabelText('nb_avis_google, ligne 3') as HTMLInputElement;
  expect(field.value).toBe('1,2 k');
  fireEvent.change(field, { target: { value: '1 200' } });
  fireEvent.blur(field);

  expect(screen.getByText(/1 ligne modifiée\./)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Importer 1 fiche' })).toBeDisabled();

  analyze.mockResolvedValueOnce({ ok: true, data: analysisOf([]) });
  const relaunch = screen.getAllByRole('button', { name: 'Relancer l’analyse' });
  await act(async () => { fireEvent.click(relaunch[relaunch.length - 1]); });
  expect((analyze.mock.calls[1][0] as string).split('\r\n')[2]).toContain(';4;1200;');
  // Positions de la première analyse renvoyées : seul le reste est géocodé.
  expect(analyze.mock.calls[1][1]).toEqual({ 'ROU-001': [49.44, 1.09] });

  await waitFor(() => expect(screen.queryByText(/ligne modifiée/)).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Importer 2 fiches' })).toBeEnabled();
});

it('guillemet non fermé : fichier envoyé tel quel, sans correction', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ListingImportPage />
    </QueryClientProvider>,
  );
  const broken = 'ref;nom;adresse;telephone;date_releve\nA;"Le Quai;x;0235000001;21/12/2026';
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Fichier CSV'), { target: { files: [fakeFile(broken)] } });
  });
  analyze.mockResolvedValueOnce({ ok: true, data: { fileErrors: ['guillemet non fermé à partir de la ligne 2'], rows: [], counts: { create: 0, update: 0, blocked: 0, invalid: 0 } } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Analyser' })); });
  expect(analyze.mock.calls[0][0]).toBe(broken);
  expect(screen.queryByText(/mises? au bon format/)).not.toBeInTheDocument();
});
