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

import { ListingMenuImport, MENU_ORDER_REMINDER, PASTE_HELP } from '@/components/listings/ListingMenuImport';
import { MENU_IMPORT_COPY_PROMPT } from '@/lib/listings/menuImportPrompt';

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

describe('sans lecture automatique (copier-coller)', () => {
  function openPasteTab() {
    fireEvent.click(screen.getByRole('tab', { name: 'Sans lecture automatique (copier-coller)' }));
  }

  it('« Copier les consignes » met les consignes dans le presse-papiers ; « Voir les consignes » les affiche', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<ListingMenuImport restaurantId="r-1" hasTheRestoMenu={false} />);
    openPasteTab();
    expect(screen.getByText(PASTE_HELP)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copier les consignes' })); });
    expect(writeText).toHaveBeenCalledWith(MENU_IMPORT_COPY_PROMPT);
    expect(toast).toHaveBeenCalledWith('Consignes copiées');
    expect(screen.getByText('Voir les consignes')).toBeTruthy();
    expect(screen.getByText((_, el) => el?.tagName === 'PRE' && el.textContent === MENU_IMPORT_COPY_PROMPT)).toBeTruthy();
  });

  it('copie refusée par le navigateur : message d’erreur', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: jest.fn().mockRejectedValue(new Error('no')) }, configurable: true });
    render(<ListingMenuImport restaurantId="r-1" hasTheRestoMenu={false} />);
    openPasteTab();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copier les consignes' })); });
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Copie impossible/), 'error');
  });

  it('JSON illisible : message avec la ligne, pas de relecture', () => {
    render(<ListingMenuImport restaurantId="r-1" hasTheRestoMenu={false} />);
    openPasteTab();
    fireEvent.change(screen.getByLabelText('Réponse JSON'), { target: { value: '{\n  "menuName": "Carte",\n  "categories" []\n}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir dans la relecture' }));
    expect(screen.getByRole('alert').textContent).toBe('JSON illisible : erreur de syntaxe ligne 3.');
    expect(screen.queryByRole('button', { name: 'Publier la carte' })).toBeNull();
  });

  it('réponse collée (clôtures et texte autour) → relecture → publication, sans lecture ni code', async () => {
    saveMenu.mockResolvedValue({ menuId: 'm-1' });
    render(<ListingMenuImport restaurantId="r-1" hasTheRestoMenu={false} />);
    openPasteTab();
    const pasted = `Voici la carte :\n\`\`\`json\n${JSON.stringify({ ...DRAFT, noMenuFound: false })}\n\`\`\`\nBon appétit.`;
    fireEvent.change(screen.getByLabelText('Réponse JSON'), { target: { value: pasted } });
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir dans la relecture' }));
    await screen.findByText('À vérifier : Prix illisible');
    expect(screen.queryByRole('dialog')).toBeNull();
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
    expect(readMenu).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('Carte publiée');
  });
});
