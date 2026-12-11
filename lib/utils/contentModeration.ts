// Libellés et modèles de la modération des contenus (DSA), sans dépendance serveur.
// Contrat : docs/features/content-moderation.md du dépôt theresto_app. Les 14 motifs sont
// copiés de supabase/functions/_shared/content-report-reasons.json (codes, familles,
// priorités) et de ContentReportReason (libellés, Dart) ; contentModerationUtils.test.ts
// compare la copie à une liste figée : un motif ajouté dans l'app s'ajoute ici.
import type {
  AppealChannel,
  AppealOutcome,
  AppealRole,
  HeldFileState,
  LiftedReason,
  ModerationGround,
  ModerationOutcome,
  ModerationSanction,
  ReasonFamily,
  ReportPriority,
  ReportReason,
  TargetKind,
} from '@/lib/types/contentModeration';

/** Taille d'une page des onglets (admin_moderation_queue, « À revoir »). */
export const MODERATION_PAGE_SIZE = 25;

/** « À revoir » : masquages levés par une modification depuis ce nombre de jours au plus (comme la cloche). */
export const MODERATED_CHANGES_DAYS = 30;

/** Délai de décision après un masquage conservatoire (cloche provisional_hide_overdue). */
export const PROVISIONAL_HIDE_DECISION_HOURS = 72;

/** Bornes de la saisie d'une décision (mêmes que admin_decide_moderation). */
export const STATEMENT_MIN_LENGTH = 10;
export const STATEMENT_MAX_LENGTH = 4000;
/** Motivation écrite pour le signaleur qui conteste (art. 20 § 5 DSA), comme p_reporter_statement. */
export const REPORTER_STATEMENT_MIN_LENGTH = 10;
export const REPORTER_STATEMENT_MAX_LENGTH = 2000;
export const GROUND_DETAIL_MAX_LENGTH = 200;
/** Longueur maximale de target_key (texte ou URL de photo de la fiche). */
export const TARGET_KEY_MAX_LENGTH = 2048;

export const TARGET_KINDS: readonly TargetKind[] = [
  'review',
  'review_photo',
  'review_reply',
  'message',
  'restaurant_text',
  'restaurant_photo',
  'dish',
  'dish_photo',
  'offer',
];

export const TARGET_KIND_LABELS: Record<TargetKind, string> = {
  review: 'Avis',
  review_photo: "Photo d'un avis",
  review_reply: 'Réponse du restaurant',
  message: 'Message',
  restaurant_text: 'Texte de la fiche',
  restaurant_photo: 'Photo de la fiche',
  dish: 'Plat',
  dish_photo: "Photo d'un plat",
  offer: 'Offre',
};

/**
 * Types dont le contenu actuel est un fichier que `viewFile` sait servir (photo d'avis, de plat ou
 * de la fiche, pièce jointe d'un message) : « Voir le fichier » sur le contenu actuel.
 */
export const FILE_TARGET_KINDS: readonly TargetKind[] = ['review_photo', 'dish_photo', 'restaurant_photo', 'message'];

export const hasTargetFile = (kind: string) => (FILE_TARGET_KINDS as readonly string[]).includes(kind);

export const isTargetKind = (value: unknown): value is TargetKind =>
  typeof value === 'string' && (TARGET_KINDS as readonly string[]).includes(value);

export function targetKindLabel(kind: string): string {
  return isTargetKind(kind) ? TARGET_KIND_LABELS[kind] : 'Contenu';
}

/** Champs de la fiche d'un restaurant signalables (target_key d'un restaurant_text). */
export const RESTAURANT_TEXT_FIELD_LABELS: Record<string, string> = {
  name: 'Nom',
  description: 'Description',
  short_description: 'Description courte',
};

export interface ReportReasonMeta {
  reason: ReportReason;
  family: ReasonFamily;
  priority: ReportPriority;
  label: string;
}

/** Motifs, même ordre que content-report-reasons.json. */
export const REPORT_REASONS: readonly ReportReasonMeta[] = [
  { reason: 'hate', family: 'illegal', priority: 'normal', label: 'Haine ou discrimination' },
  { reason: 'harassment', family: 'illegal', priority: 'normal', label: 'Harcèlement ou menace' },
  { reason: 'sexual', family: 'illegal', priority: 'normal', label: 'Contenu sexuel' },
  { reason: 'child_safety', family: 'illegal', priority: 'urgent', label: 'Atteinte aux mineurs' },
  { reason: 'terrorism_violence', family: 'illegal', priority: 'urgent', label: 'Terrorisme ou apologie de la violence' },
  { reason: 'defamation', family: 'illegal', priority: 'normal', label: 'Diffamation ou injure' },
  { reason: 'personal_data', family: 'illegal', priority: 'normal', label: "Données personnelles d'un tiers" },
  { reason: 'ip_infringement', family: 'illegal', priority: 'normal', label: "Contrefaçon ou droit d'auteur" },
  { reason: 'fraud', family: 'illegal', priority: 'normal', label: 'Arnaque ou fraude' },
  { reason: 'fake_review', family: 'terms', priority: 'normal', label: 'Faux avis ou avis non authentique' },
  { reason: 'spam', family: 'terms', priority: 'normal', label: 'Spam ou publicité' },
  { reason: 'off_topic', family: 'terms', priority: 'normal', label: 'Hors sujet' },
  { reason: 'misleading', family: 'terms', priority: 'normal', label: 'Information trompeuse (fiche, carte, prix)' },
  { reason: 'other', family: 'terms', priority: 'normal', label: 'Autre' },
];

const REASON_BY_CODE = new Map<string, ReportReasonMeta>(REPORT_REASONS.map((r) => [r.reason, r]));

export function reportReasonMeta(reason: string | null | undefined): ReportReasonMeta | null {
  return (reason && REASON_BY_CODE.get(reason)) || null;
}

export function reportReasonLabel(reason: string): string {
  return reportReasonMeta(reason)?.label ?? 'Motif inconnu';
}

export const REASON_FAMILY_LABELS: Record<ReasonFamily, string> = {
  illegal: 'Contenu illicite',
  terms: 'Contraire aux règles',
};

export function reasonFamilyLabel(family: string | null | undefined): string {
  return family === 'illegal' || family === 'terms' ? REASON_FAMILY_LABELS[family] : 'Famille inconnue';
}

/** Fondement d'une décision « masqué » (mêmes mots que l'exposé des motifs envoyé). */
export const GROUND_LABELS: Record<ModerationGround, string> = {
  illegal: 'Contenu illicite',
  terms: 'Contraire à nos conditions',
};

export function groundLabel(ground: string | null | undefined): string {
  return ground === 'illegal' || ground === 'terms' ? GROUND_LABELS[ground] : '—';
}

/** Ce que l'admin saisit comme précision du fondement (art. 17 DSA). */
export const GROUND_DETAIL_HINTS: Record<ModerationGround, string> = {
  illegal: "Catégorie de contenu illicite (ex. : diffamation ou injure)",
  terms: "Article des conditions d'utilisation (ex. : article 13.4)",
};

export const SANCTIONS: readonly ModerationSanction[] = [
  'none',
  'user_warning',
  'user_suspended',
  'user_banned',
  'restaurant_suspended',
];

export const SANCTION_LABELS: Record<ModerationSanction, string> = {
  none: 'Aucune sanction',
  user_warning: "Avertissement à l'auteur",
  user_suspended: 'Suspension du compte auteur',
  user_banned: 'Bannissement du compte auteur',
  restaurant_suspended: 'Suspension du restaurant',
};

export function sanctionLabel(sanction: string | null | undefined): string {
  return sanction && sanction in SANCTION_LABELS ? SANCTION_LABELS[sanction as ModerationSanction] : 'Sanction inconnue';
}

/** Sanctions qui visent le compte auteur : impossibles sans compte auteur (author_user_id). */
export const ACCOUNT_SANCTIONS: readonly ModerationSanction[] = ['user_warning', 'user_suspended', 'user_banned'];

export const OUTCOME_LABELS: Record<string, string> = {
  hidden: 'Masqué',
  rejected: 'Rejeté',
  restored: 'Rétabli',
};

export function outcomeLabel(outcome: string): string {
  return OUTCOME_LABELS[outcome] ?? 'Décision inconnue';
}

export const HELD_FILE_STATE_LABELS: Record<HeldFileState, string> = {
  pending: 'À mettre en quarantaine',
  held: 'En quarantaine',
  restore_pending: 'À remettre en place',
  restored: 'Remis en place',
  delete_pending: 'À supprimer',
  deleted: 'Supprimé',
  failed: 'En échec',
};

export function heldFileStateLabel(state: string): string {
  return state in HELD_FILE_STATE_LABELS ? HELD_FILE_STATE_LABELS[state as HeldFileState] : 'État inconnu';
}

export const CHANNEL_LABELS: Record<string, string> = {
  app: 'Compte TheResto',
  web: 'Formulaire public',
};

export function channelLabel(channel: string): string {
  return CHANNEL_LABELS[channel] ?? 'Canal inconnu';
}

/** Référence affichée d'un contenu, d'un accusé de réception ou d'une décision (8 premiers caractères en majuscules). */
export const moderationReference = (id: string) => id.slice(0, 8).toUpperCase();

/** Libellé du nombre de signalements ouverts de la fiche : « 0 ouvert », « 1 ouvert », « 2 ouverts ». */
export const openReportsLabel = (n: number) => `${n} ${n > 1 ? 'ouverts' : 'ouvert'}`;

// ─── Exposé des motifs prérempli (art. 17 DSA), toujours modifiable ──────────────

/** Ce que constitue un contenu illicite, par motif. */
const ILLEGAL_PHRASES: Partial<Record<ReportReason, string>> = {
  hate: 'un contenu haineux ou discriminatoire',
  harassment: 'du harcèlement ou une menace',
  sexual: 'un contenu sexuel illicite',
  child_safety: 'une atteinte aux mineurs',
  terrorism_violence: 'une provocation au terrorisme ou une apologie de la violence',
  defamation: 'une diffamation ou une injure',
  personal_data: "une divulgation de données personnelles d'un tiers",
  ip_infringement: "une contrefaçon ou une atteinte au droit d'auteur",
  fraud: 'une tentative d’arnaque ou de fraude',
};

/** Règle enfreinte, par motif contraire aux conditions. */
const TERMS_RULES: Partial<Record<ReportReason, string>> = {
  fake_review: "un avis doit refléter une expérience réelle et personnelle dans l'établissement",
  spam: 'la publicité, les messages répétitifs et le spam sont interdits',
  off_topic: "un contenu doit porter sur l'établissement et l'expérience vécue",
  misleading: "les informations publiées (fiche, carte, prix) doivent être exactes et ne pas induire en erreur",
  other: 'les contenus publiés doivent respecter nos règles de publication',
};

const GENERIC_TERMS_RULE = 'les contenus publiés doivent respecter la loi et nos règles de publication';

/**
 * Précision du fondement proposée : la catégorie du motif pour un contenu illicite signalé
 * comme tel ; sinon vide (l'article des conditions est à saisir).
 */
export function defaultGroundDetail(reason: string | null | undefined, ground: ModerationGround): string {
  const meta = reportReasonMeta(reason);
  return ground === 'illegal' && meta?.family === 'illegal' ? meta.label : '';
}

/**
 * Exposé des motifs prérempli selon le motif et le fondement (un modèle par famille), entre
 * STATEMENT_MIN_LENGTH et STATEMENT_MAX_LENGTH caractères. `groundDetail` : catégorie ou
 * article déjà saisi, repris dans le texte. Toujours relu et modifiable par l'admin.
 */
export function statementTemplate(
  reason: string | null | undefined,
  ground: ModerationGround,
  groundDetail?: string | null,
): string {
  const meta = reportReasonMeta(reason);
  const detail = (groundDetail ?? '').trim();
  if (ground === 'illegal') {
    const phrase = (meta && ILLEGAL_PHRASES[meta.reason]) || 'un contenu illicite';
    const category = detail || (meta?.family === 'illegal' ? meta.label : '');
    return category
      ? `Ce contenu a été masqué car il constitue ${phrase} (${category}), contraire à la loi.`
      : `Ce contenu a été masqué car il constitue ${phrase}, contraire à la loi.`;
  }
  const rule = (meta && TERMS_RULES[meta.reason]) || GENERIC_TERMS_RULE;
  const article = detail.replace(/^(article|art\.?)\s*/i, '').trim();
  return article
    ? `Ce contenu a été masqué car il contrevient à l'article ${article} de nos conditions d'utilisation : ${rule}.`
    : `Ce contenu a été masqué car il contrevient à nos conditions d'utilisation : ${rule}.`;
}

/** Erreur de saisie de l'exposé des motifs, ou null. */
export function statementError(statement: string): string | null {
  const length = statement.trim().length;
  if (length < STATEMENT_MIN_LENGTH || length > STATEMENT_MAX_LENGTH) {
    return `Exposé des motifs : entre ${STATEMENT_MIN_LENGTH} et 4 000 caractères.`;
  }
  return null;
}

/** Erreur de saisie de la précision du fondement (obligatoire pour « masqué »), ou null. */
export function groundDetailError(detail: string | null | undefined): string | null {
  const length = (detail ?? '').trim().length;
  if (length === 0) return 'Précisez le fondement : catégorie de contenu illicite ou article des conditions.';
  if (length > GROUND_DETAIL_MAX_LENGTH) return `Précision du fondement : ${GROUND_DETAIL_MAX_LENGTH} caractères au plus.`;
  return null;
}

/** Exposé des motifs proposé pour un rejet (contenu laissé en ligne), toujours modifiable. */
export const REJECTION_STATEMENT_TEMPLATE =
  "Après examen, ce contenu n'a pas été jugé illicite ni contraire à nos conditions d'utilisation : il reste en ligne.";

/** Rappel affiché sous l'exposé des motifs (envoyé à l'auteur). */
export const REPORTER_NAME_WARNING = 'Ne nommez jamais la personne qui a signalé.';
/** Aide du champ « Motivation pour le signaleur » (contestation d'un signaleur). */
export const REPORTER_STATEMENT_HELP =
  'Ne nommez pas l’auteur du contenu ; cette motivation est envoyée au signaleur.';

// ─── Toasts des écritures (informatifs, jamais de donnée personnelle) ─────────────

const files = (n: number) => (n > 1 ? `${n} fichiers` : '1 fichier');

/** Phrase ajoutée quand des fichiers restent à traiter (reprise automatique toutes les 10 minutes). */
export const FILES_RETRY_NOTE =
  'Les fichiers seront repris automatiquement dans quelques minutes, ou utilisez « Reprendre » sur la page Modération.';

/** Complément commun : fichiers laissés en attente ou en échec, puis la reprise automatique. */
function filesNote(deferred: number, failed: number): string {
  const parts: string[] = [];
  if (deferred > 0) parts.push(`${files(deferred)} en attente.`);
  if (failed > 0) parts.push(`${files(failed)} en échec.`);
  if (parts.length > 0) parts.push(FILES_RETRY_NOTE);
  return parts.join(' ');
}

const join = (...parts: string[]) => parts.filter(Boolean).join(' ');

export function provisionalHideToast(r: { filesDeferred: number; filesFailed: number }): string {
  return join('Contenu masqué à titre conservatoire.', filesNote(r.filesDeferred, r.filesFailed));
}

export function decisionToast(r: {
  outcome: string;
  targetGone: boolean;
  filesDeferred: number;
  filesFailed: number;
  authorNotified: boolean;
  reportersNotified: number;
}): string {
  const head = r.outcome === 'hidden' && r.targetGone
    ? 'Décision enregistrée. Contenu déjà supprimé : rien n’a été masqué.'
    : 'Décision enregistrée.';
  const notices: string[] = [];
  if (r.authorNotified) notices.push('Auteur prévenu.');
  if (r.reportersNotified > 0) {
    notices.push(r.reportersNotified > 1 ? `${r.reportersNotified} signaleurs prévenus.` : '1 signaleur prévenu.');
  }
  return join(head, filesNote(r.filesDeferred, r.filesFailed), ...notices);
}

export function retryHeldFilesToast(r: {
  filesDone: number;
  filesFailed: number;
  filesDeferred: number;
  noticesSent: number;
  appealNoticesSent?: number;
}): string {
  const appealNotices = r.appealNoticesSent ?? 0;
  if (r.filesDone + r.filesFailed + r.filesDeferred + r.noticesSent + appealNotices === 0) return 'Rien à reprendre.';
  const parts = ['Reprise faite.'];
  if (r.filesDone > 0) parts.push(`${files(r.filesDone)} ${r.filesDone > 1 ? 'traités' : 'traité'}.`);
  parts.push(filesNote(r.filesDeferred, r.filesFailed));
  if (r.noticesSent > 0) parts.push(r.noticesSent > 1 ? `${r.noticesSent} e-mails envoyés.` : '1 e-mail envoyé.');
  if (appealNotices > 0) {
    parts.push(appealNotices > 1 ? `${appealNotices} issues de contestation envoyées.` : '1 issue de contestation envoyée.');
  }
  return join(...parts);
}

// ─── Onglets de la page /moderation ───────────────────────────────────────────

export type ModerationPageTab = 'open' | 'review' | 'history' | 'appeals';

/** Valeur de `?onglet=` (liens de la cloche : `revoir`, `contestations`) → onglet ; à défaut « À traiter ». */
export function moderationTabFromParam(param: string | null): ModerationPageTab {
  if (param === 'revoir') return 'review';
  if (param === 'historique') return 'history';
  if (param === 'contestations') return 'appeals';
  return 'open';
}

export const MODERATION_TAB_PARAMS: Record<ModerationPageTab, string | null> = {
  open: null,
  review: 'revoir',
  history: 'historique',
  appeals: 'contestations',
};

/** Filtre de l'historique par résultat : `?resultat=masque|rejete|retabli` ; à défaut, toutes les décisions. */
export const OUTCOME_FILTER_PARAMS: Record<ModerationOutcome, string> = {
  hidden: 'masque',
  rejected: 'rejete',
  restored: 'retabli',
};

export function outcomeFilterFromParam(param: string | null): ModerationOutcome | null {
  if (param === 'masque') return 'hidden';
  if (param === 'rejete') return 'rejected';
  if (param === 'retabli') return 'restored';
  return null;
}

/** Libellés du sélecteur de résultat de l'historique. */
export const OUTCOME_FILTER_LABELS: Record<ModerationOutcome, string> = {
  hidden: 'Masqués',
  rejected: 'Rejetés',
  restored: 'Rétablis',
};

/** Motif principal d'une fiche : le plus fréquent parmi les signalements ouverts (sinon tous). */
export function mainReportReason(reports: { reason: string; status: string }[]): string | null {
  const open = reports.filter((r) => r.status === 'open');
  const pool = open.length > 0 ? open : reports;
  const counts = new Map<string, number>();
  for (const r of pool) counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1);
  let best: string | null = null;
  let max = 0;
  for (const [reason, n] of counts) {
    if (n > max) { best = reason; max = n; }
  }
  return best;
}

/** Fondement proposé : la famille du motif principal (« illicite » ou « règles »). */
export function defaultGround(reason: string | null): ModerationGround {
  return reportReasonMeta(reason)?.family === 'illegal' ? 'illegal' : 'terms';
}

/**
 * Suspension du restaurant possible ? Même règle que admin_decide_moderation : contenu du côté
 * du restaurant (réponse, fiche, plat, offre, message de l'équipe) d'un restaurant connu.
 */
export function canSuspendRestaurant(detail: { side: string | null; restaurant: { id: string } | null }): boolean {
  return detail.side === 'restaurant' && !!detail.restaurant?.id;
}

/** États d'un fichier encore à traiter (quarantaine, remise en place, suppression, échec). */
export const UNSETTLED_FILE_STATES: readonly string[] = ['pending', 'restore_pending', 'delete_pending', 'failed'];

export function hasUnsettledFiles(files: readonly { state: string }[] | null | undefined): boolean {
  return (files ?? []).some((f) => UNSETTLED_FILE_STATES.includes(f.state));
}

/**
 * « Reprendre fichiers et e-mails » sur la fiche : seulement s'il reste un fichier non final, du
 * masquage actif ou d'un masquage levé (`pending_files`, états non finaux par contrat). Les e-mails
 * de décision non envoyés se reprennent depuis l'en-tête de /moderation (et automatiquement).
 */
export function showFilesRetry(detail: {
  masking: { heldFiles: readonly { state: string }[] } | null;
  pendingFiles: readonly { state: string }[];
}): boolean {
  return hasUnsettledFiles(detail.masking?.heldFiles) || detail.pendingFiles.length > 0;
}

export const LIFTED_REASON_LABELS: Record<LiftedReason, string> = {
  rejected: 'Masquage conservatoire rejeté',
  changed: 'Contenu modifié par le restaurant',
  erased: 'Contenu effacé ou supprimé',
  restored: 'Rétabli après contestation',
};

export function liftedReasonLabel(reason: string): string {
  return reason in LIFTED_REASON_LABELS ? LIFTED_REASON_LABELS[reason as LiftedReason] : 'Masquage levé';
}

/** Masquage conservatoire sans décision depuis plus de 72 h (« En retard » dans la file). */
export function isProvisionalHideOverdue(
  item: { provisional: boolean; hiddenAt: string | null },
  now: number = Date.now(),
): boolean {
  if (!item.provisional || !item.hiddenAt) return false;
  const at = Date.parse(item.hiddenAt);
  return Number.isFinite(at) && now - at > PROVISIONAL_HIDE_DECISION_HOURS * 3600 * 1000;
}

/** Libellé d'une cible : type, et champ pour un texte de la fiche (« Texte de la fiche · Description »). */
export function targetLabel(target: { kind: string; key: string }): string {
  const base = targetKindLabel(target.kind);
  const field = target.kind === 'restaurant_text' ? RESTAURANT_TEXT_FIELD_LABELS[target.key] : undefined;
  return field ? `${base} · ${field}` : base;
}

// ─── Contestations (lot 3, art. 20 DSA) ──────────────────────────────────────────

export const APPEAL_ROLE_LABELS: Record<AppealRole, string> = {
  author: 'Auteur du contenu',
  reporter: 'Signaleur',
};

export function appealRoleLabel(role: string): string {
  return role === 'author' || role === 'reporter' ? APPEAL_ROLE_LABELS[role] : 'Rôle inconnu';
}

export const APPEAL_CHANNEL_LABELS: Record<AppealChannel, string> = {
  app: 'Depuis l’app',
  email: 'Lien de l’e-mail',
};

/** Choix de l'issue, selon le rôle du contestataire. */
export function appealOutcomeLabel(role: AppealRole, outcome: AppealOutcome): string {
  if (role === 'author') return outcome === 'upheld' ? 'Maintenir le masquage' : 'Annuler : rétablir le contenu';
  return outcome === 'upheld' ? 'Maintenir le rejet' : 'Annuler : masquer le contenu';
}

/** Délai au-delà duquel une contestation ouverte est « En retard » (cloche : critique). */
export const APPEAL_CRITICAL_DAYS = 7;

export function isAppealOverdue(item: { status: string; createdAt: string }, now: number = Date.now()): boolean {
  if (item.status !== 'open') return false;
  const at = Date.parse(item.createdAt);
  return Number.isFinite(at) && now - at > APPEAL_CRITICAL_DAYS * 24 * 3600 * 1000;
}

/** Case exigée quand l'admin a pris la décision contestée (confirmation journalisée par la base). */
export const SAME_ADMIN_CONFIRMATION =
  'Je suis seul à pouvoir réexaminer cette décision : je la revois moi-même, sans parti pris.';

/**
 * Erreur de saisie d'une décision sur contestation, ou null. Miroir de admin_decide_appeal :
 * auteur + maintenue : fondement et précision facultatifs (repris de la décision contestée) ;
 * auteur + annulée : ni fondement ni précision ; signaleur + maintenue : ni l'un ni l'autre ;
 * signaleur + annulée (le contenu est masqué) : fondement et précision obligatoires.
 * Signaleur : motivation pour le signaleur obligatoire (10 à 2 000 caractères) ; jamais pour
 * l'auteur (refusée par la base).
 */
export function appealDecisionError(
  role: AppealRole,
  outcome: AppealOutcome,
  input: { statement: string; ground: ModerationGround | null; groundDetail: string; reporterStatement?: string },
): string | null {
  const statementInvalid = statementError(input.statement);
  if (statementInvalid) return statementInvalid;
  const detail = input.groundDetail.trim();
  if (role === 'author' && outcome === 'overturned' && (input.ground || detail)) {
    return "Une décision annulée n'a pas de fondement.";
  }
  if (role === 'reporter' && outcome === 'upheld' && (input.ground || detail)) {
    return "Un rejet n'a ni fondement ni sanction.";
  }
  if (role === 'reporter' && outcome === 'overturned') {
    if (!input.ground) return 'Choisissez le fondement de la décision.';
    return groundDetailError(detail) ?? reporterStatementError(input.reporterStatement ?? '');
  }
  if (detail.length > GROUND_DETAIL_MAX_LENGTH) {
    return `Précision du fondement : ${GROUND_DETAIL_MAX_LENGTH} caractères au plus.`;
  }
  if (role === 'reporter') return reporterStatementError(input.reporterStatement ?? '');
  return null;
}

/** Motivation pour le signaleur : entre 10 et 2 000 caractères (après nettoyage), ou null. */
export function reporterStatementError(reporterStatement: string): string | null {
  const length = reporterStatement.trim().length;
  if (length < REPORTER_STATEMENT_MIN_LENGTH || length > REPORTER_STATEMENT_MAX_LENGTH) {
    return 'Motivation pour le signaleur : entre 10 et 2 000 caractères.';
  }
  return null;
}

export function appealDecisionToast(r: {
  decisionOutcome: string;
  sanctionLifted: boolean;
  filesFailed: number;
  filesDeferred: number;
  appellantsNotified: number;
  reportersNotified: number;
}): string {
  const head = r.decisionOutcome === 'restored'
    ? `Contenu rétabli${r.sanctionLifted ? ', sanction levée' : ''}.`
    : r.sanctionLifted ? 'Décision enregistrée, sanction levée.' : 'Décision enregistrée.';
  const reporters = r.reportersNotified > 0
    ? `, ${r.reportersNotified > 1 ? `${r.reportersNotified} signaleurs prévenus` : '1 signaleur prévenu'}`
    : '';
  const notice = r.appellantsNotified > 0
    ? `Contestataire prévenu${reporters}.`
    : 'Contestataire non prévenu : e-mail repris automatiquement.';
  const pending = r.filesFailed + r.filesDeferred;
  return join(head, notice, pending > 0 ? `${files(pending)} à reprendre.` : '');
}

/**
 * Libellé d'une capture absente : sans signalement, le masquage n'en a pas ; avec signalement,
 * la capture a été effacée à l'issue de sa durée de conservation (13 mois, lot 4).
 */
export function captureEmptyLabel(reportCount: number): string {
  return reportCount > 0
    ? "Capture effacée à l'issue de la durée de conservation."
    : 'Pas de capture (masquage sans signalement).';
}
