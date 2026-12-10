import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { HistoryItem, ModeratedChangeItem, QueueItem } from '@/lib/types/contentModeration';
import { notificationTitle } from '@/lib/utils/notifications';

// Modération des contenus (lot 2b, Task 3) : file « À traiter » (urgents en tête, repère rouge),
// onglets, lien de la cloche `?onglet=revoir`, titres de la cloche.

const queueHook = jest.fn();
const changesHook = jest.fn();
const replace = jest.fn();
let searchParams = new URLSearchParams();
let openSummary = { total: 0, hasUrgent: false };

jest.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
  usePathname: () => '/moderation',
  useRouter: () => ({ push: jest.fn(), replace }),
}));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
jest.mock('@/lib/hooks/useNotifications', () => ({ useAdminBadgesEnabled: () => true }));
jest.mock('@/lib/hooks/useContentModeration', () => ({
  useModerationQueue: (tab: string, page: number, kind: string | null, restaurantId: string | null) =>
    queueHook(tab, page, kind, restaurantId),
  useModeratedChanges: (page: number) => changesHook(page),
  useModerationOpenSummary: () => openSummary,
  useModerationTarget: () => ({ data: undefined, isPending: true }),
  useRevealReporterIdentity: () => ({ mutateAsync: jest.fn() }),
  useProvisionalHide: () => ({ mutateAsync: jest.fn() }),
  useDecideModeration: () => ({ mutateAsync: jest.fn() }),
  useAcknowledgeModeratedChange: () => ({ mutateAsync: jest.fn() }),
  useRetryHeldFiles: () => ({ mutateAsync: jest.fn() }),
  ContentModerationWriteError: class extends Error {},
}));

import ModerationPage from '@/app/moderation/page';

const RID = '11111111-2222-4333-8444-555555555555';
const T0 = '2026-12-10T10:00:00.123+00:00';

const queueItem = (over: Partial<QueueItem> = {}): QueueItem => ({
  target: { kind: 'review', id: 'aaaaaaaa-2222-4333-8444-555555555555', key: '' },
  restaurantId: RID,
  restaurantName: 'Chez Paul',
  reportCount: 1,
  oldestAt: T0,
  newestAt: T0,
  reasons: ['spam'],
  families: ['terms'],
  urgent: false,
  masked: false,
  provisional: false,
  hiddenAt: null,
  ...over,
});

const historyItem: HistoryItem = {
  decisionId: 'dddddddd-2222-4333-8444-555555555555',
  target: { kind: 'offer', id: 'bbbbbbbb-2222-4333-8444-555555555555', key: '' },
  restaurantId: RID,
  restaurantName: 'Chez Paul',
  outcome: 'hidden',
  ground: 'terms',
  groundDetail: 'article 13.4',
  sanction: 'none',
  provisionalHiddenAt: null,
  hasAuthor: false,
  targetGone: false,
  decidedByEmail: 'admin@theresto.fr',
  createdAt: T0,
  reportCount: 1,
};

const changeItem: ModeratedChangeItem = {
  moderatedContentId: 'cccccccc-2222-4333-8444-555555555555',
  target: { kind: 'dish', id: 'eeeeeeee-2222-4333-8444-555555555555', key: '' },
  restaurantId: RID,
  restaurantName: 'Chez Paul',
  provisional: true,
  hasDecision: false,
  hiddenAt: T0,
  liftedAt: T0,
};

const result = (data: unknown) => ({ data, error: null, isPending: false, isFetching: false, isPlaceholderData: false });

beforeEach(() => {
  queueHook.mockReset();
  changesHook.mockReset();
  replace.mockReset();
  searchParams = new URLSearchParams();
  openSummary = { total: 0, hasUrgent: false };
  changesHook.mockReturnValue(result({ total: 1, items: [changeItem] }));
  queueHook.mockImplementation((tab: string) =>
    tab === 'open'
      ? result({ tab, total: 2, items: [queueItem({ urgent: true, reasons: ['child_safety'], target: { kind: 'message', id: 'ffffffff-2222-4333-8444-555555555555', key: '' } }), queueItem()] })
      : result({ tab, total: 1, items: [historyItem] }));
});

describe('Page /moderation', () => {
  it('« À traiter » par défaut : urgent en tête, avec sa pastille', () => {
    render(<ModerationPage />);
    expect(screen.getByRole('tab', { name: /À traiter/ })).toHaveAttribute('aria-selected', 'true');
    const rows = screen.getAllByTestId('moderation-queue-row');
    expect(within(rows[0]).getByText('Urgent')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Message')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Atteinte aux mineurs')).toBeInTheDocument();
    expect(within(rows[1]).queryByText('Urgent')).toBeNull();
    expect(queueHook).toHaveBeenCalledWith('open', 1, null, null);
  });

  it('repère rouge sur l’onglet quand un urgent attend', () => {
    openSummary = { total: 3, hasUrgent: true };
    const { rerender } = render(<ModerationPage />);
    expect(screen.getByLabelText('3 à traiter, dont au moins un urgent')).toHaveAttribute('data-urgent', 'true');
    openSummary = { total: 3, hasUrgent: false };
    rerender(<ModerationPage />);
    expect(screen.getByLabelText('3 à traiter')).toHaveAttribute('data-urgent', 'false');
  });

  it('lien de la cloche ?onglet=revoir : onglet « À revoir »', () => {
    searchParams = new URLSearchParams('onglet=revoir');
    render(<ModerationPage />);
    expect(screen.getByRole('tab', { name: /À revoir/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByTestId('moderation-review-item')).toHaveLength(1);
    expect(screen.getByText('Plat')).toBeInTheDocument();
    expect(queueHook).not.toHaveBeenCalledWith('open', expect.anything(), expect.anything(), expect.anything());
  });

  it('un nouveau lien de la cloche change d’onglet sur la page déjà ouverte', () => {
    const { rerender } = render(<ModerationPage />);
    expect(screen.getByRole('tab', { name: /À traiter/ })).toHaveAttribute('aria-selected', 'true');
    searchParams = new URLSearchParams('onglet=revoir');
    rerender(<ModerationPage />);
    expect(screen.getByRole('tab', { name: /À revoir/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('onglet « Historique » : décisions, et adresse mise à jour', () => {
    render(<ModerationPage />);
    fireEvent.click(screen.getByRole('tab', { name: /Historique/ }));
    expect(screen.getByRole('tab', { name: /Historique/ })).toHaveAttribute('aria-selected', 'true');
    expect(queueHook).toHaveBeenCalledWith('history', 1, null, null);
    expect(screen.getAllByText('Contraire à nos conditions (article 13.4)').length).toBeGreaterThan(0);
    expect(replace).toHaveBeenCalledWith('/moderation?onglet=historique', { scroll: false });
  });

  it('filtre par type transmis à la file', () => {
    render(<ModerationPage />);
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'offer' } });
    expect(queueHook).toHaveBeenLastCalledWith('open', 1, 'offer', null);
  });

  it('?restaurant=<id> : file de ce restaurant seul', () => {
    searchParams = new URLSearchParams(`restaurant=${RID}`);
    render(<ModerationPage />);
    expect(queueHook).toHaveBeenCalledWith('open', 1, null, RID);
    expect(screen.getByTestId('moderation-restaurant-filter')).toBeInTheDocument();
  });
});

describe('Cloche : titres de la modération', () => {
  const base = { severity: 'warning', dueAt: null, count: 1 };
  it('signalements urgents et normaux', () => {
    expect(notificationTitle({ ...base, kind: 'content_report', subkind: 'urgent', count: 2 })).toBe('2 signalements urgents');
    expect(notificationTitle({ ...base, kind: 'content_report', subkind: 'normal', count: 1 })).toBe('1 signalement à traiter');
  });
  it('contenu modifié et masquage conservatoire en retard', () => {
    expect(notificationTitle({ ...base, kind: 'moderated_content_changed', subkind: 'dish' })).toBe('Contenu modifié après un masquage');
    expect(notificationTitle({ ...base, kind: 'provisional_hide_overdue', subkind: 'review' }))
      .toBe('Masquage conservatoire sans décision depuis 72 h');
  });
});
