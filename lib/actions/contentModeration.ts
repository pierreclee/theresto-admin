'use server';

// Modération des contenus (DSA), lot 2b. Contrat : docs/features/content-moderation.md
// (§12 à §19) du dépôt theresto_app ; migration 20261224100000_content_moderation.sql.
//
// Lectures : RPC admin_moderation_* SECURITY DEFINER exécutables par service_role seul,
// appelées avec la clé service après requireAdmin(). Chacune écrit ELLE-MÊME sa ligne de
// platform_logs dans sa transaction quand elle montre une donnée personnelle (fiche :
// view_moderation_target ; identité d'un signaleur : view_reporter_identity) : ces actions
// n'appellent jamais logAdminAction (entrées EXEMPT de actionsLogged.test.ts).
//
// Écritures (masquage conservatoire, décision, reprise des fichiers) : Edge Function
// content-moderation, appelée avec la session de l'admin (elle déplace les fichiers, envoie
// les e-mails et journalise par les RPC). « À revoir » vu : RPC admin_ack_moderated_change.
// Toute écriture exige un code TOTP vérifié il y a moins de 5 minutes (vérifié dans le
// navigateur par le hook, contrôlé ici, puis par l'Edge Function ou la RPC).
//
// Erreurs : codes traduits en messages français fixes ; jamais le message brut de la base ni
// d'une fonction (seuls des messages connus du contrat sont repris tels quels).

import { createClient, getAdminClient, requireAdmin } from '@/lib/supabase/server';
import { invokeEdgeFunction, type ActionResult } from '@/lib/supabase/invokeFunction';
import { ADMIN_LOG_FAILED_MESSAGE } from '@/lib/audit/messages';
import { hasRecentTotp, MfaRequiredError, MFA_REQUIRED_CODE, RECENT_MFA_REQUIRED_MESSAGE } from '@/lib/utils/recentMfa';
import {
  MODERATED_CHANGES_DAYS,
  MODERATION_PAGE_SIZE,
  SANCTIONS,
  TARGET_KEY_MAX_LENGTH,
  appealDecisionError,
  groundDetailError,
  isTargetKind,
  statementError,
} from '@/lib/utils/contentModeration';
import type {
  AckModeratedChangeResult,
  AppealDetail,
  AppealListItem,
  AppealStatus,
  ConversationMessage,
  DecideAppealInput,
  DecideAppealResult,
  DecideModerationInput,
  DecideResult,
  HeldFile,
  HistoryItem,
  ModeratedChangeItem,
  ModerationQueueInput,
  ModerationQueuePage,
  ModerationFileUrl,
  ModerationOutcome,
  ModerationTargetRef,
  Page,
  PendingFile,
  ProvisionalHideResult,
  QueueItem,
  ReporterIdentity,
  RetryHeldFilesResult,
  TargetDecision,
  TargetDetail,
  TargetMasking,
  TargetReport,
  ViewModerationFileInput,
} from '@/lib/types/contentModeration';

const FUNCTION_NAME = 'content-moderation';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Chemin d'origine d'un fichier (held_files.path) : mêmes bornes que admin_moderation_file. */
const FILE_PATH_MAX_LENGTH = 1024;
/** expected_token : `<date UTC à la microseconde>:<nombre>` ou 'none:0' ; 100 caractères au plus (Edge Function). */
const TOKEN_MAX_LENGTH = 100;

type DbError = { code?: string; hint?: string; message?: string } | null;
type Failure = { ok: false; code: string; error: string };

// ─── Messages ───────────────────────────────────────────────────────────────

const NOT_FOUND_MESSAGE = 'Contenu introuvable ou déjà traité : rechargez la file.';
const CONFLICT_MESSAGE = 'Un nouveau signalement est arrivé : rouvrez la fiche.';
const ALREADY_HIDDEN_MESSAGE = 'Ce contenu est déjà masqué.';
/** P0Y18 (lot 4) : contenu mis de côté purgé par la conservation, rejet ou rétablissement impossible. */
const PURGED_MESSAGE = "Contenu supprimé à l'issue de sa durée de conservation : il ne peut plus être remis.";
const INVALID_MESSAGE = 'Saisie refusée : vérifiez la décision puis réessayez.';
const SESSION_MESSAGE = 'Session expirée. Reconnectez-vous puis réessayez.';

/**
 * Refus de saisie de l'Edge Function ou de la base, rédigés par TheResto (parseModerationAction
 * et admin_decide_moderation) : seuls ceux-là sont repris tels quels, tout autre texte est
 * remplacé par INVALID_MESSAGE.
 */
const KNOWN_INVALID_MESSAGES = new Set([
  'Aucun compte auteur à sanctionner pour ce contenu.',
  'La suspension du restaurant ne vaut que pour un contenu du restaurant.',
  'Ce restaurant ne peut pas être suspendu.',
  'Fiche périmée : rouvrez-la avant de décider.',
  'Choisissez le fondement de la décision.',
  'Précisez le fondement : catégorie de contenu illicite ou article des conditions.',
  'Précision du fondement : 200 caractères au plus.',
  'Exposé des motifs : entre 10 et 4 000 caractères.',
  "Un rejet n'a ni fondement ni sanction.",
  'Sanction inconnue.',
  'Fondement inconnu.',
  'Décision inconnue : masquer ou rejeter.',
  'Type de contenu inconnu.',
]);

/** Refus d'une RPC (lecture ou accusé) : HINT et SQLSTATE seulement, jamais le message. */
function dbFailure(error: DbError, fallback: string): Failure {
  console.error('[moderation] refus de la base :', error?.code ?? 'erreur', error?.hint ?? '');
  if (error?.hint === 'P0Y04' || error?.code === 'PT404') return { ok: false, code: 'not-found', error: NOT_FOUND_MESSAGE };
  if (error?.code === '22023') return { ok: false, code: 'invalid-argument', error: INVALID_MESSAGE };
  return { ok: false, code: 'internal', error: fallback };
}

/** Refus de l'Edge Function content-moderation traduit par son code. */
function functionFailure(result: { code?: string; error: string }, fallback: string): Failure {
  switch (result.code) {
    case 'not-found':
      return { ok: false, code: 'not-found', error: NOT_FOUND_MESSAGE };
    case 'conflict':
      return { ok: false, code: 'conflict', error: CONFLICT_MESSAGE };
    case 'already-exists':
      return { ok: false, code: 'already-exists', error: ALREADY_HIDDEN_MESSAGE };
    case 'invalid-argument':
      return {
        ok: false,
        code: 'invalid-argument',
        error: KNOWN_INVALID_MESSAGES.has(result.error) ? result.error : INVALID_MESSAGE,
      };
    case 'permission-denied':
      // Pas admin, ou TOTP de plus de 5 minutes au moment de l'appel.
      return { ok: false, code: 'permission-denied', error: RECENT_MFA_REQUIRED_MESSAGE };
    case 'unauthenticated':
      return { ok: false, code: 'unauthenticated', error: SESSION_MESSAGE };
    case 'audit-log-failed':
      return { ok: false, code: 'audit-log-failed', error: ADMIN_LOG_FAILED_MESSAGE };
    case 'failed-precondition':
      return { ok: false, code: 'failed-precondition', error: PURGED_MESSAGE };
    default:
      console.error('[moderation] refus de l Edge Function :', result.code ?? 'erreur');
      return { ok: false, code: 'internal', error: fallback };
  }
}

const notFound = (): Failure => ({ ok: false, code: 'not-found', error: NOT_FOUND_MESSAGE });
const invalid = (error: string): Failure => ({ ok: false, code: 'invalid-argument', error });

/**
 * Admin de la session, ou refus typé : requireAdmin lève (session absente ou expirée, second
 * facteur à refaire), ce qui ferait répondre 500 à la Server Action avant la redirection ; le
 * hook lit le code et renvoie vers la connexion.
 */
async function authorize(): Promise<Awaited<ReturnType<typeof requireAdmin>> | Failure> {
  try {
    return await requireAdmin();
  } catch (error) {
    if (error instanceof MfaRequiredError) {
      return { ok: false, code: MFA_REQUIRED_CODE, error: RECENT_MFA_REQUIRED_MESSAGE };
    }
    return { ok: false, code: 'unauthenticated', error: SESSION_MESSAGE };
  }
}

const isFailure = (value: object): value is Failure => 'ok' in value;

/** Refus si aucun code TOTP n'a été vérifié il y a moins de 5 minutes (après requireAdmin). */
async function recentTotpRefusal(): Promise<Failure | null> {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (hasRecentTotp(session?.access_token)) return null;
  return { ok: false, code: MFA_REQUIRED_CODE, error: RECENT_MFA_REQUIRED_MESSAGE };
}

/** Cible validée (type connu, uuid, clé de 2 048 caractères au plus), ou null. */
function validTarget(input: unknown): ModerationTargetRef | null {
  const t = (input ?? {}) as Record<string, unknown>;
  if (!isTargetKind(t.kind)) return null;
  if (typeof t.id !== 'string' || !UUID.test(t.id)) return null;
  const key = t.key === undefined || t.key === null ? '' : t.key;
  if (typeof key !== 'string' || key.length > TARGET_KEY_MAX_LENGTH) return null;
  return { kind: t.kind, id: t.id, key };
}

// ─── Réponses réduites aux champs du contrat (défense en profondeur) ─────────────

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const int = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : 0);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const object = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const list = (v: unknown) => (Array.isArray(v) ? v : []);

function pickTargetRef(r: Record<string, unknown>, prefix = 'target_'): ModerationTargetRef {
  return {
    kind: String(r[`${prefix}kind`]) as ModerationTargetRef['kind'],
    id: String(r[`${prefix}id`]),
    key: str(r[`${prefix}key`]) ?? '',
  };
}

function pickQueueItem(raw: unknown): QueueItem {
  const r = object(raw) ?? {};
  return {
    target: pickTargetRef(r),
    restaurantId: str(r.restaurant_id),
    restaurantName: str(r.restaurant_name),
    reportCount: int(r.report_count),
    oldestAt: String(r.oldest_at ?? ''),
    newestAt: String(r.newest_at ?? ''),
    reasons: strings(r.reasons),
    families: strings(r.families),
    urgent: r.urgent === true,
    masked: r.masked === true,
    provisional: r.provisional === true,
    hiddenAt: str(r.hidden_at),
  };
}

function pickHistoryItem(raw: unknown): HistoryItem {
  const r = object(raw) ?? {};
  return {
    decisionId: String(r.decision_id),
    target: pickTargetRef(r),
    restaurantId: str(r.restaurant_id),
    restaurantName: str(r.restaurant_name),
    outcome: String(r.outcome ?? ''),
    ground: str(r.ground),
    groundDetail: str(r.ground_detail),
    sanction: str(r.sanction) ?? 'none',
    provisionalHiddenAt: str(r.provisional_hidden_at),
    hasAuthor: r.has_author === true,
    targetGone: r.target_gone === true,
    decidedByEmail: str(r.decided_by_email),
    createdAt: String(r.created_at ?? ''),
    reportCount: int(r.report_count),
  };
}

function pickHeldFile(raw: unknown): HeldFile {
  const f = object(raw) ?? {};
  return {
    bucket: String(f.bucket ?? ''),
    path: String(f.path ?? ''),
    heldPath: str(f.held_path),
    state: String(f.state ?? ''),
    attempts: f.attempts === undefined || f.attempts === null ? null : int(f.attempts),
    was: str(f.was),
  };
}

/** Fichier d'un masquage levé : champs du contrat seulement (jamais held_value). */
function pickPendingFile(raw: unknown): PendingFile {
  const f = object(raw) ?? {};
  return {
    ...pickHeldFile(f),
    moderatedContentId: String(f.moderated_content_id ?? ''),
    liftedReason: String(f.lifted_reason ?? ''),
  };
}

function pickMasking(raw: unknown): TargetMasking | null {
  const m = object(raw);
  if (!m) return null;
  return {
    moderatedContentId: String(m.moderated_content_id),
    provisional: m.provisional === true,
    hiddenAt: String(m.hidden_at ?? ''),
    decisionId: str(m.decision_id),
    // held_value (texte retiré) jamais repris : le contenu masqué est déjà dans `content`.
    heldFiles: list(m.held_files).map(pickHeldFile),
  };
}

/** Signalement de la fiche : aucune colonne d'identité (reporter_*), même si la base en ajoutait. */
function pickReport(raw: unknown): TargetReport {
  const r = object(raw) ?? {};
  return {
    id: String(r.id),
    reason: String(r.reason ?? ''),
    family: String(r.family ?? ''),
    priority: String(r.priority ?? ''),
    explanation: str(r.explanation),
    channel: String(r.channel ?? ''),
    createdAt: String(r.created_at ?? ''),
    status: String(r.status ?? ''),
    decisionId: str(r.decision_id),
    snapshot: object(r.snapshot),
  };
}

function pickDecision(raw: unknown): TargetDecision {
  const d = object(raw) ?? {};
  return {
    decisionId: String(d.decision_id),
    outcome: String(d.outcome ?? ''),
    ground: str(d.ground),
    groundDetail: str(d.ground_detail),
    statement: str(d.statement),
    sanction: str(d.sanction) ?? 'none',
    provisionalHiddenAt: str(d.provisional_hidden_at),
    targetGone: d.target_gone === true,
    targetSide: str(d.target_side),
    decidedByEmail: str(d.decided_by_email),
    createdAt: String(d.created_at ?? ''),
    reportCount: int(d.report_count),
  };
}

function pickConversationMessage(raw: unknown): ConversationMessage {
  const m = object(raw) ?? {};
  return {
    id: String(m.id),
    side: String(m.side ?? ''),
    text: str(m.text) ?? '',
    hasAttachment: m.has_attachment === true,
    deletedForAll: m.deleted_for_all === true,
    moderated: m.moderated === true,
    createdAt: String(m.created_at ?? ''),
  };
}

function pickTargetDetail(raw: unknown, ref: ModerationTargetRef): TargetDetail {
  const r = object(raw) ?? {};
  const target = object(r.target);
  const restaurant = object(r.restaurant);
  return {
    target: target ? pickTargetRef(target, '') : ref,
    restaurant: restaurant ? { id: String(restaurant.id), name: str(restaurant.name) } : null,
    authorUserId: str(r.author_user_id),
    side: str(r.side),
    exists: r.exists === true,
    online: r.online === true,
    content: object(r.content),
    changedSinceCapture: typeof r.changed_since_capture === 'boolean' ? r.changed_since_capture : null,
    masking: pickMasking(r.masking),
    pendingFiles: list(r.pending_files).map(pickPendingFile),
    reports: list(r.reports).map(pickReport),
    openReportCount: int(r.open_report_count),
    expectedLastReportAt: str(r.expected_last_report_at),
    // Texte tel quel : jamais converti en Date (la milliseconde de JavaScript perdrait la microseconde).
    expectedToken: str(r.expected_token) ?? '',
    decisions: list(r.decisions).map(pickDecision),
    conversation: list(r.conversation).map(pickConversationMessage),
  };
}

// ─── Lectures ───────────────────────────────────────────────────────────────

/**
 * Onglets « À traiter » (`open` : urgents d'abord, puis le plus ancien) et « Historique »
 * (`history` : décisions, plus récentes d'abord, filtrées par `outcome` : `hidden`, `rejected` ou
 * `restored` : rétabli après contestation),
 * MODERATION_PAGE_SIZE par page (à partir de 1).
 * Sans donnée personnelle (ni texte ni identité) : la RPC n'écrit pas de journal.
 */
export async function listModerationQueue(input: ModerationQueueInput): Promise<ActionResult<ModerationQueuePage>> {
  const admin = await authorize();
  if (isFailure(admin)) return admin;
  const tab = input?.tab;
  if (tab !== 'open' && tab !== 'history') return invalid('Onglet inconnu.');
  const kind = input.kind ?? null;
  if (kind !== null && !isTargetKind(kind)) return invalid('Type de contenu inconnu.');
  const restaurantId = input.restaurantId ?? null;
  if (restaurantId !== null && (typeof restaurantId !== 'string' || !UUID.test(restaurantId))) return notFound();
  const outcome = input.outcome ?? null;
  if (outcome !== null && outcome !== 'hidden' && outcome !== 'rejected' && outcome !== 'restored') {
    return invalid('Résultat inconnu.');
  }
  const page = Number.isInteger(input.page) && input.page >= 1 ? input.page : 1;

  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_moderation_queue', {
    p_tab: tab,
    p_limit: MODERATION_PAGE_SIZE,
    p_offset: (page - 1) * MODERATION_PAGE_SIZE,
    p_kind: kind,
    p_restaurant_id: restaurantId,
    p_admin_id: admin.id,
    p_admin_email: admin.email ?? null,
    // Dernier paramètre (DEFAULT NULL), passé seulement pour l'historique (sans effet sur `open`).
    ...(tab === 'history' ? { p_outcome: outcome } : {}),
  });
  if (error) return dbFailure(error, 'Impossible de charger la file de modération.');
  const json = object(data) ?? {};
  const total = int(json.total);
  const rows = list(json.items);
  return tab === 'open'
    ? { ok: true, data: { tab, total, items: rows.map(pickQueueItem) } }
    : { ok: true, data: { tab, total, items: rows.map(pickHistoryItem) } };
}

/**
 * Onglet « À revoir » : masquages levés par une modification du restaurant
 * (lifted_reason = 'changed') depuis 30 jours au plus (même borne que la cloche,
 * MODERATED_CHANGES_DAYS) pas encore vus, plus récents d'abord ; `restaurantId` : un restaurant
 * seul. Identifiants et dates seulement (jamais held_value) ; ancienne et nouvelle valeur :
 * getModerationTarget (journalisée).
 */
export async function listModeratedChanges(
  input: { page: number; restaurantId?: string | null },
): Promise<ActionResult<Page<ModeratedChangeItem>>> {
  const session = await authorize();
  if (isFailure(session)) return session;
  const page = Number.isInteger(input?.page) && input.page >= 1 ? input.page : 1;
  const restaurantId = input?.restaurantId ?? null;
  if (restaurantId !== null && (typeof restaurantId !== 'string' || !UUID.test(restaurantId))) return notFound();
  const from = (page - 1) * MODERATION_PAGE_SIZE;
  const since = new Date(Date.now() - MODERATED_CHANGES_DAYS * 24 * 3600 * 1000).toISOString();
  const db = await getAdminClient();
  let query = db
    .from('moderated_contents')
    .select(
      'id, target_kind, target_id, target_key, restaurant_id, provisional, decision_id, hidden_at, lifted_at, '
        + 'restaurants(name, anonymized_at)',
      { count: 'exact' },
    )
    .eq('lifted_reason', 'changed')
    .is('change_reviewed_at', null)
    .gt('lifted_at', since);
  if (restaurantId) query = query.eq('restaurant_id', restaurantId);
  const { data, error, count } = await query
    .order('lifted_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, from + MODERATION_PAGE_SIZE - 1);
  if (error) return dbFailure(error, 'Impossible de charger les contenus à revoir.');
  const items = list(data).map((raw): ModeratedChangeItem => {
    const r = object(raw) ?? {};
    const restaurant = object(Array.isArray(r.restaurants) ? r.restaurants[0] : r.restaurants);
    return {
      moderatedContentId: String(r.id),
      target: pickTargetRef(r),
      restaurantId: str(r.restaurant_id),
      restaurantName: restaurant && restaurant.anonymized_at == null ? str(restaurant.name) : null,
      provisional: r.provisional === true,
      hasDecision: str(r.decision_id) !== null,
      hiddenAt: String(r.hidden_at ?? ''),
      liftedAt: String(r.lifted_at ?? ''),
    };
  });
  return { ok: true, data: { total: count ?? items.length, items } };
}

/** Fiche d'une cible (contenu, masquage, signalements sans identité, décisions). Journalisée par la RPC. */
export async function getModerationTarget(input: ModerationTargetRef): Promise<ActionResult<TargetDetail>> {
  const admin = await authorize();
  if (isFailure(admin)) return admin;
  const target = validTarget(input);
  if (!target) return notFound();
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_moderation_target', {
    p_kind: target.kind,
    p_id: target.id,
    p_key: target.key,
    p_admin_id: admin.id,
    p_admin_email: admin.email ?? null,
  });
  if (error) return dbFailure(error, 'Impossible de charger la fiche de ce contenu.');
  return { ok: true, data: pickTargetDetail(data, target) };
}

/** Identité d'un signaleur, dépliée à la demande. Journalisée par la RPC (sans l'identité). */
export async function revealReporterIdentity(reportId: string): Promise<ActionResult<ReporterIdentity>> {
  const admin = await authorize();
  if (isFailure(admin)) return admin;
  if (typeof reportId !== 'string' || !UUID.test(reportId)) return notFound();
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_moderation_reporter_identity', {
    p_report_id: reportId,
    p_admin_id: admin.id,
    p_admin_email: admin.email ?? null,
  });
  if (error) return dbFailure(error, "Impossible d'afficher l'identité du signaleur.");
  const r = object(data) ?? {};
  return {
    ok: true,
    data: {
      reportId: String(r.report_id ?? reportId),
      reporterUserId: str(r.reporter_user_id),
      reporterName: str(r.reporter_name),
      reporterEmail: str(r.reporter_email),
      channel: String(r.channel ?? ''),
    },
  };
}

const FILE_NOT_FOUND_MESSAGE = 'Fichier introuvable : il a peut-être été supprimé ou déplacé. Rechargez la fiche.';

/**
 * « Voir le fichier » : URL signée de 60 s d'un fichier de la cible (action `viewFile` de l'Edge
 * Function content-moderation ; session de l'admin, pas de TOTP : lecture). `path` : chemin
 * d'origine d'un fichier mis de côté ; absent : premier fichier mis de côté, sinon fichier actuel.
 * Journalisée par la base (admin_moderation_file, view_moderation_file, sans le chemin). L'URL
 * n'est jamais gardée : ouverte aussitôt par le navigateur.
 */
export async function viewModerationFile(input: ViewModerationFileInput): Promise<ActionResult<ModerationFileUrl>> {
  const session = await authorize();
  if (isFailure(session)) return session;
  const target = validTarget(input);
  if (!target) return notFound();
  const path = input?.path ?? null;
  if (path !== null && (
    typeof path !== 'string' || !path || path.length > FILE_PATH_MAX_LENGTH || path.startsWith('/') || path.includes('..')
  )) {
    return invalid('Chemin de fichier invalide.');
  }
  const result = await invokeEdgeFunction<Record<string, unknown>>(FUNCTION_NAME, {
    action: 'viewFile',
    targetKind: target.kind,
    targetId: target.id,
    targetKey: target.key,
    ...(path !== null ? { path } : {}),
  });
  if (!result.ok) {
    if (result.code === 'not-found') return { ok: false, code: 'not-found', error: FILE_NOT_FOUND_MESSAGE };
    if (result.code === 'permission-denied') {
      return { ok: false, code: 'permission-denied', error: "Accès refusé : session d'administration requise." };
    }
    return functionFailure(result, "Impossible d'ouvrir ce fichier. Réessayez.");
  }
  const d = object(result.data) ?? {};
  const url = str(d.url);
  if (!url || !/^https:\/\//i.test(url)) {
    console.error('[moderation] URL de fichier inattendue');
    return { ok: false, code: 'internal', error: "Impossible d'ouvrir ce fichier. Réessayez." };
  }
  const expiresIn = int(d.expiresIn);
  return { ok: true, data: { url, expiresIn: expiresIn > 0 ? expiresIn : 60 } };
}

// ─── Écritures (TOTP de moins de 5 minutes) ─────────────────────────────────

/** « Vu » sur un contenu modifié après un masquage. Journalisée par la RPC (première fois). */
export async function acknowledgeModeratedChange(moderatedContentId: string): Promise<ActionResult<AckModeratedChangeResult>> {
  const admin = await authorize();
  if (isFailure(admin)) return admin;
  const refusal = await recentTotpRefusal();
  if (refusal) return refusal;
  if (typeof moderatedContentId !== 'string' || !UUID.test(moderatedContentId)) return notFound();
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_ack_moderated_change', {
    p_moderated_content_id: moderatedContentId,
    p_admin_id: admin.id,
    p_admin_email: admin.email ?? null,
  });
  if (error) {
    if (error.code === '22023') {
      return { ok: false, code: 'invalid-state', error: "Ce masquage n'a pas été levé par une modification." };
    }
    return dbFailure(error, 'Impossible de marquer ce contenu comme vu.');
  }
  const r = object(data) ?? {};
  return {
    ok: true,
    data: { moderatedContentId: String(r.moderated_content_id ?? moderatedContentId), changeReviewedAt: str(r.change_reviewed_at) },
  };
}

/** Masquage conservatoire (fichiers mis en quarantaine). Journalisée par la RPC admin_provisional_hide. */
export async function provisionalHide(input: ModerationTargetRef): Promise<ActionResult<ProvisionalHideResult>> {
  const session = await authorize();
  if (isFailure(session)) return session;
  const refusal = await recentTotpRefusal();
  if (refusal) return refusal;
  const target = validTarget(input);
  if (!target) return notFound();
  const result = await invokeEdgeFunction<Record<string, unknown>>(FUNCTION_NAME, {
    action: 'provisionalHide',
    targetKind: target.kind,
    targetId: target.id,
    targetKey: target.key,
  });
  if (!result.ok) return functionFailure(result, "Le contenu n'a pas pu être masqué. Réessayez.");
  const d = object(result.data) ?? {};
  return {
    ok: true,
    data: {
      moderatedContentId: str(d.moderatedContentId),
      hiddenAt: str(d.hiddenAt),
      filesHeld: int(d.filesHeld),
      filesFailed: int(d.filesFailed),
      filesDeferred: int(d.filesDeferred),
    },
  };
}

/**
 * Décision motivée : rejeter, masquer, ou masquer et sanctionner. Saisie revérifiée ici (mêmes
 * règles que l'Edge Function et la base). `expectedToken` : celui de la fiche, tel quel ;
 * refus `conflict` si un signalement est arrivé depuis (la fiche est à recharger).
 * Journalisée par la RPC admin_decide_moderation.
 */
export async function decideModeration(input: DecideModerationInput): Promise<ActionResult<DecideResult>> {
  const session = await authorize();
  if (isFailure(session)) return session;
  const refusal = await recentTotpRefusal();
  if (refusal) return refusal;
  const target = validTarget(input);
  if (!target) return notFound();

  const outcome = input.outcome;
  if (outcome !== 'hidden' && outcome !== 'rejected') return invalid('Décision inconnue : masquer ou rejeter.');
  const sanction = input.sanction ?? 'none';
  if (!SANCTIONS.includes(sanction)) return invalid('Sanction inconnue.');
  const statement = typeof input.statement === 'string' ? input.statement.trim() : '';
  const statementInvalid = statementError(statement);
  if (statementInvalid) return invalid(statementInvalid);

  let ground: 'illegal' | 'terms' | null = null;
  let groundDetail: string | null = null;
  if (outcome === 'hidden') {
    if (input.ground !== 'illegal' && input.ground !== 'terms') return invalid('Choisissez le fondement de la décision.');
    ground = input.ground;
    const detailInvalid = groundDetailError(input.groundDetail);
    if (detailInvalid) return invalid(detailInvalid);
    groundDetail = (input.groundDetail ?? '').trim();
  } else if (input.ground || (input.groundDetail ?? '').trim() || sanction !== 'none') {
    return invalid("Un rejet n'a ni fondement ni sanction.");
  }

  const expectedToken = input.expectedToken;
  if (typeof expectedToken !== 'string' || !expectedToken || expectedToken.length > TOKEN_MAX_LENGTH) {
    return invalid('Fiche périmée : rouvrez-la avant de décider.');
  }

  const result = await invokeEdgeFunction<Record<string, unknown>>(FUNCTION_NAME, {
    action: 'decide',
    targetKind: target.kind,
    targetId: target.id,
    targetKey: target.key,
    outcome,
    ground,
    groundDetail,
    statement,
    sanction,
    expectedToken,
  });
  if (!result.ok) return functionFailure(result, "La décision n'a pas pu être enregistrée. Réessayez.");
  const d = object(result.data) ?? {};
  return {
    ok: true,
    data: {
      decisionId: String(d.decisionId ?? ''),
      outcome: d.outcome === 'hidden' ? 'hidden' : 'rejected',
      sanction: str(d.sanction) ?? 'none',
      targetGone: d.targetGone === true,
      moderatedContentId: str(d.moderatedContentId),
      filesHeld: int(d.filesHeld),
      filesRestored: int(d.filesRestored),
      filesFailed: int(d.filesFailed),
      filesDeferred: int(d.filesDeferred),
      authorNotified: d.authorNotified === true,
      reportersNotified: int(d.reportersNotified),
    },
  };
}

/**
 * Reprise des fichiers en attente ou en échec, des e-mails de décision et des issues de
 * contestation non envoyés (`appealNoticesSent`). Journalisée
 * par l'Edge Function (retry_moderation_files, écrit avant : sinon 503 audit-log-failed).
 */
export async function retryHeldFiles(): Promise<ActionResult<RetryHeldFilesResult>> {
  const session = await authorize();
  if (isFailure(session)) return session;
  const refusal = await recentTotpRefusal();
  if (refusal) return refusal;
  const result = await invokeEdgeFunction<Record<string, unknown>>(FUNCTION_NAME, { action: 'retryHeldFiles' });
  if (!result.ok) return functionFailure(result, 'Reprise impossible. Réessayez plus tard.');
  const d = object(result.data) ?? {};
  return {
    ok: true,
    data: {
      contents: int(d.contents),
      filesDone: int(d.filesDone),
      filesFailed: int(d.filesFailed),
      filesDeferred: int(d.filesDeferred),
      noticesSent: int(d.noticesSent),
      appealNoticesSent: int(d.appealNoticesSent),
    },
  };
}

// ─── Contestations (lot 3, art. 20 DSA) ──────────────────────────────────────────
// Contrat : docs/features/content-moderation.md (§24 à §30) du dépôt theresto_app ; migration
// 20261225100000_moderation_appeals.sql. Liste sans journal (ni explication ni identité) ; fiche
// journalisée par sa RPC (view_moderation_appeal) ; décision par l'Edge Function (decideAppeal,
// journal decide_moderation_appeal écrit par admin_decide_appeal). Jamais l'adresse ni le compte
// du contestataire.

const APPEAL_NOT_FOUND_MESSAGE = 'Contestation introuvable : rechargez la liste.';
const APPEAL_DECIDED_MESSAGE = 'Cette contestation a déjà été traitée : rechargez la liste.';
const SAME_ADMIN_MESSAGE =
  'Vous avez pris la décision contestée : cochez la confirmation pour la réexaminer vous-même.';
const APPEAL_DECISION_FAILED_MESSAGE = "La décision n'a pas pu être enregistrée. Réessayez.";

/**
 * Refus de saisie rédigés par TheResto (parseAppealDecision de l'Edge Function, admin_decide_appeal) :
 * seuls ceux-là sont repris tels quels.
 */
const KNOWN_APPEAL_INVALID_MESSAGES = new Set([
  "Une décision annulée n'a pas de fondement.",
  "Un rejet n'a ni fondement ni sanction.",
  "Aucune sanction à lever sur la contestation d'un signaleur.",
  'Choisissez le fondement de la décision.',
  'Précisez le fondement : catégorie de contenu illicite ou article des conditions.',
  'Précision du fondement : 200 caractères au plus.',
  'Motivation : entre 10 et 4 000 caractères.',
  'Issue inconnue : maintenue ou annulée.',
  'Fondement inconnu.',
  'Contestation invalide.',
]);

/** Refus de decideAppeal traduit par son code (409 déjà traitée, 412 même admin, 404). */
function appealFailure(result: { code?: string; error: string }): Failure {
  switch (result.code) {
    case 'not-found':
      return { ok: false, code: 'not-found', error: APPEAL_NOT_FOUND_MESSAGE };
    case 'conflict':
      return { ok: false, code: 'conflict', error: APPEAL_DECIDED_MESSAGE };
    case 'failed-precondition':
      return { ok: false, code: 'failed-precondition', error: SAME_ADMIN_MESSAGE };
    case 'content-purged':
      return { ok: false, code: 'content-purged', error: PURGED_MESSAGE };
    case 'invalid-argument':
      return {
        ok: false,
        code: 'invalid-argument',
        error: KNOWN_APPEAL_INVALID_MESSAGES.has(result.error) ? result.error : INVALID_MESSAGE,
      };
    default:
      return functionFailure(result, APPEAL_DECISION_FAILED_MESSAGE);
  }
}

const outcomeOf = (v: unknown): ModerationOutcome =>
  v === 'hidden' || v === 'rejected' || v === 'restored' ? v : 'rejected';
const appealRoleOf = (v: unknown) => (v === 'reporter' ? 'reporter' as const : 'author' as const);
const appealChannelOf = (v: unknown) => (v === 'email' ? 'email' as const : 'app' as const);
const appealStatusOf = (v: unknown) => (v === 'decided' ? 'decided' as const : 'open' as const);

function pickAppealItem(raw: unknown): AppealListItem {
  const r = object(raw) ?? {};
  return {
    appealId: String(r.appeal_id ?? ''),
    decisionId: String(r.decision_id ?? ''),
    target: pickTargetRef(r),
    restaurantId: str(r.restaurant_id),
    restaurantName: str(r.restaurant_name),
    role: appealRoleOf(r.role),
    channel: appealChannelOf(r.channel),
    status: appealStatusOf(r.status),
    createdAt: String(r.created_at ?? ''),
    decidedAt: str(r.decided_at),
    decisionOutcome: outcomeOf(r.decision_outcome),
    decisionSanction: str(r.decision_sanction) ?? 'none',
    finalOutcome: r.final_outcome ? outcomeOf(r.final_outcome) : null,
  };
}

function pickAppealDetail(raw: unknown): AppealDetail {
  const j = object(raw) ?? {};
  const a = object(j.appeal) ?? {};
  const d = object(j.decision) ?? {};
  const t = object(j.target) ?? {};
  const rs = object(j.restaurant);
  const m = object(j.masking);
  return {
    appeal: {
      id: String(a.id ?? ''),
      role: appealRoleOf(a.role),
      channel: appealChannelOf(a.channel),
      status: appealStatusOf(a.status),
      explanation: str(a.explanation),
      createdAt: String(a.created_at ?? ''),
      decidedAt: str(a.decided_at),
      finalDecisionId: str(a.final_decision_id),
      finalOutcome: a.final_outcome ? outcomeOf(a.final_outcome) : null,
      finalStatement: str(a.final_statement),
      finalReporterStatement: str(a.final_reporter_statement),
      finalSanctionLifted: a.final_sanction_lifted === true,
    },
    decision: {
      id: String(d.id ?? ''),
      outcome: outcomeOf(d.outcome),
      ground: d.ground === 'illegal' || d.ground === 'terms' ? d.ground : null,
      groundDetail: str(d.ground_detail),
      statement: str(d.statement),
      sanction: str(d.sanction) ?? 'none',
      sanctionActive: d.sanction_active === true,
      targetGone: d.target_gone === true,
      reportCount: int(d.report_count),
      appealOf: str(d.appeal_of),
      provisionalHiddenAt: str(d.provisional_hidden_at),
      decidedByEmail: str(d.decided_by_email),
      createdAt: String(d.created_at ?? ''),
    },
    target: pickTargetRef(t, ''),
    restaurant: rs ? { id: String(rs.id ?? ''), name: str(rs.name) } : null,
    // held_value (texte retiré) jamais repris.
    masking: m
      ? {
          moderatedContentId: String(m.moderated_content_id ?? ''),
          active: m.active === true,
          liftedReason: str(m.lifted_reason),
          hiddenAt: String(m.hidden_at ?? ''),
        }
      : null,
    otherOpenAppeals: int(j.other_open_appeals),
    sameAdmin: j.same_admin === true,
  };
}

/**
 * Onglet « Contestations » : ouvertes (plus anciennes d'abord) ou traitées (plus récentes
 * d'abord), MODERATION_PAGE_SIZE par page. Sans journal (ni explication ni identité).
 */
export async function listModerationAppeals(
  input: { status: AppealStatus; page: number },
): Promise<ActionResult<Page<AppealListItem>>> {
  const admin = await authorize();
  if (isFailure(admin)) return admin;
  if (input?.status !== 'open' && input?.status !== 'decided') return invalid('Onglet inconnu.');
  const page = Number.isInteger(input.page) && input.page >= 1 ? input.page : 1;
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_moderation_appeals', {
    p_status: input.status,
    p_limit: MODERATION_PAGE_SIZE,
    p_offset: (page - 1) * MODERATION_PAGE_SIZE,
    p_admin_id: admin.id,
    p_admin_email: admin.email ?? null,
  });
  if (error) return dbFailure(error, 'Impossible de charger les contestations.');
  const json = object(data) ?? {};
  return { ok: true, data: { total: int(json.total), items: list(json.items).map(pickAppealItem) } };
}

/** Fiche d'une contestation (explication, décision contestée, masquage). Journalisée par la RPC. */
export async function getModerationAppeal(appealId: string): Promise<ActionResult<AppealDetail>> {
  const admin = await authorize();
  if (isFailure(admin)) return admin;
  if (typeof appealId !== 'string' || !UUID.test(appealId)) {
    return { ok: false, code: 'not-found', error: APPEAL_NOT_FOUND_MESSAGE };
  }
  const db = await getAdminClient();
  const { data, error } = await db.rpc('admin_moderation_appeal', {
    p_appeal_id: appealId,
    p_admin_id: admin.id,
    p_admin_email: admin.email ?? null,
  });
  if (error) {
    if (error.hint === 'P0Y04' || error.code === 'PT404') {
      return { ok: false, code: 'not-found', error: APPEAL_NOT_FOUND_MESSAGE };
    }
    return dbFailure(error, "Impossible d'ouvrir la contestation.");
  }
  return { ok: true, data: pickAppealDetail(data) };
}

/**
 * Décision sur une contestation : maintenue ou annulée, levée de sanction (auteur + maintenue,
 * sanction en vigueur), confirmation « même admin ». Saisie revérifiée ici (mêmes règles que
 * admin_decide_appeal). TOTP de moins de 5 minutes. Journalisée par la RPC admin_decide_appeal.
 */
export async function decideModerationAppeal(input: DecideAppealInput): Promise<ActionResult<DecideAppealResult>> {
  const session = await authorize();
  if (isFailure(session)) return session;
  const refusal = await recentTotpRefusal();
  if (refusal) return refusal;
  if (typeof input?.appealId !== 'string' || !UUID.test(input.appealId)) {
    return { ok: false, code: 'not-found', error: APPEAL_NOT_FOUND_MESSAGE };
  }
  if (input.role !== 'author' && input.role !== 'reporter') return invalid('Saisie refusée : rouvrez la contestation.');
  if (input.outcome !== 'upheld' && input.outcome !== 'overturned') return invalid('Issue inconnue : maintenue ou annulée.');
  if (input.ground !== null && input.ground !== undefined && input.ground !== 'illegal' && input.ground !== 'terms') {
    return invalid('Fondement inconnu.');
  }
  const ground = input.ground ?? null;
  const statement = typeof input.statement === 'string' ? input.statement.trim() : '';
  const groundDetail = typeof input.groundDetail === 'string' ? input.groundDetail.trim() : '';
  // Motivation pour le signaleur : sur sa contestation seulement (refusée par la base pour l'auteur).
  const reporterStatement = input.role === 'reporter' && typeof input.reporterStatement === 'string'
    ? input.reporterStatement.trim()
    : '';
  const inputError = appealDecisionError(input.role, input.outcome, { statement, ground, groundDetail, reporterStatement });
  if (inputError) return invalid(inputError);

  const result = await invokeEdgeFunction<Record<string, unknown>>(FUNCTION_NAME, {
    action: 'decideAppeal',
    appealId: input.appealId,
    outcome: input.outcome,
    ground,
    groundDetail: groundDetail || null,
    statement,
    ...(input.role === 'reporter' ? { reporterStatement } : {}),
    // Levée d'une sanction seulement sur une décision maintenue pour l'auteur (annulée : levée d'office).
    liftSanction: input.role === 'author' && input.outcome === 'upheld' && input.liftSanction === true,
    sameAdminConfirmed: input.sameAdminConfirmed === true,
  });
  if (!result.ok) return appealFailure(result);
  const d = object(result.data) ?? {};
  return {
    ok: true,
    data: {
      decisionId: String(d.decisionId ?? ''),
      decisionOutcome: outcomeOf(d.decisionOutcome),
      role: appealRoleOf(d.role ?? input.role),
      sanctionLifted: d.sanctionLifted === true,
      sameAdmin: d.sameAdmin === true,
      targetGone: d.targetGone === true,
      moderatedContentId: str(d.moderatedContentId),
      filesHeld: int(d.filesHeld),
      filesRestored: int(d.filesRestored),
      filesFailed: int(d.filesFailed),
      filesDeferred: int(d.filesDeferred),
      appellantsNotified: int(d.appellantsNotified),
      authorNotified: d.authorNotified === true,
      reportersNotified: int(d.reportersNotified),
    },
  };
}
