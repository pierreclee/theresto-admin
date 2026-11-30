// Pré-ouverture de l'App client : règles reprises de l'Edge Function platform-status-settings
// (_shared/platform-status-settings.ts du dépôt theresto_app, qui fait foi ; contrat :
// docs/features/maintenance-mode.md, section « Pré-ouverture »).

import { isConflict, platformStatusErrorMessage } from '@/lib/utils/platformStatus';
import type { PlatformLaunchInput, PlatformStatus } from '@/lib/types/platformStatus';

export const MAX_TESTER_EMAIL_LENGTH = 320;
export const MAX_TESTER_LABEL_LENGTH = 80;
const TESTER_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** État de la pré-ouverture et sa version (launchUpdatedAt, jamais un autre jeton). */
export interface LaunchSwitch {
  launched: boolean;
  launchedAt: string | null;
  launchUpdatedAt: string | null;
}

/**
 * État lu dans la réponse de getPlatformStatus ; null si l'Edge Function déployée ne renvoie
 * pas encore ces champs : affiché « indisponible », sans bouton.
 */
export function launchSwitch(
  status: Pick<PlatformStatus, 'clientAppLaunched' | 'clientAppLaunchedAt' | 'launchUpdatedAt'> | null | undefined,
): LaunchSwitch | null {
  if (!status || typeof status.clientAppLaunched !== 'boolean') return null;
  const version = status.launchUpdatedAt ?? null;
  const launchedAt = status.clientAppLaunchedAt ?? null;
  if (version !== null && typeof version !== 'string') return null;
  return {
    launched: status.clientAppLaunched,
    launchedAt: typeof launchedAt === 'string' ? launchedAt : null,
    launchUpdatedAt: version,
  };
}

/** Corps de updateLaunch pour passer à [launched], avec la version lue à l'ouverture. */
export function launchInput(current: LaunchSwitch, launched: boolean): PlatformLaunchInput {
  return { launched, expectedLaunchUpdatedAt: current.launchUpdatedAt };
}

/** Adresse comparée comme la base : espaces retirés, minuscules. */
export function normalizeTesterEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Saisie d'un testeur → corps de addPrelaunchTester, ou erreur en français. */
export function parseTesterDraft(
  email: string,
  label: string,
): { ok: true; value: { email: string; label: string | null } } | { ok: false; error: string } {
  const normalized = normalizeTesterEmail(email);
  if (normalized === '') return { ok: false, error: 'Saisissez une adresse e-mail.' };
  if (normalized.length > MAX_TESTER_EMAIL_LENGTH || !TESTER_EMAIL_RE.test(normalized)) {
    return { ok: false, error: 'Adresse e-mail invalide.' };
  }
  const trimmed = label.trim();
  if (trimmed.length > MAX_TESTER_LABEL_LENGTH) {
    return { ok: false, error: `Libellé : ${MAX_TESTER_LABEL_LENGTH} caractères au plus.` };
  }
  return { ok: true, value: { email: normalized, label: trimmed === '' ? null : trimmed } };
}

export const PLATFORM_LAUNCH_CONFLICT_MESSAGE =
  'L’état de l’ouverture de l’App a changé entre-temps : fermez cette fenêtre, rechargez la page puis recommencez.';

/** Erreur de updateLaunch → message en français. */
export function platformLaunchErrorMessage(code: string | undefined, serverMessage?: string): string {
  if (isUnknownAction(code, serverMessage)) {
    return 'L’Edge Function déployée est trop ancienne : elle ne gère pas encore la pré-ouverture.';
  }
  if (isConflict(code)) return PLATFORM_LAUNCH_CONFLICT_MESSAGE;
  if (code === 'invalid-argument') {
    return 'Valeurs refusées par le serveur : rechargez la page. Si l’erreur persiste, l’Edge Function déployée est peut-être trop ancienne.';
  }
  if (code === 'not-found') return 'Réglage de la plateforme introuvable sur le serveur.';
  return platformStatusErrorMessage(code, serverMessage);
}

export const OUTDATED_FUNCTION_MESSAGE =
  'L’Edge Function déployée est trop ancienne : elle ne gère pas encore les testeurs de la pré-ouverture.';

/** Réponse d'une Edge Function antérieure à la pré-ouverture (action non reconnue). */
export const isUnknownAction = (code: string | undefined, serverMessage?: string) =>
  code === 'invalid-argument' && serverMessage === 'Action inconnue.';

/** Erreur des actions sur les testeurs → message en français. */
export function prelaunchTesterErrorMessage(code: string | undefined, serverMessage?: string): string {
  if (isUnknownAction(code, serverMessage)) return OUTDATED_FUNCTION_MESSAGE;
  switch (code) {
    case 'already-exists':
      return 'Cette adresse est déjà dans la liste des testeurs.';
    case 'not-found':
      return 'Ce testeur n’est plus dans la liste.';
    case 'invalid-argument':
      return 'Adresse ou libellé refusé par le serveur : vérifiez la saisie.';
    case 'audit-log-failed':
      return "Action annulée : le journal d'administration n'a pas pu être écrit. Rien n'a changé, réessayez.";
    default:
      return platformStatusErrorMessage(code, serverMessage);
  }
}
