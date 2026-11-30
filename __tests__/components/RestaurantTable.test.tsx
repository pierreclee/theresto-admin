import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { RestaurantTable } from '@/components/restaurants/RestaurantTable';
import type { Restaurant } from '@/lib/types/restaurant';

jest.mock('@/components/restaurants/SubscriptionModal', () => ({
  SubscriptionModal: ({ restaurantName }: { restaurantName: string }) => (
    <div role="dialog" aria-label={`Abonnement de ${restaurantName}`} />
  ),
}));

// Colonnes de public.restaurants (snake_case), lues telles quelles par le tableau depuis 8090cae.
const makeRestaurant = (overrides: Partial<Restaurant> = {}): Restaurant => ({
  id: 'r1',
  name: 'Le Bistro',
  email: 'bistro@example.com',
  approval_status: 'approved',
  subscription_plan: 'free',
  is_mollie_connected: false,
  commission_rate: 5,
  monthly_revenue: 1200,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
  ...overrides,
} as Restaurant);

describe('RestaurantTable', () => {
  it('renders column headers', () => {
    render(<RestaurantTable restaurants={[]} loading={false} onRowClick={jest.fn()} />);
    expect(screen.getByText('Restaurant')).toBeInTheDocument();
    expect(screen.getByText('Email')).toBeInTheDocument();
    expect(screen.getByText('Statut')).toBeInTheDocument();
    expect(screen.getByText('Plan')).toBeInTheDocument();
    expect(screen.getByText('Revenu (MTD)')).toBeInTheDocument();
  });

  it('shows empty state when no data', () => {
    render(<RestaurantTable restaurants={[]} loading={false} onRowClick={jest.fn()} />);
    expect(screen.getByText('Aucune donnée')).toBeInTheDocument();
  });

  it('badge rouge seul pour un restaurant en alerte, types dans l’aria-label', () => {
    const alerts = new Map([['r1', [
      { restaurantId: 'r1', restaurantName: 'Le Bistro', kind: 'pending_lapse', severity: 'warning', since: null, metrics: {} },
      { restaurantId: 'r1', restaurantName: 'Le Bistro', kind: 'ontime_x', severity: 'info', since: null, metrics: {} },
    ]]]);
    render(
      <RestaurantTable
        restaurants={[makeRestaurant(), makeRestaurant({ id: 'r2', name: 'Calme' })]}
        loading={false}
        onRowClick={jest.fn()}
        alertsByRestaurant={alerts}
      />,
    );
    const dots = screen.getAllByRole('img', { name: /^En alerte/ });
    expect(dots).toHaveLength(1);
    expect(dots[0]).toHaveAttribute('aria-label', 'En alerte : Demandes non confirmées à la fin du service, Autre alerte');
    expect(dots[0]).toHaveTextContent('');
  });

  it('renders restaurant name and email', () => {
    const r = makeRestaurant();
    render(<RestaurantTable restaurants={[r]} loading={false} onRowClick={jest.fn()} />);
    expect(screen.getByText('Le Bistro')).toBeInTheDocument();
    expect(screen.getByText('bistro@example.com')).toBeInTheDocument();
  });

  it('renders approval status badge — approved', () => {
    render(<RestaurantTable restaurants={[makeRestaurant({ approval_status: 'approved' })]} loading={false} onRowClick={jest.fn()} />);
    expect(screen.getByText('Approuvé')).toBeInTheDocument();
  });

  it('renders approval status badge — pending', () => {
    render(<RestaurantTable restaurants={[makeRestaurant({ approval_status: 'pending' })]} loading={false} onRowClick={jest.fn()} />);
    expect(screen.getByText('En attente')).toBeInTheDocument();
  });

  it('renders approval status badge — rejected', () => {
    render(<RestaurantTable restaurants={[makeRestaurant({ approval_status: 'rejected' })]} loading={false} onRowClick={jest.fn()} />);
    expect(screen.getByText('Rejeté')).toBeInTheDocument();
  });

  it('renders plan badge — premium', () => {
    render(<RestaurantTable restaurants={[makeRestaurant({ subscription_plan: 'premium' })]} loading={false} onRowClick={jest.fn()} />);
    expect(screen.getByText('Premium')).toBeInTheDocument();
  });

  it('renders plan badge — free', () => {
    render(<RestaurantTable restaurants={[makeRestaurant({ subscription_plan: 'free' })]} loading={false} onRowClick={jest.fn()} />);
    expect(screen.getByText('Essentiel')).toBeInTheDocument();
  });

  it('renders plan badge — croissance', () => {
    render(<RestaurantTable restaurants={[makeRestaurant({ subscription_plan: 'croissance' })]} loading={false} onRowClick={jest.fn()} />);
    expect(screen.getByText('Croissance')).toBeInTheDocument();
  });

  it('renders plan badge — liberte', () => {
    render(<RestaurantTable restaurants={[makeRestaurant({ subscription_plan: 'liberte' })]} loading={false} onRowClick={jest.fn()} />);
    expect(screen.getByText('Liberté')).toBeInTheDocument();
  });

  it('calls onRowClick with the restaurant when a row is clicked', () => {
    const onRowClick = jest.fn();
    const r = makeRestaurant();
    render(<RestaurantTable restaurants={[r]} loading={false} onRowClick={onRowClick} />);
    fireEvent.click(screen.getByText('Le Bistro'));
    expect(onRowClick).toHaveBeenCalledWith(r);
  });

  it('shows skeleton rows when loading', () => {
    const { container } = render(<RestaurantTable restaurants={[]} loading={true} onRowClick={jest.fn()} />);
    const animatedRows = container.querySelectorAll('.animate-pulse');
    expect(animatedRows.length).toBe(5);
  });

  describe('cartes sur téléphone (mobileCards)', () => {
    // Tableau (`hidden md:block`) et cartes (`md:hidden`) sont rendus tous les deux ; jsdom
    // n'applique pas les media queries : chaque vue est visée par `within`.
    const cards = () => within(screen.getByRole('list', { name: 'Restaurants' }));

    it('sans mobileCards : pas de cartes (page Restaurants inchangée)', () => {
      render(<RestaurantTable restaurants={[makeRestaurant()]} loading={false} onRowClick={jest.fn()} />);
      expect(screen.queryByRole('list', { name: 'Restaurants' })).toBeNull();
    });

    it('carte : nom, e-mail, statut, formule et revenu ; tableau caché sous md', () => {
      const r = makeRestaurant({ approval_status: 'pending', subscription_plan: 'croissance' });
      const { container } = render(<RestaurantTable restaurants={[r]} loading={false} onRowClick={jest.fn()} mobileCards />);
      expect(cards().getByText('Le Bistro')).toBeInTheDocument();
      expect(cards().getByText('bistro@example.com')).toBeInTheDocument();
      expect(cards().getByText('En attente')).toBeInTheDocument();
      expect(cards().getByText('Croissance')).toBeInTheDocument();
      expect(cards().getByText(/1\s?200,00\s?€/)).toBeInTheDocument();
      expect(screen.getByRole('list', { name: 'Restaurants' })).toHaveClass('md:hidden');
      expect(container.querySelector('table')!.parentElement).toHaveClass('hidden', 'md:block');
    });

    it('clic sur la carte = clic sur la ligne, une seule fois', () => {
      const onRowClick = jest.fn();
      const r = makeRestaurant();
      render(<RestaurantTable restaurants={[r]} loading={false} onRowClick={onRowClick} mobileCards />);
      fireEvent.click(cards().getByText('bistro@example.com'));
      expect(onRowClick).toHaveBeenCalledTimes(1);
      expect(onRowClick).toHaveBeenCalledWith(r);
    });

    it('formule : ouvre la modale d’abonnement sans ouvrir la fiche', () => {
      const onRowClick = jest.fn();
      render(<RestaurantTable restaurants={[makeRestaurant()]} loading={false} onRowClick={onRowClick} mobileCards />);
      fireEvent.click(cards().getByTitle("Modifier l'abonnement"));
      expect(onRowClick).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Abonnement de Le Bistro' })).toBeInTheDocument();
    });

    it('chargement et liste vide', () => {
      const { rerender } = render(<RestaurantTable restaurants={[]} loading mobileCards onRowClick={jest.fn()} />);
      expect(screen.getByRole('list', { name: 'Restaurants' }).querySelectorAll('.animate-pulse')).toHaveLength(3);
      rerender(<RestaurantTable restaurants={[]} loading={false} mobileCards onRowClick={jest.fn()} />);
      expect(cards().getByText('Aucune donnée')).toBeInTheDocument();
    });
  });
});
