'use client';

// Demandes d'ouverture d'un espace restaurant (contrat : docs/features/onboarding-accompagne.md
// du dépôt de l'app). « Inviter » ouvre l'invitation existante, classique ou parcours
// accompagné, préremplie avec l'adresse du compte : admin-onboarding passe alors la demande
// en attente de ce compte à « invited ». « Refuser » la passe à « declined » après confirmation.
// Demande faite par « Réclamer mon restaurant » (App) : colonne « Fiche » (lien vers la fiche) et
// invitation liée à la fiche, qui devient le restaurant du compte à l'étape 1 de l'onboarding.

import { useState } from 'react';
import NextLink from 'next/link';
import { Handshake, Mail, UserPlus, XCircle } from 'lucide-react';
import { Badge } from '@/components/shared/Badge';
import { Modal } from '@/components/shared/Modal';
import { useToast } from '@/components/shared/Toaster';
import { InviteRestaurantModal } from '@/components/restaurants/InviteRestaurantModal';
import { AccompaniedOnboardingModal } from '@/components/restaurants/AccompaniedOnboardingModal';
import { useDeclineRestaurantAccessRequest, useRefreshAccessRequests } from '@/lib/hooks/useAccessRequests';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { formatInstant } from '@/lib/utils/restaurantAlerts';
import type { LinkedListing } from '@/components/restaurants/LinkedListingNotice';
import type { AccessRequest, AccessRequestStatus } from '@/lib/types/accessRequests';

export const ACCESS_REQUEST_STATUS: Record<AccessRequestStatus, { label: string; variant: 'warning' | 'success' | 'gray' }> = {
  pending: { label: 'En attente', variant: 'warning' },
  invited: { label: 'Invitée', variant: 'success' },
  declined: { label: 'Refusée', variant: 'gray' },
};

const MESSAGE_PREVIEW = 80;

/** Message tronqué pour la liste (texte complet au survol). */
export function truncateMessage(message: string | null, max = MESSAGE_PREVIEW): string {
  if (!message) return '—';
  const flat = message.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** Fiche à lier à l'invitation d'une demande « Réclamer » ; undefined sans fiche. */
function linkedListing(request: AccessRequest): LinkedListing | undefined {
  return request.listingRestaurantId ? { id: request.listingRestaurantId, name: request.listingName } : undefined;
}

type Dialog =
  | { kind: 'choose'; request: AccessRequest }
  | { kind: 'email'; request: AccessRequest }
  | { kind: 'accompanied'; request: AccessRequest }
  | { kind: 'decline'; request: AccessRequest };

export function AccessRequestsTable({ requests }: { requests: AccessRequest[] }) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [declineError, setDeclineError] = useState('');
  const decline = useDeclineRestaurantAccessRequest();
  const refresh = useRefreshAccessRequests();
  const toast = useToast();

  const close = () => {
    setDialog(null);
    setDeclineError('');
  };

  const confirmDecline = async (request: AccessRequest) => {
    setDeclineError('');
    try {
      const result = await decline.mutateAsync(request.id);
      close();
      if (result.auditLogged) toast('Demande refusée');
      else toast("Demande refusée, mais elle n'a pas pu être journalisée. Prévenez l'équipe technique.", 'error');
    } catch (e) {
      setDeclineError(actionErrorMessage(e, 'Impossible de refuser la demande.'));
    }
  };

  if (requests.length === 0) return <p className="text-sm text-gray-500 py-6 text-center">Aucune demande.</p>;

  const onInvite = (request: AccessRequest) => setDialog({ kind: 'choose', request });
  const onDecline = (request: AccessRequest) => setDialog({ kind: 'decline', request });

  return (
    <>
      {/* Téléphone : une carte par demande, mêmes informations et actions que la ligne. */}
      <ul aria-label="Demandes" className="md:hidden space-y-3">
        {requests.map((r) => (
          <li key={r.id} className="rounded-xl border border-gray-100 p-4 space-y-2.5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <RestaurantLink request={r} />
                <p className="text-xs text-gray-500 mt-0.5">
                  {r.city} · {formatInstant(r.createdAt)}
                </p>
                {r.listingRestaurantId && (
                  <p className="text-xs mt-0.5">
                    <ListingLink request={r} />
                  </p>
                )}
              </div>
              <div className="flex-shrink-0 text-right">
                <RequestStatus request={r} />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <PhoneLink request={r} />
              <EmailLink request={r} />
            </div>
            {r.message && (
              <p className="text-gray-600 break-words" title={r.message}>
                {truncateMessage(r.message)}
              </p>
            )}
            {r.status === 'pending' && (
              <RequestActions request={r} onInvite={onInvite} onDecline={onDecline} className="pt-1" />
            )}
          </li>
        ))}
      </ul>

      <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[900px] lg:min-w-0 text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-400">
              <th className="font-medium py-2 pr-4">Date</th>
              <th className="font-medium py-2 pr-4">Restaurant</th>
              <th className="font-medium py-2 pr-4">Ville</th>
              <th className="font-medium py-2 pr-4">Fiche</th>
              <th className="font-medium py-2 pr-4">Téléphone</th>
              <th className="font-medium py-2 pr-4">E-mail</th>
              <th className="font-medium py-2 pr-4">Message</th>
              <th className="font-medium py-2 pr-4">Statut</th>
              <th className="font-medium py-2" />
            </tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.id} className="border-t border-gray-50 align-top">
                <td className="py-2.5 pr-4 whitespace-nowrap">{formatInstant(r.createdAt)}</td>
                <td className="py-2.5 pr-4">
                  <RestaurantLink request={r} />
                </td>
                <td className="py-2.5 pr-4">{r.city}</td>
                <td className="py-2.5 pr-4">
                  {r.listingRestaurantId ? <ListingLink request={r} /> : <span className="text-gray-400">—</span>}
                </td>
                <td className="py-2.5 pr-4 whitespace-nowrap">
                  <PhoneLink request={r} />
                </td>
                <td className="py-2.5 pr-4">
                  <EmailLink request={r} />
                </td>
                <td className="py-2.5 pr-4 text-gray-600 max-w-xs" title={r.message ?? undefined}>
                  {truncateMessage(r.message)}
                </td>
                <td className="py-2.5 pr-4 whitespace-nowrap">
                  <RequestStatus request={r} />
                </td>
                <td className="py-2.5 whitespace-nowrap text-right">
                  {r.status === 'pending' && (
                    <RequestActions request={r} onInvite={onInvite} onDecline={onDecline} className="justify-end" />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dialog?.kind === 'choose' && (
        <Modal isOpen onClose={close} title={`Inviter ${dialog.request.restaurantName}`} size="sm">
          <div className="space-y-2">
            <p className="text-sm text-gray-600 mb-3">
              Invitation pour l’adresse {dialog.request.email}. La demande passera à « Invitée ».
              {dialog.request.listingRestaurantId
                && ` Invitation liée à la fiche « ${dialog.request.listingName ?? 'fiche non partenaire'} » : elle deviendra son restaurant.`}
            </p>
            <button
              onClick={() => setDialog({ kind: 'email', request: dialog.request })}
              className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85f2d] rounded-xl transition-colors"
            >
              <Mail size={15} />
              Invitation par e-mail (7 jours)
            </button>
            <button
              onClick={() => setDialog({ kind: 'accompanied', request: dialog.request })}
              className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#FF6B35] bg-white hover:bg-orange-50 border border-[#FF6B35]/40 rounded-xl transition-colors"
            >
              <Handshake size={15} />
              Parcours accompagné (2 heures, lien et QR code)
            </button>
          </div>
        </Modal>
      )}

      {dialog?.kind === 'email' && dialog.request.email && (
        <InviteRestaurantModal
          onClose={close}
          initialEmail={dialog.request.email}
          onInvited={refresh}
          listing={linkedListing(dialog.request)}
        />
      )}
      {dialog?.kind === 'accompanied' && dialog.request.email && (
        <AccompaniedOnboardingModal
          onClose={close}
          initialEmail={dialog.request.email}
          onInvited={refresh}
          listing={linkedListing(dialog.request)}
        />
      )}

      {dialog?.kind === 'decline' && (
        <Modal
          isOpen
          onClose={close}
          title="Refuser la demande ?"
          size="sm"
          footer={
            <>
              <button
                onClick={close}
                disabled={decline.isPending}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                onClick={() => confirmDecline(dialog.request)}
                disabled={decline.isPending}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-xl disabled:opacity-50"
              >
                {decline.isPending ? 'Refus…' : 'Refuser la demande'}
              </button>
            </>
          }
        >
          <p className="text-sm text-gray-600">
            La demande de « {dialog.request.restaurantName} » ({dialog.request.city}) passera à « Refusée ». Aucun e-mail
            n’est envoyé : recontactez la personne si besoin. Elle pourra faire une nouvelle demande depuis son compte.
          </p>
          {declineError && (
            <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mt-3">
              {declineError}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}

// Morceaux communs à la ligne du tableau (bureau) et à la carte (téléphone).

function RestaurantLink({ request }: { request: AccessRequest }) {
  return (
    <NextLink href={`/users?user=${request.userId}`} className="font-medium text-gray-900 hover:underline break-words" title="Voir le compte">
      {request.restaurantName}
    </NextLink>
  );
}

function ListingLink({ request }: { request: AccessRequest }) {
  const name = request.listingName ?? 'Fiche non partenaire';
  return (
    <NextLink
      href={`/listings/${request.listingRestaurantId}`}
      aria-label={`Fiche ${name}`}
      className="text-[#FF6B35] hover:underline break-words"
    >
      {name}
    </NextLink>
  );
}

function PhoneLink({ request }: { request: AccessRequest }) {
  return <a href={`tel:${request.phone}`} className="text-[#FF6B35] hover:underline">{request.phone}</a>;
}

function EmailLink({ request }: { request: AccessRequest }) {
  return request.email ? (
    <a href={`mailto:${request.email}`} className="text-[#FF6B35] hover:underline break-all">{request.email}</a>
  ) : (
    <span className="text-gray-400" title="Le compte n’existe plus">—</span>
  );
}

function RequestStatus({ request }: { request: AccessRequest }) {
  const status = ACCESS_REQUEST_STATUS[request.status] ?? { label: request.status, variant: 'gray' as const };
  return (
    <>
      <Badge label={status.label} variant={status.variant} size="sm" />
      {request.handledAt && (
        <p className="text-[11px] text-gray-400 mt-1">{formatInstant(request.handledAt, false)}</p>
      )}
    </>
  );
}

function RequestActions({
  request,
  onInvite,
  onDecline,
  className = '',
}: {
  request: AccessRequest;
  onInvite: (request: AccessRequest) => void;
  onDecline: (request: AccessRequest) => void;
  className?: string;
}) {
  return (
    <div className={`flex gap-1.5 ${className}`}>
      <button
        onClick={() => onInvite(request)}
        disabled={!request.email}
        title={request.email ? undefined : 'Compte supprimé : aucune adresse à inviter'}
        aria-label={`Inviter ${request.restaurantName}`}
        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#FF6B35] hover:bg-[#e85f2d] rounded-lg transition-colors disabled:opacity-40"
      >
        <UserPlus size={13} />
        Inviter
      </button>
      <button
        onClick={() => onDecline(request)}
        aria-label={`Refuser ${request.restaurantName}`}
        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg transition-colors"
      >
        <XCircle size={13} />
        Refuser
      </button>
    </div>
  );
}
