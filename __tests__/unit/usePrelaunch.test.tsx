import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  useAddPrelaunchTester,
  usePrelaunchTesters,
  useRemovePrelaunchTester,
  useUpdatePlatformLaunch,
} from '@/lib/hooks/usePrelaunch';
import {
  addPrelaunchTesterAction,
  listPrelaunchTestersAction,
  removePrelaunchTesterAction,
  updatePlatformLaunchAction,
} from '@/lib/actions/platformStatusSettings';
import { verifyTotpCode } from '@/lib/auth/verifyTotp';
import { PLATFORM_STATUS_NETWORK_MESSAGE } from '@/lib/utils/platformStatus';
import { PLATFORM_LAUNCH_CONFLICT_MESSAGE } from '@/lib/utils/prelaunch';

// Code TOTP vérifié avant chaque envoi ; erreurs traduites ; liste lue seulement à la demande.

jest.mock('@/lib/actions/platformStatusSettings', () => ({
  updatePlatformLaunchAction: jest.fn(),
  listPrelaunchTestersAction: jest.fn(),
  addPrelaunchTesterAction: jest.fn(),
  removePrelaunchTesterAction: jest.fn(),
}));
jest.mock('@/lib/auth/verifyTotp', () => ({ verifyTotpCode: jest.fn() }));
const toast = jest.fn();
jest.mock('@/components/shared/Toaster', () => ({ useToast: () => toast }));

const verify = verifyTotpCode as jest.Mock;
const updateLaunch = updatePlatformLaunchAction as jest.Mock;
const list = listPrelaunchTestersAction as jest.Mock;
const add = addPrelaunchTesterAction as jest.Mock;
const remove = removePrelaunchTesterAction as jest.Mock;

let client: QueryClient;
function wrap() {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return Wrapper;
}

describe('usePrelaunch', () => {
  beforeEach(() => {
    [verify, updateLaunch, list, add, remove, toast].forEach((m) => m.mockReset());
    verify.mockResolvedValue(undefined);
  });

  it('ouverture : TOTP vérifié avant l action, toast', async () => {
    const order: string[] = [];
    verify.mockImplementation(async () => { order.push('totp'); });
    updateLaunch.mockImplementation(async () => { order.push('action'); return { ok: true, data: { status: {} } }; });
    const { result } = renderHook(() => useUpdatePlatformLaunch(), { wrapper: wrap() });
    await result.current.mutateAsync({ totpCode: '123456', input: { launched: true, expectedLaunchUpdatedAt: null } });
    expect(verify).toHaveBeenCalledWith('123456');
    expect(order).toEqual(['totp', 'action']);
    expect(toast).toHaveBeenCalledWith('App client ouverte au public');
  });

  it('code refusé : rien n est envoyé', async () => {
    verify.mockRejectedValue(new Error('Code invalide.'));
    const { result } = renderHook(() => useUpdatePlatformLaunch(), { wrapper: wrap() });
    await expect(result.current.mutateAsync({ totpCode: '000000', input: { launched: false, expectedLaunchUpdatedAt: null } }))
      .rejects.toThrow('Code invalide.');
    expect(updateLaunch).not.toHaveBeenCalled();
  });

  it('409 : message de conflit', async () => {
    updateLaunch.mockResolvedValue({ ok: false, code: 'conflict', error: 'stale' });
    const { result } = renderHook(() => useUpdatePlatformLaunch(), { wrapper: wrap() });
    await expect(result.current.mutateAsync({ totpCode: '123456', input: { launched: false, expectedLaunchUpdatedAt: 'v' } }))
      .rejects.toMatchObject({ message: PLATFORM_LAUNCH_CONFLICT_MESSAGE, code: 'conflict' });
  });

  it('coupure réseau : message en français', async () => {
    add.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useAddPrelaunchTester(), { wrapper: wrap() });
    await expect(result.current.mutateAsync({ totpCode: '123456', input: { email: 'a@b.fr', label: null } }))
      .rejects.toMatchObject({ message: PLATFORM_STATUS_NETWORK_MESSAGE, code: 'network' });
  });

  it('ajout déjà présent, retrait introuvable : messages traduits', async () => {
    add.mockResolvedValue({ ok: false, code: 'already-exists', error: 'x' });
    remove.mockResolvedValue({ ok: false, code: 'not-found', error: 'Tester not found' });
    const a = renderHook(() => useAddPrelaunchTester(), { wrapper: wrap() }).result;
    await expect(a.current.mutateAsync({ totpCode: '123456', input: { email: 'a@b.fr', label: null } }))
      .rejects.toThrow('Cette adresse est déjà dans la liste des testeurs.');
    const r = renderHook(() => useRemovePrelaunchTester(), { wrapper: wrap() }).result;
    await expect(r.current.mutateAsync({ totpCode: '123456', id: 'id-1' })).rejects.toThrow(/plus dans la liste/);
    expect(remove).toHaveBeenCalledWith('id-1');
  });

  it('liste : rien n est lu tant qu elle n est pas demandée ; 503 journal affiché', async () => {
    list.mockResolvedValue({ ok: false, code: 'audit-log-failed', error: 'Journal indisponible.' });
    const { result, rerender } = renderHook(({ on }: { on: boolean }) => usePrelaunchTesters(on), {
      wrapper: wrap(), initialProps: { on: false },
    });
    expect(list).not.toHaveBeenCalled();
    rerender({ on: true });
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.error?.message).toBe('Journal indisponible.');
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('liste : Edge Function ancienne (« Action inconnue. »)', async () => {
    list.mockResolvedValue({ ok: false, code: 'invalid-argument', error: 'Action inconnue.' });
    const { result } = renderHook(() => usePrelaunchTesters(true), { wrapper: wrap() });
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.error?.message).toContain('trop ancienne');
  });

  it('ajout et retrait : liste mise à jour avec la réponse, jamais relue', async () => {
    const t1 = { id: 't-1', email: 'a@b.fr', label: null, createdAt: 'x' };
    const t2 = { id: 't-2', email: 'c@d.fr', label: 'Apple', createdAt: 'y' };
    add.mockResolvedValue({ ok: true, data: { tester: t2, auditLogged: true } });
    remove.mockResolvedValue({ ok: true, data: { removedId: 't-1', auditLogged: true } });
    const wrapper = wrap();
    client.setQueryData(['prelaunchTesters'], [t1]);
    const a = renderHook(() => useAddPrelaunchTester(), { wrapper }).result;
    await a.current.mutateAsync({ totpCode: '123456', input: { email: 'c@d.fr', label: 'Apple' } });
    expect(client.getQueryData(['prelaunchTesters'])).toEqual([t2, t1]);
    const r = renderHook(() => useRemovePrelaunchTester(), { wrapper }).result;
    await r.current.mutateAsync({ totpCode: '123456', id: 't-1' });
    expect(client.getQueryData(['prelaunchTesters'])).toEqual([t2]);
    expect(list).not.toHaveBeenCalled();
  });

  it('retrait introuvable (404) : retiré de la liste affichée, sans relecture', async () => {
    remove.mockResolvedValue({ ok: false, code: 'not-found', error: 'Tester not found' });
    const wrapper = wrap();
    client.setQueryData(['prelaunchTesters'], [{ id: 't-1', email: 'a@b.fr', label: null, createdAt: 'x' }]);
    const r = renderHook(() => useRemovePrelaunchTester(), { wrapper }).result;
    await expect(r.current.mutateAsync({ totpCode: '123456', id: 't-1' })).rejects.toThrow();
    expect(client.getQueryData(['prelaunchTesters'])).toEqual([]);
    expect(list).not.toHaveBeenCalled();
  });
});
