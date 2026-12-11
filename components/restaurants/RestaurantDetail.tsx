'use client';

import { useState } from 'react';
import {
  Phone,
  MapPin,
  Mail,
  Star,
  TrendingUp,
  Percent,
  ChevronRight,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldOff,
  Globe,
  AtSign,
  Link,
  AlertCircle,
  Pencil,
  LocateFixed,
  User,
  CalendarDays,
  FileText,
  Landmark,
  UserRound,
  FlaskConical,
} from 'lucide-react';
import type { Restaurant } from '@/lib/types/restaurant';
import { OnlineCommissionModal } from './OnlineCommissionModal';
import { PrivatizationCommissionModal } from './PrivatizationCommissionModal';
import { planRateLabel } from './PlanRateModal';
import { useRestaurantCommission } from '@/lib/hooks/useCommissionSettings';
import { formatPercent } from '@/lib/utils/commissionRates';
import { CommissionSection } from './CommissionSection';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { BillingSection } from './BillingSection';
import { PendingLapsesSection, RestaurantAlertsBox } from './PendingLapsesSection';
import { OntimeSection } from './OntimeSection';
import { RechargesSection } from './RechargesSection';
import { SubscriptionModal } from './SubscriptionModal';
import { Modal } from '@/components/shared/Modal';
import { useMarkKbisVerified } from '@/lib/hooks/useRestaurants';
import { ApprovalModal } from './ApprovalModal';
import { DemoListingModal } from './DemoListingModal';
import { EditRestaurantModal } from './EditRestaurantModal';
import { TO_REVIEW_STATUSES } from '@/lib/constants/approval';
import { adminApi } from '@/lib/api/admin';
import { usersApi } from '@/lib/api/users';
import NextLink from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { normalizeSubscriptionPlan } from '@/lib/utils/subscriptionPlan';

const ESTABLISHMENT_LABELS: Record<string, string> = {
  restaurant: 'Restaurant',
  bar: 'Bar',
  brasserie: 'Brasserie',
  bistrot: 'Bistrot',
  gastronomique: 'Gastronomique',
  pizzeria: 'Pizzeria',
  creperie: 'Crêperie',
  fastFood: 'Fast-food',
  cafe: 'Café',
  traiteur: 'Traiteur',
};

const approvalConfig = {
  pending: { label: 'En attente', className: 'bg-orange-50 text-orange-700 border-orange-100', icon: Clock },
  pending_admin_review: { label: 'Revue manuelle', className: 'bg-amber-50 text-amber-700 border-amber-100', icon: Clock },
  approved: { label: 'Approuvé', className: 'bg-green-50 text-green-700 border-green-100', icon: CheckCircle2 },
  rejected: { label: 'Rejeté', className: 'bg-red-50 text-red-700 border-red-100', icon: XCircle },
  suspended: { label: 'Suspendu', className: 'bg-gray-100 text-gray-600 border-gray-200', icon: ShieldOff },
} as const;

type ApprovalKey = keyof typeof approvalConfig;

function ApprovalBadge({ status }: { status: string }) {
  const cfg = approvalConfig[status as ApprovalKey] ?? approvalConfig.pending;
  const Icon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${cfg.className}`}>
      <Icon size={11} />
      {cfg.label}
    </span>
  );
}

function InfoRow({
  icon: Icon,
  label,
  value,
  href,
  mono,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  href?: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start gap-3 py-3 border-b border-gray-50 last:border-0">
      <div className="w-7 h-7 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center flex-shrink-0 mt-0.5">
        <Icon size={13} className="text-gray-500" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-400 mb-0.5">{label}</p>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-[#FF6B35] hover:underline break-all"
          >
            {value}
          </a>
        ) : (
          <p className={`text-sm font-medium text-gray-800 break-words ${mono ? 'font-mono text-xs' : ''}`}>
            {value || '—'}
          </p>
        )}
      </div>
    </div>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="px-5 py-3.5 border-b border-gray-50 bg-gray-50/50">
      <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{title}</h3>
    </div>
  );
}

function TagList({ tags, color = 'gray' }: { tags: string[]; color?: 'gray' | 'orange' | 'blue' }) {
  const colors = {
    gray: 'bg-gray-100 text-gray-600',
    orange: 'bg-orange-50 text-orange-700',
    blue: 'bg-blue-50 text-blue-700',
  };
  if (!tags.length) return <p className="text-sm text-gray-400 px-5 py-3">—</p>;
  return (
    <div className="px-5 py-3 flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <span key={tag} className={`text-xs px-2 py-0.5 rounded-full font-medium ${colors[color]}`}>
          {tag}
        </span>
      ))}
    </div>
  );
}

function ActionRow({
  icon: Icon,
  label,
  sublabel,
  onClick,
  accent,
}: {
  icon: React.ElementType;
  label: string;
  sublabel?: string;
  onClick: () => void;
  accent?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-gray-100 hover:border-[#FF6B35]/30 hover:bg-orange-50/40 transition-colors group text-left"
    >
      <div className="flex items-center gap-3">
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
          accent ? 'bg-yellow-50 border border-yellow-100' : 'bg-gray-50 border border-gray-100'
        }`}>
          <Icon size={14} className={accent ? 'text-yellow-600' : 'text-gray-500'} />
        </div>
        <div>
          <p className="text-sm font-medium text-gray-800">{label}</p>
          {sublabel && <p className="text-xs text-gray-400">{sublabel}</p>}
        </div>
      </div>
      <ChevronRight size={14} className="text-gray-300 group-hover:text-[#FF6B35] transition-colors flex-shrink-0" />
    </button>
  );
}

function formatDate(iso: string | null | undefined) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString('fr-FR', {
    day: '2-digit', month: 'long', year: 'numeric',
  });
}

interface Props {
  restaurant: Restaurant;
}

function OwnerRow({ ownerId }: { ownerId: string }) {
  const { data: owner, isPending, error } = useQuery({
    queryKey: ['user', ownerId],
    queryFn: () => usersApi.getUser(ownerId),
  });
  return (
    <div className="flex items-start gap-3 py-3 border-b border-gray-50 last:border-0">
      <div className="w-7 h-7 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center flex-shrink-0 mt-0.5">
        <UserRound size={13} className="text-gray-500" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-400 mb-0.5">Propriétaire</p>
        {isPending ? (
          <p className="text-sm text-gray-400">Chargement…</p>
        ) : error ? (
          <p className="text-sm text-red-600">{actionErrorMessage(error, 'Indisponible')}</p>
        ) : owner ? (
          <NextLink href={`/users?user=${ownerId}`} className="text-sm font-medium text-[#FF6B35] hover:underline">
            {owner.name || owner.email}
          </NextLink>
        ) : (
          <p className="text-sm text-gray-400">Introuvable</p>
        )}
      </div>
    </div>
  );
}

/**
 * État du Kbis d'après la fiche (contrat : docs/features/onboarding-accompagne.md de l'app).
 * Jamais d'après `kbis_path` seul : la conservation le vide 30 jours après la validation
 * (6 mois après un refus), ou 30 jours après un dépôt plus tardif.
 */
export type KbisState = 'available' | 'expected' | 'removed' | 'missing';

export function kbisState(
  r: Pick<
    Restaurant,
    'kbis_path' | 'kbis_required_later' | 'kbis_submitted_at' | 'approval_approved_at' | 'approval_rejected_at' | 'rejected_at'
  >,
): KbisState {
  if (r.kbis_path) return 'available';
  if (r.kbis_required_later) return 'expected';
  // Un Kbis a été déposé, ou une décision de l'admin a fait courir la conservation.
  if (r.kbis_submitted_at || r.approval_approved_at || r.approval_rejected_at || r.rejected_at) return 'removed';
  return 'missing';
}

export const KBIS_STATE_LABELS: Record<Exclude<KbisState, 'available'>, string> = {
  expected: 'Non fourni (à déposer par le restaurateur depuis le Hub)',
  removed: 'Retiré (durée de conservation écoulée)',
  missing: 'Non fourni',
};

const formatKbisDate = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** Vérifié depuis le dernier dépôt (un nouveau dépôt redemande une vérification). */
export function kbisVerifiedSinceSubmission(
  r: Pick<Restaurant, 'kbis_verified_at' | 'kbis_submitted_at'>,
): boolean {
  if (!r.kbis_verified_at) return false;
  if (!r.kbis_submitted_at) return true;
  return Date.parse(r.kbis_verified_at) >= Date.parse(r.kbis_submitted_at);
}

/**
 * Bouton « Kbis vérifié » proposé seulement si la base connaît la colonne (`undefined` : migration
 * pas encore en place) et si le restaurant n'a pas été validé depuis le dépôt (la validation vaut
 * vérification, comme dans la cloche).
 */
export function kbisVerificationOffered(
  r: Pick<Restaurant, 'kbis_verified_at' | 'kbis_submitted_at' | 'approval_approved_at'>,
): boolean {
  if (r.kbis_verified_at === undefined) return false;
  if (kbisVerifiedSinceSubmission(r)) return false;
  if (r.approval_approved_at) {
    if (!r.kbis_submitted_at) return false;
    if (Date.parse(r.approval_approved_at) >= Date.parse(r.kbis_submitted_at)) return false;
  }
  return true;
}

export function KbisRow({ restaurant }: { restaurant: Restaurant }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  // Date renvoyée par la vérification, en attendant la fiche relue.
  const [verifiedNow, setVerifiedNow] = useState<string | null>(null);
  const markVerified = useMarkKbisVerified();
  const state = kbisState(restaurant);
  const submittedAt = restaurant.kbis_submitted_at ? formatKbisDate(restaurant.kbis_submitted_at) : null;
  const verifiedAt = kbisVerifiedSinceSubmission(restaurant) ? restaurant.kbis_verified_at! : verifiedNow;

  const open = async () => {
    setLoading(true);
    setError('');
    // Opened before the await: browsers block popups opened after it
    const tab = window.open('', '_blank');
    const result = await adminApi.getKbisUrl(restaurant.id);
    setLoading(false);
    if (result.ok) {
      if (tab) tab.location.href = result.url;
      else window.open(result.url, '_blank', 'noopener');
    } else {
      tab?.close();
      setError(result.error);
    }
  };

  const confirmVerified = async () => {
    setVerifyError('');
    try {
      const result = await markVerified.mutateAsync(restaurant.id);
      setVerifiedNow(result.verifiedAt ?? new Date().toISOString());
      setConfirming(false);
    } catch (e) {
      setVerifyError(actionErrorMessage(e, 'Impossible d’enregistrer la vérification. Réessayez.'));
    }
  };

  const closeConfirm = () => {
    if (markVerified.isPending) return;
    setConfirming(false);
    setVerifyError('');
  };

  return (
    <div className="flex items-start gap-3 py-3 border-b border-gray-50 last:border-0">
      <div className="w-7 h-7 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center flex-shrink-0 mt-0.5">
        <FileText size={13} className="text-gray-500" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-400 mb-0.5">Extrait Kbis</p>
        {state === 'available' ? (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <button
                onClick={open}
                disabled={loading}
                className="text-sm font-medium text-[#FF6B35] hover:underline disabled:opacity-50"
              >
                {loading ? 'Ouverture…' : 'Voir le Kbis'}
              </button>
              {!verifiedAt && kbisVerificationOffered(restaurant) && (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  className="text-sm font-medium text-gray-600 hover:text-gray-900 hover:underline"
                >
                  Kbis vérifié
                </button>
              )}
            </div>
            {submittedAt && <p className="text-xs text-gray-400 mt-0.5">Déposé le {submittedAt}</p>}
            {verifiedAt && (
              <p className="flex items-center gap-1 text-xs text-green-700 mt-0.5">
                <CheckCircle2 size={12} aria-hidden="true" />
                Vérifié le {formatKbisDate(verifiedAt)}
              </p>
            )}
          </>
        ) : (
          <p className={`text-sm ${state === 'expected' ? 'text-amber-700' : 'text-gray-400'}`}>
            {KBIS_STATE_LABELS[state]}
          </p>
        )}
        {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
      </div>
      <Modal
        isOpen={confirming}
        onClose={closeConfirm}
        title="Kbis vérifié ?"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={closeConfirm}
              disabled={markVerified.isPending}
              className="px-4 py-2 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={confirmVerified}
              disabled={markVerified.isPending}
              className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-[#FF6B35] hover:bg-[#e85d2a] disabled:opacity-50"
            >
              {markVerified.isPending ? 'Enregistrement…' : 'Confirmer'}
            </button>
          </div>
        }
      >
        <p className="text-sm text-gray-700">
          Confirmez que vous avez ouvert et contrôlé l’extrait Kbis de ce restaurant. La vérification est
          enregistrée à votre nom dans le journal d’administration.
        </p>
        {verifyError && <p role="alert" className="text-sm text-red-600 mt-3">{verifyError}</p>}
      </Modal>
    </div>
  );
}

export function RestaurantDetail({ restaurant }: Props) {
  const { data: commission, isError: commissionError } = useRestaurantCommission(restaurant.id);
  const onlineRate = commission?.onlineRate ?? null;
  const privatizationRate = commission?.privatizationRate ?? null;
  const [modal, setModal] = useState<
    'fee' | 'feeReset' | 'privatizationFee' | 'privatizationFeeReset' | 'subscription' | 'approval' | 'edit' | 'demo' | null
  >(null);

  const formatCurrency = (v: number) =>
    v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

  const approvalCfg = approvalConfig[(restaurant.approval_status || restaurant.approvalStatus) as ApprovalKey] ?? approvalConfig.pending;
  const website = restaurant.website_url ?? restaurant.contact?.website ?? '';
  const instagram = restaurant.instagram_url ?? restaurant.contact?.instagram ?? '';
  const facebook = restaurant.facebook_url ?? restaurant.contact?.facebook ?? '';
  const isPending = TO_REVIEW_STATUSES.includes(String(restaurant.approval_status || restaurant.approvalStatus));

  return (
    <>
      <div className="space-y-4 max-w-2xl">

        {/* Pending banner */}
        {isPending && (
          <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 flex items-start gap-3">
            <AlertCircle size={18} className="text-orange-500 flex-shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-orange-800">Restaurant en attente de validation</p>
              <p className="text-xs text-orange-600 mt-0.5">
                Vérifiez les informations ci-dessous avant d’approuver ou rejeter ce restaurant.
              </p>
            </div>
            <button
              onClick={() => setModal('approval')}
              className="flex-shrink-0 px-3 py-1.5 text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white rounded-lg transition-colors"
            >
              Valider
            </button>
          </div>
        )}

        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-bold text-gray-900 min-w-0 break-words">{restaurant.name}</h2>
            <p className="text-xs font-mono text-gray-400 mt-0.5 break-all">{restaurant.id}</p>
              {(restaurant.establishment_type || restaurant.establishmentType) && (
                <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full font-medium">
                  {ESTABLISHMENT_LABELS[restaurant.establishment_type || restaurant.establishmentType || ''] ?? (restaurant.establishment_type || restaurant.establishmentType)}
                </span>
              )}
            </div>
            <p className="text-sm text-gray-500 mt-0.5 break-all">{restaurant.email}</p>
            {(restaurant.rating != null) && (
              <div className="flex items-center gap-1 mt-1">
                <Star size={12} className="text-yellow-500 fill-yellow-500" />
                <span className="text-xs font-semibold text-gray-700">{restaurant.rating.toFixed(1)}</span>
                {(restaurant.review_count ?? restaurant.reviewCount) != null && (
                  <span className="text-xs text-gray-400">({restaurant.review_count ?? restaurant.reviewCount} avis)</span>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <ApprovalBadge status={String((restaurant.approval_status ?? restaurant.approvalStatus) || 'pending')} />
            <button
              onClick={() => setModal('edit')}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-200 hover:border-gray-300 rounded-lg transition-colors"
            >
              <Pencil size={12} />
              Modifier
            </button>
          </div>
        </div>

        {/* Alertes en cours (admin_restaurant_alerts) */}
        <RestaurantAlertsBox restaurantId={restaurant.id} />

        {/* Photo principale */}
        {(restaurant.main_photo_url || restaurant.mainPhotoUrl) && (
          <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
            <SectionHeader title="Photo principale" />
            <div className="p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={restaurant.main_photo_url || restaurant.mainPhotoUrl || ''}
                alt={restaurant.name}
                className="w-full h-48 object-cover rounded-lg"
              />
            </div>
          </div>
        )}

        {/* Description */}
        {restaurant.description && (
          <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
            <SectionHeader title="Description" />
            <p className="px-5 py-4 text-sm text-gray-700 leading-relaxed">{restaurant.description}</p>
          </div>
        )}

        {/* Coordonnées */}
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <SectionHeader title="Coordonnées" />
          <div className="px-5">
            {restaurant.owner_id && <OwnerRow ownerId={restaurant.owner_id} />}
            <InfoRow icon={Mail} label="Email" value={restaurant.email} />
            <InfoRow icon={Phone} label="Téléphone" value={restaurant.phone_number ?? restaurant.phone ?? ''} />
            <InfoRow icon={MapPin} label="Adresse" value={restaurant.address ?? ''} />
            {website && (
              <InfoRow icon={Globe} label="Site web" value={website} href={website} />
            )}
            {instagram && (
              <InfoRow
                icon={AtSign}
                label="Instagram"
                value={instagram}
                href={instagram.startsWith('http') ? instagram : `https://instagram.com/${instagram.replace('@', '')}`}
              />
            )}
            {facebook && (
              <InfoRow
                icon={Link}
                label="Facebook"
                value={facebook}
                href={facebook.startsWith('http') ? facebook : `https://facebook.com/${facebook}`}
              />
            )}
          </div>
        </div>

        {/* Identité légale */}
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <SectionHeader title="Identité légale" />
          <div className="px-5">
            <InfoRow
              icon={Landmark}
              label="SIREN"
              value={restaurant.siren ?? ''}
              href={restaurant.siren ? `https://annuaire-entreprises.data.gouv.fr/entreprise/${restaurant.siren}` : undefined}
              mono
            />
            {restaurant.company_name_from_inpi && (
              <InfoRow icon={Landmark} label="Raison sociale (Sirene)" value={restaurant.company_name_from_inpi} />
            )}
            <KbisRow restaurant={restaurant} />
          </div>
        </div>

        {/* Localisation GPS */}
        {(restaurant.latitude != null || restaurant.longitude != null) && (
          <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
            <SectionHeader title="Localisation GPS" />
            <div className="px-5">
              {restaurant.latitude != null && (
                <InfoRow icon={LocateFixed} label="Latitude" value={String(restaurant.latitude)} mono />
              )}
              {restaurant.longitude != null && (
                <InfoRow icon={LocateFixed} label="Longitude" value={String(restaurant.longitude)} mono />
              )}
            </div>
          </div>
        )}

        {/* Types de cuisine */}
        {((restaurant.cuisine_types ?? restaurant.cuisineTypes)?.length ?? 0) > 0 && (
          <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
            <SectionHeader title="Types de cuisine" />
            <TagList tags={restaurant.cuisine_types ?? restaurant.cuisineTypes ?? []} color="orange" />
          </div>
        )}

        {/* Tags */}
        {(((restaurant.diet_tags ?? restaurant.dietTags)?.length ?? 0) > 0 ||
          ((restaurant.atmosphere_tags ?? restaurant.atmosphereTags)?.length ?? 0) > 0 ||
          ((restaurant.service_tags ?? restaurant.serviceTags)?.length ?? 0) > 0) && (
          <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
            <SectionHeader title="Tags" />
            {((restaurant.diet_tags ?? restaurant.dietTags)?.length ?? 0) > 0 && (
              <div className="px-5 pt-3">
                <p className="text-xs text-gray-400 mb-1.5">Régimes alimentaires</p>
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {(restaurant.diet_tags ?? restaurant.dietTags)!.map((t) => (
                    <span key={t} className="text-xs px-2 py-0.5 rounded-full font-medium bg-green-50 text-green-700">{t}</span>
                  ))}
                </div>
              </div>
            )}
            {((restaurant.atmosphere_tags ?? restaurant.atmosphereTags)?.length ?? 0) > 0 && (
              <div className="px-5 pt-1">
                <p className="text-xs text-gray-400 mb-1.5">Ambiance</p>
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {(restaurant.atmosphere_tags ?? restaurant.atmosphereTags)!.map((t) => (
                    <span key={t} className="text-xs px-2 py-0.5 rounded-full font-medium bg-blue-50 text-blue-700">{t}</span>
                  ))}
                </div>
              </div>
            )}
            {((restaurant.service_tags ?? restaurant.serviceTags)?.length ?? 0) > 0 && (
              <div className="px-5 pt-1 pb-3">
                <p className="text-xs text-gray-400 mb-1.5">Services</p>
                <div className="flex flex-wrap gap-1.5">
                  {(restaurant.service_tags ?? restaurant.serviceTags)!.map((t) => (
                    <span key={t} className="text-xs px-2 py-0.5 rounded-full font-medium bg-purple-50 text-purple-700">{t}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Paiement & revenus */}
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <SectionHeader title="Paiement & revenus" />
          <div className="grid grid-cols-2 gap-3 p-4">
            <div className="bg-gray-50 rounded-xl p-3.5 border border-gray-100">
              <div className="flex items-center gap-1.5 mb-1.5">
                <TrendingUp size={12} className="text-green-600" />
                <p className="text-xs text-gray-500">Revenu total</p>
              </div>
              <p className="text-lg font-bold text-gray-900">{formatCurrency((restaurant.total_revenue ?? restaurant.totalRevenue) ?? 0)}</p>
            </div>
            <div className="bg-gray-50 rounded-xl p-3.5 border border-gray-100">
              <div className="flex items-center gap-1.5 mb-1.5">
                <TrendingUp size={12} className="text-blue-500" />
                <p className="text-xs text-gray-500">Revenu du mois</p>
              </div>
              <p className="text-lg font-bold text-gray-900">{formatCurrency((restaurant.monthly_revenue ?? restaurant.monthlyRevenue) ?? 0)}</p>
            </div>
          </div>
        </div>

        {/* Facturation TheResto : revenus (registre) + Stripe en direct */}
        <BillingSection restaurantId={restaurant.id} />

        {/* Commissions de réservation (plan Essentiel) */}
        <CommissionSection restaurantId={restaurant.id} />

        {/* Refacturations, reprises et litiges (chantier C) */}
        <RechargesSection restaurantId={restaurant.id} />

        {/* Demandes non confirmées à la fin du service (30 jours, 12 semaines) */}
        <PendingLapsesSection restaurantId={restaurant.id} />

        {/* OnTime : état, compteur, sanctions, signalements (CGV 7.4 bis) */}
        <OntimeSection restaurantId={restaurant.id} />

        {/* Informations techniques */}
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <SectionHeader title="Informations techniques" />
          <div className="px-5">
            {(restaurant.owner_id ?? restaurant.ownerId) && (
              <InfoRow icon={User} label="Propriétaire (UID)" value={restaurant.owner_id ?? restaurant.ownerId ?? ''} mono />
            )}
            {(restaurant.created_at ?? restaurant.createdAt) && (
              <InfoRow icon={CalendarDays} label="Créé le" value={formatDate(restaurant.created_at ?? restaurant.createdAt) ?? ''} />
            )}
            {(restaurant.updated_at ?? restaurant.updatedAt) && (
              <InfoRow icon={CalendarDays} label="Mis à jour le" value={formatDate(restaurant.updated_at ?? restaurant.updatedAt) ?? ''} />
            )}
          </div>
        </div>

        {/* Rejet */}
        {(restaurant.rejection_reason ?? restaurant.rejectionReason) && (
          <div className="bg-red-50 border border-red-100 rounded-xl p-4">
            <p className="text-xs font-semibold text-red-700 uppercase tracking-wide mb-1">
              Motif de rejet
              {(restaurant.rejected_at ?? restaurant.rejectedAt) && (
                <span className="ml-2 font-normal normal-case text-red-400">
                  ({formatDate(restaurant.rejected_at ?? restaurant.rejectedAt)})
                </span>
              )}
            </p>
            <p className="text-sm text-red-800">{restaurant.rejection_reason ?? restaurant.rejectionReason}</p>
            {restaurant.sections_to_fix && restaurant.sections_to_fix.length > 0 && (
              <div className="mt-2">
                <p className="text-xs text-red-700 font-semibold mb-1">Sections à corriger :</p>
                <ul className="text-xs text-red-700 list-disc list-inside space-y-0.5">
                  {restaurant.sections_to_fix.map((section) => (
                    <li key={section}>{section}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Gestion */}
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <SectionHeader title="Gestion" />
          <div className="p-3 space-y-1.5">
            {(() => {
              const plan = normalizeSubscriptionPlan(restaurant.subscription_plan ?? restaurant.subscriptionPlan);
              const labels: Record<string, string> = {
                liberte:    'Liberté — cliquer pour modifier',
                croissance: 'Croissance — cliquer pour modifier',
                premium:    'Premium — cliquer pour modifier',
                essentiel:  'Essentiel — cliquer pour modifier',
              };
              return (
                <ActionRow
                  icon={Star}
                  label="Abonnement"
                  sublabel={labels[plan] ?? 'cliquer pour modifier'}
                  onClick={() => setModal('subscription')}
                  accent={plan === 'liberte'}
                />
              );
            })()}
            <ActionRow
              icon={Percent}
              label="Commission paiements en ligne"
              sublabel={
                commissionError
                  ? 'Taux indisponible'
                  : onlineRate
                    ? planRateLabel(onlineRate, commission?.subscriptionPlan ?? null)
                    : 'Chargement…'
              }
              onClick={() => onlineRate && setModal('fee')}
            />
            {onlineRate?.custom != null && (
              <ActionRow
                icon={Percent}
                label="Revenir au taux du plan"
                sublabel={`Taux du plan : ${formatPercent(onlineRate.planRate)}`}
                onClick={() => setModal('feeReset')}
              />
            )}
            <ActionRow
              icon={Percent}
              label="Commission privatisations"
              sublabel={
                commissionError
                  ? 'Taux indisponible'
                  : privatizationRate
                    ? planRateLabel(privatizationRate, commission?.subscriptionPlan ?? null)
                    : 'Chargement…'
              }
              onClick={() => privatizationRate && setModal('privatizationFee')}
            />
            {privatizationRate?.custom != null && (
              <ActionRow
                icon={Percent}
                label="Revenir au taux de privatisation du plan"
                sublabel={`Taux du plan : ${formatPercent(privatizationRate.planRate)}`}
                onClick={() => setModal('privatizationFeeReset')}
              />
            )}
            <ActionRow
              icon={approvalCfg.icon}
              label="Statut d'approbation"
              sublabel={`Actuellement : ${approvalCfg.label}`}
              onClick={() => setModal('approval')}
            />
            {/* Colonne absente (migration pas encore passée) : réglage masqué. */}
            {restaurant.is_demo !== undefined && (
              <ActionRow
                icon={FlaskConical}
                label="Restaurant de démo"
                sublabel={restaurant.is_demo
                  ? 'Oui — absent de l’App et du widget'
                  : 'Non — visible des clients'}
                onClick={() => setModal('demo')}
                accent={restaurant.is_demo}
              />
            )}
          </div>
        </div>
      </div>

      {(modal === 'fee' || modal === 'feeReset') && onlineRate && (
        <OnlineCommissionModal
          restaurantId={restaurant.id}
          mode={modal === 'fee' ? 'edit' : 'reset'}
          onlineRate={onlineRate}
          onClose={() => setModal(null)}
        />
      )}

      {(modal === 'privatizationFee' || modal === 'privatizationFeeReset') && privatizationRate && (
        <PrivatizationCommissionModal
          restaurantId={restaurant.id}
          mode={modal === 'privatizationFee' ? 'edit' : 'reset'}
          privatizationRate={privatizationRate}
          onClose={() => setModal(null)}
        />
      )}

      {modal === 'subscription' && (
        <SubscriptionModal
          restaurantId={restaurant.id}
          restaurantName={restaurant.name}
          currentPlan={normalizeSubscriptionPlan(restaurant.subscription_plan ?? restaurant.subscriptionPlan)}
          onClose={() => setModal(null)}
        />
      )}

      {modal === 'approval' && (
        <ApprovalModal
          restaurantId={restaurant.id}
          restaurantName={restaurant.name}
          currentStatus={(restaurant.approval_status ?? restaurant.approvalStatus) as 'pending' | 'approved' | 'rejected' | 'suspended'}
          onClose={() => setModal(null)}
        />
      )}

      {modal === 'demo' && (
        <DemoListingModal
          restaurantId={restaurant.id}
          isDemo={restaurant.is_demo === true}
          onClose={() => setModal(null)}
        />
      )}

      {modal === 'edit' && (
        <EditRestaurantModal
          restaurant={restaurant}
          onClose={() => setModal(null)}
        />
      )}
    </>
  );
}
