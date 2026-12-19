/**
 * Lecture de la carte par import-menu (mode admin) depuis le navigateur : bornes vérifiées
 * avant l'envoi, corps exact, refus 403 expliqué.
 */
const invoke = jest.fn();
jest.mock('@/lib/supabase/invokeFunctionFromBrowser', () => ({
  invokeEdgeFunctionFromBrowser: (...args: unknown[]) => invoke(...args),
}));

import { menuFilesProblem, readListingMenu } from '@/lib/listings/listingMenuImport';

const MB = 1024 * 1024;
const file = (name: string, type: string, content = 'abc') => new File([content], name, { type });

beforeEach(() => invoke.mockReset());

describe('menuFilesProblem', () => {
  it('formats, nombre, poids par photo et total', () => {
    expect(menuFilesProblem([])).toBe('Ajoutez au moins une photo ou un PDF.');
    expect(menuFilesProblem([{ name: 'a.gif', type: 'image/gif', size: 1 }])).toMatch(/formats acceptés/);
    expect(menuFilesProblem(Array.from({ length: 11 }, () => ({ name: 'a.png', type: 'image/png', size: 1 })))).toBe('10 fichiers au plus.');
    expect(menuFilesProblem([{ name: 'a.jpg', type: 'image/jpeg', size: 5 * MB + 1 }])).toMatch(/5 Mo au plus/);
    expect(menuFilesProblem([{ name: 'a.pdf', type: 'application/pdf', size: 6 * MB }, { name: 'b.pdf', type: 'application/pdf', size: 5 * MB }]))
      .toMatch(/10 Mo au plus en tout/);
    expect(menuFilesProblem([{ name: 'a.pdf', type: 'application/pdf', size: 8 * MB }, { name: 'b.jpg', type: 'image/jpg', size: MB }])).toBeNull();
  });
});

describe('readListingMenu', () => {
  it('corps : restaurantId, fichiers en base64 avec leur type, asAdmin', async () => {
    invoke.mockResolvedValue({ ok: true, data: { draft: { categories: [] }, remainingToday: null } });
    const result = await readListingMenu('r-1', [file('carte.pdf', 'application/pdf', '%PDF')]);
    expect(invoke).toHaveBeenCalledWith('import-menu', {
      restaurantId: 'r-1', files: [{ mediaType: 'application/pdf', data: Buffer.from('%PDF').toString('base64') }], asAdmin: true,
    });
    expect(result).toMatchObject({ ok: true, data: { draft: { categories: [] } } });
  });

  it('fichiers refusés : aucun appel', async () => {
    expect(await readListingMenu('r-1', [file('a.gif', 'image/gif')])).toMatchObject({ ok: false, code: 'invalid-argument' });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('403 : message qui explique les deux causes ; plafond du jour rendu tel quel', async () => {
    invoke.mockResolvedValue({ ok: false, code: 'permission-denied', error: 'Lecture réservée aux fiches non partenaires.' });
    expect(await readListingMenu('r-1', [file('a.png', 'image/png')])).toMatchObject({ ok: false, error: expect.stringMatching(/code de vérification a expiré/) });
    invoke.mockResolvedValue({ ok: false, code: 'resource-exhausted', error: "Limite de lectures de cartes atteinte pour aujourd'hui." });
    expect(await readListingMenu('r-1', [file('a.png', 'image/png')])).toMatchObject({ ok: false, error: "Limite de lectures de cartes atteinte pour aujourd'hui." });
  });
});
