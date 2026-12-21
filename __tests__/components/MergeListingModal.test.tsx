// Fusion d'une fiche : recherche d'un partenaire (après une pause), deux noms et adresses,
// avertissement, code TOTP obligatoire, confirmation impossible sans cible.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ActionError } from '@/lib/api/actionResult';

const searchHook = jest.fn();
const mutateAsync = jest.fn();
jest.mock('@/lib/hooks/useListings', () => ({
  usePartnerRestaurantSearch: (q: string) => searchHook(q),
  useMergeListing: () => ({ mutateAsync }),
}));

import { MergeListingModal, MERGE_WARNING } from '@/components/listings/MergeListingModal';

const LISTING = { id: 'lst-1', name: 'Le Bouchon (fiche)', address: '1 rue A, Rouen' };
const PARTNER = { id: 'p-1', name: 'Le Bouchon', address: '1 rue A, 76000 Rouen', slug: 'le-bouchon' };

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  searchHook.mockImplementation((q: string) => (q.length >= 2
    ? { data: [PARTNER, { ...PARTNER, id: 'lst-1', name: 'elle-même' }], isPending: false, error: null }
    : { data: undefined, isPending: true, error: null }));
});
afterEach(() => jest.useRealTimers());

function typeQuery(value: string) {
  fireEvent.change(screen.getByPlaceholderText('Nom du restaurant'), { target: { value } });
  act(() => { jest.advanceTimersByTime(400); });
}
const code = () => screen.getByLabelText(/Code de votre application/);
const confirm = () => screen.getByRole('button', { name: 'Fusionner' }) as HTMLButtonElement;

it('avertissement affiché, recherche après une pause, la fiche elle-même jamais proposée', () => {
  render(<MergeListingModal listing={LISTING} onClose={jest.fn()} />);
  expect(screen.getByText(MERGE_WARNING)).toBeTruthy();
  typeQuery('Bou');
  expect(searchHook).toHaveBeenLastCalledWith('Bou');
  expect(screen.getAllByRole('radio')).toHaveLength(1);
  expect(screen.queryByText('elle-même')).toBeNull();
});

it('sans cible : confirmation désactivée même avec le code', () => {
  render(<MergeListingModal listing={LISTING} onClose={jest.fn()} />);
  fireEvent.change(code(), { target: { value: '123456' } });
  expect(confirm().disabled).toBe(true);
});

it('cible choisie : deux noms et adresses, fusion avec le code, puis onMerged', async () => {
  jest.useRealTimers();
  const onMerged = jest.fn();
  const onClose = jest.fn();
  mutateAsync.mockResolvedValue(null);
  render(<MergeListingModal listing={LISTING} onClose={onClose} onMerged={onMerged} />);
  fireEvent.change(screen.getByPlaceholderText('Nom du restaurant'), { target: { value: 'Bou' } });
  await waitFor(() => expect(screen.getByRole('radio')).toBeTruthy());
  fireEvent.click(screen.getByRole('radio'));
  const summary = screen.getByLabelText('Fusion');
  expect(summary.textContent).toContain('Le Bouchon (fiche)');
  expect(summary.textContent).toContain('1 rue A, 76000 Rouen');
  fireEvent.change(code(), { target: { value: '123456' } });
  fireEvent.click(confirm());
  await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ listingId: 'lst-1', targetId: 'p-1', totpCode: '123456' }));
  expect(onMerged).toHaveBeenCalledWith(PARTNER);
  expect(onClose).toHaveBeenCalled();
});

it('refus (partenaire introuvable) : message affiché, fenêtre gardée', async () => {
  jest.useRealTimers();
  mutateAsync.mockRejectedValue(new ActionError('Fiche ou restaurant partenaire introuvable.', 'not-found'));
  const onClose = jest.fn();
  render(<MergeListingModal listing={LISTING} onClose={onClose} />);
  fireEvent.change(screen.getByPlaceholderText('Nom du restaurant'), { target: { value: 'Bou' } });
  await waitFor(() => expect(screen.getByRole('radio')).toBeTruthy());
  fireEvent.click(screen.getByRole('radio'));
  fireEvent.change(code(), { target: { value: '123456' } });
  fireEvent.click(confirm());
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Fiche ou restaurant partenaire introuvable.'));
  expect(onClose).not.toHaveBeenCalled();
});
