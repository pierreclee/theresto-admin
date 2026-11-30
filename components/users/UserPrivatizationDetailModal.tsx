'use client';

import { useState } from 'react';
import { FileText, MessageSquare, Paperclip } from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { Badge } from '@/components/shared/Badge';
import { usePrivatizationConversation, useUserPrivatizationDetail } from '@/lib/hooks/useUsers';
import { usersApi } from '@/lib/api/users';
import { actionErrorMessage } from '@/lib/api/actionResult';
import {
  CANCELLED_BY_LABELS, PAYMENT_STATUS_LABELS, PRIVATIZATION_PAYMENT_KIND_LABELS,
  PRIVATIZATION_PAYMENT_METHOD_LABELS, PRIVATIZATION_REFUND_REASON_LABELS, PRIVATIZATION_STATUS_LABELS,
  QUOTE_VERSION_STATUS_LABELS, REFUND_STATUS_LABELS, cancelledByCaption, label, occasionLabel,
  privatizationStatusVariant,
} from '@/lib/utils/userCrm';
import { formatDateTime, formatDay, formatEuro, plural } from './crmFormat';
import { Fields, Section } from './UserBookingDetailModal';

interface Props {
  userId: string;
  privatizationId: string;
  onClose: () => void;
}

/**
 * Ouvre un fichier privé dans un nouvel onglet par un lien signé de 5 minutes, demandé au
 * clic (journalisé). L'onglet est ouvert avant l'appel, sinon le navigateur le bloquerait.
 */
function useOpenChatFile(userId: string, privatizationId: string) {
  const [error, setError] = useState<string | null>(null);
  const open = async (storedUrl: string) => {
    setError(null);
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const url = await usersApi.getChatFileUrl(userId, privatizationId, storedUrl);
      if (tab) tab.location.href = url;
      else window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      tab?.close();
      setError(actionErrorMessage(e, 'Impossible d’ouvrir ce fichier'));
    }
  };
  return { open, error };
}

const UNREADABLE = 'Illisible';

function Unreadable() {
  return <p className="text-xs text-red-500">Illisible pour le moment.</p>;
}

function FileButton({ label: text, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:border-orange-200 hover:bg-orange-50"
    >
      <FileText size={13} className="text-gray-400" />
      {text}
    </button>
  );
}

function Conversation({ userId, privatizationId, onOpenFile }: {
  userId: string; privatizationId: string; onOpenFile: (url: string) => void;
}) {
  const { data, isPending, error } = usePrivatizationConversation(userId, privatizationId, true);
  if (isPending) return <div className="h-20 rounded-lg bg-gray-100 animate-pulse" />;
  if (error || !data) {
    return (
      <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm">
        {actionErrorMessage(error, 'Impossible de charger la conversation')}
      </div>
    );
  }
  if (data.messages.length === 0) return <p className="text-xs text-gray-400">Aucun message.</p>;
  return (
    <>
    {data.truncated && (
      <p className="text-xs text-orange-600">Seuls les 500 derniers messages sont affichés.</p>
    )}
    <ul className="space-y-2">
      {data.messages.map((m) => (
        <li key={m.id} className={`flex ${m.sender === 'client' ? 'justify-start' : 'justify-end'}`}>
          <div className={`max-w-[85%] rounded-xl px-3 py-2 ${m.sender === 'client' ? 'bg-gray-100' : 'bg-orange-50'}`}>
            <p className="text-[11px] font-semibold text-gray-500">
              {m.sender === 'client' ? 'Client' : 'Restaurant'} · {formatDateTime(m.createdAt)}
            </p>
            {m.content && <p className="text-sm text-gray-800 whitespace-pre-wrap break-words">{m.content}</p>}
            {m.attachmentUrl && (
              <button
                type="button"
                onClick={() => onOpenFile(m.attachmentUrl!)}
                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-orange-600 hover:underline break-all text-left"
              >
                <Paperclip size={12} className="flex-shrink-0" />
                {m.attachmentName || 'Pièce jointe'}
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
    </>
  );
}

export function UserPrivatizationDetailModal({ userId, privatizationId, onClose }: Props) {
  const { data: p, isPending, error } = useUserPrivatizationDetail(userId, privatizationId);
  const [showChat, setShowChat] = useState(false);
  const file = useOpenChatFile(userId, privatizationId);

  return (
    <Modal isOpen onClose={onClose} title="Détail de la privatisation" size="lg">
      {isPending ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => <div key={i} className="h-16 rounded-lg bg-gray-100" />)}
        </div>
      ) : error || !p ? (
        <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm">
          {actionErrorMessage(error, 'Impossible de charger cette privatisation')}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-base font-semibold text-gray-900 break-words">{p.restaurantName || 'Restaurant inconnu'}</p>
              <p className="text-sm text-gray-500">
                {formatDay(p.date)}
                {p.startTime ? ` · ${p.startTime}${p.endTime ? `–${p.endTime}` : ''}` : ''}
                {' · '}{plural(p.guestCount, 'invité', 'invités')}
              </p>
            </div>
            <Badge label={label(PRIVATIZATION_STATUS_LABELS, p.status)} variant={privatizationStatusVariant(p.status)} />
          </div>

          {file.error && (
            <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm">{file.error}</div>
          )}

          <Section title="Événement">
            <Fields items={[
              ['Occasion', occasionLabel(p.occasionType)],
              ['Invités', String(p.guestCount)],
              ['Établissement entier', p.isFullVenue ? 'Oui' : null],
              ['Demande particulière', p.specialRequests],
              ['Créée le', formatDateTime(p.createdAt)],
            ]} />
          </Section>

          <Section title="Formule">
            <Fields items={[
              ['Formule', p.formulaName ?? p.formula?.name ?? null],
              ['Prix', p.formulaPrice !== null ? formatEuro(p.formulaPrice) : null],
              ['Prix par personne', p.formula?.pricePerPerson ? formatEuro(p.formula.pricePerPerson) : null],
              ['Contenu', p.formula?.description ?? null],
            ]} />
          </Section>

          <Section title="Devis">
            <Fields items={[
              ['Version', p.quoteVersion !== null ? `V${p.quoteVersion}` : null],
              ['Accepté', p.quoteAccepted ? `Oui${p.quoteAcceptedAt ? `, le ${formatDateTime(p.quoteAcceptedAt)}` : ''}` : 'Non'],
              ['Signé le', p.quoteSignedAt ? formatDateTime(p.quoteSignedAt) : null],
              ['Total', formatEuro(p.totalPrice)],
              ['Acompte', p.depositAmount ? formatEuro(p.depositAmount) : null],
            ]} />
            {p.quoteLines.length > 0 && (
              <ul className="divide-y divide-gray-50 rounded-lg border border-gray-100 bg-gray-50">
                {p.quoteLines.map((l, i) => (
                  <li key={i} className="flex items-start justify-between gap-3 px-3 py-2">
                    <p className="text-sm text-gray-800 break-words min-w-0">{l.quantity} × {l.description || 'Ligne'}</p>
                    <p className="text-sm text-gray-700 flex-shrink-0">{formatEuro(l.unitPrice * l.quantity)}</p>
                  </li>
                ))}
              </ul>
            )}
            {(p.quotePdfUrl || p.signedQuotePdfUrl) && (
              <div className="flex flex-wrap gap-2">
                {p.quotePdfUrl && <FileButton label="Devis (PDF)" onClick={() => file.open(p.quotePdfUrl!)} />}
                {p.signedQuotePdfUrl && <FileButton label="Devis signé (PDF)" onClick={() => file.open(p.signedQuotePdfUrl!)} />}
              </div>
            )}
          </Section>

          {p.quoteVersions === null ? (
            <Section title="Versions du devis"><Unreadable /></Section>
          ) : p.quoteVersions.length > 0 && (
            <Section title="Versions du devis">
              <ul className="divide-y divide-gray-50 rounded-lg border border-gray-100 bg-gray-50">
                {p.quoteVersions.map((v) => (
                  <li key={v.id} className="px-3 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm text-gray-800">V{v.version} · {label(QUOTE_VERSION_STATUS_LABELS, v.status)}</p>
                      <p className="text-sm text-gray-700 flex-shrink-0">{formatEuro(v.totalPrice)}</p>
                    </div>
                    <p className="text-xs text-gray-400">
                      Créée le {formatDateTime(v.createdAt)}{v.signedAt ? ` · signée le ${formatDateTime(v.signedAt)}` : ''}
                    </p>
                    {(v.quotePdfUrl || v.signedQuotePdfUrl) && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {v.quotePdfUrl && <FileButton label={`PDF V${v.version}`} onClick={() => file.open(v.quotePdfUrl!)} />}
                        {v.signedQuotePdfUrl && <FileButton label={`PDF signé V${v.version}`} onClick={() => file.open(v.signedQuotePdfUrl!)} />}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Paiements">
            <Fields items={[
              // Lecture en échec : « Illisible », jamais 0 €.
              ['Encaissé', p.paidAmount === null ? UNREADABLE : formatEuro(p.paidAmount)],
              ['Remboursé', p.refundedAmount === null ? UNREADABLE : p.refundedAmount ? formatEuro(p.refundedAmount) : null],
              ['Reste à payer', p.remainingAmount === null && p.payments === null ? UNREADABLE : formatEuro(p.remainingAmount)],
              ['Solde dû le', p.balanceDueDate ? formatDay(p.balanceDueDate) : null],
            ]} />
            {p.payments === null ? <Unreadable /> : p.payments.length > 0 && (
              <ul className="divide-y divide-gray-50 rounded-lg border border-gray-100 bg-gray-50">
                {p.payments.map((pay) => (
                  <li key={pay.id} className="flex items-start justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm text-gray-800">
                        {label(PRIVATIZATION_PAYMENT_KIND_LABELS, pay.kind)} · {label(PRIVATIZATION_PAYMENT_METHOD_LABELS, pay.method)}
                      </p>
                      <p className="text-xs text-gray-400">
                        {label(PAYMENT_STATUS_LABELS, pay.status)}
                        {pay.paidAt ? ` · le ${formatDateTime(pay.paidAt)}` : ''}
                        {pay.refundedAmount ? ` · ${formatEuro(pay.refundedAmount)} remboursés` : ''}
                      </p>
                    </div>
                    <p className="text-sm text-gray-700 flex-shrink-0">{formatEuro(pay.amount)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {p.refunds === null ? (
            <Section title="Remboursements"><Unreadable /></Section>
          ) : p.refunds.length > 0 && (
            <Section title="Remboursements">
              <ul className="divide-y divide-gray-50 rounded-lg border border-gray-100 bg-gray-50">
                {p.refunds.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm text-gray-800">{label(PRIVATIZATION_REFUND_REASON_LABELS, r.reason)}</p>
                      <p className="text-xs text-gray-400">{label(REFUND_STATUS_LABELS, r.status)} · {formatDateTime(r.createdAt)}</p>
                    </div>
                    <p className="text-sm text-gray-700 flex-shrink-0">{formatEuro(r.amount)}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {(p.cancelledAt || p.cancelledBy) && (
            <Section title="Annulation">
              <Fields items={[
                [cancelledByCaption(p.status), p.cancelledBy ? label(CANCELLED_BY_LABELS, p.cancelledBy) : null],
                ['Le', p.cancelledAt ? formatDateTime(p.cancelledAt) : null],
              ]} />
            </Section>
          )}

          {p.hasChat && (
            <Section title="Conversation">
              {showChat ? (
                <Conversation userId={userId} privatizationId={privatizationId} onOpenFile={file.open} />
              ) : (
                <button
                  type="button"
                  onClick={() => setShowChat(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:border-orange-200 hover:bg-orange-50"
                >
                  <MessageSquare size={14} className="text-gray-400" />
                  Afficher la conversation
                </button>
              )}
            </Section>
          )}
        </div>
      )}
    </Modal>
  );
}
