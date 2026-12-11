'use server';

import { pickAllowedRestaurantUpdates, pickAllowedConfigUpdates, toConfigColumns } from '@/lib/utils/allowedUpdates';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Restaurant, UpdateRestaurantInput } from '@/lib/types/restaurant';
import type { AuditLog, AuditLogFilter, PlatformStats } from '@/lib/types/audit';
import type { PlatformConfig, UpdatePlatformConfigInput } from '@/lib/types/config';

import { FunctionsHttpError } from '@supabase/supabase-js';
import { createClient, getAdminClient, requireAdmin } from '@/lib/supabase/server';
import { TO_REVIEW_STATUSES } from '@/lib/constants/approval';
import { hasRecentTotp, RECENT_MFA_REQUIRED_MESSAGE } from '@/lib/utils/recentMfa';
import { normalizeSubscriptionPlan, type SubscriptionPlanKey } from '@/lib/utils/subscriptionPlan';
import { ADMIN_LOG_FAILED_MESSAGE, adminLogRefusal, logAdminAction, type AdminLogRefusal } from '@/lib/audit/adminLog';
import { ADMIN_LOG_WRITE_FAILED_MESSAGE } from '@/lib/audit/messages';
import { parisDayStart, PLATFORM_LOG_COLUMNS, toAuditLog, type PlatformLogRow } from '@/lib/utils/auditLog';

// Consultation d'une donnée personnelle : refusée (résultat, pas exception) si le journal échoue (D2).
type AdminRead<T> = { ok: true; data: T } | AdminLogRefusal;

export async function getStatsAction(): Promise<PlatformStats> {
  await requireAdmin();
  const adminDb = await getAdminClient();
  
  // Example dummy logic since we don't have the exact DB views yet
  // In a real scenario, this might call a Supabase RPC or count tables
  const [
    { count: totalRestaurants, error: err1 },
    { count: pendingApprovals, error: err2 },
    { count: premiumRestaurants, error: err3 },
    { count: activeUsers, error: err4 }
  ] = await Promise.all([
    // Active = approved (pending, refused and suspended ones are not)
    adminDb.from('restaurants').select('*', { count: 'exact', head: true }).eq('approval_status', 'approved'),
    adminDb.from('restaurants').select('*', { count: 'exact', head: true }).in('approval_status', TO_REVIEW_STATUSES),
    adminDb.from('restaurants').select('*', { count: 'exact', head: true })
      .eq('approval_status', 'approved').eq('subscription_plan', 'premium'),
    adminDb.from('users').select('*', { count: 'exact', head: true }),
  ]);

  if (err1 || err2 || err3 || err4) {
    console.error('Error fetching stats:', { err1, err2, err3, err4 });
  }

  return {
    totalRestaurants: totalRestaurants || 0,
    pendingApprovals: pendingApprovals || 0,
    activeToday: activeUsers || 0,
    premiumCount: premiumRestaurants || 0,
    platformRevenueMTD: 0, // Requires an SQL sum() RPC or bookings aggregation
  };
}

export async function getRestaurantsAction(filters?: {
  status?: string | string[];
  subscription?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<AdminRead<{ restaurants: Restaurant[]; total: number }>> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();

  let query = adminDb.from('restaurants').select('*', { count: 'exact' });

  if (Array.isArray(filters?.status)) query = query.in('approval_status', filters.status);
  else if (filters?.status) query = query.eq('approval_status', filters.status);
  if (filters?.subscription) {
    const plan = normalizeSubscriptionPlan(filters.subscription);
    // Les lignes héritées peuvent encore porter 'free' : elles comptent comme Essentiel.
    query = plan === 'essentiel' ? query.in('subscription_plan', ['essentiel', 'free']) : query.eq('subscription_plan', plan);
  }
  if (filters?.search) query = query.ilike('name', `%${filters.search}%`);

  if (filters?.limit) {
    const offset = filters?.offset || 0;
    query = query.range(offset, offset + filters.limit - 1);
  }

  const { data, count, error } = await query;
  if (error) throw new Error(error.message);
  // Consultation journalisée (RGPD-29) : filtres et nombre de lignes. Le texte cherché peut
  // être un nom : seule sa présence est notée.
  const logged = await logAdminAction(admin, {
    action: 'list_restaurants', targetType: 'restaurant', targetId: null,
    details: {
      status: filters?.status ?? null, subscription: filters?.subscription ?? null,
      search: !!filters?.search, offset: filters?.offset ?? 0, count: data?.length ?? 0,
    },
  });
  if (!logged) return adminLogRefusal();

  // Transform data as necessary based on DB structure
  return { ok: true, data: { restaurants: (data ?? []) as Restaurant[], total: count || 0 } };
}

export async function getRestaurantDetailAction(restaurantId: string): Promise<AdminRead<Restaurant>> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();
  const { data, error } = await adminDb.from('restaurants').select('*').eq('id', restaurantId).single();
  if (error) throw new Error(error.message);
  if (!(await logAdminAction(admin, { action: 'view_restaurant', targetType: 'restaurant', targetId: restaurantId }))) {
    return adminLogRefusal();
  }
  return { ok: true, data: data as Restaurant };
}

// Signed URL (5 min) to the Kbis, stored in the private onboarding-docs
// bucket. Returns the error instead of throwing (production masks messages).
export async function getKbisUrlAction(
  restaurantId: string,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();

  const { data, error } = await adminDb
    .from('restaurants')
    .select('kbis_path')
    .eq('id', restaurantId)
    .single();
  if (error) return { ok: false, error: error.message };

  const path: string | null = data?.kbis_path ?? null;
  if (!path) return { ok: false, error: 'Aucun Kbis déposé' };
  // Kbis = identité, date et lieu de naissance du dirigeant : pas de lien sans ligne au journal (RGPD-29, D2).
  if (!(await logAdminAction(admin, { action: 'view_kbis', targetType: 'kbis', targetId: restaurantId }))) {
    return { ok: false, error: ADMIN_LOG_FAILED_MESSAGE };
  }
  // Former uploads were public URLs
  if (path.startsWith('http')) return { ok: true, url: path };

  const { data: signed, error: signError } = await adminDb.storage
    .from('onboarding-docs')
    .createSignedUrl(path, 300);
  if (signError || !signed) return { ok: false, error: signError?.message ?? 'Lien indisponible' };
  return { ok: true, url: signed.signedUrl };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Kbis vérifié par l'admin (RPC admin_mark_kbis_verified, clé service) : retire l'élément
 * « Kbis déposé à vérifier » de la cloche. Journal verify_kbis écrit AVANT l'appel : sans
 * ligne au journal, rien n'est enregistré (refus typé audit-log-failed).
 */
export async function markKbisVerifiedAction(
  restaurantId: string,
): Promise<{ ok: true; data: { verifiedAt: string | null } } | { ok: false; code?: string; error: string }> {
  const admin = await requireAdmin();
  if (typeof restaurantId !== 'string' || !UUID_RE.test(restaurantId)) {
    return { ok: false, code: 'invalid-argument', error: 'Restaurant introuvable.' };
  }
  if (!(await logAdminAction(admin, { action: 'verify_kbis', targetType: 'kbis', targetId: restaurantId }))) {
    return adminLogRefusal(ADMIN_LOG_WRITE_FAILED_MESSAGE);
  }
  const adminDb = await getAdminClient();
  const { data, error } = await adminDb.rpc('admin_mark_kbis_verified', { p_restaurant: restaurantId, p_admin: admin.id });
  if (error) {
    // Code seulement : jamais le message brut de la base.
    console.error('[markKbisVerifiedAction] refus de la base :', error.code ?? 'erreur');
    // Refus de la base : PT404 restaurant inconnu ou anonymisé, PT409 aucun Kbis déposé, 42501 pas un admin.
    if (error.code === 'PT404') return { ok: false, code: 'not-found', error: 'Restaurant introuvable.' };
    if (error.code === 'PT409') return { ok: false, code: 'conflict', error: 'Aucun Kbis déposé pour ce restaurant.' };
    if (error.code === '42501') return { ok: false, code: 'permission-denied', error: 'Compte administrateur requis.' };
    return { ok: false, code: error.code ?? 'internal', error: 'Impossible d’enregistrer la vérification. Réessayez.' };
  }
  // Date renvoyée telle quelle (timestamptz) ou dans un objet ; absente : la fiche relue la donnera.
  const raw = data && typeof data === 'object' ? (data as Record<string, unknown>).kbis_verified_at ?? (data as Record<string, unknown>).verified_at : data;
  return { ok: true, data: { verifiedAt: typeof raw === 'string' && raw !== '' ? raw : null } };
}

/**
 * Restaurant de démonstration (RPC admin_set_restaurant_demo, clé service) : absent de la vitrine
 * des clients (App, widget), Hub inchangé. Journal set_restaurant_demo écrit AVANT l'appel : sans
 * ligne au journal, rien n'est enregistré (refus typé audit-log-failed).
 */
export async function setRestaurantDemoAction(
  restaurantId: string,
  isDemo: boolean,
): Promise<{ ok: true; data: { isDemo: boolean } } | { ok: false; code?: string; error: string }> {
  const admin = await requireAdmin();
  if (typeof restaurantId !== 'string' || !UUID_RE.test(restaurantId)) {
    return { ok: false, code: 'invalid-argument', error: 'Restaurant introuvable.' };
  }
  if (typeof isDemo !== 'boolean') {
    return { ok: false, code: 'invalid-argument', error: 'Valeur invalide.' };
  }
  if (!(await logAdminAction(admin, {
    action: 'set_restaurant_demo', targetType: 'restaurant', targetId: restaurantId, details: { is_demo: isDemo },
  }))) {
    return adminLogRefusal(ADMIN_LOG_WRITE_FAILED_MESSAGE);
  }
  const adminDb = await getAdminClient();
  const { error } = await adminDb.rpc('admin_set_restaurant_demo', {
    p_restaurant: restaurantId, p_is_demo: isDemo, p_admin: admin.id,
  });
  if (error) {
    // Code seulement : jamais le message brut de la base.
    console.error('[setRestaurantDemoAction] refus de la base :', error.code ?? 'erreur');
    // Refus de la base : PT404 restaurant inconnu ou anonymisé, 42501 pas un admin.
    if (error.code === 'PT404') return { ok: false, code: 'not-found', error: 'Restaurant introuvable.' };
    if (error.code === '42501') return { ok: false, code: 'permission-denied', error: 'Compte administrateur requis.' };
    return { ok: false, code: error.code ?? 'internal', error: 'Impossible d’enregistrer le réglage. Réessayez.' };
  }
  return { ok: true, data: { isDemo } };
}

/** auditLogged=false si l'écriture du journal échoue (la modification est alors déjà faite, D2). */
export async function updateRestaurantAction(
  restaurantId: string,
  updates: UpdateRestaurantInput,
): Promise<{ restaurant: Restaurant; auditLogged: boolean }> {
  const admin = await requireAdmin();
  // Liste blanche d'exécution : la commission passe uniquement par l'Edge Function commission-settings (TOTP).
  const { allowed, ignored } = pickAllowedRestaurantUpdates(updates);
  if (ignored.length > 0) {
    console.warn('[updateRestaurantAction] champs ignorés :', ignored.join(', '));
  }
  if (Object.keys(allowed).length === 0) {
    throw new Error('Aucun champ modifiable fourni.');
  }
  const adminDb = await getAdminClient();
  const { data, error } = await adminDb.from('restaurants').update(allowed).eq('id', restaurantId).select().single();
  if (error) throw new Error(error.message);
  // Noms des champs seulement : nom, e-mail, téléphone et adresse sont des données personnelles.
  const auditLogged = await logAdminAction(admin, {
    action: 'update_restaurant', targetType: 'restaurant', targetId: restaurantId,
    details: { fields: Object.keys(allowed) },
  });
  return { restaurant: data as Restaurant, auditLogged };
}

const SUSPENSION_REASON_MAX_LENGTH = 1000;

// Approval and refusal go through the admin-onboarding Edge Function (status
// update + owner email), with the admin's own session: the function checks
// the admin claim. Suspension is a plain status update, with its reason.
// Errors are returned, not thrown: production hides thrown messages.
// auditLogged=false si le journal n'a pas pu être écrit (statut déjà changé, D2) : écrit ici
// pour la suspension, renvoyé par l'Edge Function admin-onboarding pour l'approbation et le refus.
export async function approveRestaurantAction(
  restaurantId: string,
  status: 'approved' | 'rejected' | 'suspended',
  reason?: string,
  correctionMode?: 'correction_required' | 'permanent'
): Promise<{ ok: true; auditLogged?: boolean } | { ok: false; error: string }> {
  const admin = await requireAdmin();

  if (status === 'suspended') {
    // Motif exigé par ApprovalModal, enregistré avec la suspension (restaurants.moderation_reason,
    // écrit en clé service : protect_restaurant_admin_fields le refuse à toute autre requête),
    // borné comme la décision de modération (1000 caractères).
    const motive = reason?.trim().slice(0, SUSPENSION_REASON_MAX_LENGTH) ?? '';
    if (!motive) return { ok: false, error: 'Indiquez le motif de la suspension.' };
    const adminDb = await getAdminClient();
    const { error } = await adminDb.from('restaurants')
      .update({ approval_status: 'suspended', moderation_reason: motive, updated_at: new Date().toISOString() })
      .eq('id', restaurantId);
    if (error) return { ok: false, error: error.message };
    // Jamais le texte du motif dans le journal (il peut nommer une personne).
    const auditLogged = await logAdminAction(admin, {
      action: 'suspend_restaurant', targetType: 'restaurant', targetId: restaurantId,
      details: { hasReason: true },
    });
    return { ok: true, auditLogged };
  }
  // Approbation et refus : journalisés par l'Edge Function admin-onboarding.

  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke('admin-onboarding', {
    body: status === 'approved'
      ? { action: 'approveOnboardingRestaurant', restaurantId }
      : { action: 'rejectOnboardingRestaurant', restaurantId, reason, correctionMode },
  });
  if (error) {
    let message = error.message;
    if (error instanceof FunctionsHttpError) {
      const body = await error.context.json().catch(() => null);
      message = body?.error?.message ?? message;
    }
    return { ok: false, error: message };
  }
  if (status === 'approved') {
    // Levée d'une suspension (ou approbation) : le motif de suspension n'a plus lieu d'être.
    // L'Edge Function ne touche pas à cette colonne ; effacée ici en clé service, seulement si
    // le restaurant est bien approuvé. Approbation rejouable si l'effacement échoue.
    const adminDb = await getAdminClient();
    const { error: clearError } = await adminDb.from('restaurants')
      .update({ moderation_reason: null })
      .eq('id', restaurantId)
      .eq('approval_status', 'approved')
      .not('moderation_reason', 'is', null);
    if (clearError) {
      return { ok: false, error: "Restaurant approuvé, mais le motif de suspension n'a pas pu être effacé. Réessayez." };
    }
  }
  return { ok: true, auditLogged: data?.data?.auditLogged !== false };
}

const SUBSCRIPTION_PLAN_KEYS: readonly SubscriptionPlanKey[] = ['essentiel', 'croissance', 'liberte', 'premium'];

/**
 * Change le plan d'un restaurant. Le taux de commission en ligne suit le plan
 * (trigger SQL) : comme toute modification de taux, cela exige un code TOTP
 * vérifié il y a moins de 5 min (session AAL2, claim amr), contrôlé ici côté serveur.
 * Journalisé dans platform_logs (ancien/nouveau plan) ; auditLogged=false si
 * l'écriture du journal échoue (le plan est alors déjà modifié).
 */
export async function updateSubscriptionPlanAction(
  restaurantId: string,
  plan: SubscriptionPlanKey
): Promise<
  | { success: true; auditLogged: boolean }
  | { success: false; code: 'mfa-required'; error: string }
> {
  const user = await requireAdmin();
  if (!SUBSCRIPTION_PLAN_KEYS.includes(plan)) throw new Error('Plan invalide');

  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  // Résultat plutôt qu'exception : en production le message d'une exception serveur est masqué.
  if (!hasRecentTotp(session?.access_token)) {
    return { success: false, code: 'mfa-required', error: RECENT_MFA_REQUIRED_MESSAGE };
  }

  const adminDb = await getAdminClient();
  const { data: current, error: readError } = await adminDb
    .from('restaurants').select('subscription_plan').eq('id', restaurantId).single();
  if (readError) throw new Error(readError.message);

  const { error } = await adminDb.from('restaurants').update({ subscription_plan: plan }).eq('id', restaurantId);
  if (error) throw new Error(error.message);

  const auditLogged = await logAdminAction(user, {
    action: 'subscription_plan_changed', targetType: 'restaurant', targetId: restaurantId,
    details: { oldPlan: current?.subscription_plan ?? null, newPlan: plan },
  });
  return { success: true, auditLogged };
}

// Résultat plutôt qu'exception : Next.js masque en production le message d'une exception.
export async function getAuditLogsAction(
  filters: AuditLogFilter,
): Promise<{ ok: true; data: { logs: AuditLog[]; total: number } } | { ok: false; error: string }> {
  await requireAdmin();
  const adminDb = await getAdminClient();
  // Valeurs venues du navigateur : non numériques → valeurs par défaut.
  const limit = Number.isFinite(filters.limit) ? Math.min(Math.max(Math.floor(filters.limit!), 1), 200) : 50;
  const offset = Number.isFinite(filters.offset) ? Math.max(Math.floor(filters.offset!), 0) : 0;
  // Jours de Paris (« AAAA-MM-JJ ») ; « au » inclus : fin exclusive au minuit suivant.
  const start = typeof filters.startDate === 'string' ? parisDayStart(filters.startDate) : null;
  const end = typeof filters.endDate === 'string' ? parisDayStart(filters.endDate, 1) : null;

  // Journal d'administration (RGPD-29) : platform_logs, seule table écrite (audit_logs supprimée au lot 9).
  let query = adminDb.from('platform_logs').select(PLATFORM_LOG_COLUMNS, { count: 'exact' });
  if (typeof filters.action === 'string' && filters.action) query = query.eq('action', filters.action);
  if (typeof filters.resourceType === 'string' && filters.resourceType) {
    query = query.eq('target_type', filters.resourceType);
  }
  if (filters.adminId) query = query.eq('performed_by', filters.adminId);
  if (start) query = query.gte('created_at', start.toISOString());
  if (end) query = query.lt('created_at', end.toISOString());
  query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

  const { data, count, error } = await query;
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: { logs: ((data ?? []) as PlatformLogRow[]).map(toAuditLog), total: count ?? 0 } };
}

export async function getConfigAction(): Promise<PlatformConfig> {
  await requireAdmin();
  const adminDb = await getAdminClient();
  const { data, error } = await adminDb.from('app_config').select('currency, updated_at').eq('id', 'global').single();
  
  if (error && error.code !== 'PGRST116') throw new Error(error.message); // Ignore missing row (we'll return defaults)
  
  return {
    currency: data?.currency ?? 'EUR',
    updatedAt: data?.updated_at ? new Date(data.updated_at) : undefined,
  };
}

/** auditLogged=false si l'écriture du journal échoue (la configuration est alors déjà modifiée, D2). */
export async function updateConfigAction(
  updates: UpdatePlatformConfigInput,
): Promise<{ config: PlatformConfig; auditLogged: boolean }> {
  const user = await requireAdmin();
  const { allowed, ignored } = pickAllowedConfigUpdates(updates);
  if (ignored.length > 0) {
    console.warn('[updateConfigAction] champs ignorés :', ignored.join(', '));
  }
  if (Object.keys(allowed).length === 0) {
    throw new Error('Aucun champ modifiable fourni.');
  }
  const adminDb = await getAdminClient();
  
  const payload = {
    ...toConfigColumns(allowed),
    // Id de l'admin, jamais son e-mail : l'auteur est dans platform_logs (performed_by_email).
    updated_by: user.id,
    updated_at: new Date().toISOString(),
  };
  
  const { data, error } = await adminDb.from('app_config').upsert({ id: 'global', ...payload }).select().single();
  if (error) throw new Error(error.message);
  // Liste blanche pickAllowedConfigUpdates (devise) : valeurs non personnelles.
  const auditLogged = await logAdminAction(user, {
    action: 'update_platform_config', targetType: 'config', targetId: 'global',
    details: { ...allowed },
  });

  return {
    config: {
      currency: data?.currency ?? 'EUR',
      updatedAt: data?.updated_at ? new Date(data.updated_at) : undefined,
    },
    auditLogged,
  };
}
