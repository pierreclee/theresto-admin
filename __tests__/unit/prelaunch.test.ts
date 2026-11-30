/**
 * @jest-environment node
 *
 * Pré-ouverture de l'App client : corps transmis à platform-status-settings (updateLaunch,
 * testeurs), état lu, saisie d'un testeur, erreurs traduites.
 */
const invokeEdgeFunction = jest.fn();
jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn() }));
jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1' }),
  createClient: jest.fn(),
  getAdminClient: jest.fn(),
}));
jest.mock('@/lib/supabase/invokeFunction', () => ({ invokeEdgeFunction: (...a: unknown[]) => invokeEdgeFunction(...a) }));

import { requireAdmin } from '@/lib/supabase/server';
import {
  addPrelaunchTesterAction,
  listPrelaunchTestersAction,
  removePrelaunchTesterAction,
  updatePlatformLaunchAction,
} from '@/lib/actions/platformStatusSettings';
import {
  launchInput,
  launchSwitch,
  parseTesterDraft,
  platformLaunchErrorMessage,
  PLATFORM_LAUNCH_CONFLICT_MESSAGE,
  prelaunchTesterErrorMessage,
} from '@/lib/utils/prelaunch';
import { AUDIT_ACTION_LABELS, AUDIT_RESOURCE_LABELS, formatAuditDetails } from '@/lib/utils/auditLog';

const L0 = '2026-12-01T10:00:00.123456+00:00';

describe('actions', () => {
  beforeEach(() => {
    invokeEdgeFunction.mockReset().mockResolvedValue({ ok: true, data: {} });
    (requireAdmin as jest.Mock).mockClear();
  });

  it('updateLaunch : deux champs seulement, version null permise', async () => {
    await updatePlatformLaunchAction({ launched: false, expectedLaunchUpdatedAt: null, extra: 1 } as never);
    expect(invokeEdgeFunction).toHaveBeenCalledWith('platform-status-settings', {
      action: 'updateLaunch', launched: false, expectedLaunchUpdatedAt: null,
    });
    await updatePlatformLaunchAction({ launched: true, expectedLaunchUpdatedAt: L0 });
    expect(invokeEdgeFunction).toHaveBeenLastCalledWith('platform-status-settings', {
      action: 'updateLaunch', launched: true, expectedLaunchUpdatedAt: L0,
    });
    expect(requireAdmin).toHaveBeenCalledTimes(2);
  });

  it('testeurs : liste, ajout normalisé (libellé vide = null), retrait par id', async () => {
    await listPrelaunchTestersAction();
    expect(invokeEdgeFunction).toHaveBeenLastCalledWith('platform-status-settings', { action: 'listPrelaunchTesters' });
    await addPrelaunchTesterAction({ email: '  Testeur@Exemple.FR ', label: '  ' });
    expect(invokeEdgeFunction).toHaveBeenLastCalledWith('platform-status-settings', {
      action: 'addPrelaunchTester', email: 'testeur@exemple.fr', label: null,
    });
    await addPrelaunchTesterAction({ email: 'a@b.fr', label: ' Apple ' });
    expect(invokeEdgeFunction.mock.calls.at(-1)[1].label).toBe('Apple');
    await removePrelaunchTesterAction('11111111-1111-1111-1111-111111111111');
    expect(invokeEdgeFunction).toHaveBeenLastCalledWith('platform-status-settings', {
      action: 'removePrelaunchTester', id: '11111111-1111-1111-1111-111111111111',
    });
  });

  it('erreur de la fonction renvoyée telle quelle', async () => {
    invokeEdgeFunction.mockResolvedValue({ ok: false, code: 'already-exists', error: 'x' });
    await expect(addPrelaunchTesterAction({ email: 'a@b.fr', label: null })).resolves.toEqual({
      ok: false, code: 'already-exists', error: 'x',
    });
  });
});

describe('état', () => {
  it('Edge Function ancienne : null', () => {
    expect(launchSwitch(undefined)).toBeNull();
    expect(launchSwitch({})).toBeNull();
  });

  it('fermée, jamais modifiée', () => {
    expect(launchSwitch({ clientAppLaunched: false, clientAppLaunchedAt: null, launchUpdatedAt: null })).toEqual({
      launched: false, launchedAt: null, launchUpdatedAt: null,
    });
  });

  it('corps : version lue, jamais un autre jeton', () => {
    const current = launchSwitch({ clientAppLaunched: true, clientAppLaunchedAt: L0, launchUpdatedAt: L0 })!;
    expect(launchInput(current, false)).toEqual({ launched: false, expectedLaunchUpdatedAt: L0 });
  });
});

describe('saisie d un testeur', () => {
  it.each([
    ['', 'Saisissez une adresse e-mail.'],
    ['pas-une-adresse', 'Adresse e-mail invalide.'],
    ['a b@c.fr', 'Adresse e-mail invalide.'],
    [`${'a'.repeat(320)}@b.fr`, 'Adresse e-mail invalide.'],
  ])('« %s » refusée', (email, error) => {
    expect(parseTesterDraft(email, '')).toEqual({ ok: false, error });
  });

  it('libellé de plus de 80 caractères refusé', () => {
    expect(parseTesterDraft('a@b.fr', 'x'.repeat(81))).toEqual({ ok: false, error: 'Libellé : 80 caractères au plus.' });
  });

  it('adresse normalisée, libellé nettoyé', () => {
    expect(parseTesterDraft(' A@B.Fr ', ' Apple ')).toEqual({ ok: true, value: { email: 'a@b.fr', label: 'Apple' } });
    expect(parseTesterDraft('a@b.fr', '  ')).toEqual({ ok: true, value: { email: 'a@b.fr', label: null } });
  });
});

describe('erreurs', () => {
  it('updateLaunch', () => {
    expect(platformLaunchErrorMessage('conflict')).toBe(PLATFORM_LAUNCH_CONFLICT_MESSAGE);
    expect(platformLaunchErrorMessage('audit-log-failed')).toContain('journal');
    expect(platformLaunchErrorMessage('permission-denied')).toContain('5 minutes');
  });

  it('testeurs', () => {
    expect(prelaunchTesterErrorMessage('already-exists')).toBe('Cette adresse est déjà dans la liste des testeurs.');
    expect(prelaunchTesterErrorMessage('not-found')).toContain('plus dans la liste');
    expect(prelaunchTesterErrorMessage('audit-log-failed')).toContain('journal');
    expect(prelaunchTesterErrorMessage('permission-denied')).toContain('5 minutes');
  });
});

describe('journal (Monitoring)', () => {
  it('libellés des actions et du type, détail hasLabel', () => {
    for (const action of ['update_platform_launch', 'view_prelaunch_testers', 'add_prelaunch_tester', 'remove_prelaunch_tester']) {
      expect(AUDIT_ACTION_LABELS[action]).toBeTruthy();
    }
    expect(AUDIT_RESOURCE_LABELS.prelaunch_tester).toBeTruthy();
    expect(formatAuditDetails({ hasLabel: true })).toBe('Libellé saisi : oui');
  });
});

describe('Edge Function ancienne', () => {
  it('« Action inconnue. » : message dédié', () => {
    expect(prelaunchTesterErrorMessage('invalid-argument', 'Action inconnue.')).toContain('trop ancienne');
    expect(platformLaunchErrorMessage('invalid-argument', 'Action inconnue.')).toContain('trop ancienne');
    expect(prelaunchTesterErrorMessage('invalid-argument', 'email must be a valid address')).not.toContain('trop ancienne');
  });
});

describe('session non admin', () => {
  it.each([
    ['updatePlatformLaunchAction', () => updatePlatformLaunchAction({ launched: false, expectedLaunchUpdatedAt: null })],
    ['listPrelaunchTestersAction', () => listPrelaunchTestersAction()],
    ['addPrelaunchTesterAction', () => addPrelaunchTesterAction({ email: 'a@b.fr', label: null })],
    ['removePrelaunchTesterAction', () => removePrelaunchTesterAction('11111111-1111-1111-1111-111111111111')],
  ])('%s : requireAdmin en échec, Edge Function jamais appelée', async (_name, call) => {
    invokeEdgeFunction.mockReset();
    (requireAdmin as jest.Mock).mockRejectedValueOnce(new Error('Accès refusé'));
    await expect(call()).rejects.toThrow('Accès refusé');
    expect(invokeEdgeFunction).not.toHaveBeenCalled();
  });
});
