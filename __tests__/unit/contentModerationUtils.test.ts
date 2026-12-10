/**
 * Modération des contenus (DSA), lot 2b : libellés et exposé des motifs prérempli.
 * Les motifs sont une copie de supabase/functions/_shared/content-report-reasons.json (dépôt
 * theresto_app) et des libellés de ContentReportReason (Dart) : la liste figée ci-dessous est
 * celle de l'app au 2026-12-10. Un motif ajouté dans l'app s'ajoute aux deux.
 */
import {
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
    expect(OUTCOME_FILTER_PARAMS).toEqual({ hidden: 'masque', rejected: 'rejete' });
  });
});
