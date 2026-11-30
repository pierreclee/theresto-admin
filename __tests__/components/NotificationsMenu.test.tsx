import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { NotificationFeed, NotificationItem } from '@/lib/types/notifications';

// Cloche de l'en-tête : pastille des nouveautés (« 9+ »), libellés par sorte, liens qui ferment
// le panneau, repère « vu » posé à l'ouverture avec le computedAt de la liste affichée,
// Échap / clic dehors, états vide, erreur et sources indisponibles.

const markSeen = jest.fn();
const refetch = jest.fn();
let query: { data?: NotificationFeed; isError: boolean; isFetching: boolean };

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, className, onClick }: {
    children: React.ReactNode; href: string; className?: string; onClick?: () => void;
  }) => (
    <a href={href} className={className} onClick={(e) => { e.preventDefault(); onClick?.(); }}>{children}</a>
  ),
}));
jest.mock('@/lib/hooks/useNotifications', () => ({
  useNotifications: () => ({ ...query, refetch }),
  useMarkNotificationsSeen: () => ({ mutate: markSeen }),
}));

import { NotificationsMenu } from '@/components/NotificationsMenu';

const COMPUTED_AT = '2026-11-30T09:12:00+00:00';

function item(over: Partial<NotificationItem>): NotificationItem {
  return {
    kind: 'access_request', subkind: null, severity: 'info', occurredAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    dueAt: null, restaurantId: null, restaurantName: null, refId: null, key: '', count: 1, href: '/access-requests', unseen: false,
    ...over,
  };
}

function feed(items: NotificationItem[], over: Partial<NotificationFeed> = {}): NotificationFeed {
  return {
    items,
    counts: { items: items.length, critical: 0, warning: 0, info: 0, unseen: 0, byKind: {} },
    lastSeenAt: null,
    unseenCount: items.filter((i) => i.unseen).length,
    computedAt: COMPUTED_AT,
    alertsComputedAt: null,
    alertsTruncated: false,
    degraded: [],
    ...over,
  };
}

const bell = () => screen.getByRole('button', { name: /^Notifications/ });

beforeEach(() => {
  jest.clearAllMocks();
  query = { data: undefined, isError: false, isFetching: false };
});

describe('NotificationsMenu', () => {
  it('pastille : nombre de nouveautés, « 9+ » au-delà, libellé accessible', () => {
    query.data = feed([], { unseenCount: 3 });
    const { rerender } = render(<NotificationsMenu />);
    expect(screen.getByTestId('notifications-badge')).toHaveTextContent('3');
    expect(bell()).toHaveAccessibleName('Notifications (3 nouvelles)');

    query.data = feed([], { unseenCount: 12 });
    rerender(<NotificationsMenu />);
    expect(screen.getByTestId('notifications-badge')).toHaveTextContent('9+');

    query.data = feed([], { unseenCount: 0 });
    rerender(<NotificationsMenu />);
    expect(screen.queryByTestId('notifications-badge')).toBeNull();
    expect(bell()).toHaveAccessibleName('Notifications');
  });

  it('ouverture : libellés par sorte, restaurant, liens, point « nouveau », repère posé au computedAt', () => {
    query.data = feed([
      item({ kind: 'restaurant_approval', subkind: 'pending', severity: 'warning', restaurantName: 'Le Rouennais', refId: 'r1', href: '/approvals', unseen: true }),
      item({ kind: 'kbis_to_verify', severity: 'warning', restaurantName: 'Chez Paul', refId: 'r2', href: '/restaurants/r2' }),
      item({ kind: 'booking_dispute', subkind: 'needs_response', severity: 'critical', dueAt: '2026-12-01T09:00:00+00:00', refId: 'du_1', href: '/disputes' }),
      item({ kind: 'new_accounts', count: 3, href: '/users' }),
      item({ kind: 'ontime_contested', count: 2, severity: 'warning', href: '/ontime' }),
      item({ kind: 'restaurant_alert', subkind: 'subscription_unpaid', severity: 'critical', refId: 'r3', href: '/restaurants/r3' }),
      item({ kind: 'erasure_blocked', count: 1, severity: 'warning', href: '/monitoring' }),
    ]);
    render(<NotificationsMenu />);
    expect(bell()).toHaveAttribute('aria-haspopup', 'dialog');
    expect(bell()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(bell());
    expect(bell()).toHaveAttribute('aria-expanded', 'true');

    const panel = screen.getByRole('dialog', { name: 'À traiter' });
    const link = (name: RegExp) => within(panel).getByRole('link', { name });
    expect(link(/Restaurant à valider/)).toHaveAttribute('href', '/approvals');
    expect(link(/Restaurant à valider/)).toHaveTextContent('Le Rouennais');
    expect(link(/Restaurant à valider/)).toHaveTextContent('il y a 5 minutes');
    expect(link(/Kbis déposé à vérifier/)).toHaveAttribute('href', '/restaurants/r2');
    expect(link(/Litige à répondre avant le 1 décembre/)).toHaveAttribute('href', '/disputes');
    expect(link(/3 nouveaux comptes/)).toHaveAttribute('href', '/users');
    expect(link(/2 contestations OnTime à trancher/)).toHaveAttribute('href', '/ontime');
    expect(link(/Abonnement impayé/)).toHaveAttribute('href', '/restaurants/r3');
    expect(link(/1 effacement RGPD bloqué/)).toHaveAttribute('href', '/monitoring');
    expect(within(panel).getAllByTestId('unseen-dot')).toHaveLength(1);

    expect(markSeen).toHaveBeenCalledTimes(1);
    expect(markSeen).toHaveBeenCalledWith({
      seenAt: COMPUTED_AT,
      keys: [
        'restaurant_approval:pending:r1', 'kbis_to_verify::r2', 'booking_dispute:needs_response:du_1',
        'new_accounts::', 'ontime_contested::', 'restaurant_alert:subscription_unpaid:r3', 'erasure_blocked::',
      ],
    });
  });

  it('liste affichée figée après le repère : le point « nouveau » reste visible', () => {
    query.data = feed([item({ unseen: true, refId: 'a1' })]);
    const { rerender } = render(<NotificationsMenu />);
    fireEvent.click(bell());
    // Relecture après le repère : plus rien de nouveau.
    query.data = feed([item({ unseen: false, refId: 'a1' })], { computedAt: '2026-11-30T09:13:00+00:00' });
    rerender(<NotificationsMenu />);
    expect(screen.getAllByTestId('unseen-dot')).toHaveLength(1);
    expect(markSeen).toHaveBeenCalledTimes(1);
  });

  it('un lien ferme le panneau', () => {
    query.data = feed([item({})]);
    render(<NotificationsMenu />);
    fireEvent.click(bell());
    fireEvent.click(screen.getByRole('link', { name: /Demande d’espace restaurant/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Échap ferme et rend le focus à la cloche ; clic dehors ferme', () => {
    query.data = feed([]);
    render(<><button type="button">Ailleurs</button><NotificationsMenu /></>);
    fireEvent.click(bell());
    act(() => { screen.getByRole('dialog').focus(); });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(bell()).toHaveFocus();

    fireEvent.click(bell());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Ailleurs' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('bureau : focus dans le panneau à l’ouverture, fermé quand le focus en sort', () => {
    query.data = feed([item({})]);
    render(<><NotificationsMenu /><button type="button">Ailleurs</button></>);
    fireEvent.click(bell());
    const panel = screen.getByRole('dialog');
    expect(panel).toHaveFocus();
    expect(panel).not.toHaveAttribute('aria-modal');
    // Focus resté dans le panneau : ouvert.
    const link = screen.getByRole('link');
    act(() => { link.focus(); });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => { screen.getByRole('button', { name: 'Ailleurs' }).focus(); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  describe('téléphone', () => {
    const original = window.matchMedia;
    beforeEach(() => {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
      });
    });
    afterEach(() => {
      Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: original });
    });

    it('feuille modale : aria-modal, Tab gardé dans la feuille', () => {
      query.data = feed([item({ refId: 'a' }), item({ refId: 'b', kind: 'kbis_to_verify', href: '/restaurants/b' })]);
      render(<><NotificationsMenu /><button type="button">Ailleurs</button></>);
      fireEvent.click(bell());
      const panel = screen.getByRole('dialog');
      expect(panel).toHaveAttribute('aria-modal', 'true');
      expect(panel).toHaveFocus();
      const close = within(panel).getByRole('button', { name: 'Fermer les notifications' });
      const links = within(panel).getAllByRole('link');
      const last = links[links.length - 1];
      act(() => { last.focus(); });
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(close).toHaveFocus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(last).toHaveFocus();
      // Focus parti ailleurs : la feuille reste ouverte (le piège le ramène au prochain Tab).
      act(() => { screen.getByRole('button', { name: 'Ailleurs' }).focus(); });
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });

  it('état vide : « Rien à traiter »', () => {
    query.data = feed([]);
    render(<NotificationsMenu />);
    fireEvent.click(bell());
    expect(screen.getByText('Rien à traiter')).toBeInTheDocument();
  });

  it('erreur : « Notifications indisponibles » et Réessayer, sans repère posé', () => {
    query.isError = true;
    render(<NotificationsMenu />);
    fireEvent.click(bell());
    expect(screen.getByRole('alert')).toHaveTextContent('Notifications indisponibles');
    fireEvent.click(screen.getByRole('button', { name: /Réessayer/ }));
    expect(refetch).toHaveBeenCalled();
    expect(markSeen).not.toHaveBeenCalled();
  });

  it('sources en erreur : ligne discrète', () => {
    query.data = feed([item({})], { degraded: ['restaurant_alert'] });
    render(<NotificationsMenu />);
    fireEvent.click(bell());
    expect(screen.getByText('Certaines sources sont indisponibles')).toBeInTheDocument();
  });

  it('alertes tronquées : même ligne discrète ; sinon rien', () => {
    query.data = feed([item({})], { alertsTruncated: true });
    const { unmount } = render(<NotificationsMenu />);
    fireEvent.click(bell());
    expect(screen.getByText('Certaines sources sont indisponibles')).toBeInTheDocument();
    unmount();

    query.data = feed([item({})]);
    render(<NotificationsMenu />);
    fireEvent.click(bell());
    expect(screen.queryByText('Certaines sources sont indisponibles')).toBeNull();
  });
});
