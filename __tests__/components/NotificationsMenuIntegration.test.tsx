import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Cloche avec le vrai hook (seules les actions serveur sont simulées) : à l'ouverture, le repère
// est posé au computed_at exact (microsecondes) avec les clés des éléments affichés ; la liste
// reste figée pendant l'ouverture, même après la relecture qui suit le repère ; la pastille,
// elle, suit la relecture ; une nouvelle ouverture fige la liste à jour et l'envoie.

const getFeed = jest.fn();
const markSeen = jest.fn();

jest.mock('next/navigation', () => ({ usePathname: () => '/' }));
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ isAdmin: true, sessionValid: true }) }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, onClick }: { children: React.ReactNode; href: string; onClick?: () => void }) => (
    <a href={href} onClick={(e) => { e.preventDefault(); onClick?.(); }}>{children}</a>
  ),
}));
jest.mock('@/lib/actions/notifications', () => ({
  getNotificationFeedAction: () => getFeed(),
  markNotificationsSeenAction: (seenAt: string, keys: string[]) => markSeen(seenAt, keys),
}));

import { NotificationsMenu } from '@/components/NotificationsMenu';

const T1 = '2026-11-30T09:12:00.123456+00:00';
const T2 = '2026-11-30T09:13:00.654321+00:00';

const approval = {
  kind: 'restaurant_approval', subkind: 'pending', severity: 'warning', occurredAt: '2026-11-30T09:00:00Z',
  dueAt: null, restaurantId: 'r1', restaurantName: 'Le Rouennais', refId: 'r1', key: 'restaurant_approval:pending:r1',
  count: 1, href: '/approvals',
};
const access = {
  kind: 'access_request', subkind: null, severity: 'info', occurredAt: '2026-11-30T09:12:30Z',
  dueAt: null, restaurantId: null, restaurantName: null, refId: 'q1', key: 'access_request::q1',
  count: 1, href: '/access-requests',
};
const counts = { items: 0, critical: 0, warning: 0, info: 0, unseen: 0, byKind: {} };
const feed1 = {
  items: [{ ...approval, unseen: true }], counts, lastSeenAt: null, unseenCount: 1,
  computedAt: T1, alertsComputedAt: null, alertsTruncated: false, degraded: [],
};
// Après le repère : l'approbation est vue, une demande d'espace est arrivée entre-temps.
const feed2 = {
  items: [{ ...approval, unseen: false }, { ...access, unseen: true }], counts, lastSeenAt: T1, unseenCount: 1,
  computedAt: T2, alertsComputedAt: null, alertsTruncated: false, degraded: [],
};

const bell = () => screen.getByRole('button', { name: /^Notifications/ });

it('fige la liste affichée et envoie ses clés avec le computed_at exact', async () => {
  getFeed.mockResolvedValueOnce({ ok: true, data: feed1 }).mockResolvedValue({ ok: true, data: feed2 });
  markSeen.mockResolvedValue({ ok: true, data: T1 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><NotificationsMenu /></QueryClientProvider>);

  await waitFor(() => expect(bell()).toHaveAccessibleName('Notifications (1 nouvelle)'));
  fireEvent.click(bell());

  await waitFor(() => expect(markSeen).toHaveBeenCalledWith(T1, ['restaurant_approval:pending:r1']));
  // Relecture après le repère.
  await waitFor(() => expect(getFeed).toHaveBeenCalledTimes(2));
  await act(async () => {});

  const panel = screen.getByRole('dialog');
  // Liste figée : la demande arrivée après n'apparaît pas, le point « nouveau » reste.
  expect(within(panel).getAllByRole('link')).toHaveLength(1);
  expect(within(panel).getByRole('link', { name: /Restaurant à valider/ })).toBeInTheDocument();
  expect(within(panel).getAllByTestId('unseen-dot')).toHaveLength(1);
  expect(markSeen).toHaveBeenCalledTimes(1);

  // Réouverture : liste à jour figée à son tour, repère à son computed_at et ses clés.
  fireEvent.click(bell());
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(bell());
  await waitFor(() => expect(markSeen).toHaveBeenLastCalledWith(T2, ['restaurant_approval:pending:r1', 'access_request::q1']));
  expect(within(screen.getByRole('dialog')).getAllByRole('link')).toHaveLength(2);
});
