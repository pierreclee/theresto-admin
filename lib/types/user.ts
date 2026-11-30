export type ModerationStatus = 'active' | 'suspended' | 'banned';
export type ModerationAction = 'suspend' | 'ban' | 'activate';

export interface AppUser {
  id: string;
  email: string;
  name: string;
  phoneNumber?: string;
  photoUrl?: string;
  roles: string[];
  restaurantId?: string;
  loyaltyPoints: number;
  lifetimePoints: number;
  moderationStatus: ModerationStatus;
  moderationReason?: string;
  moderatedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

/**
 * Comptes exacts des réservations du compte (bookings.user_id), null si le compte n'a pas pu
 * être lu. arrivalRate : honorées / (honorées + no-show), en %, null sans réservation terminée.
 * totalSpent : paiements en ligne encaissés (payment_status « paid »), remboursements déduits.
 */
export interface UserCrmStats {
  totalBookings: number | null;
  completedBookings: number | null;
  noShowBookings: number | null;
  cancelledBookings: number | null;
  refusedBookings: number | null;
  upcomingBookings: number | null;
  arrivalRate: number | null;
  totalSpent: number | null;
}

export interface UserCrmBooking {
  id: string;
  restaurantId: string;
  restaurantName: string;
  /** AAAA-MM-JJ */
  bookingDate: string | null;
  /** HH:MM */
  bookingTime: string | null;
  numberOfGuests: number;
  reservationType: string;
  status: string;
  autoCloseReason: string | null;
  totalAmount: number | null;
  paidAmount: number | null;
  paymentStatus: string | null;
}

export interface UserCrmOrderItem {
  id: string;
  name: string;
  quantity: number;
  price: number;
  originalPrice: number | null;
  discountType: string | null;
  discountValue: number | null;
  paymentStatus: string | null;
  isPreOrdered: boolean;
}

/** Invité d'une addition partagée : nom, statut et montant, jamais son adresse (tiers). */
export interface UserCrmBookingGuest {
  name: string | null;
  status: string | null;
  paymentStatus: string | null;
  amountPaid: number;
}

export interface UserBookingDetail extends UserCrmBooking {
  bookingSource: string | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  refusalReason: string | null;
  autoClosedAt: string | null;
  specialRequests: string | null;
  specialOccasion: string | null;
  tablePreferences: string | null;
  tableLabel: string | null;
  assignedTableCount: number;
  actualArrivalTime: string | null;
  durationMinutes: number | null;
  paymentMethod: string | null;
  paidAt: string | null;
  previouslyPaidAmount: number | null;
  serviceFeeAmount: number | null;
  refundAmount: number | null;
  refundStatus: string | null;
  requiresDeposit: boolean;
  depositAmount: number | null;
  depositStatus: string | null;
  depositAuthorizedAt: string | null;
  globalDiscount: { type: string; value: number } | null;
  couponCode: string | null;
  marketingDiscountAmount: number | null;
  isSplitBill: boolean;
  createdAt: string | null;
  orderItems: UserCrmOrderItem[];
  guests: UserCrmBookingGuest[];
}

export interface UserCrmPrivatization {
  id: string;
  restaurantId: string;
  restaurantName: string;
  /** Date (instant ISO) du jour de la privatisation. */
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  guestCount: number;
  formulaName: string | null;
  status: string;
  totalPrice: number | null;
}

export interface UserCrmQuoteLine {
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: number | null;
}

/** Version de devis : jamais l'IP ni la piste d'audit de la signature. */
export interface UserCrmQuoteVersion {
  id: string;
  version: number;
  status: string;
  totalPrice: number | null;
  paymentType: string | null;
  depositAmount: number | null;
  createdAt: string | null;
  signedAt: string | null;
  decidedAt: string | null;
  quotePdfUrl: string | null;
  signedQuotePdfUrl: string | null;
}

export interface UserCrmPrivatizationPayment {
  id: string;
  kind: string;
  method: string;
  status: string;
  amount: number;
  amountReceived: number;
  refundedAmount: number;
  quoteVersion: number | null;
  paidAt: string | null;
  createdAt: string | null;
}

export interface UserCrmPrivatizationRefund {
  id: string;
  amount: number;
  status: string;
  reason: string;
  createdAt: string | null;
}

export interface UserPrivatizationDetail extends UserCrmPrivatization {
  occasionType: string | null;
  specialRequests: string | null;
  isFullVenue: boolean;
  formulaPrice: number | null;
  formula: { name: string; description: string | null; type: string | null; pricePerPerson: number | null } | null;
  quoteVersion: number | null;
  quoteAccepted: boolean;
  quoteAcceptedAt: string | null;
  quoteSignedAt: string | null;
  quoteLines: UserCrmQuoteLine[];
  quotePdfUrl: string | null;
  signedQuotePdfUrl: string | null;
  paymentType: string | null;
  depositAmount: number | null;
  /** null : paiements illisibles. */
  paidAmount: number | null;
  /** null : remboursements illisibles. */
  refundedAmount: number | null;
  remainingAmount: number | null;
  balanceDueDate: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  createdAt: string | null;
  hasChat: boolean;
  /** null : lecture en échec (« Illisible »). */
  quoteVersions: UserCrmQuoteVersion[] | null;
  payments: UserCrmPrivatizationPayment[] | null;
  refunds: UserCrmPrivatizationRefund[] | null;
}

export interface UserCrmChatMessage {
  id: string;
  sender: 'client' | 'restaurant';
  content: string;
  createdAt: string | null;
  attachmentUrl: string | null;
  attachmentName: string | null;
  attachmentType: string | null;
}

/** truncated : limite de 500 atteinte, seuls les derniers messages sont renvoyés. */
export interface UserCrmConversation {
  messages: UserCrmChatMessage[];
  truncated: boolean;
}

export interface UserCrmFavorite {
  restaurantId: string;
  restaurantName: string;
  /** Réservations honorées ; null si le compte n'a pas pu être lu. */
  bookingCount: number | null;
}

export interface UserCrmReview {
  id: string;
  restaurantId: string;
  restaurantName: string;
  rating: number;
  comment: string | null;
  reply: string | null;
  repliedAt: string | null;
  isHidden: boolean;
  reportedCount: number;
  createdAt: string | null;
}

export interface UserCrmProfile {
  user: AppUser;
  stats: UserCrmStats;
  /** Listes : null si la lecture a échoué (« Illisible »), jamais confondu avec une liste vide. */
  recentBookings: UserCrmBooking[] | null;
  favoriteRestaurants: UserCrmFavorite[] | null;
  privatizations: UserCrmPrivatization[] | null;
  reviews: UserCrmReview[] | null;
}
