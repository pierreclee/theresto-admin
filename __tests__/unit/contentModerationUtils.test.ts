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
