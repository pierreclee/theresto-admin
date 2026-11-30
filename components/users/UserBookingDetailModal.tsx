'use client';

import type React from 'react';
import { Modal } from '@/components/shared/Modal';
import { Badge } from '@/components/shared/Badge';
import { useUserBookingDetail } from '@/lib/hooks/useUsers';
import { actionErrorMessage } from '@/lib/api/actionResult';
import {
  AUTO_CLOSE_LABELS, BOOKING_SOURCE_LABELS, CANCELLED_BY_LABELS, DEPOSIT_STATUS_LABELS, GUEST_STATUS_LABELS,
  BOOKING_PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, REFUND_STATUS_LABELS, RESERVATION_TYPE_LABELS,
  bookingStatusLabel, bookingStatusVariant, cancelledByCaption, label, occasionLabel,
} from '@/lib/utils/userCrm';
import { formatDateTime, formatDay, formatEuro, plural } from './crmFormat';

interface Props {
  userId: string;
  bookingId: string;
  onClose: () => void;
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{title}</h3>
      {children}
    </section>
  );
}

/** Liste de champs : libellé à gauche, valeur à droite ; valeur absente masquée. */
export function Fields({ items }: { items: [string, React.ReactNode | null | undefined][] }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== '—');
  if (shown.length === 0) return <p className="text-xs text-gray-400">—</p>;
  return (
    <dl className="divide-y divide-gray-50 rounded-lg border border-gray-100 bg-gray-50">
      {shown.map(([k, v]) => (
        <div key={k} className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <dt className="text-xs text-gray-500 flex-shrink-0">{k}</dt>
          <dd className="text-sm text-gray-800 sm:text-right break-words min-w-0">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function discountText(type: string | null, value: number | null): string | null {
  if (!type || value === null) return null;
  return type === 'percentage' ? `-${value} %` : `-${formatEuro(value)}`;
}

export function UserBookingDetailModal({ userId, bookingId, onClose }: Props) {
  const { data: b, isPending, error } = useUserBookingDetail(userId, bookingId);

  return (
    <Modal isOpen onClose={onClose} title="Détail de la réservation" size="lg">
      {isPending ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => <div key={i} className="h-16 rounded-lg bg-gray-100" />)}
        </div>
      ) : error || !b ? (
        <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm">
          {actionErrorMessage(error, 'Impossible de charger cette réservation')}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-base font-semibold text-gray-900 break-words">{b.restaurantName || 'Restaurant inconnu'}</p>
              <p className="text-sm text-gray-500">
                {formatDay(b.bookingDate)}{b.bookingTime ? ` à ${b.bookingTime}` : ''} · {plural(b.numberOfGuests, 'convive', 'convives')}
              </p>
            </div>
            <Badge label={bookingStatusLabel(b.status, b.autoCloseReason)} variant={bookingStatusVariant(b.status)} />
          </div>

          <Section title="Réservation">
            <Fields items={[
              ['Type', label(RESERVATION_TYPE_LABELS, b.reservationType)],
              ['Source', label(BOOKING_SOURCE_LABELS, b.bookingSource)],
              ['Convives', String(b.numberOfGuests)],
              ['Durée prévue', b.durationMinutes ? `${b.durationMinutes} min` : null],
              ['Table', b.tableLabel ?? (b.assignedTableCount > 0 ? plural(b.assignedTableCount, 'table attribuée', 'tables attribuées') : null)],
              ['Préférence de table', b.tablePreferences],
              ['Occasion', occasionLabel(b.specialOccasion)],
              ['Demande particulière', b.specialRequests],
              ['Arrivée réelle', b.actualArrivalTime ? formatDateTime(b.actualArrivalTime) : null],
              ['Addition partagée', b.isSplitBill ? 'Oui' : null],
              ['Créée le', formatDateTime(b.createdAt)],
            ]} />
          </Section>

          {(b.cancelledBy || b.cancellationReason || b.refusalReason || b.autoCloseReason) && (
            <Section title="Fin de la réservation">
              <Fields items={[
                [cancelledByCaption(b.status), b.cancelledBy ? label(CANCELLED_BY_LABELS, b.cancelledBy) : null],
                ['Motif d’annulation', b.cancellationReason],
                ['Motif de refus', b.refusalReason],
                ['Clôture automatique', b.autoCloseReason ? label(AUTO_CLOSE_LABELS, b.autoCloseReason) : null],
                ['Clôturée le', b.autoClosedAt ? formatDateTime(b.autoClosedAt) : null],
              ]} />
            </Section>
          )}

          <Section title="Commande">
            {b.orderItems.length === 0 ? (
              <p className="text-xs text-gray-400">Aucune ligne de commande.</p>
            ) : (
              <ul className="divide-y divide-gray-50 rounded-lg border border-gray-100 bg-gray-50">
                {b.orderItems.map((it) => (
                  <li key={it.id} className="flex items-start justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm text-gray-800 break-words">{it.quantity} × {it.name || 'Article'}</p>
                      <p className="text-xs text-gray-400">
                        {label(PAYMENT_STATUS_LABELS, it.paymentStatus)}
                        {it.isPreOrdered ? ' · précommandé' : ''}
                        {discountText(it.discountType, it.discountValue) ? ` · remise ${discountText(it.discountType, it.discountValue)}` : ''}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm text-gray-800">{formatEuro(it.price)}</p>
                      {it.originalPrice !== null && it.originalPrice !== it.price && (
                        <p className="text-xs text-gray-400 line-through">{formatEuro(it.originalPrice)}</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {b.guests.length > 0 && (
            <Section title="Invités">
              <ul className="divide-y divide-gray-50 rounded-lg border border-gray-100 bg-gray-50">
                {b.guests.map((g, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm text-gray-800 truncate">{g.name || 'Invité'}</p>
                      <p className="text-xs text-gray-400">
                        {label(GUEST_STATUS_LABELS, g.status)}
                        {g.paymentStatus ? ` · ${label(PAYMENT_STATUS_LABELS, g.paymentStatus)}` : ''}
                      </p>
                    </div>
                    <span className="text-sm text-gray-700 flex-shrink-0">{formatEuro(g.amountPaid)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Paiement">
            <Fields items={[
              ['Total', formatEuro(b.totalAmount)],
              ['Payé', formatEuro(b.paidAmount)],
              ['Déjà payé avant modification', b.previouslyPaidAmount ? formatEuro(b.previouslyPaidAmount) : null],
              ['Frais de service', b.serviceFeeAmount ? formatEuro(b.serviceFeeAmount) : null],
              ['Statut', b.paymentStatus ? label(PAYMENT_STATUS_LABELS, b.paymentStatus) : null],
              ['Méthode', b.paymentMethod ? label(BOOKING_PAYMENT_METHOD_LABELS, b.paymentMethod) : null],
              ['Payé le', b.paidAt ? formatDateTime(b.paidAt) : null],
              ['Remboursé', b.refundAmount ? formatEuro(b.refundAmount) : null],
              ['Statut du remboursement', b.refundStatus ? label(REFUND_STATUS_LABELS, b.refundStatus) : null],
            ]} />
          </Section>

          {(b.requiresDeposit || (b.depositStatus && b.depositStatus !== 'none')) && (
            <Section title="Empreinte bancaire">
              <Fields items={[
                ['Montant', formatEuro(b.depositAmount)],
                ['Statut', label(DEPOSIT_STATUS_LABELS, b.depositStatus)],
                ['Autorisée le', b.depositAuthorizedAt ? formatDateTime(b.depositAuthorizedAt) : null],
              ]} />
            </Section>
          )}

          {(b.globalDiscount || b.couponCode || b.marketingDiscountAmount) && (
            <Section title="Remises">
              <Fields items={[
                ['Remise du restaurant', b.globalDiscount ? discountText(b.globalDiscount.type, b.globalDiscount.value) : null],
                ['Code promo', b.couponCode],
                ['Promotions', b.marketingDiscountAmount ? `-${formatEuro(b.marketingDiscountAmount)}` : null],
              ]} />
            </Section>
          )}
        </div>
      )}
    </Modal>
  );
}
