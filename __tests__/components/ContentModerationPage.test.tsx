import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppealListItem, HistoryItem, ModeratedChangeItem, QueueItem } from '@/lib/types/contentModeration';
import { notificationTitle, notificationWhen } from '@/lib/utils/notifications';

// Modération des contenus (lot 2b, Task 3) : file « À traiter » (urgents en tête, repère rouge),
// onglets, lien de la cloche `?onglet=revoir`, titres de la cloche.

const queueHook = jest.fn();
const changesHook = jest.fn();
const appealsHook = jest.fn();
const replace = jest.fn();
const retry = jest.fn();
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
  // Arguments transmis tels quels : l'historique passe aussi le résultat (5e argument).
  useModerationQueue: (...args: unknown[]) => queueHook(...args),
  useModeratedChanges: (page: number, restaurantId: string | null) => changesHook(page, restaurantId),
  useModerationOpenSummary: () => openSummary,
  useModerationTarget: () => ({ data: undefined, isPending: true }),
  useRevealReporterIdentity: () => ({ mutateAsync: jest.fn() }),
  useProvisionalHide: () => ({ mutateAsync: jest.fn() }),
  useDecideModeration: () => ({ mutateAsync: jest.fn() }),
  useAcknowledgeModeratedChange: () => ({ mutateAsync: jest.fn() }),
  useRetryHeldFiles: () => ({ mutateAsync: retry }),
  useModerationAppeals: (...args: unknown[]) => appealsHook(...args),
  useModerationAppeal: () => ({ data: undefined, error: null, isPending: true }),
  useDecideModerationAppeal: () => ({ mutateAsync: jest.fn(), isPending: false }),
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

const appealItem = (over: Partial<AppealListItem> = {}): AppealListItem => ({
  appealId: '99999999-2222-4333-8444-555555555555',
  decisionId: 'dddddddd-2222-4333-8444-555555555555',
  target: { kind: 'review', id: 'aaaaaaaa-2222-4333-8444-555555555555', key: '' },
  restaurantId: RID,
  restaurantName: 'Chez Paul',
  role: 'author',
  channel: 'email',
  status: 'open',
  createdAt: T0,
  decidedAt: null,
  decisionOutcome: 'hidden',
  decisionSanction: 'user_suspended',
  finalOutcome: null,
  ...over,
});

const result = (data: unknown) => ({ data, error: null, isPending: false, isFetching: false, isPlaceholderData: false });

beforeEach(() => {
  queueHook.mockReset();
  changesHook.mockReset();
  appealsHook.mockReset();
  replace.mockReset();
  retry.mockReset();
  searchParams = new URLSearchParams();
  openSummary = { total: 0, hasUrgent: false };
  changesHook.mockReturnValue(result({ total: 1, items: [changeItem] }));
  appealsHook.mockImplementation((status: string) => (status === 'open'
    ? result({ total: 1, items: [appealItem()] })
    : result({ total: 1, items: [appealItem({ status: 'decided', decidedAt: T0, finalOutcome: 'restored' })] })));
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
    expect(screen.getByText('3 à traiter, dont au moins un urgent').parentElement).toHaveAttribute('data-urgent', 'true');
    openSummary = { total: 3, hasUrgent: false };
    rerender(<ModerationPage />);
    expect(screen.getByText('3 à traiter').parentElement).toHaveAttribute('data-urgent', 'false');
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
    expect(queueHook).toHaveBeenCalledWith('history', 1, null, null, null);
    expect(screen.getAllByText('Contraire à nos conditions (article 13.4)').length).toBeGreaterThan(0);
    expect(replace).toHaveBeenCalledWith('/moderation?onglet=historique', { scroll: false });
  });

  it('historique filtré par résultat : ?resultat=masque lu, sélecteur dans l’adresse', () => {
    searchParams = new URLSearchParams('onglet=historique&resultat=masque');
    render(<ModerationPage />);
    expect(queueHook).toHaveBeenCalledWith('history', 1, null, null, 'hidden');
    const select = screen.getByLabelText('Résultat');
    expect(select).toHaveValue('masque');
    fireEvent.change(select, { target: { value: 'rejete' } });
    expect(replace).toHaveBeenLastCalledWith('/moderation?onglet=historique&resultat=rejete', { scroll: false });
    fireEvent.change(select, { target: { value: '' } });
    expect(replace).toHaveBeenLastCalledWith('/moderation?onglet=historique', { scroll: false });
  });

  it('?resultat=rejete : historique des rejets ; valeur inconnue : toutes les décisions', () => {
    searchParams = new URLSearchParams('onglet=historique&resultat=rejete');
    const { unmount } = render(<ModerationPage />);
    expect(queueHook).toHaveBeenLastCalledWith('history', 1, null, null, 'rejected');
    unmount();
    searchParams = new URLSearchParams('onglet=historique&resultat=nimporte');
    render(<ModerationPage />);
    expect(queueHook).toHaveBeenLastCalledWith('history', 1, null, null, null);
    expect(screen.getByLabelText('Résultat')).toHaveValue('');
  });

  it('sélecteur de résultat absent hors de l’historique ; quitter l’historique retire le filtre', () => {
    searchParams = new URLSearchParams('onglet=historique&resultat=masque');
    render(<ModerationPage />);
    fireEvent.click(screen.getByRole('tab', { name: /À traiter/ }));
    expect(replace).toHaveBeenLastCalledWith('/moderation', { scroll: false });
    expect(screen.queryByLabelText('Résultat')).toBeNull();
    expect(queueHook).toHaveBeenLastCalledWith('open', 1, null, null);
  });

  it('filtre par type : transmis à la file et gardé dans l’adresse', () => {
    render(<ModerationPage />);
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'offer' } });
    expect(replace).toHaveBeenLastCalledWith('/moderation?type=offer', { scroll: false });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: '' } });
    expect(replace).toHaveBeenLastCalledWith('/moderation', { scroll: false });
  });

  it('?type=offer lu au rechargement ; valeur inconnue ignorée ; s’ajoute aux autres filtres', () => {
    searchParams = new URLSearchParams('type=offer');
    const { unmount } = render(<ModerationPage />);
    expect(queueHook).toHaveBeenLastCalledWith('open', 1, 'offer', null);
    expect(screen.getByLabelText('Type')).toHaveValue('offer');
    unmount();
    searchParams = new URLSearchParams('type=nimporte');
    const second = render(<ModerationPage />);
    expect(queueHook).toHaveBeenLastCalledWith('open', 1, null, null);
    expect(screen.getByLabelText('Type')).toHaveValue('');
    second.unmount();
    searchParams = new URLSearchParams('onglet=historique&resultat=masque&type=offer');
    render(<ModerationPage />);
    expect(queueHook).toHaveBeenLastCalledWith('history', 1, 'offer', null, 'hidden');
    fireEvent.change(screen.getByLabelText('Résultat'), { target: { value: 'rejete' } });
    expect(replace).toHaveBeenLastCalledWith('/moderation?onglet=historique&resultat=rejete&type=offer', { scroll: false });
  });

  it('?restaurant=<id> : file de ce restaurant seul', () => {
    searchParams = new URLSearchParams(`restaurant=${RID}`);
    render(<ModerationPage />);
    expect(queueHook).toHaveBeenCalledWith('open', 1, null, RID);
    expect(screen.getByTestId('moderation-restaurant-filter')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tous les restaurants' })).toHaveAttribute('href', '/moderation');
  });

  it('?restaurant=<id> : « À revoir » de ce restaurant, « Tous les restaurants » garde l’onglet', () => {
    searchParams = new URLSearchParams(`onglet=revoir&restaurant=${RID}`);
    render(<ModerationPage />);
    expect(changesHook).toHaveBeenCalledWith(1, RID);
    expect(changesHook).not.toHaveBeenCalledWith(1, null);
    expect(screen.getByRole('link', { name: 'Tous les restaurants' })).toHaveAttribute('href', '/moderation?onglet=revoir');
  });

  it('onglets accessibles : liés au panneau, flèches gauche et droite', () => {
    render(<ModerationPage />);
    const open = screen.getByRole('tab', { name: /À traiter/ });
    const panel = screen.getByRole('tabpanel');
    expect(open).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('aria-labelledby', open.id);
    expect(open).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: /Historique/ })).toHaveAttribute('tabindex', '-1');

    open.focus();
    fireEvent.keyDown(open, { key: 'ArrowRight' });
    const review = screen.getByRole('tab', { name: /À revoir/ });
    expect(review).toHaveAttribute('aria-selected', 'true');
    expect(review).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', review.id);
    fireEvent.keyDown(review, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: /À traiter/ })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('tab', { name: /À traiter/ }), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: /Contestations/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('dernière cible de la dernière page traitée : retour à la dernière page qui existe', () => {
    let total = 26;
    queueHook.mockImplementation((tab: string, page: number) => result({
      tab, total, items: page === 1 ? [queueItem()] : total > 25 ? [queueItem({ target: { kind: 'dish', id: 'abababab-2222-4333-8444-555555555555', key: '' } })] : [],
    }));
    const { rerender } = render(<ModerationPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Suivant' }));
    expect(queueHook).toHaveBeenLastCalledWith('open', 2, null, null);
    // Décision sur la seule cible de la page 2 : la file relue n'a plus que 25 cibles.
    total = 25;
    rerender(<ModerationPage />);
    expect(queueHook).toHaveBeenLastCalledWith('open', 1, null, null);
    expect(screen.getAllByTestId('moderation-queue-row')).toHaveLength(1);
  });

  it('« En retard » : masquage conservatoire sans décision depuis plus de 72 h', () => {
    const old = new Date(Date.now() - 73 * 3600 * 1000).toISOString();
    const recent = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    queueHook.mockImplementation((tab: string) => result({
      tab,
      total: 2,
      items: [
        queueItem({ masked: true, provisional: true, hiddenAt: old }),
        queueItem({ masked: true, provisional: true, hiddenAt: recent, target: { kind: 'dish', id: 'abababab-2222-4333-8444-555555555555', key: '' } }),
      ],
    }));
    render(<ModerationPage />);
    const rows = screen.getAllByTestId('moderation-queue-row');
    expect(within(rows[0]).getByText('En retard')).toBeInTheDocument();
    expect(within(rows[1]).queryByText('En retard')).toBeNull();
  });

  it('« Reprendre fichiers et e-mails » dans l’en-tête : TOTP puis reprise', async () => {
    retry.mockResolvedValue({});
    render(<ModerationPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Reprendre fichiers et e-mails' }));
    const modal = screen.getByRole('dialog', { name: 'Reprendre fichiers et e-mails' });
    fireEvent.change(within(modal).getByPlaceholderText('000000'), { target: { value: '123456' } });
    await act(async () => {
      fireEvent.click(within(modal).getByRole('button', { name: 'Reprendre' }));
    });
    expect(retry).toHaveBeenCalledWith({ totpCode: '123456' });
    expect(screen.queryByRole('dialog', { name: 'Reprendre fichiers et e-mails' })).toBeNull();
  });
});

describe('Onglet « Contestations » (lot 3)', () => {
  it('lien de la cloche ?onglet=contestations : onglet sélectionné, contestations ouvertes', () => {
    searchParams = new URLSearchParams('onglet=contestations');
    render(<ModerationPage />);
    expect(screen.getByRole('tab', { name: /Contestations/ })).toHaveAttribute('aria-selected', 'true');
    expect(appealsHook).toHaveBeenCalledWith('open', 1);
    const rows = screen.getAllByTestId('moderation-appeal-row');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText('Auteur du contenu')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Lien de l’e-mail')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Suspension du compte auteur')).toBeInTheDocument();
    // Ni filtre Type ni filtre Résultat sur cet onglet.
    expect(screen.queryByLabelText('Type')).toBeNull();
    expect(screen.queryByLabelText('Résultat')).toBeNull();
  });

  it('compteur des contestations ouvertes sur l’onglet ; adresse mise à jour au clic', () => {
    appealsHook.mockReturnValue(result({ total: 3, items: [appealItem()] }));
    render(<ModerationPage />);
    expect(screen.getByText('3 contestations à examiner')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Contestations/ }));
    expect(replace).toHaveBeenCalledWith('/moderation?onglet=contestations', { scroll: false });
  });

  it('« En retard » au-delà de 7 jours ; « Traitées » : issue affichée', () => {
    appealsHook.mockImplementation((status: string) => (status === 'open'
      ? result({ total: 1, items: [appealItem({ createdAt: '2020-01-01T00:00:00Z' })] })
      : result({ total: 1, items: [appealItem({ status: 'decided', decidedAt: T0, finalOutcome: 'restored' })] })));
    searchParams = new URLSearchParams('onglet=contestations');
    render(<ModerationPage />);
    expect(within(screen.getByTestId('moderation-appeal-row')).getByText('En retard')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Traitées' }));
    expect(appealsHook).toHaveBeenLastCalledWith('decided', 1);
    const row = screen.getByTestId('moderation-appeal-row');
    expect(within(row).getByText('Rétabli')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Voir' })).toBeInTheDocument();
  });

  it('« Examiner » ouvre la fiche de la contestation', () => {
    searchParams = new URLSearchParams('onglet=contestations');
    render(<ModerationPage />);
    fireEvent.click(within(screen.getByTestId('moderation-appeal-row')).getByRole('button', { name: 'Examiner' }));
    expect(screen.getByRole('dialog', { name: 'Contestation' })).toBeInTheDocument();
  });

  it('historique : filtre « Rétablis » (?resultat=retabli)', () => {
    searchParams = new URLSearchParams('onglet=historique&resultat=retabli');
    render(<ModerationPage />);
    expect(queueHook).toHaveBeenCalledWith('history', 1, null, null, 'restored');
    expect(screen.getByLabelText('Résultat')).toHaveValue('retabli');
    expect(screen.getByRole('option', { name: 'Rétablis' })).toBeInTheDocument();
  });
});

describe('Cloche : titres de la modération', () => {
  const base = { severity: 'warning', dueAt: null, count: 1 };
  it('ancienneté des signalements : le plus récent, dit sans ambiguïté', () => {
    const now = Date.parse('2026-12-10T10:01:00Z');
    expect(notificationWhen({ kind: 'content_report', occurredAt: '2026-12-10T10:00:00Z' }, now)).toBe('dernier signalement il y a 1 minute');
    expect(notificationWhen({ kind: 'access_request', occurredAt: '2026-12-10T10:00:00Z' }, now)).toBe('il y a 1 minute');
    expect(notificationWhen({ kind: 'content_report', occurredAt: null }, now)).toBeNull();
  });

  it('contenus signalés, urgents et normaux (une cible compte une fois)', () => {
    expect(notificationTitle({ ...base, kind: 'content_report', subkind: 'urgent', count: 2 })).toBe('2 contenus signalés (urgents)');
    expect(notificationTitle({ ...base, kind: 'content_report', subkind: 'urgent', count: 1 })).toBe('1 contenu signalé (urgent)');
    expect(notificationTitle({ ...base, kind: 'content_report', subkind: 'normal', count: 1 })).toBe('1 contenu signalé');
    expect(notificationTitle({ ...base, kind: 'content_report', subkind: 'normal', count: 4 })).toBe('4 contenus signalés');
  });
  it('contestations de modération à examiner (agrégat), ancienneté de la plus ancienne', () => {
    expect(notificationTitle({ ...base, kind: 'moderation_appeal', subkind: null, count: 2 }))
      .toBe('2 contestations de modération à examiner');
    expect(notificationTitle({ ...base, kind: 'moderation_appeal', subkind: null, count: 1 }))
      .toBe('1 contestation de modération à examiner');
    const now = Date.parse('2026-12-10T10:01:00Z');
    expect(notificationWhen({ kind: 'moderation_appeal', occurredAt: '2026-12-10T10:00:00Z' }, now))
      .toBe('plus ancienne il y a 1 minute');
  });
  it('contenu modifié et masquage conservatoire en retard', () => {
    expect(notificationTitle({ ...base, kind: 'moderated_content_changed', subkind: 'dish' })).toBe('Contenu modifié après un masquage');
    expect(notificationTitle({ ...base, kind: 'provisional_hide_overdue', subkind: 'review' }))
      .toBe('Masquage conservatoire sans décision depuis 72 h');
  });
});
