/**
 * Modération des contenus (DSA), lot 2b : libellés et exposé des motifs prérempli.
 * Les motifs sont une copie de supabase/functions/_shared/content-report-reasons.json (dépôt
 * theresto_app) et des libellés de ContentReportReason (Dart) : la liste figée ci-dessous est
 * celle de l'app au 2026-12-10. Un motif ajouté dans l'app s'ajoute aux deux.
 */
import {
  captureEmptyLabel,
  GROUND_DETAIL_MAX_LENGTH,
  REPORT_REASONS,
  SANCTION_LABELS,
  SANCTIONS,
  STATEMENT_MAX_LENGTH,
  STATEMENT_MIN_LENGTH,
  TARGET_KIND_LABELS,
  TARGET_KINDS,
  defaultGroundDetail,
  groundDetailError,
  heldFileStateLabel,
  moderationReference,
  openReportsLabel,
  reportReasonLabel,
  sanctionLabel,
  statementError,
  statementTemplate,
  targetKindLabel,
} from '@/lib/utils/contentModeration';

// content-report-reasons.json (codes, familles, priorités) + libellés de content_report_reason.dart.
const FROZEN_REASONS = [
  ['hate', 'illegal', 'normal', 'Haine ou discrimination'],
  ['harassment', 'illegal', 'normal', 'Harcèlement ou menace'],
  ['sexual', 'illegal', 'normal', 'Contenu sexuel'],
  ['child_safety', 'illegal', 'urgent', 'Atteinte aux mineurs'],
  ['terrorism_violence', 'illegal', 'urgent', 'Terrorisme ou apologie de la violence'],
  ['defamation', 'illegal', 'normal', 'Diffamation ou injure'],
  ['personal_data', 'illegal', 'normal', "Données personnelles d'un tiers"],
  ['ip_infringement', 'illegal', 'normal', "Contrefaçon ou droit d'auteur"],
  ['fraud', 'illegal', 'normal', 'Arnaque ou fraude'],
  ['fake_review', 'terms', 'normal', 'Faux avis ou avis non authentique'],
  ['spam', 'terms', 'normal', 'Spam ou publicité'],
  ['off_topic', 'terms', 'normal', 'Hors sujet'],
  ['misleading', 'terms', 'normal', 'Information trompeuse (fiche, carte, prix)'],
  ['other', 'terms', 'normal', 'Autre'],
];

describe('motifs', () => {
  it('copie exacte de la liste de l app (ordre, famille, priorité, libellé)', () => {
    expect(REPORT_REASONS.map((r) => [r.reason, r.family, r.priority, r.label])).toEqual(FROZEN_REASONS);
  });

  it('libellé d un motif, repli pour un motif inconnu', () => {
    expect(reportReasonLabel('defamation')).toBe('Diffamation ou injure');
    expect(reportReasonLabel('nope')).toBe('Motif inconnu');
  });
});

describe('types de contenu', () => {
  it('les 9 types du CHECK de content_reports, avec leur libellé', () => {
    expect(TARGET_KINDS).toEqual([
      'review', 'review_photo', 'review_reply', 'message', 'restaurant_text', 'restaurant_photo', 'dish', 'dish_photo', 'offer',
    ]);
    expect(TARGET_KINDS.map((k) => TARGET_KIND_LABELS[k])).toEqual([
      'Avis', "Photo d'un avis", 'Réponse du restaurant', 'Message', 'Texte de la fiche', 'Photo de la fiche', 'Plat',
      "Photo d'un plat", 'Offre',
    ]);
    expect(targetKindLabel('autre')).toBe('Contenu');
  });
});

describe('sanctions et états', () => {
  it('une étiquette par sanction du contrat', () => {
    expect(SANCTIONS).toEqual(['none', 'user_warning', 'user_suspended', 'user_banned', 'restaurant_suspended']);
    for (const s of SANCTIONS) expect(SANCTION_LABELS[s].length).toBeGreaterThan(3);
    expect(sanctionLabel('user_banned')).toBe('Bannissement du compte auteur');
    expect(sanctionLabel('x')).toBe('Sanction inconnue');
  });

  it('états des fichiers en quarantaine', () => {
    expect(heldFileStateLabel('failed')).toBe('En échec');
    expect(heldFileStateLabel('held')).toBe('En quarantaine');
    expect(heldFileStateLabel('x')).toBe('État inconnu');
  });

  it('signalements ouverts : accord', () => {
    expect([0, 1, 2, 5].map(openReportsLabel)).toEqual(['0 ouvert', '1 ouvert', '2 ouverts', '5 ouverts']);
  });

  it('référence : 8 premiers caractères en majuscules', () => {
    expect(moderationReference('abcdef12-3456-4789-8abc-def012345678')).toBe('ABCDEF12');
  });
});

describe('exposé des motifs prérempli', () => {
  const inBounds = (text: string) => text.length >= STATEMENT_MIN_LENGTH && text.length <= STATEMENT_MAX_LENGTH;

  it('contenu illicite : catégorie du motif, contraire à la loi', () => {
    expect(statementTemplate('defamation', 'illegal')).toBe(
      'Ce contenu a été masqué car il constitue une diffamation ou une injure (Diffamation ou injure), contraire à la loi.',
    );
  });

  it('contenu illicite : la catégorie saisie remplace celle du motif', () => {
    expect(statementTemplate('hate', 'illegal', '  Injure publique à caractère racial ')).toBe(
      'Ce contenu a été masqué car il constitue un contenu haineux ou discriminatoire (Injure publique à caractère racial), contraire à la loi.',
    );
  });

  it('règles : article saisi (préfixe « article » retiré) et règle du motif', () => {
    expect(statementTemplate('fake_review', 'terms', 'Article 13.4')).toBe(
      "Ce contenu a été masqué car il contrevient à l'article 13.4 de nos conditions d'utilisation : "
        + "un avis doit refléter une expérience réelle et personnelle dans l'établissement.",
    );
    expect(statementTemplate('spam', 'terms')).toBe(
      "Ce contenu a été masqué car il contrevient à nos conditions d'utilisation : "
        + 'la publicité, les messages répétitifs et le spam sont interdits.',
    );
  });

  it('fondement différent de la famille du motif, ou sans motif : modèle générique', () => {
    expect(statementTemplate('spam', 'illegal')).toBe('Ce contenu a été masqué car il constitue un contenu illicite, contraire à la loi.');
    expect(statementTemplate('hate', 'terms')).toMatch(/contrevient à nos conditions d'utilisation : les contenus publiés doivent respecter la loi/);
    expect(statementTemplate(null, 'terms')).toMatch(/^Ce contenu a été masqué car il contrevient/);
  });

  it('chaque motif et chaque fondement donne un exposé dans les bornes', () => {
    for (const { reason } of REPORT_REASONS) {
      for (const ground of ['illegal', 'terms'] as const) {
        expect(inBounds(statementTemplate(reason, ground))).toBe(true);
        expect(statementError(statementTemplate(reason, ground))).toBeNull();
      }
    }
  });

  it('précision proposée : catégorie d un motif illicite seulement', () => {
    expect(defaultGroundDetail('fraud', 'illegal')).toBe('Arnaque ou fraude');
    expect(defaultGroundDetail('fraud', 'terms')).toBe('');
    expect(defaultGroundDetail('spam', 'illegal')).toBe('');
    expect(defaultGroundDetail(null, 'illegal')).toBe('');
  });
});

describe('validation de la saisie', () => {
  it('exposé des motifs : 10 à 4 000 caractères (espaces de bord ignorés)', () => {
    expect(statementError('  court   ')).not.toBeNull();
    expect(statementError('x'.repeat(STATEMENT_MAX_LENGTH + 1))).not.toBeNull();
    expect(statementError('Exposé suffisant.')).toBeNull();
  });

  it('précision du fondement : obligatoire, 200 caractères au plus', () => {
    expect(groundDetailError('   ')).toMatch(/^Précisez le fondement/);
    expect(groundDetailError(null)).not.toBeNull();
    expect(groundDetailError('x'.repeat(GROUND_DETAIL_MAX_LENGTH + 1))).toMatch(/200 caractères au plus/);
    expect(groundDetailError('Article 13.4')).toBeNull();
  });
});

import {
  canSuspendRestaurant,
  decisionToast,
  FILES_RETRY_NOTE,
  isProvisionalHideOverdue,
  liftedReasonLabel,
  showFilesRetry,
  defaultGround,
  mainReportReason,
  moderationTabFromParam,
  OUTCOME_FILTER_PARAMS,
  outcomeFilterFromParam,
  provisionalHideToast,
  retryHeldFilesToast,
  targetLabel,
} from '@/lib/utils/contentModeration';

describe('toasts des écritures', () => {
  const decided = { outcome: 'hidden', targetGone: false, filesDeferred: 0, filesFailed: 0, authorNotified: false, reportersNotified: 0 };
  it('décision : fichiers déplacés plus tard ou en échec, personnes prévenues', () => {
    expect(decisionToast(decided)).toBe('Décision enregistrée.');
    expect(decisionToast({ ...decided, filesDeferred: 1 })).toBe(`Décision enregistrée. 1 fichier en attente. ${FILES_RETRY_NOTE}`);
    expect(decisionToast({ ...decided, filesFailed: 2, authorNotified: true, reportersNotified: 3 }))
      .toBe(`Décision enregistrée. 2 fichiers en échec. ${FILES_RETRY_NOTE} Auteur prévenu. 3 signaleurs prévenus.`);
    expect(FILES_RETRY_NOTE).toBe(
      'Les fichiers seront repris automatiquement dans quelques minutes, ou utilisez « Reprendre » sur la page Modération.');
    expect(decisionToast({ ...decided, targetGone: true })).toMatch(/déjà supprimé/);
  });
  it('masquage conservatoire et reprise', () => {
    expect(provisionalHideToast({ filesDeferred: 0, filesFailed: 0 })).toBe('Contenu masqué à titre conservatoire.');
    expect(retryHeldFilesToast({ filesDone: 0, filesFailed: 0, filesDeferred: 0, noticesSent: 0 })).toBe('Rien à reprendre.');
    expect(retryHeldFilesToast({ filesDone: 2, filesFailed: 0, filesDeferred: 0, noticesSent: 1 }))
      .toBe('Reprise faite. 2 fichiers traités. 1 e-mail envoyé.');
    expect(retryHeldFilesToast({ filesDone: 1, filesFailed: 1, filesDeferred: 2, noticesSent: 3 }))
      .toBe(`Reprise faite. 1 fichier traité. 2 fichiers en attente. 1 fichier en échec. ${FILES_RETRY_NOTE} 3 e-mails envoyés.`);
    expect(retryHeldFilesToast({ filesDone: 0, filesFailed: 0, filesDeferred: 0, noticesSent: 0, appealNoticesSent: 1 }))
      .toBe('Reprise faite. 1 issue de contestation envoyée.');
    expect(retryHeldFilesToast({ filesDone: 0, filesFailed: 0, filesDeferred: 0, noticesSent: 1, appealNoticesSent: 2 }))
      .toBe('Reprise faite. 1 e-mail envoyé. 2 issues de contestation envoyées.');
    expect(provisionalHideToast({ filesDeferred: 0, filesFailed: 1 }))
      .toBe(`Contenu masqué à titre conservatoire. 1 fichier en échec. ${FILES_RETRY_NOTE}`);
  });
});

describe('page et fiche', () => {
  it('onglet tiré de ?onglet=', () => {
    expect(moderationTabFromParam('revoir')).toBe('review');
    expect(moderationTabFromParam('historique')).toBe('history');
    expect(moderationTabFromParam(null)).toBe('open');
    expect(moderationTabFromParam('autre')).toBe('open');
  });
  it('motif principal (ouverts d’abord) et fondement proposé', () => {
    const reports = [
      { reason: 'spam', status: 'decided' },
      { reason: 'defamation', status: 'open' },
      { reason: 'spam', status: 'decided' },
    ];
    expect(mainReportReason(reports)).toBe('defamation');
    expect(mainReportReason([])).toBeNull();
    expect(defaultGround('defamation')).toBe('illegal');
    expect(defaultGround('spam')).toBe('terms');
    expect(defaultGround(null)).toBe('terms');
  });
  it('suspension du restaurant : contenu du restaurant seulement (admin_decide_moderation)', () => {
    expect(canSuspendRestaurant({ side: 'restaurant', restaurant: { id: 'r' } })).toBe(true);
    expect(canSuspendRestaurant({ side: 'client', restaurant: { id: 'r' } })).toBe(false);
    expect(canSuspendRestaurant({ side: 'restaurant', restaurant: null })).toBe(false);
    expect(canSuspendRestaurant({ side: null, restaurant: { id: 'r' } })).toBe(false);
  });
  it('libellé d’un texte de la fiche', () => {
    expect(targetLabel({ kind: 'restaurant_text', key: 'description' })).toBe('Texte de la fiche · Description');
    expect(targetLabel({ kind: 'review', key: '' })).toBe('Avis');
  });
});

describe('reprise et retard', () => {
  const NOW = Date.parse('2026-12-10T12:00:00Z');
  const hours = (h: number) => new Date(NOW - h * 3600 * 1000).toISOString();

  it('« En retard » : masquage conservatoire de plus de 72 h seulement', () => {
    expect(isProvisionalHideOverdue({ provisional: true, hiddenAt: hours(73) }, NOW)).toBe(true);
    expect(isProvisionalHideOverdue({ provisional: true, hiddenAt: hours(71) }, NOW)).toBe(false);
    expect(isProvisionalHideOverdue({ provisional: false, hiddenAt: hours(100) }, NOW)).toBe(false);
    expect(isProvisionalHideOverdue({ provisional: true, hiddenAt: null }, NOW)).toBe(false);
  });

  it('reprise sur la fiche : seulement un fichier non final (masquage actif ou levé)', () => {
    const file = (state: string) => ({ state });
    for (const state of ['pending', 'restore_pending', 'delete_pending', 'failed']) {
      expect(showFilesRetry({ masking: { heldFiles: [file(state)] }, pendingFiles: [] })).toBe(true);
    }
    expect(showFilesRetry({ masking: { heldFiles: [file('held')] }, pendingFiles: [] })).toBe(false);
    expect(showFilesRetry({ masking: null, pendingFiles: [] })).toBe(false);
    // Rejet : masquage levé, fichier à remettre en place rendu par pending_files.
    expect(showFilesRetry({ masking: null, pendingFiles: [file('restore_pending')] })).toBe(true);
  });

  it('motif de levée d un masquage', () => {
    expect(liftedReasonLabel('rejected')).toBe('Masquage conservatoire rejeté');
    expect(liftedReasonLabel('changed')).toBe('Contenu modifié par le restaurant');
    expect(liftedReasonLabel('erased')).toBe('Contenu effacé ou supprimé');
    expect(liftedReasonLabel('autre')).toBe('Masquage levé');
  });
});

describe('filtre de l’historique par résultat', () => {
  it('?resultat=masque|rejete ↔ hidden|rejected ; autre valeur : toutes', () => {
    expect(outcomeFilterFromParam('masque')).toBe('hidden');
    expect(outcomeFilterFromParam('rejete')).toBe('rejected');
    expect(outcomeFilterFromParam('restored')).toBeNull();
    expect(outcomeFilterFromParam(null)).toBeNull();
    expect(OUTCOME_FILTER_PARAMS).toEqual({ hidden: 'masque', rejected: 'rejete', restored: 'retabli' });
  });
});

import {
  APPEAL_CHANNEL_LABELS,
  appealDecisionError,
  appealDecisionToast,
  appealOutcomeLabel,
  appealRoleLabel,
  isAppealOverdue,
  MODERATION_TAB_PARAMS,
  OUTCOME_FILTER_LABELS,
  outcomeLabel,
} from '@/lib/utils/contentModeration';

describe('contestations (lot 3)', () => {
  it('onglet et filtre « Rétablis »', () => {
    expect(moderationTabFromParam('contestations')).toBe('appeals');
    expect(MODERATION_TAB_PARAMS.appeals).toBe('contestations');
    expect(outcomeFilterFromParam('retabli')).toBe('restored');
    expect(OUTCOME_FILTER_LABELS.restored).toBe('Rétablis');
    expect(outcomeLabel('restored')).toBe('Rétabli');
    expect(liftedReasonLabel('restored')).toBe('Rétabli après contestation');
  });

  it('libellés', () => {
    expect(appealRoleLabel('author')).toBe('Auteur du contenu');
    expect(appealRoleLabel('reporter')).toBe('Signaleur');
    expect(APPEAL_CHANNEL_LABELS.email).toBe('Lien de l’e-mail');
    expect(appealOutcomeLabel('author', 'upheld')).toBe('Maintenir le masquage');
    expect(appealOutcomeLabel('author', 'overturned')).toBe('Annuler : rétablir le contenu');
    expect(appealOutcomeLabel('reporter', 'upheld')).toBe('Maintenir le rejet');
    expect(appealOutcomeLabel('reporter', 'overturned')).toBe('Annuler : masquer le contenu');
  });

  it('règles de saisie (miroir de admin_decide_appeal)', () => {
    const base = { statement: 'Motivation suffisante.', ground: null, groundDetail: '' };
    expect(appealDecisionError('author', 'overturned', base)).toBeNull();
    expect(appealDecisionError('author', 'upheld', base)).toBeNull();
    expect(appealDecisionError('author', 'upheld', { ...base, ground: 'terms', groundDetail: 'CGU 10.3' })).toBeNull();
    expect(appealDecisionError('author', 'upheld', { ...base, groundDetail: 'x'.repeat(201) }))
      .toBe('Précision du fondement : 200 caractères au plus.');
    expect(appealDecisionError('author', 'overturned', { ...base, ground: 'terms' })).toBe("Une décision annulée n'a pas de fondement.");
    expect(appealDecisionError('reporter', 'overturned', base)).toBe('Choisissez le fondement de la décision.');
    expect(appealDecisionError('reporter', 'overturned', { ...base, ground: 'terms' }))
      .toBe('Précisez le fondement : catégorie de contenu illicite ou article des conditions.');
    const why = 'Votre signalement est retenu après réexamen.';
    expect(appealDecisionError('reporter', 'overturned', { ...base, ground: 'terms', groundDetail: 'CGU 10.3', reporterStatement: why })).toBeNull();
    expect(appealDecisionError('reporter', 'upheld', { ...base, ground: 'terms' })).toBe("Un rejet n'a ni fondement ni sanction.");
    expect(appealDecisionError('reporter', 'upheld', { ...base, reporterStatement: why })).toBeNull();
    // Motivation pour le signaleur : obligatoire sur sa contestation, 10 à 2 000 caractères.
    const reporterError = 'Motivation pour le signaleur : entre 10 et 2 000 caractères.';
    expect(appealDecisionError('reporter', 'upheld', base)).toBe(reporterError);
    expect(appealDecisionError('reporter', 'upheld', { ...base, reporterStatement: '   court   ' })).toBe(reporterError);
    expect(appealDecisionError('reporter', 'upheld', { ...base, reporterStatement: 'x'.repeat(2001) })).toBe(reporterError);
    expect(appealDecisionError('reporter', 'overturned', { ...base, ground: 'terms', groundDetail: 'CGU 10.3' })).toBe(reporterError);
    // Jamais exigée pour l'auteur.
    expect(appealDecisionError('author', 'upheld', { ...base, reporterStatement: '' })).toBeNull();
    expect(appealDecisionError('author', 'upheld', { ...base, statement: 'court' })).toBe('Exposé des motifs : entre 10 et 4 000 caractères.');
  });

  it('« En retard » : contestation ouverte depuis plus de 7 jours', () => {
    const NOW = Date.parse('2026-12-10T12:00:00Z');
    const days = (d: number) => new Date(NOW - d * 24 * 3600 * 1000).toISOString();
    expect(isAppealOverdue({ status: 'open', createdAt: days(8) }, NOW)).toBe(true);
    expect(isAppealOverdue({ status: 'open', createdAt: days(6) }, NOW)).toBe(false);
    expect(isAppealOverdue({ status: 'decided', createdAt: days(30) }, NOW)).toBe(false);
  });

  it('toast de la décision', () => {
    expect(appealDecisionToast({ decisionOutcome: 'restored', sanctionLifted: true, filesFailed: 0, filesDeferred: 0,
      appellantsNotified: 1, reportersNotified: 2 }))
      .toBe('Contenu rétabli, sanction levée. Contestataire prévenu, 2 signaleurs prévenus.');
    expect(appealDecisionToast({ decisionOutcome: 'hidden', sanctionLifted: false, filesFailed: 1, filesDeferred: 0,
      appellantsNotified: 0, reportersNotified: 0 }))
      .toBe('Décision enregistrée. Contestataire non prévenu : e-mail repris automatiquement. 1 fichier à reprendre.');
    expect(appealDecisionToast({ decisionOutcome: 'hidden', sanctionLifted: true, filesFailed: 0, filesDeferred: 2,
      appellantsNotified: 1, reportersNotified: 1 }))
      .toBe('Décision enregistrée, sanction levée. Contestataire prévenu, 1 signaleur prévenu. 2 fichiers à reprendre.');
  });
});

describe('captureEmptyLabel', () => {
  it('sans signalement : masquage sans capture ; avec signalement : capture effacée', () => {
    expect(captureEmptyLabel(0)).toBe('Pas de capture (masquage sans signalement).');
    expect(captureEmptyLabel(2)).toBe("Capture effacée à l'issue de la durée de conservation.");
  });
});
