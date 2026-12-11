import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ModeratedChangeItem, TargetDetail } from '@/lib/types/contentModeration';

// Modération des contenus (lot 2b, Task 4) : identité d'un signaleur seulement après clic ;
// décision (exposé et précision du fondement obligatoires pour masquer, sanctions du compte
// désactivées sans compte auteur, jeton de la fiche renvoyé tel quel, conflit → toast et fiche
// rechargée) ; « À revoir » : comparaison et « Vu ».

const targetHook = jest.fn();
const retry = jest.fn();
const reveal = jest.fn();
const decide = jest.fn();
const provisional = jest.fn();
const acknowledge = jest.fn();
const changesHook = jest.fn();
const toast = jest.fn();
const viewFile = jest.fn();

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
    useRetryHeldFiles: () => ({ mutateAsync: retry }),
    useViewModerationFile: () => ({ mutateAsync: viewFile, isPending: false, reset: jest.fn() }),
    useAcknowledgeModeratedChange: () => ({ mutateAsync: acknowledge }),
    useModeratedChanges: (page: number, restaurantId: string | null) => changesHook(page, restaurantId),
  };
});

import { ContentModerationWriteError } from '@/lib/hooks/useContentModeration';
import { ActionError } from '@/lib/api/actionResult';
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
  pendingFiles: [],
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

const loaded = (d: TargetDetail) => ({ data: d, error: null, isPending: false });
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
  for (const f of [targetHook, retry, reveal, decide, provisional, acknowledge, changesHook, toast, viewFile]) f.mockReset();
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

  it('signalement anonymisé (lot 4) : « Identité effacée » au lieu de « Nom inconnu »', async () => {
    reveal.mockResolvedValue({ reportId: REPORT_ID, reporterUserId: null, reporterName: null, reporterEmail: null, channel: 'web' });
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "Voir l'identité" }));
    });
    expect(screen.getByText('Identité effacée')).toBeInTheDocument();
    expect(screen.queryByText('Nom inconnu')).toBeNull();
  });

  it('décision anonymisée : mention de la durée de conservation à la place de l\'exposé', () => {
    targetHook.mockReturnValue(loaded(detail({
      openReportCount: 0,
      decisions: [{
        decisionId: 'dddddddd-2222-4333-8444-555555555555', outcome: 'rejected', ground: null, groundDetail: null,
        statement: null, sanction: 'none', provisionalHiddenAt: null,
        targetGone: false, targetSide: 'client', decidedByEmail: null, createdAt: '2029-06-01T10:00:00Z', reportCount: 1,
      }],
    })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.getByText("Effacé à l'issue de la durée de conservation")).toBeInTheDocument();
  });

  it('compteur de signalements ouverts accordé ; références distinctes et nommées', () => {
    targetHook.mockReturnValue(loaded(detail({ openReportCount: 1 })));
    const { unmount } = render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.getByText('Signalements (1 ouvert)')).toBeInTheDocument();
    expect(screen.getByText(/Réf. du contenu : [0-9A-F]{8}/)).toBeInTheDocument();
    expect(screen.getByText(/Réf. de l’accusé de réception : [0-9A-F]{8}/)).toBeInTheDocument();
    unmount();
    targetHook.mockReturnValue(loaded(detail({ openReportCount: 3 })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.getByText('Signalements (3 ouverts)')).toBeInTheDocument();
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

  it('conflit : toast d’erreur, fenêtre de décision fermée, fiche gardée (relue par le hook)', async () => {
    decide.mockRejectedValue(new ContentModerationWriteError('Un nouveau signalement est arrivé : rouvrez la fiche.', 'conflict'));
    const onClose = jest.fn();
    render(<ContentModerationTargetDialog target={target} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rejeter' }));
    await fillAndSubmit('Rejeter');
    expect(toast).toHaveBeenCalledWith('Un nouveau signalement est arrivé : rouvrez la fiche.', 'error');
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
    expect(screen.getByRole('dialog', { name: 'Rejeter les signalements' })).toBeInTheDocument();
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

  it('masqué à titre conservatoire, fichier en échec : état et « Reprendre fichiers et e-mails »', () => {
    targetHook.mockReturnValue(loaded(detail({
      online: false,
      masking: {
        moderatedContentId: 'eeeeeeee-2222-4333-8444-555555555555', provisional: true, hiddenAt: T0, decisionId: null,
        heldFiles: [{ bucket: 'restaurant-images', path: 'restaurants/r/reviews/photo.jpg', heldPath: null, state: 'failed', attempts: 2, was: null }],
      },
    })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.getByText(/Masqué à titre conservatoire le/)).toBeInTheDocument();
    expect(screen.getByText('En échec')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reprendre fichiers et e-mails' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Masquer à titre conservatoire' })).toBeNull();
  });

  it('reprise visible pour un fichier à mettre en quarantaine, absente sans rien à reprendre', () => {
    const masking = (state: string) => ({
      moderatedContentId: 'eeeeeeee-2222-4333-8444-555555555555', provisional: false, hiddenAt: T0, decisionId: null,
      heldFiles: [{ bucket: 'dish-images', path: 'restaurants/r/a.jpg', heldPath: null, state, attempts: null, was: null }],
    });
    targetHook.mockReturnValue(loaded(detail({ online: false, masking: masking('pending') })));
    const { unmount } = render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Reprendre fichiers et e-mails' })).toBeInTheDocument();
    unmount();
    targetHook.mockReturnValue(loaded(detail({ online: false, masking: masking('held') })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.queryByRole('button', { name: 'Reprendre fichiers et e-mails' })).toBeNull();
  });

  it('décision récente sans fichier à traiter : pas de reprise sur la fiche', () => {
    targetHook.mockReturnValue(loaded(detail({
      openReportCount: 0,
      decisions: [{
        decisionId: 'dddddddd-2222-4333-8444-555555555555', outcome: 'rejected', ground: null, groundDetail: null,
        statement: 'Après examen, le contenu reste en ligne.', sanction: 'none', provisionalHiddenAt: T0, targetGone: false,
        targetSide: 'client', decidedByEmail: 'admin@theresto.fr', createdAt: new Date().toISOString(), reportCount: 1,
      }],
    })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.queryByRole('button', { name: 'Reprendre fichiers et e-mails' })).toBeNull();
    expect(screen.queryByTestId('moderation-pending-files')).toBeNull();
  });

  it('reprise après un rejet (masquage levé) : fichiers en attente affichés, reprise avec la fiche à relire', async () => {
    retry.mockResolvedValue({});
    targetHook.mockReturnValue(loaded(detail({
      openReportCount: 0,
      reports: [{ ...detail().reports[0], status: 'decided', decisionId: 'dddddddd-2222-4333-8444-555555555555' }],
      masking: null,
      pendingFiles: [
        {
          bucket: 'restaurant-images', path: 'restaurants/r/reviews/photo.jpg', heldPath: 'restaurant-images/restaurants/r/reviews/photo.jpg',
          state: 'restore_pending', attempts: null, was: null, moderatedContentId: 'eeeeeeee-2222-4333-8444-555555555555', liftedReason: 'rejected',
        },
        {
          bucket: 'restaurant-images', path: 'restaurants/r/reviews/old.jpg', heldPath: null,
          state: 'delete_pending', attempts: 1, was: 'held', moderatedContentId: 'ffffffff-2222-4333-8444-555555555555', liftedReason: 'erased',
        },
      ],
      decisions: [{
        decisionId: 'dddddddd-2222-4333-8444-555555555555', outcome: 'rejected', ground: null, groundDetail: null,
        statement: 'Après examen, le contenu reste en ligne.', sanction: 'none', provisionalHiddenAt: T0, targetGone: false,
        targetSide: 'client', decidedByEmail: 'admin@theresto.fr', createdAt: new Date().toISOString(), reportCount: 1,
      }],
    })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    const pending = within(screen.getByTestId('moderation-pending-files'));
    expect(pending.getByText('photo.jpg')).toBeInTheDocument();
    expect(pending.getByText('À remettre en place')).toBeInTheDocument();
    expect(pending.getByText('Masquage conservatoire rejeté')).toBeInTheDocument();
    expect(pending.getByText('À supprimer')).toBeInTheDocument();
    expect(pending.getByText('Contenu effacé ou supprimé')).toBeInTheDocument();
    // « Voir le fichier » pour le fichier à remettre en place, jamais pour celui à supprimer.
    expect(pending.getAllByRole('button', { name: 'Voir le fichier' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reprendre fichiers et e-mails' }));
    const modal = screen.getByRole('dialog', { name: 'Reprendre fichiers et e-mails' });
    fireEvent.change(within(modal).getByPlaceholderText('000000'), { target: { value: '123456' } });
    await act(async () => {
      fireEvent.click(within(modal).getByRole('button', { name: 'Reprendre' }));
    });
    expect(retry).toHaveBeenCalledWith({ target, totpCode: '123456' });
    expect(screen.queryByRole('dialog', { name: 'Reprendre fichiers et e-mails' })).toBeNull();
  });

  it('Échap dans la décision ferme la décision, jamais la fiche ; inactif pendant l’envoi', async () => {
    let settle: (v: unknown) => void = () => undefined;
    decide.mockReturnValue(new Promise((resolve) => { settle = resolve; }));
    const onClose = jest.fn();
    render(<ContentModerationTargetDialog target={target} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rejeter' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Rejeter les signalements' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Contenu signalé' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Rejeter' }));
    await fillAndSubmit('Rejeter');
    expect(screen.getByRole('button', { name: 'En cours…' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Rejeter les signalements' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      settle({});
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Échap sur la fiche seule la ferme', () => {
    const onClose = jest.fn();
    render(<ContentModerationTargetDialog target={target} onClose={onClose} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('focus : placé sur la fiche puis sur la décision, rendu à la fermeture', () => {
    const opener = document.createElement('button');
    opener.textContent = 'Examiner';
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    const fiche = screen.getByRole('dialog', { name: 'Contenu signalé' });
    expect(fiche).toHaveFocus();

    const hide = screen.getByRole('button', { name: 'Masquer' });
    hide.focus();
    fireEvent.click(hide);
    expect(screen.getByRole('dialog', { name: 'Masquer le contenu' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Masquer' })).toHaveFocus();

    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('textes de la décision selon le masquage et l’existence du contenu', () => {
    const effect = () => screen.getByTestId('moderation-decision-effect').textContent;
    const decided = {
      moderatedContentId: 'eeeeeeee-2222-4333-8444-555555555555', provisional: false, hiddenAt: T0,
      decisionId: 'dddddddd-2222-4333-8444-555555555555', heldFiles: [],
    };
    targetHook.mockReturnValue(loaded(detail({ online: false, masking: decided })));
    const first = render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rejeter' }));
    expect(effect()).toMatch(/le contenu reste masqué/);
    first.unmount();

    targetHook.mockReturnValue(loaded(detail({ exists: false, online: false })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Masquer' }));
    expect(effect()).toMatch(/le contenu a déjà été supprimé : la décision sera enregistrée/i);
  });
});

describe('« Voir le fichier »', () => {
  const SIGNED = 'https://x.supabase.co/storage/v1/object/sign/moderation-held/a.jpg?token=t';
  const PUBLIC = 'https://x.supabase.co/storage/v1/object/public/restaurant-images/restaurants/r/reviews/a.jpg';
  const photo = { kind: 'review_photo' as const, id: REVIEW_ID, key: '' };
  let openSpy: jest.SpyInstance;

  beforeEach(() => {
    openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
  });
  afterEach(() => openSpy.mockRestore());

  it('photo actuelle : bouton au lieu du lien public, URL signée ouverte seulement au clic', async () => {
    viewFile.mockResolvedValue({ url: SIGNED, expiresIn: 60 });
    targetHook.mockReturnValue(loaded(detail({ target: photo, content: { image_url: PUBLIC } })));
    render(<ContentModerationTargetDialog target={photo} onClose={jest.fn()} />);
    expect(screen.queryByRole('link', { name: 'ouvrir' })).toBeNull();
    expect(viewFile).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
    expect(document.querySelector('img')).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Voir le fichier' }));
    });
    expect(viewFile).toHaveBeenCalledWith({ ...photo, path: null });
    expect(openSpy).toHaveBeenCalledWith(SIGNED, '_blank', 'noopener,noreferrer');
    expect(screen.getByRole('status')).toHaveTextContent('lien valable 60 s');
    // L'URL signée n'est jamais affichée.
    expect(document.body.innerHTML).not.toContain(SIGNED);
  });

  it('pièce jointe d’un message : bouton ; avis entier : lien public gardé, pas de bouton', () => {
    const message = { kind: 'message' as const, id: REVIEW_ID, key: '' };
    targetHook.mockReturnValue(loaded(detail({ target: message, content: { text: 'Bonjour', attachment_url: 'chat_attachments/c/a.pdf' } })));
    const { unmount } = render(<ContentModerationTargetDialog target={message} onClose={jest.fn()} />);
    expect(screen.getByText('Pièce jointe (fichier privé)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Voir le fichier' })).toBeInTheDocument();
    unmount();
    targetHook.mockReturnValue(loaded(detail({ content: { text: 'Avis', image_url: PUBLIC } })));
    render(<ContentModerationTargetDialog target={target} onClose={jest.fn()} />);
    expect(screen.queryByRole('button', { name: 'Voir le fichier' })).toBeNull();
    expect(screen.getByRole('link', { name: 'ouvrir' })).toHaveAttribute('href', PUBLIC);
  });

  it('fichiers en quarantaine : un bouton par fichier visible, avec son chemin ; jamais pour une suppression', async () => {
    viewFile.mockResolvedValue({ url: SIGNED, expiresIn: 60 });
    targetHook.mockReturnValue(loaded(detail({
      target: photo,
      online: false,
      content: null,
      masking: {
        moderatedContentId: 'eeeeeeee-2222-4333-8444-555555555555', provisional: true, hiddenAt: T0, decisionId: null,
        heldFiles: [
          { bucket: 'restaurant-images', path: 'restaurants/r/reviews/a.jpg', heldPath: 'restaurant-images/restaurants/r/reviews/a.jpg', state: 'held', attempts: null, was: null },
          { bucket: 'restaurant-images', path: 'restaurants/r/reviews/b.jpg', heldPath: null, state: 'delete_pending', attempts: null, was: 'held' },
        ],
      },
    })));
    render(<ContentModerationTargetDialog target={photo} onClose={jest.fn()} />);
    const buttons = screen.getAllByRole('button', { name: 'Voir le fichier' });
    expect(buttons).toHaveLength(1);
    await act(async () => {
      fireEvent.click(buttons[0]);
    });
    expect(viewFile).toHaveBeenCalledWith({ ...photo, path: 'restaurants/r/reviews/a.jpg' });
    expect(openSpy).toHaveBeenCalledWith(SIGNED, '_blank', 'noopener,noreferrer');
  });

  it('sans fichier : message, rien n’est ouvert', async () => {
    // Refus de l'action rendu par le hook (unwrapAction).
    viewFile.mockRejectedValue(new ActionError('Fichier introuvable : il a peut-être été supprimé ou déplacé. Rechargez la fiche.', 'not-found'));
    targetHook.mockReturnValue(loaded(detail({ target: photo, content: { image_url: PUBLIC } })));
    render(<ContentModerationTargetDialog target={photo} onClose={jest.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Voir le fichier' }));
    });
    expect(openSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/Fichier introuvable/);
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

  it('?restaurant=<id> transmis à la lecture', () => {
    render(<ContentModerationReviewList restaurantId={RID} onOpen={jest.fn()} />);
    expect(changesHook).toHaveBeenCalledWith(1, RID);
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
