/**
 * @jest-environment node
 *
 * Garde-fou (RGPD-29, lot 9) : chaque Server Action exportée par un fichier de lib/actions/
 * appelle logAdminAction(, hors commentaires, sauf celles de la table EXEMPT, chacune avec sa
 * raison. Une nouvelle action non journalisée fait échouer ce test : la journaliser ou
 * l'ajouter à EXEMPT en disant pourquoi.
 */
import fs from 'fs';
import path from 'path';

const ACTIONS_DIR = path.resolve(__dirname, '../../lib/actions');

const EXEMPT: Record<string, string> = {
  // admin.ts
  getStatsAction: 'comptes agrégés, aucune donnée personnelle (D1)',
  getConfigAction: 'réglages de la plateforme, non personnels (D1)',
  getAuditLogsAction: 'lecture du journal lui-même (D1)',
  // appVersionSettings.ts
  getAppVersionPoliciesAction: 'versions minimale et recommandée de l app, non personnelles',
  updateAppVersionPolicyAction:
    'journalisée par l Edge Function app-version-settings (update_app_version_policy), '
    + 'modification annulée et refusée (503) si le journal échoue',
  // billing.ts
  getRevenueSummaryAction: 'agrégats de revenus du restaurant (RPC admin_restaurant_revenue_summary), non personnels',
  getStripeOverviewAction:
    'journalisée par l Edge Function admin-restaurant-billing (view_restaurant_billing), '
    + 'consultation refusée si le journal échoue (D2)',
  backfillPlatformRevenueAction: 'journalisée par l Edge Function migration-tools (platform_logs)',
  // commissionSettings.ts
  getCommissionSettingsAction: 'tarifs et totaux mensuels, non personnels',
  getRestaurantCommissionAction: 'tarif d un restaurant, non personnel',
  updateGlobalCommissionRatesAction: 'journalisée par l Edge Function commission-settings',
  updateRestaurantCommissionRatesAction: 'journalisée par l Edge Function commission-settings',
  resetRestaurantCommissionRatesAction: 'journalisée par l Edge Function commission-settings',
  updateGlobalOnlineRatesAction: 'journalisée par l Edge Function commission-settings',
  setRestaurantOnlineRateAction: 'journalisée par l Edge Function commission-settings',
  updateGlobalPrivatizationRatesAction: 'journalisée par l Edge Function commission-settings',
  setRestaurantPrivatizationRateAction: 'journalisée par l Edge Function commission-settings',
  setLateDeclarationCommissionRuleAction:
    'journalisée par l Edge Function commission-settings (set_late_declaration_commission_rule)',
  // contentModeration.ts : les RPC admin_moderation_* et admin_* de la modération écrivent
  // elles-mêmes platform_logs, dans la même transaction (contrat docs/features/content-moderation.md
  // §16, dépôt theresto_app) ; les écritures passent par l Edge Function content-moderation (§17)
  listModerationQueue:
    'RPC admin_moderation_queue : cibles, motifs et nombres, ni texte ni identité (aucun journal par contrat) ; '
    + 'la fiche ouverte ensuite est journalisée par admin_moderation_target',
  listModeratedChanges:
    'identifiants, types et dates de moderated_contents (jamais held_value), ni texte ni identité ; '
    + 'la fiche ouverte ensuite est journalisée par admin_moderation_target',
  getModerationTarget:
    'journalisée par la RPC admin_moderation_target (view_moderation_target), même transaction',
  revealReporterIdentity:
    'journalisée par la RPC admin_moderation_reporter_identity (view_reporter_identity, sans l identité), même transaction',
  viewModerationFile:
    'journalisée par l Edge Function content-moderation (viewFile), via la RPC admin_moderation_file '
    + '(view_moderation_file, sans le chemin), avant de signer l URL de 60 s',
  acknowledgeModeratedChange:
    'journalisée par la RPC admin_ack_moderated_change (ack_moderated_change), même transaction',
  provisionalHide:
    'journalisée par l Edge Function content-moderation, via la RPC admin_provisional_hide (provisional_hide), '
    + 'même transaction que le masquage',
  decideModeration:
    'journalisée par l Edge Function content-moderation, via la RPC admin_decide_moderation (decide_moderation), '
    + 'même transaction que la décision',
  retryHeldFiles:
    'journalisée par l Edge Function content-moderation (retry_moderation_files), écrit avant la reprise : '
    + 'refusée (503) si le journal échoue',
  // Contestations (lot 3, contrat docs/features/content-moderation.md §24 à §30, dépôt theresto_app)
  listModerationAppeals:
    'RPC admin_moderation_appeals : identifiants, types, rôles et dates, ni explication ni identité (aucun journal '
    + 'par contrat) ; la fiche ouverte ensuite est journalisée par admin_moderation_appeal',
  getModerationAppeal:
    'journalisée par la RPC admin_moderation_appeal (view_moderation_appeal), même transaction',
  decideModerationAppeal:
    'journalisée par l Edge Function content-moderation, via la RPC admin_decide_appeal (decide_moderation_appeal, '
    + 'confirmation « même admin » comprise), même transaction que la décision',
  // customerBlocks.ts : les RPC admin_* écrivent elles-mêmes platform_logs, dans la même
  // transaction (migration 20261222110000_crm_customer_blocklist.sql, section 7, dépôt theresto_app)
  listCustomerBlocksAction: 'journalisée par la RPC admin_customer_blocks (customer_blocks_viewed), même transaction',
  liftCustomerBlockAction: 'journalisée par la RPC admin_lift_customer_block (customer_block_lifted), même transaction',
  // customerReliability.ts : idem (migration 20261222120000_customer_reliability.sql, section 5, dépôt theresto_app)
  getCustomerReliabilityAction:
    'journalisée par la RPC admin_customer_reliability (customer_reliability_viewed), même transaction',
  setReliabilityExclusionAction:
    'journalisée par la RPC admin_set_reliability_exclusion (customer_reliability_exclusion_set), même transaction',
  // invitations.ts
  inviteRestaurantOwnerAction:
    'journalisée par l Edge Function admin-onboarding (create_restaurant_invitation), auditLogged renvoyé',
  searchTwentyCompaniesAction:
    'journalisée par l Edge Function admin-onboarding (search_twenty_companies, nombre de résultats seulement), '
    + 'recherche refusée (503) si le journal échoue',
  // listings.ts : les RPC admin_* des fiches non partenaires reçoivent p_admin_id / p_admin_email
  // et écrivent platform_logs dans la même transaction (contrat docs/features/restaurant-listings.md
  // § 3, dépôt theresto_app)
  saveListingAction: 'journalisée par la RPC admin_upsert_listing (upsert_listing), même transaction',
  delistListingAction: 'journalisée par la RPC admin_delist_listing (delist_listing), même transaction',
  mergeListingAction: 'journalisée par la RPC admin_merge_listing (merge_listing), même transaction',
  releaseClaimedListingAction:
    'journalisée par la RPC admin_release_claimed_listing (release_claimed_listing), même transaction',
  saveListingMenuAction: 'journalisée par la RPC admin_import_listing_menu (import_listing_menu), même transaction',
  deleteListingMenuAction: 'journalisée par la RPC admin_delete_listing_menu (delete_listing_menu), même transaction',
  listingAudienceAction: 'journalisée par la RPC admin_listing_audience (view_listing_audience), même transaction',
  listingAudienceRankingAction:
    'journalisée par la RPC admin_listing_audience_ranking (view_listing_audience_ranking), même transaction',
  listListingRemovalsAction:
    'journalisée par la RPC admin_listing_removal_requests (list_listing_removals), même transaction',
  decideListingRemovalAction:
    'journalisée par la RPC admin_decide_listing_removal (decide_listing_removal), même transaction',
  createAudienceLinkAction:
    'journalisée par l Edge Function listing-audience (create_listing_audience_link), écrit avant de signer : '
    + 'refusée (503) si le journal échoue',
  listStaleListingRatingsAction:
    'RPC listing_ratings_stale : noms de fiches et notes publiques relevées (Google, Tripadvisor, TheFork), '
    + 'ni coordonnées ni donnée personnelle',
  // notifications.ts : contrat docs/features/admin-notifications.md §5 (dépôt theresto_app)
  getNotificationFeedAction:
    'cloche « à traiter » relue toutes les 60 s, aucune donnée personnelle ; l écran de destination journalise ses lectures',
  markNotificationsSeenAction: 'repère « vu jusqu à » de l admin lui-même (une date), aucune donnée personnelle',
  // ontime.ts : les RPC admin_* écrivent elles-mêmes platform_logs, dans la même transaction
  // que la lecture ou la décision (contrat docs/features/ontime-tracking.md §4)
  listOntimeReportsAction: 'journalisée par la RPC admin_ontime_reports (ontime_reports_viewed), même transaction',
  getOntimePendingCountAction: 'un nombre de contestations (badge), aucune donnée personnelle',
  getOntimeOverviewAction: 'journalisée par la RPC admin_ontime_overview (ontime_overview_viewed), même transaction',
  getOntimeSanctionsSwitchAction: 'interrupteur des sanctions de la plateforme, non personnel',
  decideOntimeReportAction: 'journalisée par la RPC admin_decide_ontime_report (ontime_report_decided), même transaction',
  voidOntimeReportAction: 'journalisée par la RPC admin_void_ontime_report (ontime_report_voided), même transaction',
  withdrawOntimeAction: 'journalisée par la RPC admin_withdraw_ontime (ontime_withdrawn), même transaction',
  liftOntimeSanctionAction: 'journalisée par la RPC admin_lift_ontime_sanction (ontime_sanction_lifted), même transaction',
  setOntimeSanctionsAction: 'journalisée par la RPC admin_set_ontime_sanctions (ontime_sanctions_switch), même transaction',
  // platformStatusSettings.ts
  getPlatformStatusAction: 'état du mode maintenance de la plateforme, non personnel',
  updatePlatformStatusAction:
    'journalisée par l Edge Function platform-status-settings (update_platform_status), '
    + 'modification annulée et refusée (503) si le journal échoue',
  updatePlatformFeaturesAction:
    'journalisée par l Edge Function platform-status-settings (update_platform_features), '
    + 'modification annulée et refusée (503) si le journal échoue',
  updatePlatformLaunchAction:
    'journalisée par l Edge Function platform-status-settings (update_platform_launch), '
    + 'modification annulée et refusée (503) si le journal échoue',
  listPrelaunchTestersAction:
    'journalisée par l Edge Function platform-status-settings (view_prelaunch_testers), '
    + 'consultation refusée (503) si le journal échoue',
  addPrelaunchTesterAction:
    'journalisée par l Edge Function platform-status-settings (add_prelaunch_tester), '
    + 'ajout annulé et refusé (503) si le journal échoue',
  removePrelaunchTesterAction:
    'journalisée par l Edge Function platform-status-settings (remove_prelaunch_tester), '
    + 'retrait annulé et refusé (503) si le journal échoue',
  getMaintenancePeriodsAction: 'périodes de maintenance (niveau, début, fin), aucune donnée personnelle',
  // privatizationIncidents.ts
  listPrivatizationIncidentsAction:
    'journalisée par l Edge Function admin-privatization-incidents (list_privatization_incidents), '
    + 'consultation refusée si le journal échoue (D2)',
  retryPrivatizationRefundAction: 'journalisée par l Edge Function admin-privatization-incidents',
  returnPrivatizationCustomerBalanceAction: 'journalisée par l Edge Function admin-privatization-incidents',
  resolvePrivatizationIncidentAction: 'journalisée par l Edge Function admin-privatization-incidents',
  // restaurantAlerts.ts
  getAlertSettingsAction:
    'seuils d alerte de la plateforme (N, X), aucune donnée de client ; auteur = e-mail d un admin, '
    + 'comme performed_by_email du journal (getAuditLogsAction)',
  // shortLinks.ts
  listShortLinksAction: 'liens courts et compteurs de scans agrégés, aucune donnée personnelle',
  getShortLinkAction: 'un lien court (cibles, attributs), aucune donnée personnelle',
  getShortLinkStatsAction: 'agrégats de link_visit_daily (jour, plateforme, pays), aucune donnée personnelle',
  getShortLinksOverviewAction: 'agrégats de link_visit_daily groupés par persona, ville, campagne',
  exportShortLinkStatsCsvAction: 'CSV des agrégats de link_visit_daily, aucune donnée personnelle',
  readQrLogoAction: 'logo importé d’un QR (bucket qr-logos), aucune donnée personnelle',
  // subscriptionPrices.ts
  getSubscriptionPricesAction: 'prix Stripe des abonnements, non personnels',
  updateSubscriptionPriceAction: 'journalisée par l Edge Function subscription-prices',
};

/** Retire les commentaires (bloc et fin de ligne, hors « :// » des URL). */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const EXPORT_START = /^export\s+(?:async\s+function\s+(\w+)|const\s+(\w+)\s*=\s*async\b)/;

/** Actions exportées (`export async function x` ou `export const x = async`), corps jusqu'à l'export suivant. */
function exportedActions(src: string): { name: string; body: string }[] {
  return src
    .split(/(?=^export\s)/m)
    .map((part) => ({ match: EXPORT_START.exec(part), part }))
    .filter(({ match }) => match)
    .map(({ match, part }) => ({ name: (match![1] ?? match![2])!, body: stripComments(part) }));
}

const FILES = fs.readdirSync(ACTIONS_DIR).filter((f) => f.endsWith('.ts')).sort();
const actions = FILES.flatMap((file) =>
  exportedActions(fs.readFileSync(path.join(ACTIONS_DIR, file), 'utf8')).map((a) => ({ file, ...a })));

describe('analyse des fichiers', () => {
  it('reconnaît les deux formes d export', () => {
    const src = 'export async function aAction() {}\nexport const bAction = async () => {};\nexport type T = 1;\n';
    expect(exportedActions(src).map((a) => a.name)).toEqual(['aAction', 'bAction']);
  });

  it('ignore logAdminAction( en commentaire', () => {
    const [action] = exportedActions(
      'export async function a() {\n  // logAdminAction(admin, x)\n  /* logAdminAction( */\n  return "https://x";\n}\n',
    );
    expect(action.body).not.toContain('logAdminAction(');
    expect(action.body).toContain('https://x');
  });
});

describe('Server Actions journalisées', () => {
  it('lit tous les fichiers de lib/actions', () => {
    expect(FILES).toEqual(expect.arrayContaining(['admin.ts', 'billing.ts', 'users.ts']));
    for (const file of FILES) expect(actions.filter((a) => a.file === file).length).toBeGreaterThan(0);
  });

  it('chaque exception désigne une action existante et donne sa raison', () => {
    expect(Object.keys(EXEMPT).filter((name) => !actions.some((a) => a.name === name))).toEqual([]);
    for (const reason of Object.values(EXEMPT)) expect(reason.trim().length).toBeGreaterThan(10);
  });

  it.each(actions.filter((a) => !(a.name in EXEMPT)).map((a) => [`${a.file} : ${a.name}`, a.body]))(
    '%s',
    (_label, body) => {
      expect(/\blogAdminAction\(/.test(body)).toBe(true);
    },
  );
});
