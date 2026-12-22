'use server';

// Fiches de restaurants non partenaires (contrat : docs/features/restaurant-listings.md § 3,
// dépôt theresto_app). Les RPC admin_* reçoivent l'admin de la session (p_admin_id,
// p_admin_email) et écrivent leur ligne de platform_logs dans la même transaction : pas de
// logAdminAction en plus (EXEMPT de actionsLogged.test.ts). Seules les lectures directes
// (liste, fiche, demandes rattachées) et le dépôt d'un fichier sont journalisés ici.

import { getAdminClient, requireAdmin, createClient } from '@/lib/supabase/server';
import { logAdminAction, adminLogRefusal } from '@/lib/audit/adminLog';
import { ADMIN_LOG_WRITE_FAILED_MESSAGE } from '@/lib/audit/messages';
import { hasRecentTotp, MFA_REQUIRED_CODE, RECENT_MFA_REQUIRED_MESSAGE } from '@/lib/utils/recentMfa';
import { invokeEdgeFunction } from '@/lib/supabase/invokeFunction';
import type { ActionResult } from '@/lib/supabase/invokeFunction';
import { validateListingInput } from '@/lib/listings/listingRules';
import { replacePhotoAtSlot, type PhotoSlot } from '@/lib/listings/photoOptimization';
import type {
  AudienceDays, AudienceRankingRow, AudienceSummary, Listing, ListingClaim, ListingFileKind, ListingInput,
  ListingRemovalRequest, ListingRemovalStatus, StaleListingRatings,
} from '@/lib/types/listings';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LISTING_COLUMNS = 'id, name, slug, address, latitude, longitude, phone_number, email, website_url, instagram_url, '
  + 'facebook_url, social_media, google_maps_url, menu_url, menu_file_path, main_photo_url, photo_urls, cuisine_types, '
  + 'establishment_type, district, opening_hours, external_ratings, listing_ref, listing_source, approval_status, '
  + 'listed_at, delisted_at, menus(is_active)';

type ListingRow = Omit<Listing, 'has_theresto_menu'> & { menus?: { is_active?: boolean }[] | null };

/** Ligne lue → fiche : `menus` (cartes TheResto) réduit à « une carte active » (bouton Menu de l'App). */
function toListing(row: ListingRow): Listing {
  const { menus, ...rest } = row;
  return { ...rest, has_theresto_menu: Array.isArray(menus) && menus.some((m) => m?.is_active === true) };
}
const AUDIENCE_DAYS: readonly number[] = [30, 90, 365];
const REMOVAL_STATUSES: readonly string[] = ['pending', 'removed', 'declined', 'all'];
/** Fiches réclamées par l'onboarding, en cours de validation (publiées comme une fiche). */
const CLAIMED_STATUSES = ['pending', 'pending_admin_review', 'rejected'];

type Fail = { ok: false; code?: string; error: string };
type DbError = { code?: string; hint?: string } | null;

const NOT_LISTED_MESSAGE = 'Cette fiche n’est plus une fiche non partenaire.';

const invalid = (error: string): Fail => ({ ok: false, code: 'invalid-argument', error });

/** Refus de la base traduit (HINT P0L0x d'abord), jamais le message brut. */
function dbFailure(
  where: string,
  error: DbError,
  messages: { notFound?: string; notListed?: string } = {},
): Fail {
  console.error(`[${where}] refus de la base :`, error?.code ?? 'erreur', error?.hint ?? '');
  switch (error?.hint) {
    case 'P0L03': return { ok: false, code: 'not-listed', error: messages.notListed ?? NOT_LISTED_MESSAGE };
    case 'P0L04': return invalid('Lien, e-mail ou photo refusé : https seulement, photos déposées dans le dossier de la fiche.');
    case 'P0L05': return { ok: false, code: 'ref-taken', error: 'Référence ou adresse de fiche déjà utilisée.' };
    default: break;
  }
  switch (error?.code) {
    case 'PT404': return { ok: false, code: 'not-found', error: messages.notFound ?? 'Fiche introuvable.' };
    case 'PT400': case '22023': return invalid('Données refusées par la base.');
    case '42501': return { ok: false, code: 'permission-denied', error: 'Compte administrateur requis.' };
    default: return { ok: false, code: error?.code ?? 'internal', error: 'Action impossible. Réessayez.' };
  }
}

/** TOTP de moins de 5 min, exigé pour retirer, fusionner, rendre à la liste, décider un retrait, signer un lien. */
async function recentMfa(): Promise<Fail | null> {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  return hasRecentTotp(session?.access_token) ? null : { ok: false, code: MFA_REQUIRED_CODE, error: RECENT_MFA_REQUIRED_MESSAGE };
}

const actor = (admin: { id: string; email?: string | null }) => ({ p_admin_id: admin.id, p_admin_email: admin.email ?? null });

/**
 * Fiches non partenaires : listées, retirées, ou réclamées (listing_source n'est jamais
 * effacé, la fiche passée en cours d'inscription reste donc dans la liste). 2000 au plus.
 */
export async function listListingsAction(filter: { status: 'listed' | 'delisted' | 'pending' | 'all'; search?: string })
  : Promise<ActionResult<Listing[]>> {
  const admin = await requireAdmin();
  if (!['listed', 'delisted', 'pending', 'all'].includes(filter?.status)) return invalid('Filtre invalide.');
  if (!(await logAdminAction(admin, { action: 'list_listings', targetType: 'restaurant', details: { status: filter.status } }))) {
    return adminLogRefusal();
  }
  const db = await getAdminClient();
  let q = db.from('restaurants').select(LISTING_COLUMNS)
    .or('listing_source.not.is.null,approval_status.in.(listed,delisted)').order('name').limit(2000);
  if (filter.status === 'listed') q = q.eq('approval_status', 'listed');
  else if (filter.status === 'delisted') q = q.eq('approval_status', 'delisted');
  else if (filter.status === 'pending') q = q.in('approval_status', CLAIMED_STATUSES);
  const search = typeof filter.search === 'string' ? filter.search.trim().slice(0, 120) : '';
  if (search) q = q.ilike('name', `%${search.replace(/[%_\\]/g, '\\$&')}%`);
  const { data, error } = await q;
  if (error) return dbFailure('listListingsAction', error);
  return { ok: true, data: ((data ?? []) as unknown as ListingRow[]).map(toListing) };
}

/** Fiche et demandes d'espace rattachées (admin_listing_claims, sans journal en base : journalisée ici). */
export async function getListingAction(id: string): Promise<ActionResult<{ listing: Listing; claims: ListingClaim[] }>> {
  const admin = await requireAdmin();
  if (typeof id !== 'string' || !UUID_RE.test(id)) return invalid('Fiche introuvable.');
  if (!(await logAdminAction(admin, { action: 'view_listing', targetType: 'restaurant', targetId: id }))) return adminLogRefusal();
  const db = await getAdminClient();
  const { data, error } = await db.from('restaurants').select(LISTING_COLUMNS).eq('id', id).maybeSingle();
  if (error || !data) return dbFailure('getListingAction', error ?? { code: 'PT404' });
  const { data: claims, error: claimsError } = await db.rpc('admin_listing_claims', { p_restaurant: id });
  if (claimsError) return dbFailure('getListingAction', claimsError);
  return { ok: true, data: { listing: toListing(data as unknown as ListingRow), claims: (claims ?? []) as ListingClaim[] } };
}

/** Création (sans id) ou modification d'une fiche `listed` ; rend l'id. */
export async function saveListingAction(input: ListingInput): Promise<ActionResult<{ id: string }>> {
  const admin = await requireAdmin();
  const v = validateListingInput(input);
  if (!v.ok) return invalid(v.error);
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_upsert_listing', { p_listing: v.value, ...actor(admin) });
  if (error) return dbFailure('saveListingAction', error);
  return { ok: true, data: { id: data as string } };
}

/** Retire la fiche : nom, adresse, GPS et ref gardés (opposition au réimport), le reste effacé. */
export async function delistListingAction(id: string): Promise<ActionResult<null>> {
  const admin = await requireAdmin();
  if (typeof id !== 'string' || !UUID_RE.test(id)) return invalid('Fiche introuvable.');
  const mfa = await recentMfa(); if (mfa) return mfa;
  const db = await getAdminClient();
  const { error } = await db.rpc('admin_delist_listing', { p_restaurant: id, ...actor(admin) });
  return error ? dbFailure('delistListingAction', error) : { ok: true, data: null };
}

/** Fusionne la fiche dans un restaurant partenaire approuvé (audience, favoris, slug redirigé). */
export async function mergeListingAction(listingId: string, targetId: string): Promise<ActionResult<null>> {
  const admin = await requireAdmin();
  if (typeof listingId !== 'string' || typeof targetId !== 'string' || !UUID_RE.test(listingId) || !UUID_RE.test(targetId)
      || listingId.toLowerCase() === targetId.toLowerCase()) {
    return invalid('Restaurant introuvable.');
  }
  const mfa = await recentMfa(); if (mfa) return mfa;
  const db = await getAdminClient();
  const { error } = await db.rpc('admin_merge_listing', { p_listing: listingId, p_target: targetId, ...actor(admin) });
  return error
    ? dbFailure('mergeListingAction', error, { notFound: 'Fiche ou restaurant partenaire introuvable.' })
    : { ok: true, data: null };
}

/** Restaurant partenaire proposé comme cible d'une fusion. */
export interface PartnerRestaurant { id: string; name: string; address: string | null; slug: string | null }

/**
 * Restaurants partenaires cibles possibles d'une fusion (mêmes conditions qu'admin_merge_listing :
 * approuvés, hors clôture et démonstration), par nom, 20 au plus. Consultation journalisée
 * (search_restaurants) sans le texte cherché, qui peut être un nom.
 */
export async function searchPartnerRestaurantsAction(query: string): Promise<ActionResult<PartnerRestaurant[]>> {
  const admin = await requireAdmin();
  const q = typeof query === 'string' ? query.trim().slice(0, 80) : '';
  if (q.length < 2) return invalid('Saisissez au moins 2 caractères du nom.');
  if (!(await logAdminAction(admin, {
    action: 'search_restaurants', targetType: 'restaurant', details: { purpose: 'merge_listing' },
  }))) {
    return adminLogRefusal();
  }
  const db = await getAdminClient();
  const { data, error } = await db.from('restaurants').select('id, name, address, slug')
    .eq('approval_status', 'approved').is('closure_requested_at', null).eq('is_demo', false)
    .ilike('name', `%${q.replace(/[%_\\]/g, '\\$&')}%`).order('name').limit(20);
  if (error) return dbFailure('searchPartnerRestaurantsAction', error);
  return { ok: true, data: (data ?? []) as PartnerRestaurant[] };
}

/** Rend à la liste une fiche réclamée jamais approuvée (vitrine remise depuis la copie, compte délié). */
export async function releaseClaimedListingAction(id: string): Promise<ActionResult<null>> {
  const admin = await requireAdmin();
  if (typeof id !== 'string' || !UUID_RE.test(id)) return invalid('Restaurant introuvable.');
  const mfa = await recentMfa(); if (mfa) return mfa;
  const db = await getAdminClient();
  const { error } = await db.rpc('admin_release_claimed_listing', { p_restaurant: id, ...actor(admin) });
  return error
    ? dbFailure('releaseClaimedListingAction', error, {
      notFound: 'Restaurant introuvable.',
      notListed: 'Ce restaurant ne peut pas être rendu à la liste (approuvé, en clôture, abonné ou relié à Stripe).',
    })
    : { ok: true, data: null };
}

/** Enregistre la carte relue (remplace la carte TheResto précédente, carte active). */
export async function saveListingMenuAction(id: string, menu: unknown): Promise<ActionResult<{ menuId: string }>> {
  const admin = await requireAdmin();
  if (typeof id !== 'string' || !UUID_RE.test(id) || typeof menu !== 'object' || menu === null || Array.isArray(menu)) {
    return invalid('Carte invalide.');
  }
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_import_listing_menu', { p_restaurant: id, p_menu: menu, ...actor(admin) });
  return error ? dbFailure('saveListingMenuAction', error) : { ok: true, data: { menuId: data as string } };
}

export async function deleteListingMenuAction(id: string): Promise<ActionResult<null>> {
  const admin = await requireAdmin();
  if (typeof id !== 'string' || !UUID_RE.test(id)) return invalid('Fiche introuvable.');
  const db = await getAdminClient();
  const { error } = await db.rpc('admin_delete_listing_menu', { p_restaurant: id, ...actor(admin) });
  return error ? dbFailure('deleteListingMenuAction', error) : { ok: true, data: null };
}

/** Audience d'un restaurant public (fiche ou partenaire) sur 30, 90 ou 365 jours. */
export async function listingAudienceAction(id: string, days: AudienceDays): Promise<ActionResult<AudienceSummary>> {
  const admin = await requireAdmin();
  if (typeof id !== 'string' || !UUID_RE.test(id) || !AUDIENCE_DAYS.includes(days)) return invalid('Période invalide.');
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_listing_audience', { p_restaurant: id, p_days: days, ...actor(admin) });
  return error
    ? dbFailure('listingAudienceAction', error, { notFound: 'Restaurant introuvable.' })
    : { ok: true, data: data as AudienceSummary };
}

/** Classement des fiches `listed` par visites puis apparitions (500 au plus). */
export async function listingAudienceRankingAction(days: AudienceDays): Promise<ActionResult<AudienceRankingRow[]>> {
  const admin = await requireAdmin();
  if (!AUDIENCE_DAYS.includes(days)) return invalid('Période invalide.');
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_listing_audience_ranking', { p_days: days, p_limit: 500, ...actor(admin) });
  return error ? dbFailure('listingAudienceRankingAction', error) : { ok: true, data: (data ?? []) as AudienceRankingRow[] };
}

/** Demandes de retrait (500 au plus, jamais l'adresse de contact ni l'empreinte). */
export async function listListingRemovalsAction(status: ListingRemovalStatus | 'all')
  : Promise<ActionResult<ListingRemovalRequest[]>> {
  const admin = await requireAdmin();
  if (!REMOVAL_STATUSES.includes(status)) return invalid('Statut invalide.');
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_listing_removal_requests', { p_status: status, ...actor(admin) });
  return error ? dbFailure('listListingRemovalsAction', error) : { ok: true, data: (data ?? []) as ListingRemovalRequest[] };
}

const REMOVAL_REASON_MAX = 2000;

/**
 * `removed` retire la fiche et clôt toutes ses demandes en attente ; `declined` cette demande
 * seule. Fiche réclamée ou partenaire : `removed` refusé (P0L03), la décliner. `reason` : motif
 * d'un refus seulement (envoyé au demandeur par e-mail par la base), rogné, vide = aucun,
 * 2 000 caractères au plus.
 */
export async function decideListingRemovalAction(
  requestId: string, decision: 'removed' | 'declined', reason?: string,
): Promise<ActionResult<null>> {
  const admin = await requireAdmin();
  if (typeof requestId !== 'string' || !UUID_RE.test(requestId) || !['removed', 'declined'].includes(decision)) {
    return invalid('Demande introuvable.');
  }
  if (reason !== undefined && reason !== null && typeof reason !== 'string') return invalid('Motif invalide.');
  const motive = typeof reason === 'string' ? reason.trim() : '';
  if (motive && decision !== 'declined') return invalid('Un motif n’accompagne qu’un refus.');
  if (motive.length > REMOVAL_REASON_MAX) return invalid('Motif trop long (2 000 caractères au plus).');
  const mfa = await recentMfa(); if (mfa) return mfa;
  const db = await getAdminClient();
  const { error } = await db.rpc('admin_decide_listing_removal', {
    p_request: requestId, p_decision: decision, ...actor(admin),
    ...(decision === 'declined' ? { p_reason: motive || null } : {}),
  });
  if (error?.code === 'PT400' && !error.hint) {
    console.error('[decideListingRemovalAction] refus de la base :', 'PT400');
    return invalid('Décision refusée : le motif n’accompagne qu’un refus (2 000 caractères au plus).');
  }
  return error
    ? dbFailure('decideListingRemovalAction', error, {
      notFound: 'Demande introuvable ou déjà traitée.',
      notListed: 'Cette fiche n’est plus une fiche non partenaire (réclamée ou partenaire) : déclinez la demande.',
    })
    : { ok: true, data: null };
}

/** Fiches dont un relevé de note a plus de 6 mois (listing_ratings_stale, seule règle des 6 mois). */
export async function listStaleListingRatingsAction(): Promise<ActionResult<StaleListingRatings[]>> {
  await requireAdmin();
  const db = await getAdminClient();
  const { data, error } = await db.rpc('listing_ratings_stale', {});
  return error ? dbFailure('listStaleListingRatingsAction', error) : { ok: true, data: (data ?? []) as StaleListingRatings[] };
}

/** Lien signé de 30 jours vers la page d'audience du Hub (Edge Function listing-audience, journal compris). */
export async function createAudienceLinkAction(id: string): Promise<ActionResult<{ url: string; expiresAt: string }>> {
  await requireAdmin();
  if (typeof id !== 'string' || !UUID_RE.test(id)) return invalid('Fiche introuvable.');
  const mfa = await recentMfa(); if (mfa) return mfa;
  return invokeEdgeFunction('listing-audience', { action: 'createLink', restaurantId: id });
}

// ── Fichiers d'une fiche ────────────────────────────────────────────────────────────
// Dépôt direct du navigateur dans Storage par URL signée (le corps d'une Server Action est
// limité, 4,5 Mo sur Vercel) : createListingUploadAction tire le chemin et signe l'URL,
// le navigateur dépose avec uploadToSignedUrl (sans remplacement, uploadListingFile), puis
// confirmListingUploadAction relit le fichier (octets magiques, taille) et le supprime s'il
// ne convient pas. Photos dans restaurant-images (restaurants/<id>/listing/…), cartes dans
// listing-menus (<id>/…). Rien n'est cité tant que la fiche n'est pas enregistrée par
// saveListingAction (mainPhotoUrl, photoUrls, menuFilePath).

type FileFormat = 'pdf' | 'jpg' | 'png' | 'webp';

const FILE_RULES: Record<ListingFileKind, { bucket: string; maxBytes: number; formats: FileFormat[]; label: string }> = {
  photo: { bucket: 'restaurant-images', maxBytes: 5 * 1024 * 1024, formats: ['jpg', 'png', 'webp'], label: 'JPEG, PNG ou WebP, 5 Mo' },
  menu: { bucket: 'listing-menus', maxBytes: 10 * 1024 * 1024, formats: ['pdf', 'jpg', 'png', 'webp'], label: 'PDF, JPEG, PNG ou WebP, 10 Mo' },
};
const FORMAT_OF_TYPE: Record<string, FileFormat> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
};
const FILE_NAME = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\\.(pdf|jpg|png|webp)';

/** Format lu dans les premiers octets (jamais d'après le nom ni le type annoncé). */
function sniffFormat(b: Uint8Array): FileFormat | null {
  const at = (i: number, bytes: number[]) => bytes.every((v, k) => b[i + k] === v);
  if (at(0, [0x25, 0x50, 0x44, 0x46])) return 'pdf';
  if (at(0, [0xff, 0xd8, 0xff])) return 'jpg';
  if (at(0, [0x89, 0x50, 0x4e, 0x47])) return 'png';
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'webp';
  return null;
}

/** Type et format d'un chemin tiré par createListingUploadAction pour ce restaurant, sinon null. */
function parseListingFilePath(restaurantId: string, path: string): { kind: ListingFileKind; format: FileFormat } | null {
  const id = restaurantId.toLowerCase();
  const photo = new RegExp(`^restaurants/${id}/listing/${FILE_NAME}$`).exec(path);
  if (photo) return { kind: 'photo', format: photo[2] as FileFormat };
  const menu = new RegExp(`^${id}/${FILE_NAME}$`).exec(path);
  return menu ? { kind: 'menu', format: menu[2] as FileFormat } : null;
}

/** null si la fiche est `listed`, sinon le refus à rendre. */
async function listedRefusal(db: Awaited<ReturnType<typeof getAdminClient>>, id: string, where: string): Promise<Fail | null> {
  const { data: row, error } = await db.from('restaurants').select('id, approval_status').eq('id', id).maybeSingle();
  if (error || !row) return dbFailure(where, error ?? { code: 'PT404' });
  return (row as { approval_status?: string }).approval_status === 'listed'
    ? null
    : { ok: false, code: 'not-listed', error: NOT_LISTED_MESSAGE };
}

/**
 * Étape 1 : URL signée de dépôt pour une fiche `listed` (type et taille annoncés contrôlés,
 * chemin tiré ici). Journal upload_listing_file écrit avant de signer.
 */
export async function createListingUploadAction(
  restaurantId: string, kind: ListingFileKind, contentType: string, size: number,
): Promise<ActionResult<{ path: string; token: string; signedUrl: string }>> {
  const admin = await requireAdmin();
  if (typeof restaurantId !== 'string' || !UUID_RE.test(restaurantId)) return invalid('Fiche introuvable.');
  if (kind !== 'photo' && kind !== 'menu') return invalid('Type de fichier inconnu.');
  const rules = FILE_RULES[kind];
  const format = typeof contentType === 'string' ? FORMAT_OF_TYPE[contentType.toLowerCase()] : undefined;
  if (!format || !rules.formats.includes(format)) return invalid(`Format refusé (${rules.label}).`);
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0 || size > rules.maxBytes) {
    return invalid(`Fichier refusé (${rules.label}).`);
  }

  const db = await getAdminClient();
  const id = restaurantId.toLowerCase();
  const refused = await listedRefusal(db, id, 'createListingUploadAction');
  if (refused) return refused;

  const name = `${crypto.randomUUID().toLowerCase()}.${format}`;
  const path = kind === 'photo' ? `restaurants/${id}/listing/${name}` : `${id}/${name}`;
  if (!(await logAdminAction(admin, {
    action: 'upload_listing_file',
    targetType: 'restaurant',
    targetId: id,
    // Chemin : identifiants tirés ici, aucune donnée personnelle.
    details: { kind, format, bytes: size, path },
  }))) {
    return adminLogRefusal(ADMIN_LOG_WRITE_FAILED_MESSAGE);
  }
  const { data, error } = await db.storage.from(rules.bucket).createSignedUploadUrl(path, { upsert: false });
  if (error || !data) {
    console.error('[fiches] URL de dépôt non signée');
    return { ok: false, code: 'storage', error: 'Envoi du fichier impossible. Réessayez.' };
  }
  return { ok: true, data: { path, token: data.token, signedUrl: data.signedUrl } };
}

/**
 * Étape 2, après le dépôt : relit le fichier et le supprime s'il ne convient pas (format réel
 * différent de celui du chemin, taille) ; rend le chemin et, pour une photo, l'URL publique à
 * enregistrer (mainPhotoUrl, photoUrls ; carte : menuFilePath = path).
 */
export async function confirmListingUploadAction(restaurantId: string, path: string)
  : Promise<ActionResult<{ kind: ListingFileKind; path: string; publicUrl: string | null }>> {
  const admin = await requireAdmin();
  if (typeof restaurantId !== 'string' || !UUID_RE.test(restaurantId) || typeof path !== 'string') {
    return invalid('Fichier introuvable.');
  }
  const parsed = parseListingFilePath(restaurantId, path);
  if (!parsed) return invalid('Fichier introuvable.');
  const rules = FILE_RULES[parsed.kind];
  const db = await getAdminClient();
  const storage = db.storage.from(rules.bucket);
  const { data: blob, error } = await storage.download(path);
  if (error || !blob) return { ok: false, code: 'not-found', error: 'Fichier introuvable : déposez-le de nouveau.' };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (sniffFormat(bytes) === parsed.format && bytes.length > 0 && bytes.length <= rules.maxBytes) {
    return {
      ok: true,
      data: { kind: parsed.kind, path, publicUrl: parsed.kind === 'photo' ? storage.getPublicUrl(path).data.publicUrl : null },
    };
  }
  // Fichier refusé : supprimé, suppression journalisée (identifiants seulement).
  const { error: removeError } = await storage.remove([path]);
  if (removeError) console.error('[fiches] fichier refusé non retiré :', path);
  await logAdminAction(admin, {
    action: 'reject_listing_file',
    targetType: 'restaurant',
    targetId: restaurantId.toLowerCase(),
    details: { kind: parsed.kind, path, removed: !removeError },
  });
  return invalid(`Fichier refusé : son contenu ne correspond pas au format annoncé (${rules.label}).`);
}

// ── Photos recompressées (page « Optimiser les photos ») ─────────────────────────────
// La nouvelle photo est déposée par le chemin habituel (createListingUploadAction, puis
// confirmListingUploadAction), jamais en remplacement d'un fichier. Seule l'URL de la fiche
// change, au même rang, par admin_upsert_listing avec la seule clé de la photo (les autres
// champs ne sont pas envoyés : gardés). L'ancien fichier reste dans le bucket : aucune action
// admin ne supprime un fichier de fiche (il part au retrait de la fiche ou à sa clôture).

/**
 * Remplace la photo `oldUrl` (photo principale, ou rang `index` de photo_urls) par la photo
 * déposée au chemin `newPath`. TOTP de moins de 5 min. Fiche qui n'est plus `listed` :
 * not-listed ; photo qui n'est plus à ce rang (fiche modifiée entre-temps) : conflict, rien
 * d'écrit. Journal optimize_listing_photo (identifiants et chemins seulement) écrit avant,
 * en plus de upsert_listing écrit par la RPC.
 */
export async function replaceListingPhotoAction(input: {
  restaurantId: string; slot: PhotoSlot; index: number; oldUrl: string; newPath: string;
}): Promise<ActionResult<{ publicUrl: string }>> {
  const admin = await requireAdmin();
  const { restaurantId, slot, index, oldUrl, newPath } = input ?? ({} as typeof input);
  if (typeof restaurantId !== 'string' || !UUID_RE.test(restaurantId)) return invalid('Fiche introuvable.');
  if ((slot !== 'main' && slot !== 'extra') || !Number.isInteger(index) || index < 0 || index >= 20
      || (slot === 'main' && index !== 0) || typeof oldUrl !== 'string' || !oldUrl || oldUrl.length > 1000
      || typeof newPath !== 'string') {
    return invalid('Photo invalide.');
  }
  const parsed = parseListingFilePath(restaurantId, newPath);
  if (!parsed || parsed.kind !== 'photo') return invalid('Photo invalide.');
  const mfa = await recentMfa(); if (mfa) return mfa;

  const db = await getAdminClient();
  const id = restaurantId.toLowerCase();
  const { data: row, error } = await db.from('restaurants')
    .select('id, approval_status, main_photo_url, photo_urls').eq('id', id).maybeSingle();
  if (error || !row) return dbFailure('replaceListingPhotoAction', error ?? { code: 'PT404' });
  const current = row as { approval_status?: string; main_photo_url: string | null; photo_urls: string[] | null };
  if (current.approval_status !== 'listed') return { ok: false, code: 'not-listed', error: NOT_LISTED_MESSAGE };

  const publicUrl = db.storage.from(FILE_RULES.photo.bucket).getPublicUrl(newPath).data.publicUrl;
  const next = replacePhotoAtSlot(
    { mainPhotoUrl: current.main_photo_url, photoUrls: current.photo_urls }, slot, index, oldUrl, publicUrl,
  );
  if (!next) return { ok: false, code: 'conflict', error: 'Fiche modifiée entre-temps : photo sautée.' };

  const marker = '/storage/v1/object/public/restaurant-images/';
  const previousPath = oldUrl.includes(marker) ? oldUrl.slice(oldUrl.indexOf(marker) + marker.length) : null;
  if (!(await logAdminAction(admin, {
    action: 'optimize_listing_photo',
    targetType: 'restaurant',
    targetId: id,
    // Chemins du bucket (identifiants tirés par l'admin), aucune donnée personnelle.
    details: { slot, index, path: newPath, previousPath },
  }))) {
    return adminLogRefusal(ADMIN_LOG_WRITE_FAILED_MESSAGE);
  }
  const p = 'mainPhotoUrl' in next ? { main_photo_url: next.mainPhotoUrl } : { photo_urls: next.photoUrls };
  const { error: writeError } = await db.rpc('admin_upsert_listing', { p_listing: { id, ...p }, ...actor(admin) });
  if (writeError) return dbFailure('replaceListingPhotoAction', writeError);
  return { ok: true, data: { publicUrl } };
}
