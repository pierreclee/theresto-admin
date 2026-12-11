'use client';

import { useEffect, useId, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { TotpCodeField } from '@/components/shared/TotpCodeField';
import { MODERATION_TOTP_HINT } from '@/components/moderation/ContentModerationConfirmModal';
import { ContentModerationOutcomeBadge } from '@/components/moderation/ContentModerationHistory';
import { ContentModerationRestaurantLink, useDialogFocus } from '@/components/moderation/ContentModerationParts';
import { ErasedText } from '@/components/moderation/ErasedText';
import { useDecideModerationAppeal, useModerationAppeal } from '@/lib/hooks/useContentModeration';
import { actionErrorMessage } from '@/lib/api/actionResult';
import { formatInstant } from '@/lib/utils/restaurantAlerts';
import {
  APPEAL_CHANNEL_LABELS,
  appealDecisionError,
  appealOutcomeLabel,
  appealRoleLabel,
  GROUND_DETAIL_HINTS,
  GROUND_DETAIL_MAX_LENGTH,
  GROUND_LABELS,
  groundLabel,
  liftedReasonLabel,
  moderationReference,
  REPORTER_NAME_WARNING,
  REPORTER_STATEMENT_HELP,
  REPORTER_STATEMENT_MAX_LENGTH,
  SAME_ADMIN_CONFIRMATION,
  sanctionLabel,
  STATEMENT_MAX_LENGTH,
  targetLabel,
} from '@/lib/utils/contentModeration';
import type { AppealDetail, AppealOutcome, ModerationGround, ModerationTargetRef } from '@/lib/types/contentModeration';

const inputClass =
  'w-full text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20';

/**
 * Fiche d'une contestation (art. 20 DSA) : explication du contestataire, décision contestée,
 * masquage ; contestation ouverte : décision (maintenue ou annulée), avec fondement, levée de
 * sanction, confirmation « même admin » et code TOTP. La fiche est lue une fois à l'ouverture
 * (lecture journalisée par la base), jamais relue d'elle-même.
 */
export function ContentModerationAppealDialog({
  appealId,
  onClose,
  onOpenTarget,
}: {
  appealId: string;
  onClose: () => void;
  /** « Ouvrir le contenu » : fiche existante de la cible (fournie par la page). */
  onOpenTarget?: (target: ModerationTargetRef) => void;
}) {
  const { data, error, isPending } = useModerationAppeal(appealId);
  const [busy, setBusy] = useState(false);
  const dialogRef = useDialogFocus<HTMLDivElement>();

  useEffect(() => {
    if (busy) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [busy, onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={busy ? undefined : onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Contestation"
        ref={dialogRef}
        tabIndex={-1}
        className="relative bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90dvh] overflow-y-auto focus:outline-none"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-gray-900">Contestation</h3>
            {data && (
              <p className="text-xs text-gray-400 mt-0.5">
                {targetLabel(data.target)} · Réf. {moderationReference(data.appeal.id)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-500 disabled:opacity-50"
            aria-label="Fermer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-5">
          {error ? (
            <p role="alert" className="text-sm text-red-600 flex items-center gap-2">
              <AlertTriangle size={15} />
              {actionErrorMessage(error, "Impossible d'ouvrir la contestation.")}
            </p>
          ) : isPending || !data ? (
            <p className="text-sm text-gray-400 py-6 text-center">Chargement…</p>
          ) : (
            <AppealBody detail={data} onClose={onClose} onOpenTarget={onOpenTarget} onBusy={setBusy} />
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-400">{title}</h4>
      {children}
    </section>
  );
}

function AppealBody({
  detail,
  onClose,
  onOpenTarget,
  onBusy,
}: {
  detail: AppealDetail;
  onClose: () => void;
  onOpenTarget?: (target: ModerationTargetRef) => void;
  onBusy: (busy: boolean) => void;
}) {
  const { appeal, decision, masking } = detail;
  return (
    <div className="space-y-5 text-sm text-gray-700">
      <Section title="Contestation">
        <p>
          {appealRoleLabel(appeal.role)} · {APPEAL_CHANNEL_LABELS[appeal.channel]} · reçue le {formatInstant(appeal.createdAt)}
        </p>
        {appeal.explanation ? (
          <blockquote className="whitespace-pre-wrap break-words rounded-xl bg-gray-50 border border-gray-100 px-3 py-2 text-gray-900">
            {appeal.explanation}
          </blockquote>
        ) : (
          <ErasedText />
        )}
        {detail.otherOpenAppeals > 0 && (
          <p className="text-xs text-gray-500">
            {detail.otherOpenAppeals > 1
              ? `${detail.otherOpenAppeals} autres contestations ouvertes de signaleurs sur cette décision, tranchées en même temps.`
              : '1 autre contestation ouverte d’un signaleur sur cette décision, tranchée en même temps.'}
          </p>
        )}
      </Section>

      <Section title="Décision contestée">
        <p className="flex flex-wrap items-center gap-2">
          <ContentModerationOutcomeBadge outcome={decision.outcome} targetGone={decision.targetGone} />
          <span className="text-xs text-gray-500 break-words">
            le {formatInstant(decision.createdAt)}{decision.decidedByEmail ? ` par ${decision.decidedByEmail}` : ''}
          </span>
        </p>
        {detail.restaurant && (
          <p>Restaurant : <ContentModerationRestaurantLink id={detail.restaurant.id} name={detail.restaurant.name} /></p>
        )}
        {decision.ground && (
          <p>Fondement : {groundLabel(decision.ground)}{decision.groundDetail ? ` (${decision.groundDetail})` : ''}</p>
        )}
        {decision.statement ? <p className="whitespace-pre-wrap break-words">{decision.statement}</p> : <ErasedText />}
        {decision.sanction !== 'none' && (
          <p>{sanctionLabel(decision.sanction)} · {decision.sanctionActive ? 'en vigueur' : 'déjà levée'}</p>
        )}
        {masking && (
          <p className="text-xs text-gray-500">
            {masking.active
              ? `Masquage actif depuis le ${formatInstant(masking.hiddenAt)}`
              : `Masquage levé (${liftedReasonLabel(masking.liftedReason ?? '')})`}
          </p>
        )}
        {decision.targetGone && <p className="text-xs text-gray-500">Contenu déjà supprimé.</p>}
        {onOpenTarget && (
          <button
            type="button"
            onClick={() => onOpenTarget(detail.target)}
            className="text-xs font-medium text-[#FF6B35] hover:underline"
          >
            Ouvrir le contenu
          </button>
        )}
      </Section>

      {appeal.status === 'decided' ? (
        <Section title="Issue">
          <p className="flex flex-wrap items-center gap-2">
            {appeal.finalOutcome && <ContentModerationOutcomeBadge outcome={appeal.finalOutcome} />}
            {appeal.decidedAt && <span className="text-xs text-gray-500">le {formatInstant(appeal.decidedAt)}</span>}
          </p>
          {appeal.finalStatement && <p className="whitespace-pre-wrap break-words">{appeal.finalStatement}</p>}
          {appeal.finalReporterStatement && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-gray-500">Motivation envoyée au signaleur</p>
              <p className="whitespace-pre-wrap break-words">{appeal.finalReporterStatement}</p>
            </div>
          )}
          {appeal.finalSanctionLifted && <p>Sanction levée.</p>}
        </Section>
      ) : (
        <AppealDecisionForm detail={detail} onClose={onClose} onBusy={onBusy} />
      )}
    </div>
  );
}

function AppealDecisionForm({
  detail,
  onClose,
  onBusy,
}: {
  detail: AppealDetail;
  onClose: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { appeal, decision } = detail;
  const role = appeal.role;
  const decide = useDecideModerationAppeal();
  const statementId = useId();
  const statementHelpId = useId();
  const detailId = useId();
  const reporterStatementId = useId();
  const reporterStatementHelpId = useId();
  const [outcome, setOutcome] = useState<AppealOutcome | null>(null);
  const [ground, setGround] = useState<ModerationGround | null>(null);
  const [groundDetail, setGroundDetail] = useState('');
  const [statement, setStatement] = useState('');
  const [reporterStatement, setReporterStatement] = useState('');
  const [liftSanction, setLiftSanction] = useState(false);
  const [sameAdminConfirmed, setSameAdminConfirmed] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  // Fondement : repris de la décision (auteur + maintenue, modifiable) ou exigé (signaleur + annulée).
  const showGround = (role === 'author' && outcome === 'upheld') || (role === 'reporter' && outcome === 'overturned');
  const canLift = role === 'author' && outcome === 'upheld' && decision.sanctionActive;

  const chooseOutcome = (next: AppealOutcome) => {
    setOutcome(next);
    setError('');
    setLiftSanction(false);
    if (role === 'author' && next === 'upheld') {
      setGround(decision.ground);
      setGroundDetail(decision.groundDetail ?? '');
    } else {
      setGround(null);
      setGroundDetail('');
    }
  };

  const submit = async () => {
    if (pending || !outcome) return;
    const input = {
      statement,
      ground: showGround ? ground : null,
      groundDetail: showGround ? groundDetail : '',
      reporterStatement: role === 'reporter' ? reporterStatement : '',
    };
    const invalid = appealDecisionError(role, outcome, input)
      ?? (detail.sameAdmin && !sameAdminConfirmed ? 'Cochez la confirmation pour réexaminer vous-même la décision.' : null)
      ?? (code.length !== 6 ? 'Saisissez le code à 6 chiffres de votre application d’authentification.' : null);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError('');
    setPending(true);
    onBusy(true);
    try {
      await decide.mutateAsync({
        appealId: appeal.id,
        role,
        outcome,
        ground: input.ground,
        groundDetail: input.groundDetail.trim(),
        statement: statement.trim(),
        ...(role === 'reporter' ? { reporterStatement: reporterStatement.trim() } : {}),
        liftSanction: canLift && liftSanction,
        sameAdminConfirmed: detail.sameAdmin && sameAdminConfirmed,
        totpCode: code,
      });
      onBusy(false);
      onClose();
    } catch (e) {
      setCode('');
      setError(e instanceof Error ? e.message : "La décision n'a pas pu être enregistrée.");
      onBusy(false);
    } finally {
      setPending(false);
    }
  };

  const disabled = pending || !outcome || code.length !== 6 || (detail.sameAdmin && !sameAdminConfirmed);

  return (
    <section className="space-y-4 border-t border-gray-100 pt-4">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-400">Décision</h4>

      <fieldset>
        <legend className="sr-only">Issue de la contestation</legend>
        <div className="space-y-1.5">
          {(['upheld', 'overturned'] as const).map((o) => (
            <label key={o} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
              <input
                type="radio"
                name="appeal-outcome"
                value={o}
                checked={outcome === o}
                onChange={() => chooseOutcome(o)}
                className="accent-[#FF6B35]"
              />
              {appealOutcomeLabel(role, o)}
            </label>
          ))}
        </div>
      </fieldset>

      {showGround && (
        <>
          <fieldset>
            <legend className="block text-xs font-medium text-gray-600 mb-1.5">
              Fondement{role === 'author' ? ' (repris de la décision contestée, modifiable)' : ''}
            </legend>
            <div className="flex flex-wrap gap-4">
              {(['illegal', 'terms'] as const).map((g) => (
                <label key={g} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                  <input
                    type="radio"
                    name="appeal-ground"
                    value={g}
                    checked={ground === g}
                    onChange={() => setGround(g)}
                    className="accent-[#FF6B35]"
                  />
                  {GROUND_LABELS[g]}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor={detailId} className="block text-xs font-medium text-gray-600 mb-1.5">
              Précision du fondement
            </label>
            <input
              id={detailId}
              type="text"
              value={groundDetail}
              maxLength={GROUND_DETAIL_MAX_LENGTH}
              onChange={(e) => setGroundDetail(e.target.value)}
              placeholder={ground ? GROUND_DETAIL_HINTS[ground] : ''}
              className={inputClass}
            />
          </div>
        </>
      )}

      {canLift && (
        <label className="flex items-start gap-2.5 text-sm text-gray-700 cursor-pointer">
          <input
            type="checkbox"
            checked={liftSanction}
            onChange={(e) => setLiftSanction(e.target.checked)}
            className="mt-0.5 accent-[#FF6B35]"
          />
          <span>Lever la sanction (décision modifiée)</span>
        </label>
      )}
      {role === 'author' && outcome === 'overturned' && decision.sanctionActive && (
        <p className="text-xs text-gray-600">La sanction sera levée.</p>
      )}

      <div>
        <label htmlFor={statementId} className="block text-xs font-medium text-gray-600 mb-1.5">
          Motivation
        </label>
        <textarea
          id={statementId}
          value={statement}
          onChange={(e) => setStatement(e.target.value)}
          maxLength={STATEMENT_MAX_LENGTH}
          rows={5}
          aria-describedby={statementHelpId}
          className={inputClass}
        />
        <div id={statementHelpId} className="text-xs mt-1 space-y-0.5">
          <p className="text-gray-500">
            {role === 'author'
              ? "Envoyée à l'auteur du contenu."
              : "Jamais envoyée au signaleur ; l'auteur la reçoit si le contenu est masqué."}
          </p>
          <div className="flex justify-between gap-3">
            <span className="flex items-center gap-1.5 text-amber-700">
              <AlertTriangle size={12} className="shrink-0" />
              {REPORTER_NAME_WARNING}
            </span>
            <span className="tabular-nums flex-shrink-0 text-gray-400">
              {statement.trim().length} / {STATEMENT_MAX_LENGTH.toLocaleString('fr-FR')}
            </span>
          </div>
        </div>
      </div>

      {role === 'reporter' && (
        <div>
          <label htmlFor={reporterStatementId} className="block text-xs font-medium text-gray-600 mb-1.5">
            Motivation pour le signaleur
          </label>
          <textarea
            id={reporterStatementId}
            value={reporterStatement}
            onChange={(e) => setReporterStatement(e.target.value)}
            maxLength={REPORTER_STATEMENT_MAX_LENGTH}
            rows={4}
            required
            aria-describedby={reporterStatementHelpId}
            className={inputClass}
          />
          <div id={reporterStatementHelpId} className="flex justify-between gap-3 text-xs mt-1">
            <span className="flex items-center gap-1.5 text-amber-700">
              <AlertTriangle size={12} className="shrink-0" />
              {REPORTER_STATEMENT_HELP}
            </span>
            <span className="tabular-nums flex-shrink-0 text-gray-400">
              {reporterStatement.trim().length} / {REPORTER_STATEMENT_MAX_LENGTH.toLocaleString('fr-FR')}
            </span>
          </div>
        </div>
      )}

      {detail.sameAdmin && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-1.5">
          <p className="text-sm text-amber-900">Vous avez pris la décision contestée.</p>
          <label className="flex items-start gap-2.5 text-sm text-amber-900 cursor-pointer">
            <input
              type="checkbox"
              checked={sameAdminConfirmed}
              onChange={(e) => setSameAdminConfirmed(e.target.checked)}
              className="mt-0.5 accent-[#FF6B35]"
            />
            <span>{SAME_ADMIN_CONFIRMATION}</span>
          </label>
        </div>
      )}

      <TotpCodeField value={code} onChange={setCode} onSubmit={submit} busy={pending} autoFocus={false} hint={MODERATION_TOTP_HINT} />

      {error && (
        <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{error}</p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          disabled={pending}
          className="flex-1 px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl disabled:opacity-50"
        >
          Annuler
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={disabled}
          className="flex-1 px-4 py-2 text-sm font-medium text-white bg-gray-800 hover:bg-gray-900 rounded-xl disabled:opacity-40"
        >
          {pending ? 'En cours…' : 'Enregistrer la décision'}
        </button>
      </div>
    </section>
  );
}
