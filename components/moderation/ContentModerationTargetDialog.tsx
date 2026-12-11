'use client';

import { useEffect, useState } from 'react';
import NextLink from 'next/link';
import { AlertTriangle, X } from 'lucide-react';
import { Badge } from '@/components/shared/Badge';
import { useToast } from '@/components/shared/Toaster';
import { ContentModerationConfirmModal } from '@/components/moderation/ContentModerationConfirmModal';
import {
  ContentModerationDecisionModal,
  type ContentModerationDecisionMode,
} from '@/components/moderation/ContentModerationDecisionModal';
import { ContentModerationOutcomeBadge } from '@/components/moderation/ContentModerationHistory';
import { useDialogFocus } from '@/components/moderation/ContentModerationParts';
import { ErasedText } from '@/components/moderation/ErasedText';
import {
  useModerationTarget,
  useProvisionalHide,
  useRetryHeldFiles,
  useRevealReporterIdentity,
  useViewModerationFile,
} from '@/lib/hooks/useContentModeration';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { formatInstant } from '@/lib/utils/restaurantAlerts';
import {
  captureEmptyLabel,
  canSuspendRestaurant,
  channelLabel,
  groundLabel,
  heldFileStateLabel,
  moderationReference,
  openReportsLabel,
  reasonFamilyLabel,
  hasTargetFile,
  liftedReasonLabel,
  reportReasonLabel,
  sanctionLabel,
  showFilesRetry,
  targetLabel,
} from '@/lib/utils/contentModeration';
import type {
  HeldFile,
  ModerationTargetRef,
  ReporterIdentity,
  TargetDetail,
  TargetReport,
} from '@/lib/types/contentModeration';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">{title}</h4>
      {children}
    </section>
  );
}

const TEXT_KEYS: { key: string; label: string }[] = [
  { key: 'name', label: 'Nom' },
  { key: 'text', label: 'Texte' },
];

const isHttpUrl = (v: unknown): v is string => typeof v === 'string' && /^https:\/\//i.test(v);

/**
 * Valeur d'un contenu ou d'une capture (clés `name`, `text`, `image_url`, `attachment_url`…).
 * Jamais un identifiant de compte (author_user_id, sender_id). Une image n'est jamais chargée :
 * `fileAction` (« Voir le fichier », URL signée journalisée) pour le contenu actuel ; sinon un
 * lien vers l'adresse publique (une photo en quarantaine n'y est plus).
 */
export function ContentModerationValue({
  value,
  empty,
  fileAction,
}: {
  value: Record<string, unknown> | null;
  empty: string;
  fileAction?: React.ReactNode;
}) {
  if (!value) return <p className="text-sm text-gray-400">{empty}</p>;
  const texts = TEXT_KEYS.filter(({ key }) => typeof value[key] === 'string' && (value[key] as string).trim());
  const image = value.image_url;
  const attachment = value.attachment_url;
  if (texts.length === 0 && !image && !attachment) return <p className="text-sm text-gray-400">{empty}</p>;
  return (
    <div className="space-y-2">
      {texts.map(({ key, label }) => (
        <div key={key}>
          {texts.length > 1 && <p className="text-xs text-gray-400">{label}</p>}
          <blockquote className="text-sm text-gray-800 whitespace-pre-wrap break-words bg-gray-50 border border-gray-100 rounded-lg px-3 py-2">
            {value[key] as string}
          </blockquote>
        </div>
      ))}
      {typeof image === 'string' && image && (
        fileAction ? (
          <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
            <span className="text-gray-600">Image</span>
            {fileAction}
          </div>
        ) : (
          <p className="text-sm break-all">
            Image :{' '}
            {isHttpUrl(image) ? (
              <a href={image} target="_blank" rel="noopener noreferrer nofollow" className="text-[#FF6B35] hover:underline">
                ouvrir
              </a>
            ) : (
              <span className="text-gray-600">{image}</span>
            )}
          </p>
        )
      )}
      {typeof attachment === 'string' && attachment && (
        <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
          <span className="text-gray-600">Pièce jointe (fichier privé)</span>
          {fileAction}
        </div>
      )}
    </div>
  );
}

/** États d'un fichier mis de côté qui ne se voient plus (suppression demandée ou faite). */
const UNVIEWABLE_FILE_STATES: readonly string[] = ['delete_pending', 'deleted'];

export const canViewHeldFile = (file: { state: string }) => !UNVIEWABLE_FILE_STATES.includes(file.state);

/** Rappel affiché après l'ouverture : l'URL signée ne vaut que 60 s. */
export const FILE_LINK_NOTE = (seconds: number) =>
  `Ouvert dans un nouvel onglet (lien valable ${seconds} s). Rien ne s'ouvre ? Autorisez les fenêtres de ce site puis cliquez de nouveau.`;

/**
 * « Voir le fichier » : URL signée de 60 s demandée au clic (journalisée par la base), ouverte
 * aussitôt dans un nouvel onglet, jamais affichée ni gardée (mutation remise à zéro ; aucun aperçu).
 */
export function ContentModerationFileButton({ target, path }: { target: ModerationTargetRef; path?: string | null }) {
  const view = useViewModerationFile();
  const [opened, setOpened] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (opened === null) return;
    const timer = setTimeout(() => setOpened(null), opened * 1000);
    return () => clearTimeout(timer);
  }, [opened]);

  const open = async () => {
    setError('');
    setOpened(null);
    try {
      const file = await view.mutateAsync({ kind: target.kind, id: target.id, key: target.key, path: path ?? null });
      window.open(file.url, '_blank', 'noopener,noreferrer');
      setOpened(file.expiresIn);
    } catch (e) {
      setError(actionErrorMessage(e, "Impossible d'ouvrir ce fichier."));
    } finally {
      // URL signée retirée de l'état de la mutation.
      view.reset();
    }
  };

  return (
    <span className="inline-flex flex-col items-end gap-1 max-w-full">
      <button
        type="button"
        onClick={open}
        disabled={view.isPending}
        title="Lien signé valable 60 s, ouvert dans un nouvel onglet"
        className="flex-shrink-0 px-2.5 py-1 text-xs font-medium text-gray-600 border border-gray-200 rounded-lg hover:text-[#FF6B35] hover:border-[#FF6B35]/30 disabled:opacity-50"
      >
        {view.isPending ? 'Ouverture…' : 'Voir le fichier'}
      </button>
      {opened !== null && <span role="status" className="text-xs text-gray-500 text-right">{FILE_LINK_NOTE(opened)}</span>}
      {error && <span role="alert" className="text-xs text-red-600 text-right">{error}</span>}
    </span>
  );
}

function FileName({ file }: { file: HeldFile }) {
  return <span className="text-gray-700 break-all min-w-0">{file.path.split('/').pop() || file.path}</span>;
}

/** Capture du signalement le plus récent (prise par la base au signalement). */
export function latestCapture(detail: TargetDetail): Record<string, unknown> | null {
  const sorted = [...detail.reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return sorted.find((r) => r.snapshot)?.snapshot ?? null;
}

function StateBadges({ detail }: { detail: TargetDetail }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {!detail.exists ? (
        <Badge label="Supprimé par son auteur" variant="gray" size="sm" />
      ) : detail.online ? (
        <Badge label="En ligne" variant="success" size="sm" />
      ) : (
        <Badge label="Plus en ligne" variant="gray" size="sm" />
      )}
      {detail.changedSinceCapture && <Badge label="Modifié depuis le signalement" variant="warning" size="sm" />}
      {detail.masking && (
        <Badge
          label={detail.masking.provisional
            ? `Masqué à titre conservatoire le ${formatInstant(detail.masking.hiddenAt)}`
            : `Masqué le ${formatInstant(detail.masking.hiddenAt)}`}
          variant="error"
          size="sm"
        />
      )}
    </div>
  );
}

function IdentityLine({ identity }: { identity: ReporterIdentity }) {
  // Signalement anonymisé par la conservation (lot 4) : plus aucun élément d'identité.
  const erased = !identity.reporterName && !identity.reporterEmail && !identity.reporterUserId;
  return (
    <div className="text-xs text-gray-700 bg-orange-50 border border-orange-100 rounded-lg px-2.5 py-1.5 mt-1.5 break-words">
      <span className="font-medium">{erased ? 'Identité effacée' : identity.reporterName || 'Nom inconnu'}</span>
      {identity.reporterEmail && <> · {identity.reporterEmail}</>}
      {identity.reporterUserId && (
        <>
          {' · '}
          <NextLink href={`/users?user=${identity.reporterUserId}`} className="text-[#FF6B35] hover:underline">
            Voir le compte
          </NextLink>
        </>
      )}
    </div>
  );
}

function ReportItem({ report }: { report: TargetReport }) {
  const reveal = useRevealReporterIdentity();
  const [identity, setIdentity] = useState<ReporterIdentity | null>(null);
  const [error, setError] = useState('');

  const show = async () => {
    setError('');
    try {
      setIdentity(await reveal.mutateAsync(report.id));
    } catch (e) {
      setError(actionErrorMessage(e, "Impossible d'afficher l'identité du signaleur."));
    }
  };

  return (
    <li className="rounded-lg border border-gray-100 p-3 text-sm space-y-1" data-testid="moderation-report">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium text-gray-900">{reportReasonLabel(report.reason)}</span>
        <span className="text-xs text-gray-500">· {reasonFamilyLabel(report.family)}</span>
        {report.priority === 'urgent' && <Badge label="Urgent" variant="error" size="sm" />}
        {report.status !== 'open' && <Badge label="Traité" variant="gray" size="sm" />}
      </div>
      {report.explanation && <p className="text-gray-700 whitespace-pre-wrap break-words">{report.explanation}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-500">
          {channelLabel(report.channel)} · {formatInstant(report.createdAt)} · Réf. de l’accusé de réception : {moderationReference(report.id)}
        </p>
        {!identity && (
          <button
            type="button"
            onClick={show}
            disabled={reveal.isPending}
            className="text-xs font-medium text-gray-600 border border-gray-200 rounded-lg px-2.5 py-1 hover:text-[#FF6B35] hover:border-[#FF6B35]/30 disabled:opacity-50"
          >
            Voir l&apos;identité
          </button>
        )}
      </div>
      {identity && <IdentityLine identity={identity} />}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </li>
  );
}

/** Avertissement de la reprise (fiche et en-tête de /moderation). */
export const RETRY_WARNING =
  'Reprend tout de suite les fichiers en attente ou en échec de tous les contenus masqués, et les e-mails de décision non envoyés (sinon repris automatiquement toutes les 10 minutes).';

type Pending = { kind: 'provisional' } | { kind: 'retry' } | { kind: 'decide'; mode: ContentModerationDecisionMode };

/**
 * Fiche d'un contenu signalé (lecture journalisée par la RPC à chaque ouverture) : état, contenu
 * et capture, fichiers en quarantaine, contexte, signalements (identité à la demande), décisions
 * passées, puis masquage conservatoire et décision motivée.
 */
export function ContentModerationTargetDialog({ target, onClose }: { target: ModerationTargetRef; onClose: () => void }) {
  const toast = useToast();
  const { data: detail, error, isPending } = useModerationTarget(target);
  const provisional = useProvisionalHide();
  const retry = useRetryHeldFiles();
  const [pending, setPending] = useState<Pending | null>(null);
  const dialogRef = useDialogFocus<HTMLDivElement>();

  useEffect(() => {
    if (pending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pending, onClose]);

  const canDecide = !!detail && (detail.openReportCount > 0 || detail.masking?.provisional === true);
  const canHide = !!detail && detail.exists && !detail.masking;
  const canSanction = !!detail && (!!detail.authorUserId || canSuspendRestaurant(detail));
  const canRetry = !!detail && showFilesRetry(detail);
  const capture = detail ? latestCapture(detail) : null;

  return (
    <>
      <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Contenu signalé"
          ref={dialogRef}
          tabIndex={-1}
          className="relative bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90dvh] overflow-y-auto focus:outline-none"
        >
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-100">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-gray-900">{targetLabel(target)}</h3>
              <p className="text-xs text-gray-400">Réf. du contenu : {moderationReference(target.id)}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-500"
              aria-label="Fermer"
            >
              <X size={15} />
            </button>
          </div>

          <div className="p-5 space-y-5">
            {error ? (
              <p role="alert" className="text-sm text-red-600 flex items-center gap-2">
                <AlertTriangle size={15} />
                {actionErrorMessage(error, 'Impossible de charger la fiche de ce contenu.')}
              </p>
            ) : isPending || !detail ? (
              <p className="text-sm text-gray-400">Chargement…</p>
            ) : (
              <>
                <StateBadges detail={detail} />

                <div className="grid gap-4 md:grid-cols-2">
                  <Section title={detail.masking ? 'Contenu masqué (valeur mise de côté)' : 'Contenu actuel'}>
                    <ContentModerationValue
                      value={detail.content}
                      empty="Contenu indisponible."
                      fileAction={hasTargetFile(detail.target.kind)
                        ? <ContentModerationFileButton target={detail.target} />
                        : undefined}
                    />
                  </Section>
                  <Section title="Capture au signalement">
                    <ContentModerationValue value={capture} empty={captureEmptyLabel(detail.reports.length)} />
                  </Section>
                </div>

                {detail.masking && detail.masking.heldFiles.length > 0 && (
                  <Section title="Fichiers en quarantaine">
                    <ul className="space-y-1 text-sm">
                      {detail.masking.heldFiles.map((f) => (
                        <li key={`${f.bucket}/${f.path}`} className="flex flex-wrap items-start justify-between gap-2">
                          <FileName file={f} />
                          <span className="flex flex-wrap items-start justify-end gap-2">
                            <Badge label={heldFileStateLabel(f.state)} variant={f.state === 'failed' ? 'error' : 'gray'} size="sm" />
                            {canViewHeldFile(f) && <ContentModerationFileButton target={detail.target} path={f.path} />}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}

                {detail.pendingFiles.length > 0 && (
                  <Section title="Fichiers d’un masquage levé">
                    <ul className="space-y-1.5 text-sm" data-testid="moderation-pending-files">
                      {detail.pendingFiles.map((f) => (
                        <li
                          key={`${f.moderatedContentId}/${f.bucket}/${f.path}`}
                          className="flex flex-wrap items-start justify-between gap-2"
                        >
                          <span className="min-w-0">
                            <FileName file={f} />
                            <span className="block text-xs text-gray-500">{liftedReasonLabel(f.liftedReason)}</span>
                          </span>
                          <span className="flex flex-wrap items-start justify-end gap-2">
                            <Badge
                              label={heldFileStateLabel(f.state)}
                              variant={f.state === 'failed' ? 'error' : 'gray'}
                              size="sm"
                            />
                            {canViewHeldFile(f) && <ContentModerationFileButton target={detail.target} path={f.path} />}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}

                {canRetry && (
                  <Section title="Fichiers et e-mails">
                    <p className="text-xs text-gray-500">
                      Des fichiers restent à traiter. Repris automatiquement toutes les 10 minutes.
                    </p>
                    <button
                      type="button"
                      onClick={() => setPending({ kind: 'retry' })}
                      className="mt-2 px-3 py-1.5 text-xs font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50"
                    >
                      Reprendre fichiers et e-mails
                    </button>
                  </Section>
                )}

                <Section title="Contexte">
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                    <div>
                      <dt className="text-xs text-gray-400">Restaurant</dt>
                      <dd>
                        {detail.restaurant ? (
                          <NextLink href={`/restaurants/${detail.restaurant.id}`} className="text-[#FF6B35] hover:underline break-words">
                            {detail.restaurant.name || 'Restaurant anonymisé'}
                          </NextLink>
                        ) : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-400">Auteur</dt>
                      <dd>
                        {detail.authorUserId ? (
                          <NextLink href={`/users?user=${detail.authorUserId}`} className="text-[#FF6B35] hover:underline">
                            Voir le compte
                          </NextLink>
                        ) : detail.side === 'restaurant' ? 'Le restaurant' : 'Aucun compte'}
                      </dd>
                    </div>
                  </dl>
                  {detail.target.kind === 'message' && detail.conversation.length > 0 && (
                    <div className="mt-3">
                      <p className="text-xs text-gray-400 mb-1">Messages précédents</p>
                      <ol className="space-y-1.5">
                        {detail.conversation.map((m) => (
                          <li key={m.id} className="text-sm bg-gray-50 border border-gray-100 rounded-lg px-3 py-1.5">
                            <p className="text-xs text-gray-500">
                              {m.side === 'restaurant' ? 'Restaurant' : 'Client'} · {formatInstant(m.createdAt)}
                            </p>
                            <p className="text-gray-800 whitespace-pre-wrap break-words">
                              {m.deletedForAll ? 'Message effacé' : m.moderated ? 'Message masqué par TheResto' : m.text || (m.hasAttachment ? 'Pièce jointe' : '—')}
                            </p>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </Section>

                <Section title={`Signalements (${openReportsLabel(detail.openReportCount)})`}>
                  {detail.reports.length === 0 ? (
                    <p className="text-sm text-gray-400">Aucun signalement.</p>
                  ) : (
                    <ul className="space-y-2">
                      {detail.reports.map((report) => <ReportItem key={report.id} report={report} />)}
                    </ul>
                  )}
                </Section>

                {detail.decisions.length > 0 && (
                  <Section title="Décisions">
                    <ul className="space-y-2">
                      {detail.decisions.map((d) => (
                        <li key={d.decisionId} className="rounded-lg border border-gray-100 p-3 text-sm space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <ContentModerationOutcomeBadge outcome={d.outcome} targetGone={d.targetGone} />
                            {d.outcome === 'hidden' && (
                              <span className="text-gray-700">
                                {groundLabel(d.ground)}{d.groundDetail ? ` (${d.groundDetail})` : ''}
                              </span>
                            )}
                            {d.sanction !== 'none' && <span className="text-gray-700">· {sanctionLabel(d.sanction)}</span>}
                          </div>
                          <p className="text-xs text-gray-500 break-words">
                            {formatInstant(d.createdAt)}{d.decidedByEmail ? ` · ${d.decidedByEmail}` : ''} · Réf. de la décision : {moderationReference(d.decisionId)}
                          </p>
                          <details>
                            <summary className="text-xs text-gray-500 cursor-pointer">Exposé des motifs</summary>
                            {d.statement ? (
                              <p className="text-sm text-gray-800 whitespace-pre-wrap break-words mt-1">{d.statement}</p>
                            ) : (
                              <ErasedText />
                            )}
                          </details>
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}

                <div className="flex flex-wrap gap-2 justify-end pt-1">
                  {canHide && (
                    <button
                      type="button"
                      onClick={() => setPending({ kind: 'provisional' })}
                      className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl"
                    >
                      Masquer à titre conservatoire
                    </button>
                  )}
                  {canDecide && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPending({ kind: 'decide', mode: 'reject' })}
                        className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl"
                      >
                        Rejeter
                      </button>
                      <button
                        type="button"
                        onClick={() => setPending({ kind: 'decide', mode: 'hide' })}
                        className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-xl"
                      >
                        Masquer
                      </button>
                      {canSanction && (
                        <button
                          type="button"
                          onClick={() => setPending({ kind: 'decide', mode: 'sanction' })}
                          className="px-4 py-2 text-sm font-medium text-white bg-gray-800 hover:bg-gray-900 rounded-xl"
                        >
                          Masquer et sanctionner
                        </button>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {pending?.kind === 'provisional' && detail && (
        <ContentModerationConfirmModal
          title="Masquer à titre conservatoire"
          warning="Le contenu est retiré tout de suite, en attendant la décision (sous 72 h). Rien n'est supprimé : il est remis en place si les signalements sont rejetés. Personne n'est prévenu à ce stade."
          confirmation="J'ai vérifié le contenu et les signalements"
          confirmLabel="Masquer"
          danger
          onConfirm={async (totpCode) => {
            await provisional.mutateAsync({ ...detail.target, totpCode });
          }}
          onClose={() => setPending(null)}
        />
      )}

      {pending?.kind === 'retry' && (
        <ContentModerationConfirmModal
          title="Reprendre fichiers et e-mails"
          warning={RETRY_WARNING}
          confirmLabel="Reprendre"
          onConfirm={async (totpCode) => {
            await retry.mutateAsync({ target, totpCode });
          }}
          onClose={() => setPending(null)}
        />
      )}

      {pending?.kind === 'decide' && detail && (
        <ContentModerationDecisionModal
          detail={detail}
          mode={pending.mode}
          onDecided={() => {
            setPending(null);
            onClose();
          }}
          onConflict={(message) => {
            // La fiche est relue une fois par le hook de la décision (useDecideModeration).
            setPending(null);
            toast(message, 'error');
          }}
          onClose={() => setPending(null)}
        />
      )}
    </>
  );
}
