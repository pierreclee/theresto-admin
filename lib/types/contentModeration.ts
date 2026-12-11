// Modération des contenus (DSA), lot 2b : page /moderation de theresto-admin.
// Contrat : docs/features/content-moderation.md (§12 à §23) du dépôt theresto_app ; RPC de la
// migration 20261224100000_content_moderation.sql, Edge Function content-moderation.
// Jamais l'identité d'un signaleur hors de ReporterIdentity (RPC journalisée, bouton
// « Voir l'identité ») ; aucun texte ni identité dans une liste.

/** Types de contenu signalables (CHECK de content_reports, TARGET_KINDS de l'app). */
export type TargetKind =
  | 'review'
  | 'review_photo'
  | 'review_reply'
  | 'message'
  | 'restaurant_text'
  | 'restaurant_photo'
  | 'dish'
  | 'dish_photo'
  | 'offer';

/** Motifs de signalement (content-report-reasons.json de l'app, même ordre). */
export type ReportReason =
  | 'hate'
  | 'harassment'
  | 'sexual'
  | 'child_safety'
  | 'terrorism_violence'
  | 'defamation'
  | 'personal_data'
  | 'ip_infringement'
  | 'fraud'
  | 'fake_review'
  | 'spam'
  | 'off_topic'
  | 'misleading'
  | 'other';

/** Famille d'un motif ; aussi le fondement d'une décision « masqué ». */
export type ReasonFamily = 'illegal' | 'terms';
export type ModerationGround = ReasonFamily;
export type ReportPriority = 'urgent' | 'normal';

/** `restored` : contenu rétabli par une décision sur contestation (lot 3). */
export type ModerationOutcome = 'hidden' | 'rejected' | 'restored';
export type ModerationSanction = 'none' | 'user_warning' | 'user_suspended' | 'user_banned' | 'restaurant_suspended';

/** Onglets servis par admin_moderation_queue (« À revoir » : listModeratedChanges). */
export type ModerationQueueTab = 'open' | 'history';

/** Cible d'un signalement : `key` vide sauf texte (champ) ou photo (URL) de la fiche. */
export interface ModerationTargetRef {
  kind: TargetKind;
  id: string;
  key: string;
}

/** Ligne de l'onglet « À traiter » : une cible, sans texte ni identité. */
export interface QueueItem {
  target: ModerationTargetRef;
  restaurantId: string | null;
  /** NULL si le restaurant est anonymisé (clôture). */
  restaurantName: string | null;
  /** Signalements ouverts ; 0 pour un masquage conservatoire sans signalement ouvert. */
  reportCount: number;
  oldestAt: string;
  newestAt: string;
  reasons: string[];
  families: string[];
  urgent: boolean;
  /** Masquage actif (conservatoire ou décidé). */
  masked: boolean;
  provisional: boolean;
  hiddenAt: string | null;
}

/** Ligne de l'onglet « Historique » : une décision. */
export interface HistoryItem {
  decisionId: string;
  target: ModerationTargetRef;
  restaurantId: string | null;
  restaurantName: string | null;
  /** 'hidden' | 'rejected' | 'restored' (contenu rétabli après contestation). */
  outcome: string;
  ground: string | null;
  groundDetail: string | null;
  sanction: string;
  provisionalHiddenAt: string | null;
  hasAuthor: boolean;
  /** Décision « masqué » sur un contenu déjà supprimé : rien n'a été masqué. */
  targetGone: boolean;
  decidedByEmail: string | null;
  createdAt: string;
  reportCount: number;
}

export interface Page<T> {
  total: number;
  items: T[];
}

/** Élément « À revoir » : masquage levé par une modification du restaurant, pas encore vu. */
export interface ModeratedChangeItem {
  moderatedContentId: string;
  target: ModerationTargetRef;
  restaurantId: string | null;
  restaurantName: string | null;
  provisional: boolean;
  hasDecision: boolean;
  hiddenAt: string;
  liftedAt: string;
}

/** États d'un fichier en quarantaine (moderated_contents.held_files). */
export type HeldFileState =
  | 'pending'
  | 'held'
  | 'restore_pending'
  | 'restored'
  | 'delete_pending'
  | 'deleted'
  | 'failed';

export interface HeldFile {
  bucket: string;
  path: string;
  heldPath: string | null;
  state: HeldFileState | string;
  attempts: number | null;
  /** `delete_pending` : état précédent (où supprimer l'objet). */
  was: string | null;
}

/** Motif de levée d'un masquage (moderated_contents.lifted_reason). */
export type LiftedReason = 'rejected' | 'changed' | 'erased' | 'restored';

/**
 * Fichier encore à traiter d'un masquage LEVÉ de la cible (`pending_files` de la fiche) : états non
 * finaux seulement (`pending`, `restore_pending`, `delete_pending`, `failed`), jamais held_value.
 */
export interface PendingFile extends HeldFile {
  moderatedContentId: string;
  liftedReason: LiftedReason | string;
}

export interface TargetMasking {
  moderatedContentId: string;
  provisional: boolean;
  hiddenAt: string;
  decisionId: string | null;
  heldFiles: HeldFile[];
}

/** Signalement de la fiche, sans identité du signaleur. */
export interface TargetReport {
  id: string;
  reason: string;
  family: string;
  priority: string;
  explanation: string | null;
  channel: string;
  createdAt: string;
  status: string;
  decisionId: string | null;
  /** Capture prise par la base au signalement (texte, URL d'image, date…). */
  snapshot: Record<string, unknown> | null;
}

export interface TargetDecision {
  decisionId: string;
  outcome: string;
  ground: string | null;
  groundDetail: string | null;
  /** Exposé des motifs ; null : effacé à l'issue de sa durée de conservation (lot 4). */
  statement: string | null;
  sanction: string;
  provisionalHiddenAt: string | null;
  targetGone: boolean;
  targetSide: string | null;
  decidedByEmail: string | null;
  createdAt: string;
  reportCount: number;
}

/** Un des 5 messages qui précèdent un message signalé. */
export interface ConversationMessage {
  id: string;
  side: string;
  text: string;
  hasAttachment: boolean;
  deletedForAll: boolean;
  moderated: boolean;
  createdAt: string;
}

/** Fiche d'une cible (admin_moderation_target, journalisée par la RPC). */
export interface TargetDetail {
  target: ModerationTargetRef;
  restaurant: { id: string; name: string | null } | null;
  /** Compte auteur (jamais un compte effacé) ; null : sanctions du compte impossibles. */
  authorUserId: string | null;
  /** 'client' | 'restaurant' | null. */
  side: string | null;
  exists: boolean;
  online: boolean;
  /** Contenu actuel, ou valeur mise de côté s'il est masqué (mêmes clés que la capture). */
  content: Record<string, unknown> | null;
  /** NULL sans signalement. */
  changedSinceCapture: boolean | null;
  masking: TargetMasking | null;
  /** Fichiers encore à traiter des masquages levés (plus récent d'abord) ; [] sinon. */
  pendingFiles: PendingFile[];
  reports: TargetReport[];
  openReportCount: number;
  /** Affichage seulement ; la décision se fait avec expectedToken. */
  expectedLastReportAt: string | null;
  /** Jeton de concurrence, texte renvoyé TEL QUEL à decideModeration (jamais converti en date). */
  expectedToken: string;
  decisions: TargetDecision[];
  conversation: ConversationMessage[];
}

/** Identité d'un signaleur (admin_moderation_reporter_identity, journalisée). */
export interface ReporterIdentity {
  reportId: string;
  reporterUserId: string | null;
  reporterName: string | null;
  reporterEmail: string | null;
  channel: string;
}

/** Saisie d'une décision. Rejet : ni fondement, ni précision, ni sanction. */
export interface DecisionInput {
  outcome: ModerationOutcome;
  ground: ModerationGround | null;
  /** Catégorie d'illicéité ou article des CGU (1 à 200 caractères), obligatoire pour « masqué ». */
  groundDetail: string | null;
  /** Exposé des motifs, 10 à 4 000 caractères. */
  statement: string;
  sanction: ModerationSanction;
}

export interface ProvisionalHideResult {
  moderatedContentId: string | null;
  hiddenAt: string | null;
  filesHeld: number;
  filesFailed: number;
  filesDeferred: number;
}

export interface DecideResult {
  decisionId: string;
  outcome: ModerationOutcome;
  sanction: string;
  targetGone: boolean;
  moderatedContentId: string | null;
  filesHeld: number;
  filesRestored: number;
  filesFailed: number;
  filesDeferred: number;
  authorNotified: boolean;
  reportersNotified: number;
}

export interface RetryHeldFilesResult {
  contents: number;
  filesDone: number;
  filesFailed: number;
  filesDeferred: number;
  noticesSent: number;
  /** Issues de contestation envoyées (lot 3). */
  appealNoticesSent: number;
}

/**
 * Fichier d'une cible à voir (action `viewFile`) : `path` = chemin d'origine d'un fichier mis de
 * côté (`HeldFile.path`) ; absent : premier fichier mis de côté, sinon fichier actuel du contenu.
 */
export interface ViewModerationFileInput extends ModerationTargetRef {
  path?: string | null;
}

/** URL signée de 60 s (journalisée par la base) : ouverte aussitôt, jamais gardée ni partagée. */
export interface ModerationFileUrl {
  url: string;
  expiresIn: number;
}

export interface AckModeratedChangeResult {
  moderatedContentId: string;
  changeReviewedAt: string | null;
}

/** Réponse de listModerationQueue, selon l'onglet demandé. */
export type ModerationQueuePage =
  | ({ tab: 'open' } & Page<QueueItem>)
  | ({ tab: 'history' } & Page<HistoryItem>);

export interface ModerationQueueInput {
  tab: ModerationQueueTab;
  /** Page à partir de 1 (MODERATION_PAGE_SIZE lignes). */
  page: number;
  kind?: TargetKind | null;
  restaurantId?: string | null;
  /** Onglet `history` seulement : décisions de ce résultat (NULL : toutes ; `restored` : rétablies). */
  outcome?: ModerationOutcome | null;
}

/** Décision complète transmise à decideModeration. */
export interface DecideModerationInput extends ModerationTargetRef, DecisionInput {
  /** expected_token de la fiche (getModerationTarget), renvoyé tel quel. */
  expectedToken: string;
}

// ─── Contestations (lot 3, art. 20 DSA) ──────────────────────────────────────
// RPC admin_moderation_appeals (sans texte ni identité, sans journal) et admin_moderation_appeal
// (journalisée : view_moderation_appeal) ; décision par l'Edge Function content-moderation
// (action decideAppeal). Jamais l'adresse ni le compte du contestataire.

export type AppealRole = 'author' | 'reporter';
export type AppealStatus = 'open' | 'decided';
export type AppealOutcome = 'upheld' | 'overturned';
export type AppealChannel = 'app' | 'email';

/** Ligne de l'onglet « Contestations » : ni explication ni adresse. */
export interface AppealListItem {
  appealId: string;
  decisionId: string;
  target: ModerationTargetRef;
  restaurantId: string | null;
  restaurantName: string | null;
  role: AppealRole;
  channel: AppealChannel;
  status: AppealStatus;
  createdAt: string;
  decidedAt: string | null;
  decisionOutcome: ModerationOutcome;
  decisionSanction: string;
  finalOutcome: ModerationOutcome | null;
}

/** Fiche d'une contestation (admin_moderation_appeal, journalisée). */
export interface AppealDetail {
  appeal: {
    id: string;
    role: AppealRole;
    channel: AppealChannel;
    status: AppealStatus;
    /** Explication de la personne ; null : effacée à l'issue de sa durée de conservation (lot 4). */
    explanation: string | null;
    createdAt: string;
    decidedAt: string | null;
    finalDecisionId: string | null;
    finalOutcome: ModerationOutcome | null;
    finalStatement: string | null;
    /** Motivation envoyée au signaleur (contestation d'un signaleur traitée ; null sinon). */
    finalReporterStatement: string | null;
    finalSanctionLifted: boolean;
  };
  decision: {
    id: string;
    outcome: ModerationOutcome;
    ground: ModerationGround | null;
    groundDetail: string | null;
    /** Exposé des motifs ; null : effacé à l'issue de sa durée de conservation (lot 4). */
    statement: string | null;
    sanction: string;
    /** Sanction encore en vigueur : levée possible (case « Lever la sanction »). */
    sanctionActive: boolean;
    targetGone: boolean;
    reportCount: number;
    /** Décision elle-même rendue sur une contestation (id de cette contestation). */
    appealOf: string | null;
    provisionalHiddenAt: string | null;
    decidedByEmail: string | null;
    createdAt: string;
  };
  target: ModerationTargetRef;
  restaurant: { id: string; name: string | null } | null;
  masking: { moderatedContentId: string; active: boolean; liftedReason: string | null; hiddenAt: string } | null;
  /** Autres contestations ouvertes sur la même décision (signaleurs), tranchées en même temps. */
  otherOpenAppeals: number;
  /** L'admin de la session a pris la décision contestée : case de confirmation exigée. */
  sameAdmin: boolean;
}

/** Saisie d'une décision sur contestation (`role` : celui de la fiche, pour les règles de saisie). */
export interface DecideAppealInput {
  appealId: string;
  role: AppealRole;
  outcome: AppealOutcome;
  ground: ModerationGround | null;
  groundDetail: string;
  statement: string;
  /** Motivation envoyée au signaleur : obligatoire sur sa contestation, ignorée pour l'auteur. */
  reporterStatement?: string;
  liftSanction: boolean;
  sameAdminConfirmed: boolean;
}

export interface DecideAppealResult {
  decisionId: string;
  decisionOutcome: ModerationOutcome;
  role: AppealRole;
  sanctionLifted: boolean;
  sameAdmin: boolean;
  targetGone: boolean;
  moderatedContentId: string | null;
  filesHeld: number;
  filesRestored: number;
  filesFailed: number;
  filesDeferred: number;
  appellantsNotified: number;
  authorNotified: boolean;
  reportersNotified: number;
}
