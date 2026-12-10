import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  acknowledgeModeratedChange,
  decideModeration,
  getModerationTarget,
  listModerationQueue,
  provisionalHide,
  retryHeldFiles,
} from '@/lib/actions/contentModeration';
import {
  useAcknowledgeModeratedChange,
  useDecideModeration,
  useModerationQueue,
  useModerationTarget,
  useProvisionalHide,
  useRetryHeldFiles,
} from '@/lib/hooks/useContentModeration';
import type { DecideModerationInput, ModerationTargetRef } from '@/lib/types/contentModeration';

// La fiche d'une cible est journalisée par sa RPC à chaque lecture : après une écriture, elle n'est
// relue qu'après un masquage conservatoire, une reprise depuis la fiche ou un conflit, une seule fois.

jest.mock('@/lib/actions/contentModeration', () => ({
  acknowledgeModeratedChange: jest.fn(),
  decideModeration: jest.fn(),
  getModerationTarget: jest.fn(),
  listModeratedChanges: jest.fn(),
  listModerationQueue: jest.fn(),
  provisionalHide: jest.fn(),
  retryHeldFiles: jest.fn(),
  revealReporterIdentity: jest.fn(),
}));
jest.mock('@/lib/auth/verifyTotp', () => ({ verifyTotpCode: jest.fn() }));
jest.mock('@/components/shared/Toaster', () => ({ useToast: () => jest.fn() }));

const getTarget = getModerationTarget as jest.Mock;
const listQueue = listModerationQueue as jest.Mock;
const decide = decideModeration as jest.Mock;
const hide = provisionalHide as jest.Mock;
const retry = retryHeldFiles as jest.Mock;
const ack = acknowledgeModeratedChange as jest.Mock;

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
});
