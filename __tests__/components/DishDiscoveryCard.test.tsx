import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { DishDiscoveryCard } from '@/components/config/DishDiscoveryCard';
import { ActionError } from '@/lib/api/actionResult';
import { PLATFORM_FEATURES_CONFLICT_MESSAGE } from '@/lib/utils/platformStatus';
import type { PlatformStatus } from '@/lib/types/platformStatus';

const mutateAsync = jest.fn();
const T0 = '2026-12-01T10:00:00.123456+00:00';
const F0 = '2026-11-29T08:00:00.000000+00:00';
const F1 = '2026-11-29T09:00:00.000000+00:00';

const base: PlatformStatus = {
  enabled: false, level: 'clients', startsAt: null, endsAt: null, message: null,
  active: false, announced: false, updatedAt: T0,
};
let state: { data: PlatformStatus | undefined; isPending: boolean; error: Error | null };

jest.mock('@/lib/hooks/usePlatformStatus', () => ({
  usePlatformStatus: () => state,
  useUpdatePlatformFeatures: () => ({ mutateAsync }),
}));

const totp = () => screen.getByPlaceholderText('000000');

describe('DishDiscoveryCard', () => {
  beforeEach(() => {
    mutateAsync.mockReset().mockResolvedValue({});
    state = { data: { ...base, dishDiscoveryEnabled: false, featuresUpdatedAt: null }, isPending: false, error: null };
  });

  it('coupé par défaut : état et texte d aide', () => {
    render(<DishDiscoveryCard />);
    expect(screen.getByTestId('dish-discovery-state')).toHaveTextContent('Éteint');
    expect(screen.getByText(/seuls les plats avec une photo déposée sont proposés/)).toBeInTheDocument();
    expect(screen.getByText(/anciennes versions de l.app mobile gardent le mode Plats/)).toBeInTheDocument();
  });

  it('allumer : code TOTP, version des fonctionnalités figée à l ouverture (jamais updatedAt)', async () => {
    state.data = { ...base, dishDiscoveryEnabled: false, featuresUpdatedAt: F0 };
    const { rerender } = render(<DishDiscoveryCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Allumer' }));
    expect(screen.getByRole('dialog', { name: 'Allumer l’écran Plats' })).toBeInTheDocument();
    const confirm = screen.getAllByRole('button', { name: 'Allumer' }).at(-1)!;
    expect(confirm).toBeDisabled();
    // État relu pendant que la fenêtre est ouverte : la version envoyée ne change pas.
    state = { ...state, data: { ...base, updatedAt: 'autre', dishDiscoveryEnabled: false, featuresUpdatedAt: F1 } };
    rerender(<DishDiscoveryCard />);
    fireEvent.change(totp(), { target: { value: '123456' } });
    expect(confirm).toBeEnabled();
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mutateAsync).toHaveBeenCalledWith({
      totpCode: '123456',
      input: { dishDiscoveryEnabled: true, expectedFeaturesUpdatedAt: F0 },
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('jamais modifié : version null envoyée', async () => {
    render(<DishDiscoveryCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Allumer' }));
    fireEvent.change(totp(), { target: { value: '123456' } });
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Allumer' }).at(-1)!);
    });
    expect(mutateAsync.mock.calls[0][0].input).toEqual({ dishDiscoveryEnabled: true, expectedFeaturesUpdatedAt: null });
  });

  it('allumé : « Éteindre » envoie false', async () => {
    state.data = { ...base, dishDiscoveryEnabled: true, featuresUpdatedAt: F0 };
    render(<DishDiscoveryCard />);
    expect(screen.getByTestId('dish-discovery-state')).toHaveTextContent('Allumé');
    fireEvent.click(screen.getByRole('button', { name: 'Éteindre' }));
    fireEvent.change(totp(), { target: { value: '123456' } });
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Éteindre' }).at(-1)!);
    });
    expect(mutateAsync.mock.calls[0][0].input).toEqual({ dishDiscoveryEnabled: false, expectedFeaturesUpdatedAt: F0 });
  });

  it('conflit : message affiché, fenêtre gardée ouverte', async () => {
    mutateAsync.mockRejectedValue(new ActionError(PLATFORM_FEATURES_CONFLICT_MESSAGE, 'conflict'));
    render(<DishDiscoveryCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Allumer' }));
    fireEvent.change(totp(), { target: { value: '123456' } });
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Allumer' }).at(-1)!);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('modifié entre-temps');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Edge Function ancienne (champs absents) : « Indisponible », bouton désactivé', () => {
    state.data = { ...base };
    render(<DishDiscoveryCard />);
    expect(screen.getByTestId('dish-discovery-state')).toHaveTextContent('Indisponible');
    const button = screen.getByRole('button', { name: 'Allumer' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lecture en échec : message, pas de bouton', () => {
    state = { data: undefined, isPending: false, error: new ActionError('Impossible de charger l’état de la maintenance.') };
    render(<DishDiscoveryCard />);
    expect(screen.getByText('Impossible de lire le réglage de l’écran Plats.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Allumer' })).toBeNull();
  });
});
