// Demandes de retrait des fiches : onglets, colonnes (motif en français, adresse oui / non, sans
// l'adresse), « Retirer la fiche » (fiche listée seulement) et « Refuser » avec motif facultatif,
// envoyé au demandeur, et code TOTP.
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ActionError } from '@/lib/api/actionResult';
import type { ListingRemovalRequest } from '@/lib/types/listings';

const removalsHook = jest.fn();
const mutateAsync = jest.fn();
const toast = jest.fn();
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
let searchParams = new URLSearchParams();
jest.mock('next/navigation', () => ({ useSearchParams: () => searchParams }));
jest.mock('@/components/shared/Toaster', () => ({ useToast: () => toast }));
jest.mock('@/lib/hooks/useListings', () => ({
  useListingRemovals: (s: string) => removalsHook(s),
  useDecideRemoval: () => ({ mutateAsync }),
}));

import ListingRemovalsPage from '@/app/listings/removals/page';

const REQ: ListingRemovalRequest = {
  id: 'req-1', restaurant_id: 'r-1', restaurant_name: 'Le Bouchon', restaurant_status: 'listed', reason: 'closed',
  has_contact: true, status: 'pending', created_at: '2026-12-10T10:00:00Z', decided_at: null,
};
const CLAIMED: ListingRemovalRequest = {
  ...REQ, id: 'req-2', restaurant_id: 'r-2', restaurant_name: 'Chez Lise', restaurant_status: 'pending', reason: 'other', has_contact: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  searchParams = new URLSearchParams();
  removalsHook.mockReturnValue({ data: [REQ, CLAIMED], isPending: false, error: null });
});

const code = () => screen.getByLabelText(/Code de votre application/);

it('onglets À traiter (défaut), Retirées, Refusées', () => {
  render(<ListingRemovalsPage />);
  expect(removalsHook).toHaveBeenLastCalledWith('pending');
  fireEvent.click(screen.getByRole('tab', { name: 'Retirées' }));
  expect(removalsHook).toHaveBeenLastCalledWith('removed');
  fireEvent.click(screen.getByRole('tab', { name: 'Refusées' }));
  expect(removalsHook).toHaveBeenLastCalledWith('declined');
  expect(screen.queryByRole('button', { name: /Refuser/ })).toBeNull();
});

it('colonnes : lien de la fiche, motif en français, adresse oui / non ; retrait seulement pour une fiche listée', () => {
  render(<ListingRemovalsPage />);
  expect(screen.getByText('Le Bouchon').closest('a')).toHaveAttribute('href', '/listings/r-1');
  expect(screen.getByText('Restaurant fermé')).toBeTruthy();
  expect(screen.getByText('Autre')).toBeTruthy();
  expect(screen.getByText('oui')).toBeTruthy();
  expect(screen.getByText('non')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Retirer la fiche Le Bouchon' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Retirer la fiche Chez Lise' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Refuser la demande pour Chez Lise' })).toBeTruthy();
});

it('Retirer la fiche : code TOTP puis décision removed', async () => {
  mutateAsync.mockResolvedValue(null);
  render(<ListingRemovalsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Retirer la fiche Le Bouchon' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(code(), { target: { value: '123456' } });
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Retirer la fiche' })); });
  await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ requestId: 'req-1', decision: 'removed', totpCode: '123456' }));
  expect(toast).toHaveBeenCalledWith('Fiche retirée');
});

it('Refuser : motif facultatif annoncé comme envoyé au demandeur, rogné et transmis', async () => {
  mutateAsync.mockResolvedValue(null);
  render(<ListingRemovalsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Refuser la demande pour Le Bouchon' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog.textContent).toMatch(/envoyé tel quel au demandeur par e-mail/);
  fireEvent.change(within(dialog).getByLabelText('Motif (facultatif)'), { target: { value: '  Restaurant ouvert.  ' } });
  fireEvent.change(code(), { target: { value: '123456' } });
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Refuser la demande' })); });
  await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({
    requestId: 'req-1', decision: 'declined', totpCode: '123456', reason: 'Restaurant ouvert.',
  }));
});

it('Refuser sans motif : aucune clé reason ; refus de la base affiché', async () => {
  mutateAsync.mockRejectedValue(new ActionError('Demande introuvable ou déjà traitée.', 'not-found'));
  render(<ListingRemovalsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Refuser la demande pour Le Bouchon' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(code(), { target: { value: '123456' } });
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Refuser la demande' })); });
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Demande introuvable ou déjà traitée.'));
  expect(mutateAsync).toHaveBeenCalledWith({ requestId: 'req-1', decision: 'declined', totpCode: '123456' });
});

it('motif de plus de 2 000 caractères : confirmation désactivée', () => {
  render(<ListingRemovalsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Refuser la demande pour Le Bouchon' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Motif (facultatif)'), { target: { value: 'x'.repeat(2001) } });
  fireEvent.change(code(), { target: { value: '123456' } });
  expect((within(dialog).getByRole('button', { name: 'Refuser la demande' }) as HTMLButtonElement).disabled).toBe(true);
});

it('fiche déjà retirée : « Retirer la fiche » permis, avec l’explication des demandes closes', async () => {
  const DELISTED = { ...REQ, id: 'req-3', restaurant_id: 'r-3', restaurant_name: 'Le Zinc', restaurant_status: 'delisted' as const };
  removalsHook.mockReturnValue({ data: [DELISTED], isPending: false, error: null });
  mutateAsync.mockResolvedValue(null);
  render(<ListingRemovalsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Retirer la fiche Le Zinc' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog.textContent).toContain('La fiche est déjà retirée : les demandes en attente seront closes et le demandeur prévenu.');
  fireEvent.change(code(), { target: { value: '123456' } });
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Retirer la fiche' })); });
  await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ requestId: 'req-3', decision: 'removed', totpCode: '123456' }));
});

it('?fiche=<id> : demandes de cette seule fiche, lien vers toutes', () => {
  searchParams = new URLSearchParams('fiche=r-2');
  render(<ListingRemovalsPage />);
  expect(screen.queryByText('Le Bouchon')).toBeNull();
  expect(screen.getByText('Chez Lise')).toBeTruthy();
  expect(screen.getByText('Toutes les fiches').closest('a')).toHaveAttribute('href', '/listings/removals');
});
