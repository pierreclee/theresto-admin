import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Listing } from '@/lib/types/listings';

// Page « Optimiser les photos » : analyse à l'ouverture, code TOTP demandé avant toute écriture
// (dépôt, remplacement), progression puis résumé et photos non optimisées.

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
jest.mock('@/lib/actions/listings', () => ({ listListingsAction: jest.fn(), replaceListingPhotoAction: jest.fn() }));
jest.mock('@/lib/auth/verifyTotp', () => ({ verifyTotpCode: jest.fn() }));
jest.mock('@/lib/listings/uploadListingFile', () => ({ uploadListingFile: jest.fn() }));
jest.mock('@/lib/supabase/client', () => ({ getClientEnvironment: () => 'staging', createClient: jest.fn() }));

import { ListingPhotoOptimizer, type PhotoOptimizerDeps } from '@/components/listings/ListingPhotoOptimizer';

const SB = 'https://abc.supabase.co';
const A = '11111111-2222-4333-8444-555555555555';
const url = (name: string) => `${SB}/storage/v1/object/public/restaurant-images/restaurants/${A}/listing/${name}`;
const MB = 1024 * 1024;

function makeDeps(): jest.Mocked<PhotoOptimizerDeps> {
  const listing = {
    id: A, name: 'Chez A', approval_status: 'listed', main_photo_url: url('m.jpg'), photo_urls: [url('e.jpg'), url('petite.jpg')],
  } as Listing;
  return {
    loadListings: jest.fn(async () => [listing]),
    supabaseUrl: jest.fn(() => SB),
    verifyTotp: jest.fn(async () => undefined),
    probe: jest.fn(async (u: string) => (u.endsWith('petite.jpg') ? { bytes: 80_000, width: 800, height: 600 } : { bytes: 3 * MB })),
    fetchImage: jest.fn(async () => new Blob([new Uint8Array(3 * MB)], { type: 'image/jpeg' })),
    compress: jest.fn(async () => ({ ok: true as const, file: new File([new Uint8Array(250_000)], 'm.webp', { type: 'image/webp' }), compressed: true })),
    upload: jest.fn(async () => ({ ok: true as const, data: { kind: 'photo' as const, path: `restaurants/${A}/listing/n.webp`, publicUrl: 'n' } })),
    replace: jest.fn(async () => ({ ok: true as const, data: { publicUrl: 'n' } })),
  } as unknown as jest.Mocked<PhotoOptimizerDeps>;
}

const typeCode = (code = '123456') => fireEvent.change(screen.getByPlaceholderText('000000'), { target: { value: code } });

it('analyse : photos de plus de 500 Ko listées, aucune écriture avant le code TOTP', async () => {
  const deps = makeDeps();
  render(<ListingPhotoOptimizer deps={deps} />);
  expect(await screen.findByText(/2 photos à optimiser \(6\s?Mo\)/)).toBeInTheDocument();
  expect(deps.probe).toHaveBeenCalledTimes(3);

  fireEvent.click(screen.getByRole('button', { name: 'Optimiser les photos' }));
  expect(screen.getByPlaceholderText('000000')).toBeInTheDocument();
  expect(deps.fetchImage).not.toHaveBeenCalled();
  expect(deps.upload).not.toHaveBeenCalled();
  expect(deps.replace).not.toHaveBeenCalled();

  // Fenêtre fermée sans code : rien n'est fait.
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(deps.verifyTotp).not.toHaveBeenCalled();
  expect(deps.upload).not.toHaveBeenCalled();
});

it('code vérifié : photos traitées une par une, résumé', async () => {
  const deps = makeDeps();
  render(<ListingPhotoOptimizer deps={deps} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Optimiser les photos' }));
  typeCode();
  fireEvent.click(screen.getByRole('button', { name: 'Optimiser' }));
  expect(await screen.findByText(/2\s?photos optimisées, 6\s?Mo → 0,5\s?Mo/)).toBeInTheDocument();
  expect(deps.verifyTotp).toHaveBeenCalledWith('123456');
  expect(deps.verifyTotp.mock.invocationCallOrder[0]).toBeLessThan(deps.upload.mock.invocationCallOrder[0]);
  expect(deps.replace).toHaveBeenCalledWith(expect.objectContaining({ slot: 'main', index: 0, oldUrl: url('m.jpg') }));
  expect(deps.replace).toHaveBeenCalledWith(expect.objectContaining({ slot: 'extra', index: 0, oldUrl: url('e.jpg') }));
});

it('code refusé : message, rien d’écrit', async () => {
  const deps = makeDeps();
  deps.verifyTotp.mockRejectedValueOnce(new Error('Code de vérification invalide'));
  render(<ListingPhotoOptimizer deps={deps} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Optimiser les photos' }));
  typeCode();
  fireEvent.click(screen.getByRole('button', { name: 'Optimiser' }));
  expect(await screen.findByText('Code de vérification invalide')).toBeInTheDocument();
  expect(deps.upload).not.toHaveBeenCalled();
  expect(deps.replace).not.toHaveBeenCalled();
});

it('erreurs par photo listées, code expiré redemandé en cours de route', async () => {
  const deps = makeDeps();
  deps.replace
    .mockResolvedValueOnce({ ok: false, code: 'mfa-required', error: 'expiré' } as never)
    .mockResolvedValueOnce({ ok: true, data: { publicUrl: 'n' } } as never)
    .mockResolvedValueOnce({ ok: false, code: 'conflict', error: 'Fiche modifiée entre-temps : photo sautée.' } as never);
  render(<ListingPhotoOptimizer deps={deps} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Optimiser les photos' }));
  typeCode();
  fireEvent.click(screen.getByRole('button', { name: 'Optimiser' }));

  expect(await screen.findByText('Nouveau code requis')).toBeInTheDocument();
  typeCode('654321');
  fireEvent.click(screen.getByRole('button', { name: 'Continuer' }));

  expect(await screen.findByText(/1\s?photo optimisée.*1\s?sautée/)).toBeInTheDocument();
  expect(deps.verifyTotp).toHaveBeenLastCalledWith('654321');
  expect(screen.getByText(/photo 2\) : Fiche modifiée entre-temps/)).toBeInTheDocument();
});

it('aucune photo à optimiser', async () => {
  const deps = makeDeps();
  deps.probe.mockResolvedValue({ bytes: 10_000, width: 400, height: 300 });
  render(<ListingPhotoOptimizer deps={deps} />);
  expect(await screen.findByText(/Aucune photo à optimiser/)).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Optimiser les photos' })).not.toBeInTheDocument());
});
