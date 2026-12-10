import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ModeratedChangeItem, TargetDetail } from '@/lib/types/contentModeration';

// Modération des contenus (lot 2b, Task 4) : identité d'un signaleur seulement après clic ;
// décision (exposé et précision du fondement obligatoires pour masquer, sanctions du compte
// désactivées sans compte auteur, jeton de la fiche renvoyé tel quel, conflit → toast et fiche
// rechargée) ; « À revoir » : comparaison et « Vu ».

const targetHook = jest.fn();
const refetch = jest.fn();
const reveal = jest.fn();
const decide = jest.fn();
const provisional = jest.fn();
const acknowledge = jest.fn();
const changesHook = jest.fn();
const toast = jest.fn();

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
jest.mock('@/components/shared/Toaster', () => ({ useToast: () => toast }));
jest.mock('@/lib/hooks/useContentModeration', () => {
  class ContentModerationWriteError extends Error {
    constructor(message: string, readonly code?: string) {
      super(message);
    }
  }
  return {
    ContentModerationWriteError,
    useModerationTarget: (target: unknown) => targetHook(target),
    useRevealReporterIdentity: () => ({ mutateAsync: reveal, isPending: false }),
    useDecideModeration: () => ({ mutateAsync: decide }),
    useProvisionalHide: () => ({ mutateAsync: provisional }),
    useRetryHeldFiles: () => ({ mutateAsync: jest.fn() }),
    useAcknowledgeModeratedChange: () => ({ mutateAsync: acknowledge }),
    useModeratedChanges: (page: number) => changesHook(page),
  };
});

import { ContentModerationWriteError } from '@/lib/hooks/useContentModeration';
import { ContentModerationTargetDialog } from '@/components/moderation/ContentModerationTargetDialog';
import { ContentModerationReviewList } from '@/components/moderation/ContentModerationReviewList';

const RID = '11111111-2222-4333-8444-555555555555';
const REVIEW_ID = 'aaaaaaaa-2222-4333-8444-555555555555';
const REPORT_ID = 'bbbbbbbb-2222-4333-8444-555555555555';
const AUTHOR = 'cccccccc-2222-4333-8444-555555555555';
const T0 = '2026-12-10T10:00:00.123+00:00';
const TOKEN = '2026-12-10 10:00:00.123456+00:1';

const detail = (over: Partial<TargetDetail> = {}): TargetDetail => ({
  target: { kind: 'review', id: REVIEW_ID, key: '' },
  restaurant: { id: RID, name: 'Chez Paul' },
  authorUserId: AUTHOR,
  side: 'client',
  exists: true,
  online: true,
  content: { text: 'Avis actuel' },
  changedSinceCapture: false,
  masking: null,
  reports: [{
    id: REPORT_ID, reason: 'defamation', family: 'illegal', priority: 'normal', explanation: 'Propos diffamatoires.',
    channel: 'app', createdAt: T0, status: 'open', decisionId: null, snapshot: { text: 'Avis signalé' },
  }],
  openReportCount: 1,
  expectedLastReportAt: T0,
  expectedToken: TOKEN,
  decisions: [],
  conversation: [],
  ...over,
});

const loaded = (d: TargetDetail) => ({ data: d, error: null, isPending: false, refetch });
const target = { kind: 'review' as const, id: REVIEW_ID, key: '' };

async function fillAndSubmit(label: string) {
  fireEvent.click(screen.getByLabelText("J'ai vérifié le contenu et les signalements"));
  fireEvent.change(screen.getByPlaceholderText('000000'), { target: { value: '123456' } });
  const title = label === 'Rejeter' ? 'Rejeter les signalements' : label === 'Masquer' ? 'Masquer le contenu' : label;
  await act(async () => {
    fireEvent.click(within(screen.getByRole('dialog', { name: title })).getByRole('button', { name: label }));
  });
}

beforeEach(() => {
  for (const f of [targetHook, refetch, reveal, decide, provisional, acknowledge, changesHook, toast]) f.mockReset();
  targetHook.mockReturnValue(loaded(detail()));
});

describe('ContentModerationTargetDialog', () => {
  it('identité du signaleur affichée seulement après « Voir l’identité »', async () => {
    reveal.mockResolvedValue({
      reportId: REPORT_ID, reporterUserId: 'dddddddd-2222-4333-8444-555555555555', reporterName: 'Jeanne Martin',
      reporterEmail: 'jeanne@example.com', channel: 'app',
    });
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.getByText('Diffamation ou injure')).toBeInTheDocument();
    expect(screen.queryByText('Jeanne Martin')).toBeNull();
    expect(screen.queryByText(/jeanne@example.com/)).toBeNull();
    expect(reveal).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "Voir l'identité" }));
    });
    expect(reveal).toHaveBeenCalledWith(REPORT_ID);
    expect(screen.getByText('Jeanne Martin')).toBeInTheDocument();
    expect(screen.getByText(/jeanne@example.com/)).toBeInTheDocument();
  });

  it('contenu actuel, capture et liens de contexte', () => {
    targetHook.mockReturnValue(loaded(detail({ changedSinceCapture: true })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.getByText('Avis actuel')).toBeInTheDocument();
    expect(screen.getByText('Avis signalé')).toBeInTheDocument();
    expect(screen.getByText('Modifié depuis le signalement')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Chez Paul' })).toHaveAttribute('href', `/restaurants/${RID}`);
    expect(screen.getByRole('link', { name: 'Voir le compte' })).toHaveAttribute('href', `/users?user=${AUTHOR}`);
  });

  it('masquer : précision du fondement et exposé obligatoires', async () => {
    decide.mockResolvedValue({});
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Masquer' }));
    const modal = screen.getByRole('dialog', { name: 'Masquer le contenu' });
    // Prérempli d'après le motif (illicite : diffamation).
    expect(within(modal).getByLabelText('Précision du fondement')).toHaveValue('Diffamation ou injure');
    expect(within(modal).getByLabelText('Exposé des motifs')).toHaveValue(
      'Ce contenu a été masqué car il constitue une diffamation ou une injure (Diffamation ou injure), contraire à la loi.');
    expect(within(modal).getByText('Ne nommez jamais la personne qui a signalé.')).toBeInTheDocument();

    fireEvent.change(within(modal).getByLabelText('Précision du fondement'), { target: { value: '  ' } });
    await fillAndSubmit('Masquer');
    expect(decide).not.toHaveBeenCalled();
    expect(within(modal).getByRole('alert')).toHaveTextContent(/Précisez le fondement/);

    fireEvent.change(within(modal).getByLabelText('Précision du fondement'), { target: { value: 'Diffamation' } });
    fireEvent.change(within(modal).getByLabelText('Exposé des motifs'), { target: { value: 'Court' } });
    fireEvent.change(screen.getByPlaceholderText('000000'), { target: { value: '123456' } });
    await act(async () => {
      fireEvent.click(within(modal).getByRole('button', { name: 'Masquer' }));
    });
    expect(decide).not.toHaveBeenCalled();
    expect(within(modal).getByRole('alert')).toHaveTextContent(/Exposé des motifs/);

    fireEvent.change(within(modal).getByLabelText('Exposé des motifs'), { target: { value: 'Propos diffamatoires envers un salarié.' } });
    fireEvent.change(screen.getByPlaceholderText('000000'), { target: { value: '123456' } });
    await act(async () => {
      fireEvent.click(within(modal).getByRole('button', { name: 'Masquer' }));
    });
    expect(decide).toHaveBeenCalledWith({
      kind: 'review', id: REVIEW_ID, key: '', outcome: 'hidden', ground: 'illegal', groundDetail: 'Diffamation',
      statement: 'Propos diffamatoires envers un salarié.', sanction: 'none', expectedToken: TOKEN, totpCode: '123456',
    });
  });

  it('rejeter : ni fondement ni sanction', async () => {
    decide.mockResolvedValue({});
    const onClose = jest.fn();
    render(<ContentModerationTargetDialog target={target} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rejeter' }));
    expect(screen.queryByLabelText('Précision du fondement')).toBeNull();
    await fillAndSubmit('Rejeter');
    expect(decide).toHaveBeenCalledWith(expect.objectContaining({
      outcome: 'rejected', ground: null, groundDetail: null, sanction: 'none', expectedToken: TOKEN,
    }));
    expect(onClose).toHaveBeenCalled();
  });

  it('sans compte auteur : sanctions du compte désactivées, suspension du restaurant pour son contenu', () => {
    targetHook.mockReturnValue(loaded(detail({
      target: { kind: 'review_reply', id: REVIEW_ID, key: '' }, authorUserId: null, side: 'restaurant',
    })));
    render(<ContentModerationTargetDialog target={{ ...target, kind: 'review_reply' }} onClose={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Masquer et sanctionner' }));
    const modal = screen.getByRole('dialog', { name: 'Masquer et sanctionner' });
    expect(within(modal).getByLabelText("Avertissement à l'auteur")).toBeDisabled();
    expect(within(modal).getByLabelText('Suspension du compte auteur')).toBeDisabled();
    expect(within(modal).getByLabelText('Bannissement du compte auteur')).toBeDisabled();
    expect(within(modal).getByLabelText('Suspension du restaurant')).toBeEnabled();
  });

  it('contenu d’un client avec compte : suspension du restaurant désactivée', () => {
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Masquer et sanctionner' }));
    const modal = screen.getByRole('dialog', { name: 'Masquer et sanctionner' });
    expect(within(modal).getByLabelText("Avertissement à l'auteur")).toBeEnabled();
    expect(within(modal).getByLabelText('Suspension du restaurant')).toBeDisabled();
  });

  it('ni compte auteur ni contenu du restaurant : pas de « Masquer et sanctionner »', () => {
    targetHook.mockReturnValue(loaded(detail({ authorUserId: null, side: 'client' })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.queryByRole('button', { name: 'Masquer et sanctionner' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Masquer' })).toBeInTheDocument();
  });

  it('conflit : toast d’erreur, fenêtre de décision fermée, fiche rechargée', async () => {
    decide.mockRejectedValue(new ContentModerationWriteError('Un nouveau signalement est arrivé : rouvrez la fiche.', 'conflict'));
    const onClose = jest.fn();
    render(<ContentModerationTargetDialog target={target} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rejeter' }));
    await fillAndSubmit('Rejeter');
    expect(toast).toHaveBeenCalledWith('Un nouveau signalement est arrivé : rouvrez la fiche.', 'error');
    expect(refetch).toHaveBeenCalledWith({ cancelRefetch: false });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Rejeter les signalements' })).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Contenu signalé' })).toBeInTheDocument();
  });

  it('autre refus : message dans la fenêtre, pas de rechargement', async () => {
    decide.mockRejectedValue(new ContentModerationWriteError('Aucun compte auteur à sanctionner pour ce contenu.', 'invalid-argument'));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rejeter' }));
    await fillAndSubmit('Rejeter');
    expect(screen.getByRole('alert')).toHaveTextContent('Aucun compte auteur à sanctionner pour ce contenu.');
    expect(refetch).not.toHaveBeenCalled();
  });

  it('masquage conservatoire : confirmation et TOTP', async () => {
    provisional.mockResolvedValue({});
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Masquer à titre conservatoire' }));
    const modal = screen.getByRole('dialog', { name: 'Masquer à titre conservatoire' });
    fireEvent.change(within(modal).getByPlaceholderText('000000'), { target: { value: '123456' } });
    expect(within(modal).getByRole('button', { name: 'Masquer' })).toBeDisabled();
    fireEvent.click(within(modal).getByLabelText("J'ai vérifié le contenu et les signalements"));
    await act(async () => {
      fireEvent.click(within(modal).getByRole('button', { name: 'Masquer' }));
    });
    expect(provisional).toHaveBeenCalledWith({ kind: 'review', id: REVIEW_ID, key: '', totpCode: '123456' });
  });

  it('masqué à titre conservatoire, fichier en échec : état et « Réessayer »', () => {
    targetHook.mockReturnValue(loaded(detail({
      online: false,
      masking: {
        moderatedContentId: 'eeeeeeee-2222-4333-8444-555555555555', provisional: true, hiddenAt: T0, decisionId: null,
        heldValue: null, heldFiles: [{ bucket: 'restaurant-images', path: 'restaurants/r/reviews/photo.jpg', heldPath: null, state: 'failed', attempts: 2 }],
      },
    })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.getByText(/Masqué à titre conservatoire le/)).toBeInTheDocument();
    expect(screen.getByText('En échec')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Masquer à titre conservatoire' })).toBeNull();
  });
});

describe('ContentModerationReviewList (« À revoir »)', () => {
  const item: ModeratedChangeItem = {
    moderatedContentId: 'ffffffff-2222-4333-8444-555555555555',
    target: { kind: 'dish', id: REVIEW_ID, key: '' },
    restaurantId: RID,
    restaurantName: 'Chez Paul',
    provisional: false,
    hasDecision: true,
    hiddenAt: T0,
    liftedAt: T0,
  };

  beforeEach(() => {
    changesHook.mockReturnValue({ data: { total: 1, items: [item] }, error: null, isPending: false, isFetching: false, isPlaceholderData: false });
  });

  it('« Comparer » : ancienne et nouvelle valeur, lues seulement au clic', () => {
    targetHook.mockReturnValue(loaded(detail({ content: { name: 'Nouveau plat' }, reports: [{ ...detail().reports[0], snapshot: { name: 'Ancien plat' }, status: 'decided' }] })));
    render(<ContentModerationReviewList onOpen={jest.fn()} />);
    expect(targetHook).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Comparer' }));
    const comparison = screen.getByTestId('moderation-change-comparison');
    expect(within(comparison).getByText('Ancien plat')).toBeInTheDocument();
    expect(within(comparison).getByText('Nouveau plat')).toBeInTheDocument();
  });

  it('« Vu » : TOTP puis accusé', async () => {
    acknowledge.mockResolvedValue({});
    render(<ContentModerationReviewList onOpen={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Vu' }));
    const modal = screen.getByRole('dialog', { name: 'Marquer comme vu' });
    fireEvent.change(within(modal).getByPlaceholderText('000000'), { target: { value: '654321' } });
    await act(async () => {
      fireEvent.click(within(modal).getByRole('button', { name: 'Vu' }));
    });
    expect(acknowledge).toHaveBeenCalledWith({ moderatedContentId: item.moderatedContentId, totpCode: '654321' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Marquer comme vu' })).toBeNull());
  });

  it('« Rouvrir la fiche »', () => {
    const onOpen = jest.fn();
    render(<ContentModerationReviewList onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rouvrir la fiche' }));
    expect(onOpen).toHaveBeenCalledWith(item.target);
  });
});
