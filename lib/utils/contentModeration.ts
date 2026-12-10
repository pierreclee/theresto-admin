// Libellés et modèles de la modération des contenus (DSA), sans dépendance serveur.
// Contrat : docs/features/content-moderation.md du dépôt theresto_app. Les 14 motifs sont
// copiés de supabase/functions/_shared/content-report-reasons.json (codes, familles,
// priorités) et de ContentReportReason (libellés, Dart) ; contentModerationUtils.test.ts
// compare la copie à une liste figée : un motif ajouté dans l'app s'ajoute ici.
import type {
  HeldFileState,
  ModerationGround,
  ModerationSanction,
  ReasonFamily,
  ReportPriority,
  ReportReason,
  TargetKind,
} from '@/lib/types/contentModeration';

/** Taille d'une page des onglets (admin_moderation_queue, « À revoir »). */
export const MODERATION_PAGE_SIZE = 25;

/** Bornes de la saisie d'une décision (mêmes que admin_decide_moderation). */
export const STATEMENT_MIN_LENGTH = 10;
export const STATEMENT_MAX_LENGTH = 4000;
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

/** Référence affichée d'un signalement ou d'une décision (8 premiers caractères en majuscules). */
export const moderationReference = (id: string) => id.slice(0, 8).toUpperCase();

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
