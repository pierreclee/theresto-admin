# TheResto Admin Web Platform

Admin panel pour la gestion centralisée de la plateforme TheResto (restaurants, utilisateurs, monitoring).

## Quick Start

### Prerequisites
- Node.js 22 (Next 16 requires Node >= 20.9), like the CI
- Access to the Supabase projects of TheResto (staging and production)
- `.env.local` with the Supabase variables (names below, values never committed)

### Installation

```bash
npm install
# Create .env.local with the variables read in lib/supabase/config.ts:
#   NEXT_PUBLIC_SUPABASE_URL_STAGING, NEXT_PUBLIC_SUPABASE_ANON_KEY_STAGING,
#   NEXT_PUBLIC_SUPABASE_URL_PROD, NEXT_PUBLIC_SUPABASE_ANON_KEY_PROD,
#   SUPABASE_SERVICE_ROLE_KEY_STAGING, SUPABASE_SERVICE_ROLE_KEY_PROD (server only)
```

The environment (staging by default, or production) is chosen on the login page.

### Development

```bash
npm run dev
# Open http://localhost:3000
```

### Build for Production

```bash
npm run build
npm start
```

### Testing & Quality

```bash
npm test              # Unit tests
npm run type-check    # TypeScript check
npm run lint          # ESLint
```

## Project Structure

```
app/                  # Next.js App Router pages
├── auth/             # Login, MFA enrollment, MFA challenge
├── restaurants/      # List + detail pages
├── access-requests/  # Demandes d'ouverture d'un espace restaurant
├── monitoring/       # Audit logs
├── users/            # Admin users (MVP)
├── links/            # Liens & QR (go.theresto.fr) : liste, fiche, QR, statistiques
└── config/           # Configuration (tarifs, versions de l'app mobile…)

lib/
├── auth/             # AuthContext, hooks, types
├── actions/          # Server Actions (service-role client, admin log)
├── api/              # Client wrappers of the Server Actions
├── supabase/         # Supabase clients (browser, server) and environment config
├── hooks/            # TanStack Query hooks
├── types/            # TypeScript definitions
└── utils/            # Error handling, validators

components/
├── shared/           # Card, Table, Modal, Loading, Badge
├── restaurants/      # Restaurant-specific components
└── monitoring/       # AuditLogsViewer

__tests__/
├── unit/             # Unit tests
└── integration/      # Integration tests
```

## Features

- **Supabase Auth** with mandatory MFA (TOTP)
- **Dashboard** with platform statistics
- **Restaurant Management** with commission control
- **Audit Logging** and monitoring
- **Session TTL** 2 hours (auto-logout)
- **Role-based Access Control** (admin custom claim required)

## Liens & QR (P10)

Page `/links` (entrée « Liens & QR » de la barre latérale) : liens courts `https://go.theresto.fr/<slug>`
(`theresto-go-staging.pierrecleepro.workers.dev`, adresse workers.dev du Worker de staging, quand
l'environnement choisi à la connexion, cookie `theresto_env`, est staging). Contrat côté serveur : `docs/features/short-links.md` du dépôt theresto_app.

- **Liens** : création, modification, désactivation / réactivation, jamais de suppression (un lien
  imprimé se désactive, ses scans restent comptés). Server Actions `lib/actions/shortLinks.ts`, sous
  `requireAdmin()`, clé service. Saisie validée par `lib/links/shortLinkRules.ts`, mêmes règles que la
  base (slug, mots réservés, cibles autorisées) ; la base fait foi et ses refus (`22023`, `23505`,
  `23514`) sont traduits. Contrôle de concurrence par `updated_at`.
- **Liens des stores** (`short_link_settings`) : App Store, Google Play, provider token App Store.
- **Journal** : chaque écriture écrit une ligne de `platform_logs` avec `target_type = 'link'`
  (`create_short_link`, `update_short_link`, `deactivate_short_link`, `reactivate_short_link`,
  `update_short_link_settings` avec `target_id = 'short_link_settings'`, `update_short_link_qr_style`,
  `upload_qr_logo` : extension, taille et nom `<uuid>` du fichier ; `discard_qr_logo` : extension), `details` = slug et noms des
  champs modifiés seulement (jamais le libellé ni une URL). Si le journal ne s'écrit pas, l'écriture est
  annulée (valeurs d'avant remises, lien tout juste créé retiré) et l'action refusée (`audit-log-failed`).
- **QR** : généré dans le navigateur, sans service tiers (`qrcode` et `pdf-lib`, MIT) ; il encode
  toujours `https://<domaine>/<slug>`. Correction H avec le logo (`public/qr-logo.svg`, au plus 20 % de
  la surface, fond blanc), zone de silence de 4 modules, contraste d'au moins 4:1 (fond plus sombre
  refusé). Exports SVG, PNG 2000 px et PDF A5 (titre saisi, jamais le libellé interne, et URL courte ;
  gardé par la page quand le style est enregistré). Logo PNG / JPEG : le SVG l'embarque en `data:` ; le
  PNG (et le PDF) le décode à part (`decode()`) et le pose sur le canvas, découpé au disque
  (`qrLogoGeometry`), Safari et Firefox pouvant dessiner un SVG avant l'image qu'il contient.
  La CSP existante suffit (`img-src data: blob:`, téléchargements par URL `blob:`).
- **Style du QR, enregistré par lien** (`short_links.qr_style`, NULL = style par défaut) : forme des
  petits modules (carrés, arrondis, points, losanges, étoiles), cadre et point des 3 repères des coins
  (carré, arrondi, rond, feuille, réglés séparément ; formes différentes : note de test à l'impression),
  couleurs, logo (aucun, TheResto, fichier importé SVG / PNG / JPEG de 512 Kio au plus). Validé par
  `parseQrStyle` (`lib/links/qrStyle.ts`, mêmes règles que la base) ; enregistré par
  `saveShortLinkQrStyleAction` (couleurs revérifiées par `checkQrColors`, concurrence par `updated_at`,
  journal, style remis si le journal échoue).
  Les exports reprennent le style affiché, enregistré ou non.
- **Logos importés** : bucket privé `qr-logos` (clé service seulement), fichier `<uuid>.(svg|png|jpg)` à la
  racine. Contrôlé dans le navigateur à l'import (aperçu) puis par le serveur avec la même fonction
  (`checkLogoBytes`, `lib/links/qrLogoFile.ts` : extension et octets concordants, SVG filtré). Le bucket
  ne contient que des SVG nettoyés : un SVG est déposé tel que le filtre l'a resérialisé (racine
  `<svg xmlns viewBox>` reconstruite, `cleanedSvgFile`), jamais l'original. Envoyé
  seulement à « Enregistrer le style » (`uploadQrLogoAction`, `upsert: false`, métadonnée `link_id` du
  lien, fichier retiré si le journal échoue) ; un style ne cite que le logo déjà enregistré pour ce lien
  ou un fichier déposé pour lui (métadonnée relue par `info()`), jamais celui d'un autre lien ; retiré si
  le style n'est pas enregistré (`discardQrLogoAction`, refusé pour un fichier cité par un lien) ;
  l'ancien logo d'un lien est supprimé quand plus aucun lien ne le cite. Lu par `readQrLogoAction`
  (contenu revérifié). On ne crée jamais d'URL signée sur `qr-logos` (ni pour le navigateur ni
  ailleurs) : aucune ouverture de la CSP. Un fichier peut rester sans lien (fenêtre fermée entre l'envoi et
  l'enregistrement) : sans conséquence, jamais servi.
- **Statistiques** : scans par jour (30 / 90 jours), plateformes, pays, part de robots exclus, vue
  d'ensemble par persona, ville et campagne, export CSV. Ce sont des scans, pas des installations
  (App Store Connect, Play Console). Lecture d'agrégats sans donnée personnelle : non journalisée.

## Versions de l'app mobile (P10)

Section « Versions de l'app mobile » de `/config` : version et build minimaux (blocage) et recommandés
(proposition), message et lien du store, par plateforme. Edge Function `app-version-settings`
(`lib/actions/appVersionSettings.ts`), qui exige un code TOTP de moins de 5 minutes, refuse un conflit
(409) et journalise elle-même (`update_app_version_policy`, refus 503 si le journal échoue). Contrat :
`docs/features/app-version-policy.md` du dépôt theresto_app.

## Mode maintenance

Section « Mode maintenance » de `/config` : niveau (« Clients » : App et widget fermés ; « Tout » : Hub et
espace employé aussi, case de confirmation), début immédiat ou programmé, fin automatique facultative,
message (300 caractères), heures saisies à l'heure de Paris ; « Terminer maintenant » désactive en gardant
le réglage. Les apps l'annoncent 48 h avant (CGV 9.2). Edge Function `platform-status-settings`
(`lib/actions/platformStatusSettings.ts`) : code TOTP de moins de 5 minutes, conflit 409 (version lue à
l'ouverture de la boîte de saisie), journal écrit par la fonction (`update_platform_status`, refus 503 s'il
échoue). Historique lu dans `platform_maintenance_periods` (clé service, sans donnée personnelle), plus la
période de la ligne `platform_status` pas encore inscrite (en cours, ou terminée par sa fin programmée),
marquée comme telle. L'ancien interrupteur
`app_config.maintenance_mode` n'est plus réglable ni lu ; `app_config.updated_by` reçoit l'id de l'admin.
Contrat : `docs/features/maintenance-mode.md` du dépôt theresto_app.

## Écran Plats de l'accueil

Carte « Écran Plats de l'accueil » de `/config` : allume ou éteint le mode Plats de l'App client (coupé par
défaut ; seuls les plats avec une photo déposée sont proposés ; les anciennes versions de l'app mobile le
gardent). Même Edge Function que la maintenance, action `updateFeatures` (`updatePlatformFeaturesAction`) :
code TOTP de moins de 5 minutes, conflit 409 sur `featuresUpdatedAt` (version lue à l'ouverture de la
fenêtre, jamais `updatedAt` de la maintenance), journal écrit par la fonction (`update_platform_features`,
refus 503 s'il échoue). Edge Function déployée sans ces champs : « Indisponible », bouton désactivé.

## Alertes des restaurants (chantier B, lot B6)

Contrat : `docs/features/admin-restaurant-alerts.md` du dépôt theresto_app. Server Actions
`lib/actions/restaurantAlerts.ts` (RPC `service_role`, après `requireAdmin()`).

- **Liste des restaurants :** point rouge (sans texte) à côté du nom d'un restaurant en alerte,
  types dans l'`aria-label` et l'infobulle ; alertes lues une fois pour toute la liste.
- **Tableau de bord :** carte « Restaurants en alerte » (nombre de restaurants, liste regroupée, pastille
  par type selon la gravité, lien vers la fiche). Un type inconnu (chantier C) s'affiche « Autre alerte ».
- **Fiche d'un restaurant :** encadré « Alertes » et bloc « Demandes non confirmées » (compteur, demandes
  reçues App + widget au service passé, taux sur 30 jours, comparaison avec les 30 jours d'avant, seuils,
  évolution sur 12 semaines avec tableau, fermetures des 30 derniers jours paginées par 20, sans donnée
  de client ni identifiant ; la réponse est réduite aux champs du contrat avant d'atteindre le navigateur).
- **Journal :** `view_restaurant_alerts`, `view_restaurant_pending_lapse_stats`,
  `view_restaurant_pending_lapses` (nombres et id du restaurant seulement) ; consultation refusée si le
  journal échoue (`adminLogRefusal()`).
- **`/config`, « Seuils d'alerte » :** N (nombre) et X (saisi en %, envoyé en fraction à 4 décimales),
  début du suivi, date et auteur de la dernière modification. Écriture conditionnée à `updated_at`
  (PT409 → « modifiés entre-temps »), journalisée (`update_restaurant_alert_settings`, cible `config`,
  `previous` → `current`) ; journal impossible : anciennes valeurs remises et modification refusée. Pas de
  code TOTP de 5 minutes (seuil d'affichage).
- **`/config`, commissions Essentiel :** état et interrupteur « Commission gardée sur les déclarations
  tardives » (CGV 6.2, action `setLateDeclarationCommissionRule` de `commission-settings` : code TOTP,
  version `lateDeclarationRule.updatedAt`, journalisée par l'Edge Function).

## OnTime (chantier C, lot C5)

Contrat : `docs/features/ontime-tracking.md` du dépôt theresto_app. Server Actions `lib/actions/ontime.ts`
(RPC `admin_*`, `service_role`, après `requireAdmin()`, avec l'id et l'e-mail de l'admin de la session).

- **Journal :** chaque RPC écrit elle-même sa ligne de `platform_logs` dans sa transaction
  (`ontime_reports_viewed`, `ontime_overview_viewed`, `ontime_report_decided`, `ontime_report_voided`,
  `ontime_withdrawn`, `ontime_sanction_lifted`, `ontime_sanctions_switch`) : pas de `logAdminAction` en plus
  (entrées `EXEMPT` de `actionsLogged.test.ts`).
- **Écritures :** code TOTP de moins de 5 minutes (une décision peut suspendre un restaurant), motif de 10 à
  1 000 caractères (montré au restaurant, jamais au client), version lue : `stale` ou `invalid_state` renvoient
  la ligne à jour, reprise par la fiche (un nouvel essai part avec la bonne version) ; `not_found`.
  Interrupteur : version figée à l'ouverture de la modale.
- **Page `/ontime` :** onglets (À trancher, badge du nombre de contestations aussi dans la barre latérale),
  fiche d'un signalement (faits de la réservation, commentaire, contestation, issue), Retenir / Écarter, Annuler
  ce manquement, puis « Lever aussi » si la sanction déclenchée est encore en vigueur (Q4). `?restaurant=<id>`
  (lien de la fiche) : signalements de ce restaurant seul. Après une décision qui vide la dernière page, retour
  à la dernière page qui existe.
- **Fiche d'un restaurant :** section OnTime (état, compteur 30 jours, sanctions, Lever la suspension,
  Rétablir, Retirer l'OnTime avec case de confirmation ; retrait permis interrupteur éteint).
- **`/config` :** interrupteur des sanctions automatiques ; l'allumer exige de cocher « les CGV 1.2
  (article 7.4 bis) sont publiées et en vigueur » (refusé aussi par l'action serveur sans `confirmCgv`).

## Clients bloqués (liste noire du CRM)

Contrat : migration `20261222110000_crm_customer_blocklist.sql` du dépôt theresto_app (section 7). Server
Actions `lib/actions/customerBlocks.ts` (RPC `admin_customer_blocks` et `admin_lift_customer_block`,
`service_role`, après `requireAdmin()`, avec l'id et l'e-mail de l'admin de la session).

- **Journal :** chaque RPC écrit elle-même sa ligne de `platform_logs` dans sa transaction
  (`customer_blocks_viewed`, `customer_block_lifted` ; identifiants et nombres seulement) : pas de
  `logAdminAction` en plus (entrées `EXEMPT` de `actionsLogged.test.ts`).
- **Page `/blocked-customers` :** blocages en cours, du plus récent au plus ancien, 50 par page, recherche
  (nom ou e-mail du client, nom du restaurant) ; restaurant, client (nom, e-mail, téléphone, compte TheResto),
  motif et précision, début et fin, auteur (« Propriétaire » / « Équipe »), no-show et annulations.
- **Lever le blocage :** confirmation, puis liste rechargée. Le `blocked_at` affiché est renvoyé tel quel :
  blocage reposé ou levé entre-temps → PT409 « Ce blocage a changé : rechargez la page. » ; fiche supprimée →
  PT404. Code TOTP de moins de 5 minutes exigé, comme pour les décisions onTime (`mfa-required` sinon).

## Fiabilité d'un compte client

Contrat : migration `20261222120000_customer_reliability.sql` du dépôt theresto_app (section 5). Server
Actions `lib/actions/customerReliability.ts` (RPC `admin_customer_reliability` et
`admin_set_reliability_exclusion`, `service_role`, après `requireAdmin()`, avec l'id et l'e-mail de l'admin
de la session).

- **Journal :** chaque RPC écrit elle-même sa ligne de `platform_logs` dans sa transaction
  (`customer_reliability_viewed`, `customer_reliability_exclusion_set`) : pas de `logAdminAction` en plus
  (entrées `EXEMPT` de `actionsLogged.test.ts`).
- **Fiche d'un utilisateur (`/users`, `UserDetailModal`) :** section « Fiabilité » chargée seulement au clic sur
  « Afficher la fiabilité » (chaque lecture est journalisée, aucune relecture automatique) : niveau (Nouveau
  client / Fiable / À surveiller / Peu fiable), compteurs des 12 derniers mois (honorées, no-shows, annulations
  tardives, réservations écartées non comptées), no-shows et annulations tardives (date, restaurant, heures
  avant le repas, marque « Écarté »).
- **Écarter / Réintégrer :** une réservation déclarée à tort sort du calcul (la réservation elle-même ne change
  pas) ; confirmation, puis fiabilité relue. Réservation inconnue → PT404. Code TOTP de moins de 5 minutes
  exigé, comme pour la levée d'un blocage (`mfa-required` sinon).

## Litiges, refacturations et incidents (chantier C, lots C1 à C3)

Contrats : `docs/features/booking-commissions.md` §13 et `docs/features/admin-restaurant-alerts.md` §3.3.
Server Actions `lib/actions/disputes.ts`, lecture seule, clé service après `requireAdmin()`.

- **Page `/disputes` :** `booking_disputes` et `platform_disputes` (ouverts ou tous ; litiges sans restaurant
  retrouvé compris), statut, montants, frais, échéance, lien vers le tableau de bord Stripe par l'id
  (`stripeDashboardUrl`, préfixes `du_`/`dp_`/`re_`/`fee_`/`in_` seulement, `test/` hors mode réel).
- **Fiche d'un restaurant :** refacturations (`restaurant_recharges` et statut de la facture), reprises
  (`commission_recharge_recoveries`) et litiges du restaurant ; à leur limite de lecture (200, 50, 100 par
  table), listes signalées « premières » / « les plus récents ».
- **Page `/incidents` :** incidents CRM dont la commission à rendre n'est pas rendue (reprise programmée ou
  abandonnée après 6 essais), liens vers l'application fee et le remboursement. Filtre
  `refund_commission_failed_at` non nul dans la requête, avant la limite de 500 (liste tronquée signalée).
- **Données :** ni `booking_id`, ni PaymentIntent, ni charge, ni client ou description d'incident.
  Consultations journalisées (`view_disputes`, `view_restaurant_recharges`,
  `view_incident_commission_refunds`) et refusées si le journal échoue.
- **Alertes :** libellés et détails des types `subscription_*`, `dispute_*`, `recharge_recovery_failed`,
  `ontime_*` ; « réservations en ligne coupées » seulement si `online_bookings_blocked`, « Litige perdu :
  refacturé » seulement si `has_recharge`.

## Modération des contenus (DSA)

Contrat : `docs/features/content-moderation.md` du dépôt theresto_app (signalement : lot 1 ; décisions,
masquage, contestation, conservation : lots 2 à 4). Les signalements sont faits dans l'App (bouton « Signaler »)
ou sur le formulaire public `app.theresto.fr/signaler` ; jamais d'action automatique au signalement : le contenu
reste visible jusqu'à la décision prise ici. Server Actions `lib/actions/contentModeration.ts`, hooks
`lib/hooks/useContentModeration.ts`, composants `components/moderation/ContentModeration*` (à ne pas confondre
avec `components/users/ModerationModal.tsx`, modération des comptes).

- **Page `/moderation`** (entrée « Modération » de la barre latérale, avec compteur) : onglets « À traiter »
  (signalements ouverts regroupés par contenu, urgents en tête, repère rouge), « À revoir » (contenus modifiés
  par leur auteur après un masquage, 30 derniers jours comme la cloche : ancienne et nouvelle valeur, « Vu »
  ou « Rouvrir la fiche »), « Historique » (décisions prises) et « Contestations » (voir plus bas) ; pastille « En retard » sur un masquage
  conservatoire sans décision depuis plus de 72 h ; filtre par type de contenu ; dans l'historique, filtre par
  résultat (« Masqués », « Rejetés », « Rétablis » : `p_outcome` de `admin_moderation_queue`, passé pour cet
  onglet seulement ; `?resultat=masque|rejete|retabli`, retiré en quittant l'onglet) ;
  `?onglet=revoir|historique|contestations` (liens de la cloche : `content_report`, `moderated_content_changed`,
  `provisional_hide_overdue`, `moderation_appeal`) et
  `?restaurant=<id>` (contenus d'un seul restaurant, « À revoir » compris). Bouton « Reprendre fichiers et
  e-mails » dans l'en-tête (action `retryHeldFiles`, TOTP) ; la reprise se fait aussi automatiquement.
- **Fiche d'un contenu :** état actuel et capture prise au signalement, fichiers en quarantaine, fichiers
  encore à traiter d'un masquage levé (`pending_files` : état et motif de la levée, rejet, modification ou
  effacement), « Reprendre fichiers et e-mails » seulement s'il reste un fichier non final (masquage actif ou
  `pending_files` non vide ; les e-mails non envoyés se reprennent depuis l'en-tête), contexte (restaurant, auteur, messages précédents d'une conversation), signalements (motif,
  explication, canal, date) et décisions passées.
- **Actions :** « Masquer à titre conservatoire » ; décision motivée « Rejeter », « Masquer » ou « Masquer et
  sanctionner » : fondement (contenu illicite ou règles de la plateforme) et précision, exposé des motifs
  prérempli et modifiable (10 à 4 000 caractères ; envoyé par e-mail à l'auteur d'un contenu masqué, jamais
  aux signaleurs, qui ne reçoivent que l'issue), sanction (avertissement, suspension ou
  bannissement du compte auteur, désactivés sans compte auteur ; suspension du restaurant pour son propre
  contenu), case « J'ai vérifié le contenu et les signalements ». Un nouveau signalement arrivé pendant la
  décision la refuse (conflit) : la fiche est rechargée.
- **Contestations (lot 3, art. 20 DSA, contrat § 24 à 30) :** onglet « Contestations » (`?onglet=contestations`,
  compteur des contestations ouvertes), « Ouvertes » (plus anciennes d'abord, pastille « En retard » au-delà
  de 7 jours, comme la cloche `moderation_appeal`, critique ensuite) et « Traitées » (avec l'issue) ; liste par
  `admin_moderation_appeals` (ni explication ni identité, pas de journal). « Examiner » ouvre la fiche
  (`admin_moderation_appeal`, journalisée `view_moderation_appeal` à chaque lecture : jamais gardée en cache ni
  relue d'elle-même) : rôle (auteur ou signaleur), canal, explication, décision contestée (fondement, exposé,
  sanction en vigueur ou levée, masquage), « Ouvrir le contenu ». Décision par l'action `decideAppeal` de
  l'Edge Function `content-moderation` (TOTP de moins de 5 minutes, journal `decide_moderation_appeal`) :
  maintenue ou annulée ; fondement repris et modifiable (auteur, maintenue) ou obligatoire avec sa précision
  (signaleur, annulée : le contenu est masqué), interdit sinon ; case « Lever la sanction » (auteur, maintenue,
  sanction en vigueur ; levée d'office si annulée) ; motivation de 10 à 4 000 caractères (envoyée à l'auteur,
  jamais au signaleur) ; sur la contestation d'un signaleur, « Motivation pour le signaleur » obligatoire
  (10 à 2 000 caractères, compteur, art. 20 § 5 DSA : « Ne nommez pas l'auteur du contenu ; cette motivation
  est envoyée au signaleur. », `reporterStatement`), affichée ensuite dans la contestation traitée
  (`final_reporter_statement`). L'admin qui a pris la décision contestée doit cocher « Je suis seul à pouvoir
  réexaminer cette décision… » (journalisé). Refus traduits : déjà traitée (409), même admin sans confirmation
  (412), introuvable (404). Pas de sanction automatique d'un signaleur, pas de saisie manuelle de
  contestation. La reprise de l'en-tête renvoie aussi les issues de contestation non envoyées
  (`appealNoticesSent`).
- **Voir un fichier :** bouton « Voir le fichier » sur la fiche, pour chaque fichier mis de côté (sauf ceux à
  supprimer ou supprimés) et pour le contenu actuel d'une photo (avis, plat, fiche) ou d'une pièce jointe ; à
  la place du lien vers l'adresse publique. Action `viewFile` de l'Edge Function `content-moderation`
  (Server Action `viewModerationFile`, session de l'admin sans TOTP de 5 minutes), journalisée par la base
  (`admin_moderation_file`, `view_moderation_file`, sans le chemin) : une URL signée de 60 s demandée au clic,
  ouverte aussitôt dans un nouvel onglet (`noopener,noreferrer`), jamais affichée, gardée en cache ni
  prévisualisée ; un rappel « lien valable 60 s » s'affiche. Sans fichier : « Fichier introuvable ».
- **Lectures journalisées :** la fiche (`admin_moderation_target`) n'est jamais gardée en cache ni relue
  d'elle-même : après une écriture, elle est seulement marquée périmée, et relue une fois après un masquage
  conservatoire, une reprise depuis la fiche ou un conflit.
- **TOTP :** toute écriture (masquage, décision, décision sur contestation, « Vu », reprise des fichiers) exige un code TOTP saisi dans la
  modale, vérifié dans le navigateur puis revérifié côté serveur (facteur de moins de 5 minutes, `mfa-required`
  sinon).
- **Écritures :** masquage, décision et reprise des fichiers passent par l'Edge Function `content-moderation`
  avec la session de l'admin (déplacement des fichiers, e-mails de décision) ; « Vu » par la RPC
  `admin_ack_moderated_change`.
- **Journal :** les lectures et écritures sont journalisées par les RPC `admin_moderation_*` ou par l'Edge
  Function, dans la même transaction (entrées `EXEMPT` de `actionsLogged.test.ts`) ; identifiants, type,
  résultat et sanction seulement, jamais le contenu, l'exposé des motifs ni une identité. La file elle-même
  (motifs et nombres, ni texte ni identité) n'est pas journalisée ; l'ouverture d'une fiche l'est.
- **Identité des signaleurs :** jamais affichée par défaut ; bouton « Voir l'identité » par signalement, qui
  appelle `admin_moderation_reporter_identity` (consultation journalisée, sans l'identité dans le journal).
- **Suspension d'un restaurant depuis sa fiche** (`ApprovalModal`) : le motif saisi est enregistré dans
  `restaurants.moderation_reason` (clé service) avec la suspension et effacé à la levée (approbation) ; journal
  `suspend_restaurant` avec `hasReason`, jamais le texte.

## Onboarding accompagné et demandes d'espace restaurant

Contrat : `docs/features/onboarding-accompagne.md` du dépôt theresto_app (migrations
`20261206100000_onboarding_accompanied.sql` et `20261206110000_restaurant_access_requests.sql`).

- **Parcours accompagné** (`/restaurants`, bouton « Parcours accompagné ») : `admin-onboarding`
  `createRestaurantInvitation` avec `mode: 'accompanied'` (2 heures, aucun e-mail). Le lien et le QR code
  (dessiné dans le navigateur) ne s'affichent que si la réponse porte `mode === 'accompanied'` ; sinon la
  fonction du serveur n'est pas à jour : message d'erreur (une invitation classique, e-mail de 7 jours, a
  pu partir) et pas de nouvel essai depuis la fenêtre.
- **Kbis (fiche d'un restaurant)** : `kbis_path` rempli → « Voir le Kbis » (+ date `kbis_submitted_at`) ;
  vide et `kbis_required_later` → « Non fourni (à déposer par le restaurateur depuis le Hub) » ; vide sinon
  → « Retiré (durée de conservation écoulée) » après un dépôt, une validation ou un refus, « Non fourni »
  avant (`kbisState`, `RestaurantDetail.tsx`).
- **Page `/access-requests`** (« Demandes d'espace » dans la barre latérale) : Server Actions
  `lib/actions/accessRequests.ts`, RPC `admin_restaurant_access_requests` (filtre en attente par défaut,
  invitées, refusées, toutes ; 500 au plus) et `admin_set_restaurant_access_request_status(p_id, 'declined')`
  (confirmation ; P0A06 déjà traitée, P0A07 introuvable, P0A08 statut invalide). « Inviter » ouvre
  l'invitation classique ou le parcours accompagné, adresse du compte préremplie et verrouillée :
  `admin-onboarding` passe alors la demande à `invited` (aucune écriture ici).
- **Journal** (`target_type = 'access_request'`) : `list_restaurant_access_requests` (filtre et nombre ;
  consultation refusée si le journal échoue) et `decline_restaurant_access_request` (identifiant, statut
  avant et après ; la base ne permet pas de remettre une demande en attente : journal en échec →
  `auditLogged: false` et toast d'erreur). Jamais le nom du restaurant, la ville, le téléphone, le message
  ni l'adresse.

## Key Documentation

- [Deployment Guide](./docs/DEPLOYMENT.md) — Vercel, environment setup, custom domain
- [Security Checklist](./docs/SECURITY.md) — MFA, incident response (partly written for Firebase)
- [Cloud Functions](./docs/cloud-functions.md), [Firestore Rules](./docs/firestore-rules.md) — historical
  (Firebase, no longer used: the admin now runs on Supabase)

## Development Workflow

1. Create feature branch: `git checkout -b feat/my-feature`
2. Install dependencies: `npm install`
3. Run dev server: `npm run dev`
4. Run tests: `npm test`
5. Check types: `npm run type-check`
6. Lint code: `npm run lint`
7. Commit and push: `git push origin feat/my-feature`
8. Create pull request on GitHub

## Deployment

See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for detailed steps.

**Quick deploy to production:**
1. Open a PR to `master`: GitHub Actions (`.github/workflows/ci.yml`) runs lint, type-check and
   Jest (tests only, no deployment, no secret; skipped for documentation-only changes), and Vercel
   builds a preview of the PR
2. Merge the PR to `master` once the CI is green
3. Vercel's Git integration deploys `master` to `admin.theresto.fr` (by default it does not wait for the CI)

## Support

For issues or questions:
- Check existing documentation in `docs/`
- Review the Supabase logs (API, Auth, Edge Functions) of the environment concerned
- Check Vercel deployment history
