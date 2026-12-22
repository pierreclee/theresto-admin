// Carte d'une fiche par lecture de photos ou d'un PDF : fichiers contrôlés, lecture après le
// code TOTP, relecture (prix, suppression), publication de la charge, retrait de la carte.
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const saveMenu = jest.fn();
const deleteMenu = jest.fn();
const readMenu = jest.fn();
const verify = jest.fn();
const toast = jest.fn();
jest.mock('@/components/shared/Toaster', () => ({ useToast: () => toast }));
jest.mock('@/lib/hooks/useListings', () => ({
  useSaveListingMenu: () => ({ mutateAsync: saveMenu, isPending: false }),
  useDeleteListingMenu: () => ({ mutateAsync: deleteMenu, isPending: false }),
}));
jest.mock('@/lib/auth/verifyTotp', () => ({ verifyTotpCode: (c: string) => verify(c) }));
jest.mock('@/lib/listings/listingMenuImport', () => {
  const actual = jest.requireActual('@/lib/listings/listingMenuImport');
  return { ...actual, readListingMenu: (...a: unknown[]) => readMenu(...a) };
});

import { ListingMenuImport, MENU_ORDER_REMINDER } from '@/components/listings/ListingMenuImport';

const DRAFT = {
  menuName: 'Carte',
  categories: [{
    name: 'Plats', destination: 'kitchen',
    dishes: [
      { name: 'Steak', description: '', price: null, variantGroups: [], allergens: [], dietaryRestrictions: [], doubt: 'Prix illisible' },
      { name: 'Tarte', description: '', price: 6, variantGroups: [], allergens: [], dietaryRestrictions: [], doubt: null },
    ],
  }],
  fixedMenus: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  verify.mockResolvedValue(undefined);
});

async function addFile(name = 'carte.pdf', type = 'application/pdf') {
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Fichiers de la carte'), { target: { files: [new File(['%PDF'], name, { type })] } });
  });
}

async function readWithCode() {
  fireEvent.click(screen.getByRole('button', { name: 'Lire la carte' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText(/Code de votre application/), { target: { value: '123456' } });
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Lire la carte' })); });
}

it('rappel de l’ordre du bouton Menu ; « Lire la carte » désactivé sans fichier ou avec un format refusé', async () => {
  render(<ListingMenuImport restaurantId="r-1" hasTheRestoMenu={false} />);
  expect(screen.getByText(MENU_ORDER_REMINDER)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Lire la carte' }) as HTMLButtonElement).disabled).toBe(true);
  await addFile('a.gif', 'image/gif');
  expect(screen.getByRole('alert').textContent).toMatch(/formats acceptés/);
  expect((screen.getByRole('button', { name: 'Lire la carte' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('button', { name: 'Retirer la carte' })).toBeNull();
});

it('lecture après le code, relecture puis publication de la charge', async () => {
  readMenu.mockResolvedValue({ ok: true, data: { draft: DRAFT } });
  saveMenu.mockResolvedValue({ menuId: 'm-1' });
  render(<ListingMenuImport restaurantId="r-1" hasTheRestoMenu={false} />);
  await addFile();
  await readWithCode();
  expect(verify).toHaveBeenCalledWith('123456');
  expect(readMenu).toHaveBeenCalledWith('r-1', [expect.any(File)]);
  await screen.findByText('À vérifier : Prix illisible');
  // Prix manquant : publication impossible.
  expect(screen.getByText('« Steak » : prix manquant ou invalide.')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Publier la carte' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Prix de Steak'), { target: { value: '18,5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Supprimer Tarte' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Publier la carte' })); });
  await waitFor(() => expect(saveMenu).toHaveBeenCalledWith({
    id: 'r-1',
    menu: {
      name: 'Carte',
      categories: [{
        name: 'Plats', destination: 'kitchen',
        dishes: [{ name: 'Steak', description: '', price: 18.5, allergens: [], dietary_restrictions: [], variant_groups: [] }],
      }],
    },
  }));
  expect(toast).toHaveBeenCalledWith('Carte publiée');
});

it('refus de la lecture (plafond du jour) : message dans la fenêtre, aucun brouillon', async () => {
  readMenu.mockResolvedValue({ ok: false, code: 'resource-exhausted', error: "Limite de lectures de cartes atteinte pour aujourd'hui." });
  render(<ListingMenuImport restaurantId="r-1" hasTheRestoMenu={false} />);
  await addFile();
  await readWithCode();
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe("Limite de lectures de cartes atteinte pour aujourd'hui."));
  expect(screen.queryByRole('button', { name: 'Publier la carte' })).toBeNull();
});

it('code invalide : rien n’est envoyé', async () => {
  verify.mockRejectedValue(new Error('Code de vérification invalide'));
  render(<ListingMenuImport restaurantId="r-1" hasTheRestoMenu={false} />);
  await addFile();
  await readWithCode();
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Code de vérification invalide'));
  expect(readMenu).not.toHaveBeenCalled();
});

it('carte TheResto existante : « Retirer la carte » après confirmation', async () => {
  deleteMenu.mockResolvedValue(null);
  render(<ListingMenuImport restaurantId="r-1" hasTheRestoMenu />);
  fireEvent.click(screen.getByRole('button', { name: /Retirer la carte/ }));
  const dialog = screen.getByRole('dialog');
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Retirer la carte' })); });
  expect(deleteMenu).toHaveBeenCalledWith('r-1');
  expect(toast).toHaveBeenCalledWith('Carte retirée');
});
