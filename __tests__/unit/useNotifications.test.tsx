import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Cloche : relue toutes les 60 s et au retour sur l'onglet, seulement en session admin valide
// hors des pages de connexion (même condition que les badges de la barre latérale) ; le repère
// « vu » relit la liste.

const getFeed = jest.fn();
const markSeen = jest.fn();
const auth = { isAdmin: true, sessionValid: true };
let pathname = '/';

jest.mock('next/navigation', () => ({ usePathname: () => pathname }));
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => auth }));
jest.mock('@/lib/actions/notifications', () => ({
  getNotificationFeedAction: () => getFeed(),
  markNotificationsSeenAction: (seenAt: string, keys: string[]) => markSeen(seenAt, keys),
}));

import { useAdminBadgesEnabled, useMarkNotificationsSeen, useNotifications } from '@/lib/hooks/useNotifications';
import { NOTIFICATIONS_QUERY_KEY } from '@/lib/utils/notifications';

const feed = { items: [], counts: {}, lastSeenAt: null, unseenCount: 0, computedAt: '2026-11-30T09:12:00+00:00' };

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(auth, { isAdmin: true, sessionValid: true });
  pathname = '/';
  getFeed.mockResolvedValue({ ok: true, data: feed });
  markSeen.mockResolvedValue({ ok: true, data: feed.computedAt });
});

describe('useNotifications', () => {
  it('session valide : lit la liste, relue toutes les 60 s et au retour sur l onglet', async () => {
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useNotifications(), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(feed));
    const options = client.getQueryCache().find({ queryKey: NOTIFICATIONS_QUERY_KEY })!.options as Record<string, unknown>;
    expect(options.refetchInterval).toBe(60_000);
    expect(options.refetchOnWindowFocus).toBe(true);
    expect(options.refetchIntervalInBackground).toBe(false);
  });

  it.each([
    ['page de connexion', () => { pathname = '/auth/login'; }],
    ['session expirée', () => { auth.sessionValid = false; }],
    ['pas admin', () => { auth.isAdmin = false; }],
  ])('%s : aucune requête', async (_label, arrange) => {
    arrange();
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ q: useNotifications(), enabled: useAdminBadgesEnabled() }), { wrapper });
    expect(result.current.enabled).toBe(false);
    await act(async () => {});
    expect(getFeed).not.toHaveBeenCalled();
    expect(result.current.q.fetchStatus).toBe('idle');
  });

  it('un seul nouvel essai ; exception de l action classée internal', async () => {
    getFeed.mockRejectedValue(new Error('fetch failed'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useNotifications(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(getFeed).toHaveBeenCalledTimes(2);
    expect(result.current.error).toMatchObject({ message: 'Notifications indisponibles.', code: 'internal' });
  });

  it('erreur de l action : erreur lisible', async () => {
    getFeed.mockResolvedValue({ ok: false, code: 'internal', error: 'Notifications indisponibles.' });
    const { wrapper } = setup();
    const { result } = renderHook(() => useNotifications(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect((result.current.error as Error).message).toBe('Notifications indisponibles.');
  });
});

describe('useMarkNotificationsSeen', () => {
  it('pose le repère puis relit la liste', async () => {
    const { client, wrapper } = setup();
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useMarkNotificationsSeen(), { wrapper });
    await act(async () => { await result.current.mutateAsync({ seenAt: feed.computedAt, keys: ['k1'] }); });
    expect(markSeen).toHaveBeenCalledWith(feed.computedAt, ['k1']);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: NOTIFICATIONS_QUERY_KEY });
  });
});
