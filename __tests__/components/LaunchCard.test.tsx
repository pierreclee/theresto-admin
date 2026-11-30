import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { LaunchCard } from '@/components/config/LaunchCard';
import { ActionError } from '@/lib/api/actionResult';
import { PLATFORM_LAUNCH_CONFLICT_MESSAGE, prelaunchTesterErrorMessage } from '@/lib/utils/prelaunch';
import type { PlatformStatus, PrelaunchTester } from '@/lib/types/platformStatus';

const launchMutate = jest.fn();
const addMutate = jest.fn();
const removeMutate = jest.fn();
const refetch = jest.fn();
const T0 = '2026-12-01T10:00:00.123456+00:00';
const L0 = '2026-11-29T08:00:00.000000+00:00';
const L1 = '2026-11-29T09:00:00.000000+00:00';

const base: PlatformStatus = {
  enabled: false, level: 'clients', startsAt: null, endsAt: null, message: null,
  active: false, announced: false, updatedAt: T0,
};
let state: { data: PlatformStatus | undefined; isPending: boolean; error: Error | null };
let testersState: { data: PrelaunchTester[] | undefined; isPending: boolean; error: Error | null; refetch: jest.Mock };
const testersEnabled: boolean[] = [];

jest.mock('@/lib/hooks/usePlatformStatus', () => ({ usePlatformStatus: () => state }));
jest.mock('@/lib/hooks/usePrelaunch', () => ({
  useUpdatePlatformLaunch: () => ({ mutateAsync: launchMutate }),
  usePrelaunchTesters: (enabled: boolean) => {
    testersEnabled.push(enabled);
    return enabled ? testersState : { data: undefined, isPending: true, error: null, refetch };
  },
  useAddPrelaunchTester: () => ({ mutateAsync: addMutate }),
  useRemovePrelaunchTester: () => ({ mutateAsync: removeMutate }),
}));

const totp = () => screen.getByPlaceholderText('000000');
const dialog = () => screen.getByRole('dialog');
const tester: PrelaunchTester = { id: 't-1', email: 'apple@exemple.fr', label: 'Apple', createdAt: L0 };

function resetMocks() {
  [launchMutate, addMutate, removeMutate, refetch].forEach((m) => m.mockReset().mockResolvedValue({}));
  testersEnabled.length = 0;
}

async function confirmClose(label = 'Fermer l’App') {
  fireEvent.click(within(dialog()).getByRole('checkbox'));
  fireEvent.change(totp(), { target: { value: '123456' } });
  await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: label })); });
}

describe('LaunchCard : ouverture de l App', () => {
  beforeEach(() => {
    resetMocks();
    state = {
      data: { ...base, clientAppLaunched: true, clientAppLaunchedAt: null, launchUpdatedAt: null },
      isPending: false,
      error: null,
    };
    testersState = { data: [], isPending: false, error: null, refetch };
  });

  it('ouverte : état, bouton « Fermer l App client »', () => {
    render(<LaunchCard />);
    expect(screen.getByTestId('launch-state')).toHaveTextContent('App client ouverte au public');
    expect(screen.getByRole('button', { name: 'Fermer l’App client' })).toBeEnabled();
  });

  it('fermée : état « Bientôt disponible », dates, bouton d ouverture', () => {
    state.data = { ...base, clientAppLaunched: false, clientAppLaunchedAt: L0, launchUpdatedAt: L1 };
    render(<LaunchCard />);
    expect(screen.getByTestId('launch-state')).toHaveTextContent('App client fermée — écran « Bientôt disponible »');
    expect(screen.getByText(/Dernière ouverture le 29 nov\. 2026/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ouvrir l’App au public' })).toBeInTheDocument();
  });

  it('fermer : effets rappelés, case puis code obligatoires, version figée', async () => {
    state.data = { ...base, clientAppLaunched: true, clientAppLaunchedAt: null, launchUpdatedAt: L0 };
    const { rerender } = render(<LaunchCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Fermer l’App client' }));
    const d = dialog();
    expect(d).toHaveTextContent('Bientôt disponible');
    expect(d).toHaveTextContent('inscriptions sont fermées');
    expect(d).toHaveTextContent('Le widget, le Hub et l’espace employé restent ouverts');
    const confirm = within(d).getByRole('button', { name: 'Fermer l’App' });
    fireEvent.change(totp(), { target: { value: '123456' } });
    expect(confirm).toBeDisabled(); // case non cochée
    fireEvent.click(within(d).getByRole('checkbox'));
    expect(confirm).toBeEnabled();
    fireEvent.change(totp(), { target: { value: '12' } });
    expect(confirm).toBeDisabled(); // code incomplet
    fireEvent.change(totp(), { target: { value: '123456' } });
    // État relu pendant que la fenêtre est ouverte : la version envoyée ne change pas.
    state = { ...state, data: { ...base, clientAppLaunched: true, launchUpdatedAt: L1 } };
    rerender(<LaunchCard />);
    await act(async () => { fireEvent.click(confirm); });
    expect(launchMutate).toHaveBeenCalledWith({
      totpCode: '123456', input: { launched: false, expectedLaunchUpdatedAt: L0 },
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ouvrir : launched true, version null si jamais modifiée', async () => {
    state.data = { ...base, clientAppLaunched: false, clientAppLaunchedAt: null, launchUpdatedAt: null };
    render(<LaunchCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir l’App au public' }));
    await confirmClose('Ouvrir l’App');
    expect(launchMutate.mock.calls[0][0].input).toEqual({ launched: true, expectedLaunchUpdatedAt: null });
  });

  it('409 : « L état a changé », fenêtre gardée ouverte', async () => {
    launchMutate.mockRejectedValue(new ActionError(PLATFORM_LAUNCH_CONFLICT_MESSAGE, 'conflict'));
    render(<LaunchCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Fermer l’App client' }));
    await confirmClose();
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('L’état a changé : fermez cette fenêtre puis recommencez.');
  });

  it('503 journal : message affiché', async () => {
    launchMutate.mockRejectedValue(new ActionError('Modification annulée : le journal d’administration…', 'audit-log-failed'));
    render(<LaunchCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Fermer l’App client' }));
    await confirmClose();
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('journal');
  });

  it('Edge Function ancienne : « Indisponible », bouton désactivé', () => {
    state.data = { ...base };
    render(<LaunchCard />);
    expect(screen.getByTestId('launch-state')).toHaveTextContent('Indisponible');
    expect(screen.getByRole('button', { name: 'Fermer l’App client' })).toBeDisabled();
    // Pas de section des testeurs : la fonction ne les gère pas.
    expect(screen.queryByText('Testeurs')).toBeNull();
    expect(screen.queryByLabelText('Adresse e-mail')).toBeNull();
  });
});

describe('LaunchCard : testeurs', () => {
  beforeEach(() => {
    resetMocks();
    state = {
      data: { ...base, clientAppLaunched: false, clientAppLaunchedAt: null, launchUpdatedAt: L0 },
      isPending: false,
      error: null,
    };
    testersState = { data: [tester], isPending: false, error: null, refetch };
  });

  it('liste lue seulement à la demande (consultation journalisée)', () => {
    render(<LaunchCard />);
    expect(testersEnabled.every((e) => e === false)).toBe(true);
    expect(screen.queryByText('apple@exemple.fr')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Afficher les testeurs' }));
    expect(testersEnabled.at(-1)).toBe(true);
    // Cartes (téléphone) et tableau : adresse, libellé, date.
    expect(screen.getAllByText('apple@exemple.fr')).toHaveLength(2);
    expect(screen.getByText(/Apple · Ajouté le 29 nov\. 2026/)).toBeInTheDocument();
  });

  it('liste vide, erreur de lecture avec « Réessayer »', () => {
    testersState = { data: [], isPending: false, error: null, refetch };
    const { unmount } = render(<LaunchCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Afficher les testeurs' }));
    expect(screen.getByText('Aucun testeur.')).toBeInTheDocument();
    unmount();
    testersState = { data: undefined, isPending: false, error: new ActionError('Journal indisponible.', 'audit-log-failed'), refetch };
    render(<LaunchCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Afficher les testeurs' }));
    expect(screen.getByText('Journal indisponible.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('ajout : adresse invalide refusée sans fenêtre', () => {
    render(<LaunchCard />);
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'pas-une-adresse' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Adresse e-mail invalide.');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(/sans donnée personnelle/)).toBeInTheDocument();
  });

  it('ajout : code TOTP demandé, adresse normalisée et libellé envoyés', async () => {
    render(<LaunchCard />);
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: ' Recette@Exemple.FR ' } });
    fireEvent.change(screen.getByLabelText(/Libellé/), { target: { value: 'Recette' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    const d = screen.getByRole('dialog', { name: 'Ajouter un testeur' });
    expect(d).toHaveTextContent('recette@exemple.fr');
    const confirm = within(d).getByRole('button', { name: 'Ajouter' });
    expect(confirm).toBeDisabled();
    fireEvent.change(totp(), { target: { value: '123456' } });
    await act(async () => { fireEvent.click(confirm); });
    expect(addMutate).toHaveBeenCalledWith({ totpCode: '123456', input: { email: 'recette@exemple.fr', label: 'Recette' } });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText('Adresse e-mail')).toHaveValue('');
  });

  it('ajout en double : message du serveur, saisie gardée', async () => {
    addMutate.mockRejectedValue(new ActionError('Cette adresse est déjà dans la liste des testeurs.', 'already-exists'));
    render(<LaunchCard />);
    fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'apple@exemple.fr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    fireEvent.change(totp(), { target: { value: '123456' } });
    await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: 'Ajouter' })); });
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('déjà dans la liste');
    expect(screen.getByLabelText('Adresse e-mail')).toHaveValue('apple@exemple.fr');
  });

  it('retrait : confirmation avec l adresse, code TOTP, id envoyé', async () => {
    render(<LaunchCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Afficher les testeurs' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Retirer apple@exemple.fr' })[0]);
    const d = screen.getByRole('dialog', { name: 'Retirer le testeur' });
    expect(d).toHaveTextContent('apple@exemple.fr');
    fireEvent.change(totp(), { target: { value: '123456' } });
    await act(async () => { fireEvent.click(within(d).getByRole('button', { name: 'Retirer' })); });
    expect(removeMutate).toHaveBeenCalledWith({ totpCode: '123456', id: 't-1' });
  });

  it('fenêtre : avertissement relié (aria-describedby), Échap ferme', () => {
    render(<LaunchCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Afficher les testeurs' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Retirer apple@exemple.fr' })[0]);
    const d = screen.getByRole('dialog', { name: 'Retirer le testeur' });
    expect(d).toHaveAccessibleDescription(/n’aura plus accès/);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Échap ignoré pendant l envoi', async () => {
    let resolve: () => void = () => {};
    removeMutate.mockImplementation(() => new Promise<void>((r) => { resolve = r; }));
    render(<LaunchCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Afficher les testeurs' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Retirer apple@exemple.fr' })[0]);
    fireEvent.change(totp(), { target: { value: '123456' } });
    await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: 'Retirer' })); });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(async () => { resolve(); });
  });

  it.each(['ajout', 'retrait'])('%s : code de plus de 5 minutes (permission-denied), fenêtre gardée', async (kind) => {
    const refusal = new ActionError(prelaunchTesterErrorMessage('permission-denied'), 'permission-denied');
    addMutate.mockRejectedValue(refusal);
    removeMutate.mockRejectedValue(refusal);
    render(<LaunchCard />);
    if (kind === 'ajout') {
      fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'nouveau@exemple.fr' } });
      fireEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Afficher les testeurs' }));
      fireEvent.click(screen.getAllByRole('button', { name: 'Retirer apple@exemple.fr' })[0]);
    }
    fireEvent.change(totp(), { target: { value: '123456' } });
    await act(async () => {
      fireEvent.click(within(dialog()).getByRole('button', { name: kind === 'ajout' ? 'Ajouter' : 'Retirer' }));
    });
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('5 minutes');
    expect(totp()).toHaveValue('');
  });
});
