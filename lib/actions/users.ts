'use server';

import type {
  AppUser, ModerationAction, UserBookingDetail, UserCrmConversation, UserCrmProfile, UserCrmStats,
  UserPrivatizationDetail,
} from '@/lib/types/user';
import {
  arrivalRate, BOOKING_DETAIL_COLUMNS, BOOKING_LIST_COLUMNS, CHAT_FILES_BUCKET, chatFileBelongsTo, chatFilePath,
  PRIVATIZATION_DETAIL_COLUMNS, PRIVATIZATION_LIST_COLUMNS, QUOTE_VERSION_COLUMNS, REVIEW_COLUMNS,
  toBookingDetail, toChatMessage, toCrmBooking, toCrmPrivatization, toCrmReview, toPrivatizationDetail,
  toPrivatizationPayment, toPrivatizationRefund, toQuoteVersion,
} from '@/lib/utils/userCrm';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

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

// Réservations du compte : bookings.user_id est du texte (uuid du compte, ou widget_guest…).
// Statuts encore à venir (le jour n'est pas passé) : pending, confirmed, changeRequested,
// collectingOrders.
const UPCOMING_STATUSES = ['pending', 'confirmed', 'changeRequested', 'collectingOrders'];
const SPENT_PAGE = 1000;
const SPENT_MAX_PAGES = 20;

/** Jour civil à Paris (AAAA-MM-JJ). */
function parisToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now);
}

type AdminDb = Awaited<ReturnType<typeof getAdminClient>>;
type DbResult = { data: unknown; error: unknown };

/** Lignes converties ; null si la lecture a échoué (affiché « Illisible », jamais « Aucun… »). */
function mapRows<T>(res: DbResult, map: (r: Row) => T): T[] | null {
  return !res || res.error || !Array.isArray(res.data) ? null : (res.data as Row[]).map(map);
}

async function bookingStats(adminDb: AdminDb, userId: string): Promise<UserCrmStats> {
  // Compte exact (head: true : aucune ligne lue, pas de plafond de 1000) ; illisible : null.
  const base = () => adminDb.from('bookings').select('id', { count: 'exact', head: true }).eq('user_id', userId);
  const count = async (q: PromiseLike<{ count: number | null; error: unknown }>): Promise<number | null> => {
    const { count: c, error } = await q;
    return error || typeof c !== 'number' ? null : c;
  };
  const [total, completed, noShow, cancelled, refused, upcoming, spent] = await Promise.all([
    count(base()),
    count(base().eq('status', 'completed')),
    count(base().eq('status', 'noShow')),
    count(base().eq('status', 'cancelled')),
    count(base().eq('status', 'refused')),
    count(base().in('status', UPCOMING_STATUSES).gte('booking_date', parisToday())),
    totalSpent(adminDb, userId),
  ]);
  return {
    totalBookings: total,
    completedBookings: completed,
    noShowBookings: noShow,
    cancelledBookings: cancelled,
    refusedBookings: refused,
    upcomingBookings: upcoming,
    arrivalRate: arrivalRate(completed, noShow),
    totalSpent: spent,
  };
}

/**
 * Paiements en ligne encaissés (payment_status « paid » ; paid_amount = montant réellement
 * encaissé), remboursements déduits. Lu par pages ; illisible ou trop long : null.
 */
async function totalSpent(adminDb: AdminDb, userId: string): Promise<number | null> {
  let sum = 0;
  for (let page = 0; page < SPENT_MAX_PAGES; page++) {
    const { data, error } = await adminDb
      .from('bookings')
      .select('id, paid_amount, refund_amount')
      .eq('user_id', userId)
      .eq('payment_status', 'paid')
      .order('id', { ascending: true })
      .range(page * SPENT_PAGE, (page + 1) * SPENT_PAGE - 1);
    if (error || !Array.isArray(data)) return null;
    for (const r of data as Row[]) {
      const paid = Number(r.paid_amount ?? 0) || 0;
      const refund = Number(r.refund_amount ?? 0) || 0;
      sum += Math.max(0, paid - refund);
    }
    if (data.length < SPENT_PAGE) return Math.round(sum * 100) / 100;
  }
  return null;
}

export async function getCrmProfileAction(userId: string): Promise<AdminRead<UserCrmProfile>> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();

  const [userRes, stats, bookingsRes, favoritesRes, privatizationsRes, reviewsRes] = await Promise.all([
    adminDb.from('users').select('*').eq('id', userId).single(),
    bookingStats(adminDb, userId),
    adminDb.from('bookings').select(BOOKING_LIST_COLUMNS).eq('user_id', userId)
      .order('booking_date', { ascending: false }).order('booking_time', { ascending: false }).limit(10),
    adminDb.from('user_favorites').select('restaurant_id, restaurants(name)').eq('user_id', userId),
    adminDb.from('privatizations').select(PRIVATIZATION_LIST_COLUMNS).eq('organizer_user_id', userId)
      .order('date', { ascending: false }).limit(50),
    adminDb.from('reviews').select(REVIEW_COLUMNS).eq('user_id', userId)
      .order('created_at', { ascending: false }).limit(50),
  ]);

  if (userRes.error) throw new Error(userRes.error.message);
  if (!(await logAdminAction(admin, { action: 'view_user_profile', targetType: 'user', targetId: userId }))) {
    return adminLogRefusal();
  }

  // Favoris (user_favorites, la table écrite par l'app) au format de la fiche : nom du
  // restaurant et visites, c'est-à-dire réservations honorées (completed) du client chez
  // lui. Compte exact par restaurant (head: true, aucune ligne lue, pas de plafond de
  // 1000 lignes) ; compte illisible : null (compteur masqué), jamais « 0 visite ».
  // Lecture des favoris en échec : null (« Illisible »), sans bloquer la fiche.
  const favoriteRows = favoritesRes.error || !Array.isArray(favoritesRes.data)
    ? null : (favoritesRes.data as FavoriteRow[]);
  const favorites = favoriteRows && await Promise.all(favoriteRows.map(async (f) => {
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
  // Les plus visités d'abord, compte inconnu à la fin.
  favorites?.sort((a, b) => (b.bookingCount ?? -1) - (a.bookingCount ?? -1));

  return { ok: true, data: {
    user: toAppUser(userRes.data),
    stats,
    recentBookings: mapRows(bookingsRes, toCrmBooking),
    favoriteRestaurants: favorites,
    privatizations: mapRows(privatizationsRes, toCrmPrivatization),
    reviews: mapRows(reviewsRes, toCrmReview),
  } };
}

type DetailRefusal = { ok: false; code?: string; error: string };

/**
 * Détail d'une réservation du compte : refusé si elle n'est pas à lui (user_id). Motifs
 * d'annulation ou de refus montrés à l'écran, jamais écrits au journal (identifiants seuls).
 */
export async function getUserBookingDetailAction(
  userId: string,
  bookingId: string,
): Promise<{ ok: true; data: UserBookingDetail } | DetailRefusal> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();
  const { data, error } = await adminDb
    .from('bookings')
    .select(BOOKING_DETAIL_COLUMNS)
    .eq('id', bookingId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return { ok: false, error: 'Réservation illisible' };
  const row = data as Row | null;
  if (!row || row.user_id !== userId) return { ok: false, error: 'Réservation introuvable pour ce compte' };
  if (!(await logAdminAction(admin, {
    action: 'view_user_booking', targetType: 'booking', targetId: bookingId, details: { userId },
  }))) {
    return adminLogRefusal();
  }
  return { ok: true, data: toBookingDetail(row) };
}

/** Privatisation de l'organisateur (organizer_user_id) ; row null si elle n'est pas à lui. */
async function ownedPrivatization(
  adminDb: AdminDb, userId: string, privatizationId: string, columns: string,
): Promise<{ error: boolean; row: Row | null }> {
  const { data, error } = await adminDb
    .from('privatizations')
    .select(columns)
    .eq('id', privatizationId)
    .eq('organizer_user_id', userId)
    .maybeSingle();
  if (error) return { error: true, row: null };
  const row = data as Row | null;
  return { error: false, row: row && row.organizer_user_id === userId ? row : null };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Conversations liées à la privatisation : chats.privatization_id = id, plus
 * privatizations.chat_id seulement si cette conversation désigne la privatisation ou
 * appartient à l'organisateur (une colonne seule ne suffit pas). null : lecture en échec.
 */
async function privatizationChatIds(
  adminDb: AdminDb, privatizationId: string, chatId: unknown, organizerId: string,
): Promise<string[] | null> {
  const { data, error } = await adminDb.from('chats').select('id').eq('privatization_id', privatizationId);
  if (error || !Array.isArray(data)) return null;
  const ids = new Set<string>();
  for (const c of data as Row[]) if (typeof c.id === 'string') ids.add(c.id);
  if (typeof chatId === 'string' && UUID_RE.test(chatId) && !ids.has(chatId)) {
    const { data: chat, error: chatError } = await adminDb
      .from('chats').select('id, privatization_id, user_id').eq('id', chatId).maybeSingle();
    const c = chatError ? null : (chat as Row | null);
    const sameId = (v: unknown, id: string) => typeof v === 'string' && v.toLowerCase() === id.toLowerCase();
    if (c && sameId(c.id, chatId) && (sameId(c.privatization_id, privatizationId) || sameId(c.user_id, organizerId))) {
      ids.add(chatId);
    }
  }
  return [...ids];
}

/**
 * Détail d'une privatisation de l'organisateur : formule, devis et versions (jamais l'IP ni la
 * piste d'audit de la signature), paiements, remboursements. La conversation n'est pas lue ici.
 */
export async function getUserPrivatizationDetailAction(
  userId: string,
  privatizationId: string,
): Promise<{ ok: true; data: UserPrivatizationDetail } | DetailRefusal> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();
  const owned = await ownedPrivatization(adminDb, userId, privatizationId, PRIVATIZATION_DETAIL_COLUMNS);
  if (owned.error) return { ok: false, error: 'Privatisation illisible' };
  const p = owned.row;
  if (!p) return { ok: false, error: 'Privatisation introuvable pour ce compte' };

  const formulaId = typeof p.formula_id === 'string' && UUID_RE.test(p.formula_id) ? p.formula_id : null;
  const noFormula: DbResult = { data: null, error: null };
  const [versionsRes, paymentsRes, refundsRes, formulaRes, chatIds] = await Promise.all([
    adminDb.from('privatization_quote_versions').select(QUOTE_VERSION_COLUMNS)
      .eq('privatization_id', privatizationId).order('version', { ascending: true }),
    adminDb.from('privatization_payments')
      .select('id, kind, method, status, amount, amount_received, refunded_amount, quote_version, paid_at, created_at')
      .eq('privatization_id', privatizationId).order('created_at', { ascending: true }),
    adminDb.from('privatization_refunds').select('id, amount, status, reason, created_at')
      .eq('privatization_id', privatizationId).order('created_at', { ascending: true }),
    formulaId
      ? adminDb.from('event_formulas').select('name, description, type, price_per_person')
        .eq('id', formulaId).eq('restaurant_id', p.restaurant_id).maybeSingle()
      : Promise.resolve(noFormula),
    privatizationChatIds(adminDb, privatizationId, p.chat_id, userId),
  ]);

  if (!(await logAdminAction(admin, {
    action: 'view_user_privatization', targetType: 'privatization', targetId: privatizationId, details: { userId },
  }))) {
    return adminLogRefusal();
  }

  const f = formulaRes.error ? null : (formulaRes.data as Row | null);
  return { ok: true, data: toPrivatizationDetail(p, {
    formula: f ? {
      name: typeof f.name === 'string' ? f.name : '',
      description: typeof f.description === 'string' && f.description ? f.description : null,
      type: typeof f.type === 'string' ? f.type : null,
      pricePerPerson: f.price_per_person == null ? null : Number(f.price_per_person),
    } : null,
    quoteVersions: mapRows(versionsRes, toQuoteVersion),
    payments: mapRows(paymentsRes, toPrivatizationPayment),
    refunds: mapRows(refundsRes, toPrivatizationRefund),
    hasChat: chatIds !== null && chatIds.length > 0,
  }) };
}

// Même valeur que le texte « Seuls les 500 derniers messages sont affichés » de la fiche.
const CHAT_MESSAGES_LIMIT = 500;

/**
 * Conversation de la privatisation, lue à la demande (bouton « Afficher la conversation »).
 * Messages effacés pour tous exclus ; journal view_privatization_chat avant de renvoyer
 * (identifiants et nombre seulement, jamais le contenu).
 */
export async function getPrivatizationConversationAction(
  userId: string,
  privatizationId: string,
): Promise<{ ok: true; data: UserCrmConversation } | DetailRefusal> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();
  const owned = await ownedPrivatization(adminDb, userId, privatizationId, 'id, organizer_user_id, chat_id');
  if (owned.error) return { ok: false, error: 'Privatisation illisible' };
  if (!owned.row) return { ok: false, error: 'Privatisation introuvable pour ce compte' };
  const chatIds = await privatizationChatIds(adminDb, privatizationId, owned.row.chat_id, userId);
  if (chatIds === null) return { ok: false, error: 'Conversation illisible' };
  if (chatIds.length === 0) return { ok: true, data: { messages: [], truncated: false } };

  const { data, error } = await adminDb
    .from('messages')
    .select('id, chat_id, sender_id, content, created_at, attachment_url, attachment_name, attachment_type, deleted_for_all')
    .in('chat_id', chatIds)
    .eq('deleted_for_all', false)
    // Les 500 derniers (les plus récents), remis ensuite dans l'ordre chronologique.
    .order('created_at', { ascending: false })
    .limit(CHAT_MESSAGES_LIMIT);
  if (error || !Array.isArray(data)) return { ok: false, error: 'Conversation illisible' };
  const truncated = data.length >= CHAT_MESSAGES_LIMIT;
  const rows = (data as Row[]).filter((m) => m.deleted_for_all !== true).reverse();

  if (!(await logAdminAction(admin, {
    action: 'view_privatization_chat', targetType: 'privatization', targetId: privatizationId,
    details: { userId, chatIds, count: rows.length },
  }))) {
    return adminLogRefusal();
  }
  return { ok: true, data: { messages: rows.map((m) => toChatMessage(m, userId)), truncated } };
}

/**
 * Lien signé (5 min) vers un fichier privé chat-files d'une privatisation de l'organisateur
 * (devis, devis signé, avenant, pièce jointe), sur le modèle de getKbisUrlAction : jamais
 * l'URL enregistrée. Refusé hors de la conversation liée ; journal view_chat_file d'abord.
 */
export async function getChatFileUrlAction(
  userId: string,
  privatizationId: string,
  storedUrl: string,
): Promise<{ ok: true; url: string } | DetailRefusal> {
  const admin = await requireAdmin();
  const adminDb = await getAdminClient();
  const path = chatFilePath(storedUrl);
  if (!path) return { ok: false, error: 'Fichier inconnu' };
  const owned = await ownedPrivatization(adminDb, userId, privatizationId, 'id, organizer_user_id, chat_id');
  if (owned.error) return { ok: false, error: 'Privatisation illisible' };
  if (!owned.row) return { ok: false, error: 'Privatisation introuvable pour ce compte' };
  const chatIds = await privatizationChatIds(adminDb, privatizationId, owned.row.chat_id, userId);
  if (chatIds === null) return { ok: false, error: 'Conversation illisible' };
  const chatId = chatFileBelongsTo(path, chatIds);
  if (!chatId) return { ok: false, error: 'Ce fichier n’appartient pas à cette privatisation' };

  if (!(await logAdminAction(admin, {
    action: 'view_chat_file', targetType: 'privatization', targetId: privatizationId,
    details: { userId, chatId },
  }))) {
    return adminLogRefusal();
  }
  const { data: signed, error } = await adminDb.storage.from(CHAT_FILES_BUCKET).createSignedUrl(path, 300);
  if (error || !signed) return { ok: false, error: 'Lien indisponible' };
  return { ok: true, url: signed.signedUrl };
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
