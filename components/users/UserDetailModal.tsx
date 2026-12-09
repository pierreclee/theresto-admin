'use client';

import { useState, useEffect } from 'react';
import type React from 'react';
import { X, ShieldAlert, ChevronRight, Store, Phone, Calendar } from 'lucide-react';
import type { AppUser, ModerationAction } from '@/lib/types/user';
import { useUserCrmProfile, useModerateUser } from '@/lib/hooks/useUsers';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { ModerationBadge } from './ModerationBadge';
import { RoleBadge } from './RoleBadge';
import { ModerationModal } from './ModerationModal';
import { InviteRestaurantModal } from '@/components/restaurants/InviteRestaurantModal';
import { Badge } from '@/components/shared/Badge';
import {
  PRIVATIZATION_STATUS_LABELS, RESERVATION_TYPE_LABELS, bookingStatusLabel, bookingStatusVariant, label,
  privatizationStatusVariant,
} from '@/lib/utils/userCrm';
import { formatDay, formatEuro, plural } from './crmFormat';
import { UserBookingDetailModal } from './UserBookingDetailModal';
import { UserPrivatizationDetailModal } from './UserPrivatizationDetailModal';
import { ReliabilitySection } from './ReliabilitySection';

const ARRIVAL_RATE_HELP =
  'Taux d’arrivée : réservations honorées (réputées honorées comprises) / (honorées + no-show).';
const SPENT_HELP =
  'Dépensé : réservations payées en ligne par le titulaire, remboursements déduits, hors privatisations et parts d’invité.';

function countText(n: number | null): string {
  return n === null ? '—' : String(n);
}

function StatTile({ label: text, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-gray-50 rounded-xl border border-gray-100 p-3 text-center min-w-0" title={hint}>
      <p className="text-base sm:text-lg font-bold text-gray-900 truncate">{value}</p>
      <p className="text-xs text-gray-400">{text}</p>
    </div>
  );
}

/** Lecture en échec : jamais affichée comme une liste vide. */
function Unreadable() {
  return <p className="text-xs text-red-500 px-1">Illisible pour le moment.</p>;
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-medium text-gray-600 uppercase tracking-wide mb-2">{children}</p>;
}

/** Ligne cliquable (ouvre un détail) : bouton natif, curseur et clavier compris. */
function RowButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left flex items-center justify-between gap-3 px-3 py-2 bg-gray-50 rounded-lg border border-gray-100 hover:border-orange-200 hover:bg-orange-50 transition-colors"
    >
      {children}
    </button>
  );
}

interface Props {
  user: AppUser;
  onClose: () => void;
}

export function UserDetailModal({ user, onClose }: Props) {
  const [showModerationModal, setShowModerationModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [openBookingId, setOpenBookingId] = useState<string | null>(null);
  const [openPrivatizationId, setOpenPrivatizationId] = useState<string | null>(null);
  const [reliabilityDialogOpen, setReliabilityDialogOpen] = useState(false);
  const { data: profile, isPending, error: profileError } = useUserCrmProfile(user.id);
  const { mutateAsync: moderateUser } = useModerateUser();

  // Use fresh data from CRM profile when available (stays current after moderation)
  const liveUser = profile?.user ?? user;

  // Close on Escape key
  useEffect(() => {
    // Échap ferme d'abord le détail ou la confirmation ouverts.
    if (openBookingId || openPrivatizationId || reliabilityDialogOpen) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, openBookingId, openPrivatizationId, reliabilityDialogOpen]);

  const handleModerate = async (action: ModerationAction, reason?: string) => {
    await moderateUser({ userId: user.id, action, reason });
  };

  const formatDate = (v: string | Date | null | undefined) => {
    if (!v) return null;
    const d = typeof v === 'string' ? new Date(v) : v;
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const isSanctioned = liveUser.moderationStatus !== 'active';

  return (
    <>
      <div className="fixed inset-0 z-40 flex items-start justify-end p-4">
        <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={onClose} />
        <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-lg h-[calc(100vh-2rem)] flex flex-col overflow-hidden">

          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-[#0F1629] text-white flex items-center justify-center text-base font-semibold flex-shrink-0">
                {user.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900 truncate">{user.name}</p>
                <p className="text-xs text-gray-400 truncate">{user.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <ModerationBadge status={liveUser.moderationStatus} />
              <button
                onClick={onClose}
                className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-500 transition-colors"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Scrollable body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">

            {/* Moderation alert — shown prominently when sanctioned */}
            {isSanctioned && liveUser.moderationReason && (
              <div className="p-3 bg-red-50 border border-red-100 rounded-xl">
                <div className="flex items-center gap-2 mb-1">
                  <ShieldAlert size={13} className="text-red-500 flex-shrink-0" />
                  <p className="text-xs font-semibold text-red-700 uppercase tracking-wide">
                    {liveUser.moderationStatus === 'banned' ? 'Compte banni' : 'Compte suspendu'}
                  </p>
                </div>
                <p className="text-xs text-red-600">{liveUser.moderationReason}</p>
                {liveUser.moderatedAt && (
                  <p className="text-xs text-red-400 mt-1">Le {formatDate(liveUser.moderatedAt)}</p>
                )}
              </div>
            )}

            {/* Roles + loyalty */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-gray-50 rounded-xl border border-gray-100 p-3">
                <p className="text-xs text-gray-400 mb-1.5">Rôles</p>
                <div className="flex flex-wrap gap-1">
                  {user.roles.map((r) => <RoleBadge key={r} role={r} />)}
                </div>
              </div>
              <div className="bg-gray-50 rounded-xl border border-gray-100 p-3">
                <p className="text-xs text-gray-400 mb-1">Fidélité</p>
                <div className="flex items-center gap-1.5">
                  <span className="text-yellow-500 text-sm">★</span>
                  <span className="text-sm font-semibold text-gray-800">{user.loyaltyPoints} pts</span>
                </div>
                <p className="text-xs text-gray-400 mt-0.5">{user.lifetimePoints} pts cumulés</p>
              </div>
            </div>

            {/* Contact details */}
            <div className="space-y-1.5">
              {user.phoneNumber && (
                <a
                  href={`tel:${user.phoneNumber}`}
                  className="flex items-center gap-2 text-sm text-gray-600 hover:text-[#FF6B35] transition-colors group"
                >
                  <Phone size={13} className="text-gray-400 group-hover:text-[#FF6B35] transition-colors flex-shrink-0" />
                  {user.phoneNumber}
                </a>
              )}
              {formatDate(user.createdAt) && (
                <div className="flex items-center gap-2 text-xs text-gray-400">
                  <Calendar size={12} className="flex-shrink-0" />
                  Inscrit le {formatDate(user.createdAt)}
                </div>
              )}
            </div>

            {/* Stats */}
            {isPending ? (
              <div className="grid grid-cols-3 gap-3 animate-pulse">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="bg-gray-50 rounded-xl border border-gray-100 p-3 h-20" />
                ))}
              </div>
            ) : profileError ? (
              <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm">
                {actionErrorMessage(profileError, 'Impossible de charger la fiche de cet utilisateur')}
              </div>
            ) : profile && (
              <>
                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                  <StatTile label="Réservations" value={countText(profile.stats.totalBookings)} />
                  <StatTile
                    label="Taux d’arrivée"
                    value={profile.stats.arrivalRate === null ? '—' : `${profile.stats.arrivalRate} %`}
                    hint={ARRIVAL_RATE_HELP}
                  />
                  <StatTile label="Dépensé" value={formatEuro(profile.stats.totalSpent)} hint={SPENT_HELP} />
                </div>
                <p className="text-xs text-gray-500 px-1">
                  {countText(profile.stats.completedBookings)} honorée(s) · {countText(profile.stats.noShowBookings)} no-show
                  {' · '}{countText(profile.stats.cancelledBookings)} annulée(s) · {countText(profile.stats.refusedBookings)} refusée(s)
                  {' · '}{countText(profile.stats.upcomingBookings)} à venir
                </p>
                <p className="text-[11px] text-gray-400 px-1">
                  {ARRIVAL_RATE_HELP} {SPENT_HELP}
                </p>

                {/* Fiabilité : lue à la demande (chaque lecture est journalisée). */}
                <ReliabilitySection userId={user.id} onDialogChange={setReliabilityDialogOpen} />

                {/* Recent bookings */}
                <div>
                  <SectionTitle>Dernières réservations</SectionTitle>
                  {profile.recentBookings === null ? <Unreadable /> : profile.recentBookings.length === 0 ? (
                    <p className="text-xs text-gray-400 px-1">Aucune réservation pour l&apos;instant.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {profile.recentBookings.map((b) => (
                        <RowButton key={b.id} onClick={() => setOpenBookingId(b.id)}>
                          <div className="min-w-0">
                            <p className="text-sm text-gray-700 truncate">{b.restaurantName || 'Restaurant inconnu'}</p>
                            <p className="text-xs text-gray-400">
                              {formatDay(b.bookingDate)}{b.bookingTime ? ` à ${b.bookingTime}` : ''}
                              {' · '}{plural(b.numberOfGuests, 'convive', 'convives')}
                              {' · '}{label(RESERVATION_TYPE_LABELS, b.reservationType)}
                            </p>
                          </div>
                          <Badge
                            size="sm"
                            label={bookingStatusLabel(b.status, b.autoCloseReason)}
                            variant={bookingStatusVariant(b.status)}
                          />
                        </RowButton>
                      ))}
                    </div>
                  )}
                </div>

                {/* Privatizations */}
                {profile.privatizations === null ? (
                  <div><SectionTitle>Privatisations</SectionTitle><Unreadable /></div>
                ) : profile.privatizations.length > 0 && (
                  <div>
                    <SectionTitle>Privatisations</SectionTitle>
                    <div className="space-y-1.5">
                      {profile.privatizations.map((p) => (
                        <RowButton key={p.id} onClick={() => setOpenPrivatizationId(p.id)}>
                          <div className="min-w-0">
                            <p className="text-sm text-gray-700 truncate">{p.restaurantName || 'Restaurant inconnu'}</p>
                            <p className="text-xs text-gray-400">
                              {formatDay(p.date)}
                              {p.startTime ? ` · ${p.startTime}${p.endTime ? `–${p.endTime}` : ''}` : ''}
                              {' · '}{plural(p.guestCount, 'invité', 'invités')}
                              {p.formulaName ? ` · ${p.formulaName}` : ''}
                              {p.totalPrice !== null ? ` · ${formatEuro(p.totalPrice)}` : ''}
                            </p>
                          </div>
                          <Badge
                            size="sm"
                            label={label(PRIVATIZATION_STATUS_LABELS, p.status)}
                            variant={privatizationStatusVariant(p.status)}
                          />
                        </RowButton>
                      ))}
                    </div>
                  </div>
                )}

                {/* Favorite restaurants */}
                {profile.favoriteRestaurants === null ? (
                  <div><SectionTitle>Restaurants favoris</SectionTitle><Unreadable /></div>
                ) : profile.favoriteRestaurants.length > 0 && (
                  <div>
                    <SectionTitle>Restaurants favoris</SectionTitle>
                    <div className="space-y-1.5">
                      {profile.favoriteRestaurants.map((r) => (
                        <div key={r.restaurantId} className="flex items-center justify-between px-3 py-2 bg-gray-50 rounded-lg border border-gray-100">
                          <div className="flex items-center gap-2 min-w-0">
                            <Store size={13} className="text-gray-400 flex-shrink-0" />
                            <span className="text-sm text-gray-700 truncate">{r.restaurantName || 'Restaurant inconnu'}</span>
                          </div>
                          {/* Compte illisible (null) : compteur masqué plutôt que « 0 visite ». */}
                          {r.bookingCount !== null && (
                            <span className="text-xs text-gray-400 flex-shrink-0">
                              {plural(r.bookingCount, 'visite', 'visites')}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Reviews */}
                <div>
                  <SectionTitle>Avis laissés</SectionTitle>
                  {profile.reviews === null ? <Unreadable /> : profile.reviews.length === 0 ? (
                    <p className="text-xs text-gray-400 px-1">Aucun avis.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {profile.reviews.map((r) => (
                        <div key={r.id} className="px-3 py-2 bg-gray-50 rounded-lg border border-gray-100 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm text-gray-700 truncate min-w-0">{r.restaurantName || 'Restaurant inconnu'}</p>
                            <span role="img" className="text-xs text-yellow-600 flex-shrink-0" aria-label={`Note ${r.rating} sur 5`}>
                              <span aria-hidden="true">{'★'.repeat(Math.max(0, Math.min(5, r.rating)))}</span>
                              <span aria-hidden="true" className="text-gray-300">{'★'.repeat(Math.max(0, 5 - Math.min(5, r.rating)))}</span>
                            </span>
                          </div>
                          <p className="text-xs text-gray-400">
                            {formatDay(r.createdAt)}
                            {r.reportedCount > 0 ? ` · ${plural(r.reportedCount, 'signalement', 'signalements')}` : ''}
                          </p>
                          {r.isHidden && <Badge size="sm" label="Masqué" variant="error" />}
                          {r.comment && <p className="text-sm text-gray-700 whitespace-pre-wrap break-words">{r.comment}</p>}
                          {r.reply && (
                            <div className="mt-1 border-l-2 border-orange-200 pl-2">
                              <p className="text-[11px] font-semibold text-gray-500">
                                Réponse du restaurant{r.repliedAt ? ` · ${formatDay(r.repliedAt)}` : ''}
                              </p>
                              <p className="text-sm text-gray-600 whitespace-pre-wrap break-words">{r.reply}</p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Footer — actions */}
          <div className="px-5 py-4 border-t border-gray-100 flex-shrink-0 space-y-2">
            {!liveUser.restaurantId && (
              <button
                onClick={() => setShowInviteModal(true)}
                className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl border border-gray-200 hover:border-orange-200 hover:bg-orange-50 transition-colors group"
              >
                <div className="flex items-center gap-2">
                  <Store size={14} className="text-gray-400 group-hover:text-orange-500 transition-colors" />
                  <span className="text-sm font-medium text-gray-700">Inviter à créer un restaurant</span>
                </div>
                <ChevronRight size={14} className="text-gray-300 group-hover:text-orange-400" />
              </button>
            )}
            <button
              onClick={() => setShowModerationModal(true)}
              className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl border border-gray-200 hover:border-orange-200 hover:bg-orange-50 transition-colors group"
            >
              <div className="flex items-center gap-2">
                <ShieldAlert size={14} className="text-gray-400 group-hover:text-orange-500 transition-colors" />
                <span className="text-sm font-medium text-gray-700">
                  {isSanctioned ? 'Modifier la modération' : 'Suspendre ou bannir'}
                </span>
              </div>
              <ChevronRight size={14} className="text-gray-300 group-hover:text-orange-400" />
            </button>
          </div>
        </div>
      </div>

      {showModerationModal && (
        <div className="relative z-50">
          <ModerationModal
            user={liveUser}
            onConfirm={handleModerate}
            onClose={() => setShowModerationModal(false)}
          />
        </div>
      )}

      {openBookingId && (
        <UserBookingDetailModal userId={user.id} bookingId={openBookingId} onClose={() => setOpenBookingId(null)} />
      )}

      {openPrivatizationId && (
        <UserPrivatizationDetailModal
          userId={user.id}
          privatizationId={openPrivatizationId}
          onClose={() => setOpenPrivatizationId(null)}
        />
      )}

      {showInviteModal && (
        <InviteRestaurantModal
          initialEmail={liveUser.email}
          onClose={() => setShowInviteModal(false)}
        />
      )}
    </>
  );
}
