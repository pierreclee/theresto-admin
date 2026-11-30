// Fiche client de l'admin : conversion des lignes Supabase (snake_case) vers les types de
// l'écran (camelCase), libellés des statuts et contrôle des chemins de fichiers chat-files.
// Module pur (ni 'use server' ni 'use client') : partagé par les Server Actions et l'écran.
import type {
  UserBookingDetail,
  UserCrmBooking,
  UserCrmBookingGuest,
  UserCrmChatMessage,
  UserCrmOrderItem,
  UserCrmPrivatization,
  UserCrmPrivatizationPayment,
  UserCrmPrivatizationRefund,
  UserCrmQuoteLine,
  UserCrmQuoteVersion,
  UserCrmReview,
  UserPrivatizationDetail,
} from '@/lib/types/user';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const bool = (v: unknown): boolean => v === true;

/** Nom d'une jointure PostgREST (objet, ou tableau selon la relation). */
export function joinedName(v: unknown): string {
  const o = Array.isArray(v) ? v[0] : v;
  return (o && typeof o === 'object' && typeof (o as Row).name === 'string' ? (o as Row).name : '') as string;
}

/** HH:MM:SS → HH:MM. */
function hhmm(v: unknown): string | null {
  const s = str(v);
  return s ? s.slice(0, 5) : null;
}

// ── Réservations ───────────────────────────────────────────────────────────────────────────

/** Colonnes lues pour la liste des dernières réservations. */
export const BOOKING_LIST_COLUMNS =
  'id, restaurant_id, booking_date, booking_time, number_of_guests, reservation_type, status, '
  + 'auto_close_reason, total_amount, paid_amount, payment_status, restaurants(name)';

/** Colonnes lues pour le détail (jamais les coordonnées ni les identifiants Stripe). */
export const BOOKING_DETAIL_COLUMNS =
  `${BOOKING_LIST_COLUMNS}, user_id, booking_source, cancelled_by, cancellation_reason, refusal_reason, `
  + 'auto_closed_at, special_requests, special_occasion, table_preferences, table_label, '
  + 'actual_arrival_time, reservation_duration_minutes, payment_method, paid_at, previously_paid_amount, '
  + 'service_fee_amount, refund_amount, refund_status, requires_deposit, deposit_amount, deposit_status, '
  + 'deposit_authorized_at, global_discount, coupon_code, marketing_discount_amount, is_split_bill, '
  + 'created_at, guests, '
  + 'order_items(id, name, quantity, price, original_price, discount_type, discount_value, payment_status, is_pre_ordered, created_at), '
  + 'booking_guests(name, email, user_id, status, payment_status, amount_paid), '
  + 'booking_table_assignments(table_id)';

export function toCrmBooking(r: Row): UserCrmBooking {
  return {
    id: r.id,
    restaurantId: r.restaurant_id,
    restaurantName: joinedName(r.restaurants),
    bookingDate: str(r.booking_date),
    bookingTime: hhmm(r.booking_time),
    numberOfGuests: num(r.number_of_guests) ?? 0,
    reservationType: str(r.reservation_type) ?? 'tableReservation',
    status: str(r.status) ?? 'pending',
    autoCloseReason: str(r.auto_close_reason),
    totalAmount: num(r.total_amount),
    paidAmount: num(r.paid_amount),
    paymentStatus: str(r.payment_status),
  };
}

function toOrderItem(r: Row): UserCrmOrderItem {
  return {
    id: r.id,
    name: str(r.name) ?? '',
    quantity: num(r.quantity) ?? 1,
    price: num(r.price) ?? 0,
    originalPrice: num(r.original_price),
    discountType: str(r.discount_type),
    discountValue: num(r.discount_value),
    paymentStatus: str(r.payment_status),
    isPreOrdered: bool(r.is_pre_ordered),
  };
}

/**
 * Invités : lignes de booking_guests, puis entrées du jsonb guests absentes de ces lignes
 * (même adresse ou même compte). L'adresse ne sert qu'à dédoublonner, jamais renvoyée.
 */
function toGuests(rows: Row[], json: unknown): UserCrmBookingGuest[] {
  const seen = new Set<string>();
  const out: UserCrmBookingGuest[] = [];
  const add = (email: unknown, userId: unknown, g: UserCrmBookingGuest) => {
    const keys = [str(email) && `e:${(email as string).toLowerCase()}`, str(userId) && `u:${userId}`]
      .filter((k): k is string => !!k);
    if (keys.some((k) => seen.has(k))) return;
    keys.forEach((k) => seen.add(k));
    out.push(g);
  };
  for (const r of rows) {
    add(r.email, r.user_id, {
      name: str(r.name), status: str(r.status), paymentStatus: str(r.payment_status), amountPaid: num(r.amount_paid) ?? 0,
    });
  }
  if (Array.isArray(json)) {
    for (const g of json as Row[]) {
      if (!g || typeof g !== 'object') continue;
      add(g.email, g.userId, {
        name: str(g.name), status: str(g.status), paymentStatus: str(g.paymentStatus), amountPaid: num(g.amountPaid) ?? 0,
      });
    }
  }
  return out;
}

function toGlobalDiscount(v: unknown): { type: string; value: number } | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const type = str((v as Row).type);
  const value = num((v as Row).value);
  return type && value !== null ? { type, value } : null;
}

export function toBookingDetail(r: Row): UserBookingDetail {
  const items = Array.isArray(r.order_items) ? (r.order_items as Row[]) : [];
  items.sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
  return {
    ...toCrmBooking(r),
    bookingSource: str(r.booking_source),
    cancelledBy: str(r.cancelled_by),
    cancellationReason: str(r.cancellation_reason),
    refusalReason: str(r.refusal_reason),
    autoClosedAt: str(r.auto_closed_at),
    specialRequests: str(r.special_requests),
    specialOccasion: str(r.special_occasion),
    tablePreferences: str(r.table_preferences),
    tableLabel: str(r.table_label),
    assignedTableCount: Array.isArray(r.booking_table_assignments) ? r.booking_table_assignments.length : 0,
    actualArrivalTime: str(r.actual_arrival_time),
    durationMinutes: num(r.reservation_duration_minutes),
    paymentMethod: str(r.payment_method),
    paidAt: str(r.paid_at),
    previouslyPaidAmount: num(r.previously_paid_amount),
    serviceFeeAmount: num(r.service_fee_amount),
    refundAmount: num(r.refund_amount),
    refundStatus: str(r.refund_status),
    requiresDeposit: bool(r.requires_deposit),
    depositAmount: num(r.deposit_amount),
    depositStatus: str(r.deposit_status),
    depositAuthorizedAt: str(r.deposit_authorized_at),
    globalDiscount: toGlobalDiscount(r.global_discount),
    couponCode: str(r.coupon_code),
    marketingDiscountAmount: num(r.marketing_discount_amount),
    isSplitBill: bool(r.is_split_bill),
    createdAt: str(r.created_at),
    orderItems: items.map(toOrderItem),
    guests: toGuests(Array.isArray(r.booking_guests) ? r.booking_guests : [], r.guests),
  };
}

/** Taux d'arrivée en % (arrondi), null si aucune réservation honorée ni no-show. */
export function arrivalRate(completed: number | null, noShow: number | null): number | null {
  if (completed === null || noShow === null) return null;
  const done = completed + noShow;
  return done === 0 ? null : Math.round((completed / done) * 100);
}

// ── Privatisations ─────────────────────────────────────────────────────────────────────────

export const PRIVATIZATION_LIST_COLUMNS =
  'id, restaurant_id, date, start_time, end_time, guest_count, formula_name, status, total_price, restaurants(name)';

/** Détail : jamais quote_signer_ip, signature_audit, coordonnées ni identifiants Stripe. */
export const PRIVATIZATION_DETAIL_COLUMNS =
  `${PRIVATIZATION_LIST_COLUMNS}, organizer_user_id, occasion_type, special_requests, is_full_venue, `
  + 'formula_id, formula_price, quote_version, quote_accepted, quote_accepted_at, quote_signed_at, '
  + 'quote_line_items, quote_pdf_url, signed_quote_pdf_url, payment_type, deposit_amount, '
  + 'remaining_amount, balance_due_date, cancelled_at, cancelled_by, chat_id, created_at';

/** Versions de devis : jamais signer_ip ni signature_audit. */
export const QUOTE_VERSION_COLUMNS =
  'id, version, status, total_price, payment_type, deposit_amount, created_at, signed_at, decided_at, '
  + 'quote_pdf_url, signed_quote_pdf_url';

export function toCrmPrivatization(r: Row): UserCrmPrivatization {
  return {
    id: r.id,
    restaurantId: r.restaurant_id,
    restaurantName: joinedName(r.restaurants),
    date: str(r.date),
    startTime: str(r.start_time),
    endTime: str(r.end_time),
    guestCount: num(r.guest_count) ?? 0,
    formulaName: str(r.formula_name),
    status: str(r.status) ?? 'pending',
    totalPrice: num(r.total_price),
  };
}

function toQuoteLines(v: unknown): UserCrmQuoteLine[] {
  if (!Array.isArray(v)) return [];
  return (v as Row[]).filter((l) => l && typeof l === 'object').map((l) => ({
    description: str(l.description) ?? '',
    quantity: num(l.quantity) ?? 1,
    unitPrice: num(l.unitPrice) ?? 0,
    vatRate: num(l.vatRate),
  }));
}

export function toQuoteVersion(r: Row): UserCrmQuoteVersion {
  return {
    id: r.id,
    version: num(r.version) ?? 1,
    status: str(r.status) ?? 'proposed',
    totalPrice: num(r.total_price),
    paymentType: str(r.payment_type),
    depositAmount: num(r.deposit_amount),
    createdAt: str(r.created_at),
    signedAt: str(r.signed_at),
    decidedAt: str(r.decided_at),
    quotePdfUrl: str(r.quote_pdf_url),
    signedQuotePdfUrl: str(r.signed_quote_pdf_url),
  };
}

export function toPrivatizationPayment(r: Row): UserCrmPrivatizationPayment {
  return {
    id: r.id,
    kind: str(r.kind) ?? '',
    method: str(r.method) ?? '',
    status: str(r.status) ?? '',
    amount: num(r.amount) ?? 0,
    amountReceived: num(r.amount_received) ?? 0,
    refundedAmount: num(r.refunded_amount) ?? 0,
    quoteVersion: num(r.quote_version),
    paidAt: str(r.paid_at),
    createdAt: str(r.created_at),
  };
}

export function toPrivatizationRefund(r: Row): UserCrmPrivatizationRefund {
  return {
    id: r.id,
    amount: num(r.amount) ?? 0,
    status: str(r.status) ?? '',
    reason: str(r.reason) ?? '',
    createdAt: str(r.created_at),
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function toPrivatizationDetail(
  r: Row,
  extra: {
    formula: UserPrivatizationDetail['formula'];
    quoteVersions: UserCrmQuoteVersion[] | null;
    payments: UserCrmPrivatizationPayment[] | null;
    refunds: UserCrmPrivatizationRefund[] | null;
    hasChat: boolean;
  },
): UserPrivatizationDetail {
  // Paiements ou remboursements illisibles : montants inconnus (null, « — »), jamais 0.
  const paidAmount = extra.payments && round2(extra.payments
    .filter((p) => p.status === 'succeeded')
    .reduce((s, p) => s + p.amountReceived, 0));
  const refundedAmount = extra.refunds && round2(extra.refunds
    .filter((x) => x.status === 'succeeded')
    .reduce((s, x) => s + x.amount, 0));
  const total = num(r.total_price);
  const stored = num(r.remaining_amount);
  return {
    ...toCrmPrivatization(r),
    occasionType: str(r.occasion_type),
    specialRequests: str(r.special_requests),
    isFullVenue: bool(r.is_full_venue),
    formulaPrice: num(r.formula_price),
    formula: extra.formula,
    quoteVersion: num(r.quote_version),
    quoteAccepted: bool(r.quote_accepted),
    quoteAcceptedAt: str(r.quote_accepted_at),
    quoteSignedAt: str(r.quote_signed_at),
    quoteLines: toQuoteLines(r.quote_line_items),
    quotePdfUrl: str(r.quote_pdf_url),
    signedQuotePdfUrl: str(r.signed_quote_pdf_url),
    paymentType: str(r.payment_type),
    depositAmount: num(r.deposit_amount),
    paidAmount,
    refundedAmount,
    // Reste à payer : valeur tenue par le serveur, sinon total moins ce qui est encaissé.
    remainingAmount: stored ?? (total === null || paidAmount === null ? null : Math.max(0, round2(total - paidAmount))),
    balanceDueDate: str(r.balance_due_date),
    cancelledAt: str(r.cancelled_at),
    cancelledBy: str(r.cancelled_by),
    createdAt: str(r.created_at),
    hasChat: extra.hasChat,
    quoteVersions: extra.quoteVersions,
    payments: extra.payments,
    refunds: extra.refunds,
  };
}

export function toChatMessage(r: Row, organizerId: string): UserCrmChatMessage {
  return {
    id: r.id,
    sender: r.sender_id === organizerId ? 'client' : 'restaurant',
    content: typeof r.content === 'string' ? r.content : '',
    createdAt: str(r.created_at),
    attachmentUrl: str(r.attachment_url),
    attachmentName: str(r.attachment_name),
    attachmentType: str(r.attachment_type),
  };
}

// ── Avis ───────────────────────────────────────────────────────────────────────────────────

export const REVIEW_COLUMNS =
  'id, restaurant_id, rating, comment, reply, restaurant_reply, replied_at, is_hidden, reported_count, created_at, restaurants(name)';

export function toCrmReview(r: Row): UserCrmReview {
  return {
    id: r.id,
    restaurantId: r.restaurant_id,
    restaurantName: joinedName(r.restaurants),
    rating: num(r.rating) ?? 0,
    comment: str(r.comment),
    // L'app écrit restaurant_reply ; reply est l'ancienne colonne.
    reply: str(r.restaurant_reply) ?? str(r.reply),
    repliedAt: str(r.replied_at),
    isHidden: bool(r.is_hidden),
    reportedCount: num(r.reported_count) ?? 0,
    createdAt: str(r.created_at),
  };
}

// ── Fichiers chat-files ────────────────────────────────────────────────────────────────────

export const CHAT_FILES_BUCKET = 'chat-files';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Chemin dans chat-files d'une référence enregistrée : URL Supabase Storage
 * (/object/<public|sign|authenticated>/chat-files/…) ou chemin brut. Autre bucket, encodage
 * invalide, segment « . » / « .. » ou « / » encodé : null (même règle que chatFilePathFromUrl
 * de theresto_app).
 */
export function chatFilePath(stored: string | null | undefined): string | null {
  if (!stored) return null;
  let segments: string[];
  try {
    if (/^https?:\/\//i.test(stored)) {
      const raw = new URL(stored).pathname.split('/').filter((s) => s.length > 0);
      const i = raw.indexOf('object');
      if (i === -1 || i + 3 >= raw.length) return null;
      if (!['public', 'sign', 'authenticated'].includes(raw[i + 1])) return null;
      if (raw[i + 2] !== CHAT_FILES_BUCKET) return null;
      segments = raw.slice(i + 3).map(decodeURIComponent);
    } else {
      if (stored.includes('://') || stored.startsWith('/')) return null;
      segments = stored.split('/');
    }
  } catch {
    return null;
  }
  if (segments.length === 0 || segments.some((s) => s === '' || s === '.' || s === '..' || s.includes('/'))) return null;
  return segments.join('/');
}

/**
 * Le fichier appartient-il à la privatisation ? Ses devis, avenants et pièces jointes sont
 * déposés dans la conversation liée (chat_attachments/<chatId>/…, ChatFileUploadService de
 * theresto_app). events/<id>/… sert aux devis des repas de groupe (réservations) : refusé ici.
 */
export function chatFileBelongsTo(path: string, chatIds: string[]): string | null {
  const [folder, id] = path.split('/');
  if (folder !== 'chat_attachments' || !id || !UUID.test(id)) return null;
  const match = chatIds.find((c) => c.toLowerCase() === id.toLowerCase());
  return match ?? null;
}

// ── Libellés ───────────────────────────────────────────────────────────────────────────────

export const BOOKING_STATUS_LABELS: Record<string, string> = {
  pending: 'En attente',
  confirmed: 'Confirmée',
  cancelled: 'Annulée',
  refused: 'Refusée',
  completed: 'Terminée',
  incomplete: 'Incomplète',
  changeRequested: 'Nouvel horaire proposé',
  collectingOrders: 'Addition partagée en cours',
  noShow: 'No-show',
};

/** Libellé du statut, auto-clôture comprise (« Non confirmée », « Réputée honorée »). */
export function bookingStatusLabel(status: string, autoCloseReason: string | null): string {
  if (autoCloseReason === 'pending_expired' || autoCloseReason === 'proposal_unanswered') {
    if (status === 'refused') return 'Non confirmée';
  }
  if (autoCloseReason === 'service_ended' && status === 'completed') return 'Réputée honorée';
  return BOOKING_STATUS_LABELS[status] ?? status;
}

export type BadgeVariant = 'primary' | 'success' | 'warning' | 'error' | 'gray';

export function bookingStatusVariant(status: string): BadgeVariant {
  switch (status) {
    case 'completed': return 'success';
    case 'confirmed': return 'primary';
    case 'pending':
    case 'changeRequested':
    case 'collectingOrders': return 'warning';
    case 'cancelled':
    case 'refused':
    case 'noShow': return 'error';
    default: return 'gray';
  }
}

export const AUTO_CLOSE_LABELS: Record<string, string> = {
  pending_expired: 'Demande non confirmée avant la fin du service',
  proposal_unanswered: 'Nouvel horaire proposé resté sans réponse',
  service_ended: 'Réputée honorée à la fin du service',
};

export const RESERVATION_TYPE_LABELS: Record<string, string> = {
  tableReservation: 'Table',
  takeaway: 'Click & Collect',
  preOrderNormal: 'Précommande',
  preOrderTimedService: 'Précommande onTime',
};

export const BOOKING_SOURCE_LABELS: Record<string, string> = {
  app: 'App TheResto',
  widget: 'Widget',
  staff: 'Saisie par le restaurant',
};

export const CANCELLED_BY_LABELS: Record<string, string> = {
  customer: 'Le client',
  organizer: 'Le client (organisateur)',
  restaurant: 'Le restaurant',
  system: 'TheResto (automatique)',
};

/** Intitulé de l'auteur de la fin selon le statut (cancelled_by sert aussi aux refus et no-show). */
export function cancelledByCaption(status: string): string {
  switch (status) {
    case 'cancelled': return 'Annulée par';
    case 'refused': return 'Refusée par';
    case 'noShow': return 'No-show déclaré par';
    default: return 'Clôturée par';
  }
}

export const REFUND_STATUS_LABELS: Record<string, string> = {
  pending: 'En cours',
  requires_action: 'Coordonnées bancaires demandées au client',
  succeeded: 'Effectué',
  failed: 'Échoué',
  canceled: 'Annulé',
};

export const BOOKING_PAYMENT_METHOD_LABELS: Record<string, string> = {
  stripe: 'Paiement en ligne',
  card: 'Carte bancaire',
  stripeCard: 'Carte en ligne',
  cashCounter: 'Espèces au comptoir',
  cardCounter: 'Carte au comptoir',
  stripeDeposit: 'Empreinte bancaire',
  onSite: 'Sur place',
  on_site: 'Sur place',
};

const OCCASION_LABELS: Record<string, string> = {
  none: '',
  birthday: 'Anniversaire',
  anniversary: 'Célébration',
  businessmeeting: 'Repas d’affaires',
  romantic: 'Soirée romantique',
  other: 'Autre',
};

/** Occasion enregistrée par l'app (nom d'énumération), sinon le texte tel quel ; vide : null. */
export function occasionLabel(v: string | null | undefined): string | null {
  const value = (v ?? '').trim();
  if (!value) return null;
  const known = OCCASION_LABELS[value.replace(/_/g, '').toLowerCase()];
  if (known !== undefined) return known || null;
  return value;
}

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  requires_action: 'Action requise du client',
  requires_payment_method: 'Moyen de paiement à fournir',
  requires_capture: 'Autorisé',
  pending: 'En attente',
  authorized: 'Autorisé',
  paid: 'Payé',
  failed: 'Échoué',
  canceled: 'Annulé',
  expired: 'Expiré',
  refunded: 'Remboursé',
  partially_refunded: 'Remboursé en partie',
  unpaid: 'Non payé',
  processing: 'En cours',
  succeeded: 'Payé',
};

export const DEPOSIT_STATUS_LABELS: Record<string, string> = {
  none: 'Aucune',
  pending: 'Demandée',
  authorized: 'Autorisée',
  released: 'Libérée',
  captured: 'Encaissée',
  failed: 'Échouée',
  expired: 'Expirée',
  canceled: 'Annulée',
};

export const GUEST_STATUS_LABELS: Record<string, string> = {
  invited: 'Invité',
  ordering: 'Commande en cours',
  paid: 'A payé',
  declined: 'A décliné',
};

export const PRIVATIZATION_STATUS_LABELS: Record<string, string> = {
  pending: 'En attente',
  pendingQuoteAcceptance: 'Devis à accepter',
  confirmed: 'Confirmée',
  refused: 'Refusée',
  cancelled: 'Annulée',
  changeRequested: 'Modification demandée',
};

export function privatizationStatusVariant(status: string): BadgeVariant {
  switch (status) {
    case 'confirmed': return 'success';
    case 'pending':
    case 'pendingQuoteAcceptance':
    case 'changeRequested': return 'warning';
    case 'cancelled':
    case 'refused': return 'error';
    default: return 'gray';
  }
}

export const QUOTE_VERSION_STATUS_LABELS: Record<string, string> = {
  proposed: 'Proposé',
  signed: 'Signé',
  refused: 'Refusé',
  superseded: 'Remplacé',
  withdrawn: 'Retiré',
};

export const PRIVATIZATION_PAYMENT_KIND_LABELS: Record<string, string> = {
  full: 'Paiement total',
  deposit: 'Acompte',
  balance: 'Solde',
  amendment: 'Avenant',
};

export const PRIVATIZATION_PAYMENT_METHOD_LABELS: Record<string, string> = {
  card: 'Carte',
  bank_transfer: 'Virement',
};

export const PRIVATIZATION_REFUND_REASON_LABELS: Record<string, string> = {
  cancellation: 'Annulation',
  amendment: 'Avenant',
};

/** Libellé connu, sinon la valeur brute (un code), sinon « — ». */
export function label(map: Record<string, string>, v: string | null | undefined): string {
  if (!v) return '—';
  return map[v] ?? v;
}
