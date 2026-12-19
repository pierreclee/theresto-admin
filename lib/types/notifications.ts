// Cloche « à traiter » : réponse de la RPC admin_notification_feed.
// Contrat : docs/features/admin-notifications.md du dépôt theresto_app
// (migration 20261213100000_admin_notification_feed.sql, sortes ajoutées ensuite).

export type NotificationSeverity = 'critical' | 'warning' | 'info';

export type NotificationKind =
  | 'restaurant_approval'
  | 'kbis_to_verify'
  | 'access_request'
  | 'booking_dispute'
  | 'platform_dispute'
  | 'privatization_incident'
  | 'incident_commission_refund'
  | 'ontime_contested'
  | 'content_report'
  | 'moderated_content_changed'
  | 'provisional_hide_overdue'
  | 'moderation_appeal'
  | 'restaurant_alert'
  | 'erasure_blocked'
  | 'new_accounts'
  // Fiches non partenaires (migration 20270101130000_listing_removal_and_retention.sql).
  | 'listing_removal'
  | 'listing_ratings_stale';

export interface NotificationItem {
  /** Sorte ; une sorte inconnue (ajoutée plus tard côté base) reste affichée sous un titre générique. */
  kind: NotificationKind | (string & {});
  subkind: string | null;
  severity: NotificationSeverity | (string & {});
  occurredAt: string | null;
  dueAt: string | null;
  restaurantId: string | null;
  /** Nom commercial ; null pour un restaurant anonymisé ou un agrégat. */
  restaurantName: string | null;
  refId: string | null;
  /** Clé « kind:subkind:ref_id » posée par la base (repère des éléments vus). */
  key: string;
  count: number;
  /** Chemin interne de l'admin (toujours « /… », jamais « //… »). */
  href: string;
  unseen: boolean;
}

export interface NotificationCounts {
  items: number;
  critical: number;
  warning: number;
  info: number;
  unseen: number;
  byKind: Record<string, number>;
}

export interface NotificationFeed {
  items: NotificationItem[];
  counts: NotificationCounts;
  lastSeenAt: string | null;
  /** Chiffre de la pastille (sur tous les éléments, même au-delà de la limite). */
  unseenCount: number;
  /** Heure de calcul côté base : c'est elle qui devient le repère « vu jusqu'à ». */
  computedAt: string;
  /** Heure de calcul des alertes des restaurants (null si inconnue). */
  alertsComputedAt: string | null;
  /** Plus de 1000 alertes : la liste des alertes est tronquée. */
  alertsTruncated: boolean;
  /** Sortes dont la source est en erreur côté base : la liste peut être incomplète. */
  degraded: string[];
}
