// « Inviter le restaurateur » d'une fiche : choix du parcours, fiche passée à la fenêtre choisie.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { InviteListingOwner } from '@/components/listings/InviteListingOwner';

jest.mock('@/components/restaurants/InviteRestaurantModal', () => ({
  InviteRestaurantModal: (p: { listing?: { id: string } }) => <div data-testid="email">{p.listing?.id}</div>,
}));
jest.mock('@/components/restaurants/AccompaniedOnboardingModal', () => ({
  AccompaniedOnboardingModal: (p: { listing?: { id: string } }) => <div data-testid="accompanied">{p.listing?.id}</div>,
}));

it.each([
  ['Invitation par e-mail (7 jours)', 'email'],
  ['Parcours accompagné (2 heures, lien et QR code)', 'accompanied'],
])('%s : fenêtre ouverte avec la fiche liée', (label, testId) => {
  render(<InviteListingOwner listing={{ id: 'lst-1', name: 'Le Bistrot' }} onClose={jest.fn()} />);
  expect(screen.getByRole('dialog').textContent).toMatch(/liée à la fiche « Le Bistrot »/);
  fireEvent.click(screen.getByRole('button', { name: label }));
  expect(screen.getByTestId(testId).textContent).toBe('lst-1');
});
