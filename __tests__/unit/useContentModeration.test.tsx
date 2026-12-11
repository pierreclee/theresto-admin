import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  acknowledgeModeratedChange,
  decideModeration,
  decideModerationAppeal,
  getModerationAppeal,
  getModerationTarget,
  listModerationAppeals,
  listModerationQueue,
  provisionalHide,
  retryHeldFiles,
  viewModerationFile,
} from '@/lib/actions/contentModeration';
import {
  useAcknowledgeModeratedChange,
  useDecideModeration,
  useDecideModerationAppeal,
  useModerationAppeal,
  useModerationAppeals,
  useModerationQueue,
  useModerationTarget,
  useProvisionalHide,
  useRetryHeldFiles,
  useViewModerationFile,
} from '@/lib/hooks/useContentModeration';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import type { DecideAppealInput, DecideModerationInput, ModerationTargetRef } from '@/lib/types/contentModeration';

// La fiche d'une cible est journalisée par sa RPC à chaque lecture : après une écriture, elle n'est
// relue qu'après un masquage conservatoire, une reprise depuis la fiche ou un conflit, une seule fois.

jest.mock('@/lib/actions/contentModeration', () => ({
  acknowledgeModeratedChange: jest.fn(),
  decideModeration: jest.fn(),
  decideModerationAppeal: jest.fn(),
  getModerationAppeal: jest.fn(),
  getModerationTarget: jest.fn(),
  listModeratedChanges: jest.fn(),
  listModerationAppeals: jest.fn(),
  listModerationQueue: jest.fn(),
  provisionalHide: jest.fn(),
  retryHeldFiles: jest.fn(),
  revealReporterIdentity: jest.fn(),
  viewModerationFile: jest.fn(),
}));
jest.mock('@/lib/auth/verifyTotp', () => ({ verifyTotpCode: jest.fn() }));
const toastMock = jest.fn();
jest.mock('@/components/shared/Toaster', () => ({ useToast: () => toastMock }));

const getTarget = getModerationTarget as jest.Mock;
const listQueue = listModerationQueue as jest.Mock;
const decide = decideModeration as jest.Mock;
const hide = provisionalHide as jest.Mock;
const retry = retryHeldFiles as jest.Mock;
const ack = acknowledgeModeratedChange as jest.Mock;
const viewFile = viewModerationFile as jest.Mock;

const target: ModerationTargetRef = { kind: 'review', id: 'aaaaaaaa-2222-4333-8444-555555555555', key: '' };
const decision: DecideModerationInput = {
  ...target, outcome: 'rejected', ground: null, groundDetail: null,
  statement: 'Après examen, le contenu reste en ligne.', sanction: 'none', expectedToken: 'none:0',
};

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => ({
    fiche: useModerationTarget(target),
    queue: useModerationQueue('open', 1),
    decide: useDecideModeration(),
    hide: useProvisionalHide(),
    retry: useRetryHeldFiles(),
    ack: useAcknowledgeModeratedChange(),
    file: useViewModerationFile(),
  }), { wrapper });
  return { client, ...view };
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  getTarget.mockResolvedValue({ ok: true, data: { target } });
  listQueue.mockResolvedValue({ ok: true, data: { tab: 'open', total: 0, items: [] } });
});

describe('fiche relue après une écriture', () => {
  it('décision réussie : file relue, fiche jamais relue', async () => {
    decide.mockResolvedValue({ ok: true, data: { outcome: 'rejected', targetGone: false } });
    const { result } = setup();
    await waitFor(() => expect(result.current.fiche.isSuccess).toBe(true));
    await waitFor(() => expect(listQueue).toHaveBeenCalledTimes(1));
    expect(getTarget).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.decide.mutateAsync({ ...decision, totpCode: '123456' });
    });
    await waitFor(() => expect(listQueue).toHaveBeenCalledTimes(2));
    expect(getTarget).toHaveBeenCalledTimes(1);
  });

  it('conflit : une seule relecture de la fiche ; autre refus : aucune', async () => {
    const { result } = setup();
    await waitFor(() => expect(getTarget).toHaveBeenCalledTimes(1));

    decide.mockResolvedValue({ ok: false, code: 'conflict', error: 'Un nouveau signalement est arrivé : rouvrez la fiche.' });
    await act(async () => {
      await expect(result.current.decide.mutateAsync({ ...decision, totpCode: '123456' })).rejects.toMatchObject({ code: 'conflict' });
    });
    expect(getTarget).toHaveBeenCalledTimes(2);

    decide.mockResolvedValue({ ok: false, code: 'invalid-argument', error: 'Sanction inconnue.' });
    await act(async () => {
      await expect(result.current.decide.mutateAsync({ ...decision, totpCode: '123456' })).rejects.toMatchObject({ code: 'invalid-argument' });
    });
    expect(getTarget).toHaveBeenCalledTimes(2);
  });

  it('masquage conservatoire : une seule relecture ; déjà masqué : relue aussi', async () => {
    const { result } = setup();
    await waitFor(() => expect(getTarget).toHaveBeenCalledTimes(1));

    hide.mockResolvedValue({ ok: true, data: { filesDeferred: 0, filesFailed: 0 } });
    await act(async () => {
      await result.current.hide.mutateAsync({ ...target, totpCode: '123456' });
    });
    expect(getTarget).toHaveBeenCalledTimes(2);

    hide.mockResolvedValue({ ok: false, code: 'already-exists', error: 'Ce contenu est déjà masqué.' });
    await act(async () => {
      await expect(result.current.hide.mutateAsync({ ...target, totpCode: '123456' })).rejects.toBeTruthy();
    });
    expect(getTarget).toHaveBeenCalledTimes(3);
  });

  it('reprise : fiche relue seulement depuis la fiche ; « Vu » : jamais', async () => {
    retry.mockResolvedValue({ ok: true, data: { filesDone: 0, filesFailed: 0, filesDeferred: 0, noticesSent: 0 } });
    ack.mockResolvedValue({ ok: true, data: { moderatedContentId: 'x', changeReviewedAt: null } });
    const { result } = setup();
    await waitFor(() => expect(getTarget).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.retry.mutateAsync({ totpCode: '123456' });
    });
    expect(getTarget).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.retry.mutateAsync({ target, totpCode: '123456' });
    });
    expect(getTarget).toHaveBeenCalledTimes(2);

    await act(async () => {
      await result.current.ack.mutateAsync({ moderatedContentId: 'cccccccc-2222-4333-8444-555555555555', totpCode: '123456' });
    });
    expect(getTarget).toHaveBeenCalledTimes(2);
  });

  it('fiche fermée : rien n’est gardé dans le cache', async () => {
    const { client, result, unmount } = setup();
    await waitFor(() => expect(result.current.fiche.isSuccess).toBe(true));
    unmount();
    await waitFor(() =>
      expect(client.getQueryCache().findAll({ queryKey: ['contentModeration', 'target'] })).toHaveLength(0));
  });

  it('« Voir le fichier » : un appel par clic, aucune relecture de la fiche, rien gardé après', async () => {
    const SIGNED = 'https://x.supabase.co/storage/v1/object/sign/moderation-held/a.jpg?token=t';
    viewFile.mockResolvedValue({ ok: true, data: { url: SIGNED, expiresIn: 60 } });
    const { client, result, unmount } = setup();
    await waitFor(() => expect(getTarget).toHaveBeenCalledTimes(1));
    const input = { ...target, kind: 'review_photo' as const, path: 'restaurants/r/reviews/a.jpg' };
    for (let i = 0; i < 2; i += 1) {
      await act(async () => {
        await expect(result.current.file.mutateAsync(input)).resolves.toEqual({ url: SIGNED, expiresIn: 60 });
      });
    }
    expect(viewFile).toHaveBeenCalledTimes(2);
    expect(viewFile).toHaveBeenCalledWith(input);
    expect(getTarget).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(client.getQueryCache().getAll().map((q) => q.state.data))).not.toContain(SIGNED);
    unmount();
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
  });

  it('« Voir le fichier » refusé : erreur lisible', async () => {
    viewFile.mockResolvedValue({ ok: false, code: 'not-found', error: 'Fichier introuvable.' });
    const { result } = setup();
    await act(async () => {
      await expect(result.current.file.mutateAsync({ ...target })).rejects.toMatchObject({ message: 'Fichier introuvable.' });
    });
  });

  it('historique filtré par résultat transmis ; ignoré pour « À traiter »', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    listQueue.mockResolvedValue({ ok: true, data: { tab: 'history', total: 0, items: [] } });
    renderHook(() => useModerationQueue('history', 1, null, null, 'hidden'), { wrapper });
    await waitFor(() => expect(listQueue).toHaveBeenCalledWith({ tab: 'history', page: 1, kind: null, restaurantId: null, outcome: 'hidden' }));
    listQueue.mockClear();
    listQueue.mockResolvedValue({ ok: true, data: { tab: 'open', total: 0, items: [] } });
    renderHook(() => useModerationQueue('open', 1, null, null, 'hidden'), { wrapper });
    await waitFor(() => expect(listQueue).toHaveBeenCalledWith({ tab: 'open', page: 1, kind: null, restaurantId: null, outcome: null }));
  });
});

// ─── Contestations (lot 3) ──────────────────────────────────────────────────

describe('contestations', () => {
  const APPEAL_ID = 'dddddddd-2222-4333-8444-555555555555';
  const listAppeals = listModerationAppeals as jest.Mock;
  const getAppeal = getModerationAppeal as jest.Mock;
  const decideAppeal = decideModerationAppeal as jest.Mock;
  const verify = verifyTotpCode as jest.Mock;
  const appealInput: DecideAppealInput = {
    appealId: APPEAL_ID, role: 'author', outcome: 'overturned', ground: null, groundDetail: '',
    statement: 'Avis conforme après réexamen.', liftSanction: false, sameAdminConfirmed: false,
  };

  function setupAppeals() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const view = renderHook(() => ({
      list: useModerationAppeals('open', 2),
      fiche: useModerationAppeal(APPEAL_ID),
      decide: useDecideModerationAppeal(),
    }), { wrapper });
    return { client, invalidate, ...view };
  }

  beforeEach(() => {
    listAppeals.mockResolvedValue({ ok: true, data: { total: 0, items: [] } });
    getAppeal.mockResolvedValue({ ok: true, data: { appeal: { id: APPEAL_ID } } });
  });

  it('liste : statut et page transmis', async () => {
    setupAppeals();
    await waitFor(() => expect(listAppeals).toHaveBeenCalledWith({ status: 'open', page: 2 }));
  });

  it('fiche fermée (null) : aucune lecture', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    renderHook(() => useModerationAppeal(null), { wrapper });
    await new Promise((r) => setTimeout(r, 10));
    expect(getAppeal).not.toHaveBeenCalled();
  });

  it('décision : TOTP vérifié, liste et cloche rechargées, fiche jamais relue (lecture journalisée)', async () => {
    decideAppeal.mockResolvedValueOnce({ ok: true, data: { decisionId: 'n1', decisionOutcome: 'restored',
      sanctionLifted: false, targetGone: false, filesHeld: 0, filesRestored: 1, filesFailed: 0, filesDeferred: 0,
      appellantsNotified: 1, authorNotified: false, reportersNotified: 0 } });
    const { result, invalidate } = setupAppeals();
    await waitFor(() => expect(result.current.fiche.isSuccess).toBe(true));
    await waitFor(() => expect(listAppeals).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.decide.mutateAsync({ ...appealInput, totpCode: '123456' });
    });
    expect(verify).toHaveBeenCalledWith('123456');
    expect(decideAppeal).toHaveBeenCalledWith(appealInput);
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['contentModeration', 'appeals'] }));
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['notifications'] }));
    await waitFor(() => expect(listAppeals).toHaveBeenCalledTimes(2));
    expect(getAppeal).toHaveBeenCalledTimes(1);
    // Retour visible après la fermeture de la fiche (comme les autres décisions de la page).
    expect(toastMock).toHaveBeenCalledWith('Contenu rétabli. Contestataire prévenu.');
  });

  it('refus (déjà traitée) : erreur lisible avec son code, fiche jamais relue', async () => {
    decideAppeal.mockResolvedValueOnce({ ok: false, code: 'conflict', error: 'Cette contestation a déjà été traitée : rechargez la liste.' });
    const { result } = setupAppeals();
    await waitFor(() => expect(result.current.fiche.isSuccess).toBe(true));
    await act(async () => {
      await expect(result.current.decide.mutateAsync({ ...appealInput, totpCode: '123456' }))
        .rejects.toMatchObject({ code: 'conflict', message: 'Cette contestation a déjà été traitée : rechargez la liste.' });
    });
    expect(getAppeal).toHaveBeenCalledTimes(1);
  });

  it('fiche fermée : rien n’est gardé dans le cache', async () => {
    const { client, result, unmount } = setupAppeals();
    await waitFor(() => expect(result.current.fiche.isSuccess).toBe(true));
    unmount();
    await waitFor(() =>
      expect(client.getQueryCache().findAll({ queryKey: ['contentModeration', 'appeal'] })).toHaveLength(0));
  });
});
