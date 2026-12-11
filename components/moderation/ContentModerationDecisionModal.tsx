'use client';

import { useEffect, useId, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { TotpCodeField } from '@/components/shared/TotpCodeField';
import { MODERATION_TOTP_HINT } from '@/components/moderation/ContentModerationConfirmModal';
import { useDialogFocus } from '@/components/moderation/ContentModerationParts';
import { ContentModerationWriteError, useDecideModeration } from '@/lib/hooks/useContentModeration';
import {
  ACCOUNT_SANCTIONS,
  canSuspendRestaurant,
  defaultGround,
  defaultGroundDetail,
  GROUND_DETAIL_HINTS,
  GROUND_DETAIL_MAX_LENGTH,
  GROUND_LABELS,
  groundDetailError,
  mainReportReason,
  REJECTION_STATEMENT_TEMPLATE,
  REPORTER_NAME_WARNING,
  SANCTION_LABELS,
  STATEMENT_MAX_LENGTH,
  statementError,
  statementTemplate,
  targetLabel,
} from '@/lib/utils/contentModeration';
import type { ModerationGround, ModerationSanction, TargetDetail } from '@/lib/types/contentModeration';

export type ContentModerationDecisionMode = 'reject' | 'hide' | 'sanction';

const TITLES: Record<ContentModerationDecisionMode, string> = {
  reject: 'Rejeter les signalements',
  hide: 'Masquer le contenu',
  sanction: 'Masquer et sanctionner',
};

const CONFIRM_LABELS: Record<ContentModerationDecisionMode, string> = {
  reject: 'Rejeter',
  hide: 'Masquer',
  sanction: 'Masquer et sanctionner',
};

/**
 * Effet annoncé de la décision, selon l'état de la fiche : contenu masqué (à titre conservatoire
 * ou par une décision) et contenu encore existant.
 */
export function decisionEffectText(
  mode: ContentModerationDecisionMode,
  detail: Pick<TargetDetail, 'masking' | 'exists'>,
): string {
  const masking = detail.masking;
  if (mode === 'reject') {
    const notice = ' Chaque signaleur est prévenu de l’issue ; l’auteur ne reçoit rien.';
    if (masking && !masking.provisional) return `Les signalements sont rejetés : le contenu reste masqué par la décision précédente.${notice}`;
    if (masking?.provisional) return `Le masquage conservatoire est levé : le contenu est remis en ligne.${notice}`;
    if (!detail.exists) return `Le contenu a déjà été supprimé : rien n’est remis en ligne.${notice}`;
    return `Le contenu reste en ligne.${notice}`;
  }
  if (!detail.exists) {
    return 'Le contenu a déjà été supprimé : la décision sera enregistrée, sans rien masquer. L’auteur ne reçoit l’exposé des motifs que si une sanction est prise ; chaque signaleur est prévenu de l’issue.';
  }
  const tail = " L'auteur reçoit l'exposé des motifs ; chaque signaleur est prévenu de l'issue, sans l'exposé.";
  if (masking?.provisional) return `Le masquage conservatoire est confirmé : le contenu reste masqué partout sur TheResto.${tail}`;
  if (masking) return `Le contenu est déjà masqué : il le reste.${tail}`;
  return `Le contenu sera masqué partout sur TheResto.${tail}`;
}

const SANCTION_CHOICES: readonly ModerationSanction[] = ['user_warning', 'user_suspended', 'user_banned', 'restaurant_suspended'];

/**
 * Décision motivée (art. 17 DSA) : fondement et sa précision (masquer), exposé des motifs
 * prérempli et modifiable, sanction (mode « sanctionner »), case de vérification, code TOTP.
 * Envoie l'`expectedToken` de la fiche tel quel ; un conflit (signalement arrivé entre-temps)
 * ferme la fenêtre et passe la main à [onConflict], qui recharge la fiche.
 */
export function ContentModerationDecisionModal({
  detail,
  mode,
  onDecided,
  onConflict,
  onClose,
}: {
  detail: TargetDetail;
  mode: ContentModerationDecisionMode;
  onDecided: () => void;
  onConflict: (message: string) => void;
  onClose: () => void;
}) {
  const decide = useDecideModeration();
  const hiding = mode !== 'reject';
  const reason = mainReportReason(detail.reports);
  const initialGround = defaultGround(reason);

  const [ground, setGround] = useState<ModerationGround>(initialGround);
  const [groundDetail, setGroundDetail] = useState(() => defaultGroundDetail(reason, initialGround));
  const [statement, setStatement] = useState(() =>
    hiding ? statementTemplate(reason, initialGround, defaultGroundDetail(reason, initialGround)) : REJECTION_STATEMENT_TEMPLATE);
  const [statementEdited, setStatementEdited] = useState(false);
  const [sanction, setSanction] = useState<ModerationSanction | null>(null);
  const [checked, setChecked] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const dialogRef = useDialogFocus<HTMLDivElement>();
  const detailId = useId();
  const statementId = useId();
  const statementHelpId = useId();
  const checkId = useId();

  const accountSanctionsAllowed = !!detail.authorUserId;
  const restaurantSanctionAllowed = canSuspendRestaurant(detail);
  const sanctionAllowed = (s: ModerationSanction) =>
    ACCOUNT_SANCTIONS.includes(s) ? accountSanctionsAllowed : s === 'restaurant_suspended' ? restaurantSanctionAllowed : true;

  useEffect(() => {
    if (pending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [pending, onClose]);

  /** Exposé prérempli suivi du fondement et de sa précision tant que l'admin ne l'a pas retouché. */
  const refreshTemplate = (nextGround: ModerationGround, nextDetail: string) => {
    if (!statementEdited) setStatement(statementTemplate(reason, nextGround, nextDetail));
  };

  const chooseGround = (next: ModerationGround) => {
    setGround(next);
    const nextDetail = groundDetail.trim() && groundDetail !== defaultGroundDetail(reason, ground)
      ? groundDetail
      : defaultGroundDetail(reason, next);
    setGroundDetail(nextDetail);
    refreshTemplate(next, nextDetail);
  };

  const handleConfirm = async () => {
    if (pending) return;
    const invalid =
      (hiding ? groundDetailError(groundDetail) : null)
      ?? statementError(statement)
      ?? (mode === 'sanction' && !sanction ? 'Choisissez la sanction.' : null)
      ?? (mode === 'sanction' && sanction && !sanctionAllowed(sanction) ? "Cette sanction n'est pas possible pour ce contenu." : null)
      ?? (!checked ? 'Cochez « J’ai vérifié le contenu et les signalements ».' : null)
      ?? (code.length !== 6 ? 'Saisissez le code à 6 chiffres de votre application d’authentification.' : null);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError('');
    setPending(true);
    try {
      await decide.mutateAsync({
        ...detail.target,
        outcome: hiding ? 'hidden' : 'rejected',
        ground: hiding ? ground : null,
        groundDetail: hiding ? groundDetail.trim() : null,
        statement: statement.trim(),
        sanction: mode === 'sanction' && sanction ? sanction : 'none',
        expectedToken: detail.expectedToken,
        totpCode: code,
      });
      onDecided();
    } catch (e) {
      if (e instanceof ContentModerationWriteError && e.code === 'conflict') {
        onConflict(e.message);
        return;
      }
      setCode('');
      setError(e instanceof Error ? e.message : "La décision n'a pas pu être enregistrée.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={pending ? undefined : onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={TITLES[mode]}
        ref={dialogRef}
        tabIndex={-1}
        className="relative bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90dvh] overflow-y-auto focus:outline-none"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-gray-900">{TITLES[mode]}</h3>
            <p className="text-xs text-gray-400 mt-0.5">{targetLabel(detail.target)}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-500 disabled:opacity-50"
            aria-label="Fermer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-gray-600" data-testid="moderation-decision-effect">{decisionEffectText(mode, detail)}</p>

          {hiding && (
            <>
              <fieldset>
                <legend className="block text-xs font-medium text-gray-600 mb-1.5">Fondement</legend>
                <div className="flex flex-wrap gap-4">
                  {(['illegal', 'terms'] as const).map((g) => (
                    <label key={g} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                      <input
                        type="radio"
                        name="moderation-ground"
                        value={g}
                        checked={ground === g}
                        onChange={() => chooseGround(g)}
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
                  onChange={(e) => {
                    setGroundDetail(e.target.value);
                    refreshTemplate(ground, e.target.value);
                  }}
                  placeholder={GROUND_DETAIL_HINTS[ground]}
                  className="w-full text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20"
                />
                <p className="text-xs text-gray-400 mt-1">{GROUND_DETAIL_HINTS[ground]}</p>
              </div>
            </>
          )}

          <div>
            <label htmlFor={statementId} className="block text-xs font-medium text-gray-600 mb-1.5">
              Exposé des motifs
            </label>
            <textarea
              id={statementId}
              value={statement}
              onChange={(e) => {
                setStatement(e.target.value);
                setStatementEdited(true);
              }}
              maxLength={STATEMENT_MAX_LENGTH}
              rows={5}
              aria-describedby={statementHelpId}
              className="w-full text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20"
            />
            <div id={statementHelpId} className="text-xs mt-1 flex justify-between gap-3">
              <span className="flex items-center gap-1.5 text-amber-700">
                <AlertTriangle size={12} className="shrink-0" />
                {REPORTER_NAME_WARNING}
              </span>
              <span className="tabular-nums flex-shrink-0 text-gray-400">
                {statement.trim().length} / {STATEMENT_MAX_LENGTH.toLocaleString('fr-FR')}
              </span>
            </div>
          </div>

          {mode === 'sanction' && (
            <fieldset>
              <legend className="block text-xs font-medium text-gray-600 mb-1.5">Sanction</legend>
              <div className="space-y-1.5">
                {SANCTION_CHOICES.map((s) => {
                  const allowed = sanctionAllowed(s);
                  return (
                    <label
                      key={s}
                      className={`flex items-center gap-2 text-sm ${allowed ? 'text-gray-700 cursor-pointer' : 'text-gray-400 cursor-not-allowed'}`}
                    >
                      <input
                        type="radio"
                        name="moderation-sanction"
                        value={s}
                        checked={sanction === s}
                        disabled={!allowed}
                        onChange={() => setSanction(s)}
                        className="accent-[#FF6B35]"
                      />
                      {SANCTION_LABELS[s]}
                    </label>
                  );
                })}
              </div>
              {!accountSanctionsAllowed && (
                <p className="text-xs text-gray-500 mt-1.5">Aucun compte auteur : avertissement, suspension et bannissement impossibles.</p>
              )}
              {!restaurantSanctionAllowed && (
                <p className="text-xs text-gray-500 mt-1">La suspension du restaurant ne vaut que pour un contenu du restaurant.</p>
              )}
            </fieldset>
          )}

          <label htmlFor={checkId} className="flex items-start gap-2.5 text-sm text-gray-700 cursor-pointer">
            <input
              id={checkId}
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 accent-[#FF6B35]"
            />
            <span>J&apos;ai vérifié le contenu et les signalements</span>
          </label>

          <TotpCodeField value={code} onChange={setCode} onSubmit={handleConfirm} busy={pending} autoFocus={false} hint={MODERATION_TOTP_HINT} />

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
              onClick={handleConfirm}
              disabled={pending || code.length !== 6 || !checked}
              className={`flex-1 px-4 py-2 text-sm font-medium text-white rounded-xl disabled:opacity-40 ${
                hiding ? 'bg-red-600 hover:bg-red-700' : 'bg-gray-800 hover:bg-gray-900'
              }`}
            >
              {pending ? 'En cours…' : CONFIRM_LABELS[mode]}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
