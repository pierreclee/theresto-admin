// Libellés et règles d'affichage de la cloche (sans dépendance serveur).
import { alertKindLabel } from '@/lib/utils/restaurantAlerts';
import type { NotificationFeed, NotificationItem } from '@/lib/types/notifications';

export const NOTIFICATIONS_QUERY_KEY = ['notifications', 'feed'] as const;
export const NOTIFICATIONS_REFRESH_MS = 60_000;
export const NOTIFICATIONS_LIMIT = 50;

const PLATFORM_DISPUTE_SOURCES: Record<string, string> = {
  invoice: 'facture',
  dine_in: 'sur place',
  booking_unmatched: 'réservation introuvable',
  other: 'autre',
};

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

function formatDueDate(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris',
  });
}

/** Titre d'un élément, en français ; une sorte inconnue ne fait jamais planter la cloche. */
export function notificationTitle(
  item: Pick<NotificationItem, 'kind' | 'subkind' | 'severity' | 'count' | 'dueAt'>,
): string {
  const n = Math.max(1, item.count);
  switch (item.kind) {
    case 'restaurant_approval':
      return item.subkind === 'pending_admin_review' ? 'Restaurant à revoir avant validation' : 'Restaurant à valider';
    case 'kbis_to_verify':
      return 'Kbis déposé à vérifier';
    case 'access_request':
      return 'Demande d’espace restaurant';
    case 'booking_dispute':
      return item.dueAt ? `Litige à répondre avant le ${formatDueDate(item.dueAt)}` : 'Litige à répondre';
    case 'platform_dispute': {
      const source = item.subkind ? PLATFORM_DISPUTE_SOURCES[item.subkind] : undefined;
      const base = item.severity === 'info' ? 'Litige hors réservation en examen' : 'Litige hors réservation à répondre';
      return source ? `${base} (${source})` : base;
    }
    case 'privatization_incident':
      return 'Incident de paiement de privatisation';
    case 'incident_commission_refund':
      return 'Commission d’incident à rendre au restaurant';
    case 'ontime_contested':
      return `${n} ${plural(n, 'contestation OnTime à trancher', 'contestations OnTime à trancher')}`;
    case 'content_report':
      // Agrégat par cible (une cible compte une fois, quel que soit son nombre de signalements).
      return item.subkind === 'urgent'
        ? `${n} ${plural(n, 'contenu signalé (urgent)', 'contenus signalés (urgents)')}`
        : `${n} ${plural(n, 'contenu signalé', 'contenus signalés')}`;
    case 'moderated_content_changed':
      return 'Contenu modifié après un masquage';
    case 'provisional_hide_overdue':
      return 'Masquage conservatoire sans décision depuis 72 h';
    case 'moderation_appeal':
      // Agrégat de toutes les contestations ouvertes (critique au-delà de 7 jours pour la plus ancienne).
      return `${n} ${plural(n, 'contestation de modération à examiner', 'contestations de modération à examiner')}`;
    case 'restaurant_alert':
      return item.subkind ? alertKindLabel(item.subkind) : 'Alerte d’un restaurant';
    case 'erasure_blocked':
      return `${n} ${plural(n, 'effacement RGPD bloqué', 'effacements RGPD bloqués')}`;
    case 'new_accounts':
      return `${n} ${plural(n, 'nouveau compte', 'nouveaux comptes')}`;
    case 'listing_removal':
      // Un élément par fiche (nom dans restaurantName), count = demandes en attente.
      return `${n} ${plural(n, 'demande de retrait de fiche', 'demandes de retrait de fiche')}`;
    case 'listing_ratings_stale':
      // Agrégat du mois : fiches dont un relevé de note a plus de 6 mois.
      return `${n} ${plural(n, 'fiche aux notes à mettre à jour', 'fiches aux notes à mettre à jour')}`;
    default:
      return 'Élément à traiter';
  }
}

/** Clé d'affichage stable d'un élément (sorte, sous-sorte, source). */
export function notificationKey(item: Pick<NotificationItem, 'kind' | 'subkind' | 'refId'> & { key?: string }): string {
  return item.key || [item.kind, item.subkind ?? '', item.refId ?? ''].join(':');
}

/** Texte de la pastille : rien à zéro, « 9+ » au-delà de 9. */
export function badgeText(count: number): string | null {
  if (!(count > 0)) return null;
  return count > 9 ? '9+' : String(count);
}

/** Libellé accessible de la cloche. */
export function bellLabel(feed: Pick<NotificationFeed, 'unseenCount'> | undefined): string {
  const n = feed?.unseenCount ?? 0;
  if (n <= 0) return 'Notifications';
  return `Notifications (${n} ${plural(n, 'nouvelle', 'nouvelles')})`;
}

const RELATIVE = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' });

/** Date relative (« il y a 5 minutes », « hier ») ; null sans date. */
export function relativeTime(iso: string | null, now: number = Date.now()): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const seconds = Math.round((t - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return 'à l’instant';
  if (abs < 3600) return RELATIVE.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return RELATIVE.format(Math.round(seconds / 3600), 'hour');
  if (abs < 30 * 86400) return RELATIVE.format(Math.round(seconds / 86400), 'day');
  return new Date(t).toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Paris',
  });
}

/**
 * Ancienneté affichée sous le titre. Pour les signalements à traiter, la date du flux est celle du
 * plus récent (le flux ne donne pas le plus ancien) : on le dit, sans laisser croire que c'est
 * l'ancienneté de la file. Pour les contestations, c'est la plus ancienne encore ouverte ; pour
 * les retraits de fiche, la demande la plus récente ; pour les notes, le relevé le plus ancien.
 */
export function notificationWhen(
  item: Pick<NotificationItem, 'kind' | 'occurredAt'>,
  now: number = Date.now(),
): string | null {
  const when = relativeTime(item.occurredAt, now);
  if (!when) return null;
  if (item.kind === 'content_report') return `dernier signalement ${when}`;
  if (item.kind === 'moderation_appeal') return `plus ancienne ${when}`;
  // Retrait : date de la demande en attente la plus récente de la fiche.
  if (item.kind === 'listing_removal') return `dernière demande ${when}`;
  if (item.kind === 'listing_ratings_stale') return `relevé le plus ancien ${when}`;
  return when;
}

/** Chemin interne sûr : « /… » sans « // » ni « /\ » ; sinon le tableau de bord. */
export function safeHref(href: unknown): string {
  return typeof href === 'string' && /^\/(?![/\\])/.test(href) ? href : '/';
}
