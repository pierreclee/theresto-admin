'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { AppUser, UserCrmProfile, ModerationAction } from '@/lib/types/user';

const PAGE_SIZE = 50;

import { getAdminClient, requireAdmin } from '@/lib/supabase/server';
import { adminLogRefusal, logAdminAction, type AdminLogRefusal } from '@/lib/audit/adminLog';

// Consultation d'une donnée personnelle : refusée (résultat, pas exception) si le journal échoue (D2).
type AdminRead<T> = { ok: true; data: T } | AdminLogRefusal;

// Ligne de user_favorites avec le restaurant joint (objet, ou tableau selon PostgREST).
type FavoriteRow = {
  restaurant_id: string;
  restaurants: { name: string | null } | { name: string | null }[] | null;
};

export async function listUsersAction(opts: {
  roleFilter?: string;
  statusFilter?: string;
  cursor?: number;
}): Promise<AdminRead<{ users: AppUser[]; cursor: number | null }>> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();
  
  let query = adminDb.from('users').select('*');
  
  if (opts.statusFilter) query = query.eq('moderation_status', opts.statusFilter);
  // Example for roles depending on how it's stored in Supabase:
  // if (opts.roleFilter) query = query.contains('roles', [opts.roleFilter]);
  
  const offset = opts.cursor || 0;
  query = query.range(offset, offset + PAGE_SIZE - 1).order('created_at', { ascending: false });
  
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  
  // Consultation journalisée (RGPD-29) : filtres et nombre de lignes, jamais les personnes.
  const logged = await logAdminAction(admin, {
    action: 'list_users', targetType: 'user', targetId: null,
    details: { roleFilter: opts.roleFilter ?? null, statusFilter: opts.statusFilter ?? null, offset, count: data?.length ?? 0 },
  });
  if (!logged) return adminLogRefusal();

  const users: AppUser[] = (data || []).map(toAppUser);

  const nextCursor = data?.length === PAGE_SIZE ? offset + PAGE_SIZE : null;
  return { ok: true, data: { users, cursor: nextCursor } };
}

// One user (restaurant owner link). Null when not found.
export async function getUserAction(userId: string): Promise<AdminRead<AppUser | null>> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();
  const { data } = await adminDb.from('users').select('*').eq('id', userId).maybeSingle();
  if (!data) return { ok: true, data: null };
  if (!(await logAdminAction(admin, { action: 'view_user', targetType: 'user', targetId: userId }))) {
    return adminLogRefusal();
  }
  return { ok: true, data: toAppUser(data) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toAppUser(d: any): AppUser {
  return {
    id: d.id,
    email: d.email,
    name: d.name,
    phoneNumber: d.phone_number,
    photoUrl: d.photo_url,
    roles: d.roles || ['customer'],
    restaurantId: d.restaurant_id,
    loyaltyPoints: d.loyalty_points || 0,
    lifetimePoints: d.lifetime_points || 0,
    moderationStatus: d.moderation_status || 'active',
    moderationReason: d.moderation_reason,
    moderatedAt: d.moderated_at ? new Date(d.moderated_at) : undefined,
    createdAt: d.created_at ? new Date(d.created_at) : undefined,
    updatedAt: d.updated_at ? new Date(d.updated_at) : undefined,
  };
}

export async function getCrmProfileAction(userId: string): Promise<AdminRead<UserCrmProfile>> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();
  
  // Example dummy aggregation
  const [userRes, statsRes, bookingsRes, favoritesRes] = await Promise.all([
    adminDb.from('users').select('*').eq('id', userId).single(),
    adminDb.from('user_stats').select('*').eq('user_id', userId).maybeSingle(),
    adminDb.from('bookings').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(5),
    adminDb.from('user_favorites').select('restaurant_id, restaurants(name)').eq('user_id', userId)
  ]);
  
  if (userRes.error) throw new Error(userRes.error.message);
  if (!(await logAdminAction(admin, { action: 'view_user_profile', targetType: 'user', targetId: userId }))) {
    return adminLogRefusal();
  }
  
  const d = userRes.data;
  const user: AppUser = {
    id: d.id,
    email: d.email,
    name: d.name,
    phoneNumber: d.phone_number,
    photoUrl: d.photo_url,
    roles: d.roles || ['customer'],
    restaurantId: d.restaurant_id,
    loyaltyPoints: d.loyalty_points || 0,
    lifetimePoints: d.lifetime_points || 0,
    moderationStatus: d.moderation_status || 'active',
    moderationReason: d.moderation_reason,
    moderatedAt: d.moderated_at ? new Date(d.moderated_at) : undefined,
    createdAt: d.created_at ? new Date(d.created_at) : undefined,
    updatedAt: d.updated_at ? new Date(d.updated_at) : undefined,
  };
  
  // Favoris (user_favorites, la table écrite par l'app) au format de la fiche : nom du
  // restaurant et visites, c'est-à-dire réservations honorées (completed) du client chez
  // lui. Compte exact par restaurant (head: true, aucune ligne lue, pas de plafond de
  // 1000 lignes) ; compte illisible : null (compteur masqué), jamais « 0 visite ».
  // Lecture des favoris en échec : liste vide, sans bloquer la fiche.
  const favoriteRows = favoritesRes.error ? [] : ((favoritesRes.data ?? []) as FavoriteRow[]);
  const favorites = await Promise.all(favoriteRows.map(async (f) => {
    const { count, error } = await adminDb
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('restaurant_id', f.restaurant_id)
      .eq('status', 'completed');
    return {
      restaurantId: f.restaurant_id,
      restaurantName: (Array.isArray(f.restaurants) ? f.restaurants[0]?.name : f.restaurants?.name) ?? '',
      bookingCount: error || typeof count !== 'number' ? null : count,
    };
  }));
  // La fiche affiche les 3 premiers : les plus visités d'abord, compte inconnu à la fin.
  favorites.sort((a, b) => (b.bookingCount ?? -1) - (a.bookingCount ?? -1));

  return { ok: true, data: {
    user,
    stats: statsRes.data || { totalOrders: 0, totalSpent: 0, noShowCount: 0, averageRating: 0 },
    recentBookings: bookingsRes.data || [],
    favoriteRestaurants: favorites,
  } };
}

export async function moderateUserAction(
  userId: string,
  action: ModerationAction,
  reason?: string
): Promise<{ newStatus: string; auditLogged: boolean }> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();
  
  let newStatus = 'active';
  if (action === 'suspend') newStatus = 'suspended';
  if (action === 'ban') newStatus = 'banned';
  if (action === 'activate') newStatus = 'active';
  
  const payload: Record<string, unknown> = {
    moderation_status: newStatus,
    moderated_at: new Date().toISOString(),
    moderated_by: admin.id,
  };
  if (reason) payload.moderation_reason = reason;
  
  const { error } = await adminDb.from('users').update(payload).eq('id', userId);
  if (error) throw new Error(error.message);

  // Écriture journalisée (RGPD-29) : jamais le texte du motif, qui peut nommer un tiers.
  const auditLogged = await logAdminAction(admin, {
    action: 'moderate_user', targetType: 'user', targetId: userId,
    details: { newStatus, hasReason: !!reason },
  });
  return { newStatus, auditLogged };
}
