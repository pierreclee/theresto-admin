'use server';

import { getAdminClient, requireAdmin } from '@/lib/supabase/server';
import { invokeEdgeFunction, type ActionResult } from '@/lib/supabase/invokeFunction';
import { pendingMaintenanceSegment, type PlatformStatusPeriodRow } from '@/lib/utils/platformStatus';
import type {
  MaintenanceLevel,
  MaintenancePeriod,
  PendingMaintenanceSegment,
  PlatformFeaturesInput,
  PlatformLaunchInput,
  PlatformStatus,
  PlatformStatusInput,
  PrelaunchTester,
  PrelaunchTesterInput,
} from '@/lib/types/platformStatus';

// Mode maintenance de la plateforme, via l'Edge Function platform-status-settings (session de
// l'admin, contrat : docs/features/maintenance-mode.md du dépôt theresto_app). Toute
// modification exige côté serveur un code TOTP vérifié il y a moins de 5 min, et la fonction
// refuse (503 audit-log-failed) si son journal d'administration ne s'écrit pas.
// `expectedUpdatedAt` : contrôle de concurrence (409).

const FUNCTION_NAME = 'platform-status-settings';
const MAINTENANCE_PERIODS_LIMIT = 20;

export async function getPlatformStatusAction(): Promise<ActionResult<{ status: PlatformStatus }>> {
  await requireAdmin();
  return invokeEdgeFunction(FUNCTION_NAME, { action: 'getPlatformStatus' });
}

export async function updatePlatformStatusAction(
  input: PlatformStatusInput,
): Promise<ActionResult<{ status: PlatformStatus; auditLogged: boolean }>> {
  await requireAdmin();
  // Saisie complète, champ par champ : rien d'autre n'est transmis à la fonction.
  return invokeEdgeFunction(FUNCTION_NAME, {
    action: 'updatePlatformStatus',
    enabled: input.enabled === true,
    level: input.level,
    startsAt: input.startsAt ?? null,
    endsAt: input.endsAt ?? null,
    message: input.message ?? null,
    expectedUpdatedAt: input.expectedUpdatedAt,
  });
}

/**
 * Fonctionnalités de la plateforme (aujourd'hui : écran Plats de l'accueil de l'App client).
 * Mêmes exigences que la maintenance (TOTP de moins de 5 min, journal update_platform_features
 * écrit par la fonction, 503 s'il échoue) ; contrôle de concurrence par featuresUpdatedAt
 * (409), jamais par updatedAt, jeton de la maintenance.
 */
export async function updatePlatformFeaturesAction(
  input: PlatformFeaturesInput,
): Promise<ActionResult<{ status: PlatformStatus; auditLogged: boolean }>> {
  await requireAdmin();
  // Deux champs, toujours présents : rien d'autre n'est transmis à la fonction.
  return invokeEdgeFunction(FUNCTION_NAME, {
    action: 'updateFeatures',
    dishDiscoveryEnabled: input.dishDiscoveryEnabled === true,
    expectedFeaturesUpdatedAt: typeof input.expectedFeaturesUpdatedAt === 'string' ? input.expectedFeaturesUpdatedAt : null,
  });
}

/**
 * Pré-ouverture de l'App client (fermée au public sauf admins et testeurs ; widget et Hub non
 * concernés). TOTP de moins de 5 min, journal update_platform_launch écrit par la fonction
 * (503 s'il échoue) ; contrôle de concurrence par launchUpdatedAt (409).
 */
export async function updatePlatformLaunchAction(
  input: PlatformLaunchInput,
): Promise<ActionResult<{ status: PlatformStatus; auditLogged: boolean }>> {
  await requireAdmin();
  // Deux champs, toujours présents : rien d'autre n'est transmis à la fonction.
  return invokeEdgeFunction(FUNCTION_NAME, {
    action: 'updateLaunch',
    launched: input.launched === true,
    expectedLaunchUpdatedAt: typeof input.expectedLaunchUpdatedAt === 'string' ? input.expectedLaunchUpdatedAt : null,
  });
}

/**
 * Testeurs de la pré-ouverture (adresses e-mail) : consultation journalisée par la fonction
 * (view_prelaunch_testers), refusée (503) si le journal ne s'écrit pas.
 */
export async function listPrelaunchTestersAction(): Promise<ActionResult<{ testers: PrelaunchTester[] }>> {
  await requireAdmin();
  return invokeEdgeFunction(FUNCTION_NAME, { action: 'listPrelaunchTesters' });
}

/** Ajout d'un testeur (TOTP récent ; 409 already-exists ; journal add_prelaunch_tester). */
export async function addPrelaunchTesterAction(
  input: PrelaunchTesterInput,
): Promise<ActionResult<{ tester: PrelaunchTester; auditLogged: boolean }>> {
  await requireAdmin();
  const label = typeof input.label === 'string' && input.label.trim() !== '' ? input.label.trim() : null;
  return invokeEdgeFunction(FUNCTION_NAME, {
    action: 'addPrelaunchTester',
    email: String(input.email ?? '').trim().toLowerCase(),
    label,
  });
}

/** Retrait d'un testeur (TOTP récent ; 404 ; journal remove_prelaunch_tester). */
export async function removePrelaunchTesterAction(
  id: string,
): Promise<ActionResult<{ removedId: string; auditLogged: boolean }>> {
  await requireAdmin();
  return invokeEdgeFunction(FUNCTION_NAME, { action: 'removePrelaunchTester', id: String(id) });
}

interface PeriodRow {
  id: number;
  level: MaintenanceLevel;
  started_at: string;
  ended_at: string;
}

/**
 * Périodes de maintenance passées (platform_maintenance_periods, lecture par la clé service) :
 * niveau, début et fin réelle, aucune donnée personnelle. Plus la période de la ligne
 * platform_status (`pending`), inscrite seulement à la modification suivante : sans elle, une
 * maintenance en cours ou terminée par sa fin programmée manquerait à l'historique.
 */
export async function getMaintenancePeriodsAction(): Promise<
  ActionResult<{ periods: MaintenancePeriod[]; pending: PendingMaintenanceSegment | null }>
> {
  await requireAdmin();
  const db = await getAdminClient();
  const { data, error } = await db
    .from('platform_maintenance_periods')
    .select('id, level, started_at, ended_at')
    .order('started_at', { ascending: false })
    .limit(MAINTENANCE_PERIODS_LIMIT);
  if (error) {
    console.error('[maintenance] historique illisible', error.code);
    return { ok: false, code: error.code, error: 'Historique des maintenances indisponible.' };
  }
  const periods = ((data ?? []) as PeriodRow[]).map((r) => ({
    id: r.id, level: r.level, startedAt: r.started_at, endedAt: r.ended_at,
  }));
  // Ligne illisible : l'historique inscrit reste affiché, sans la période en cours.
  const { data: row, error: rowError } = await db
    .from('platform_status')
    .select('maintenance_enabled, maintenance_level, starts_at, ends_at, period_floor')
    .eq('id', true)
    .maybeSingle();
  if (rowError) console.error('[maintenance] état illisible pour l historique', rowError.code);
  const pending = rowError ? null : pendingMaintenanceSegment((row ?? null) as PlatformStatusPeriodRow | null);
  return { ok: true, data: { periods, pending } };
}
