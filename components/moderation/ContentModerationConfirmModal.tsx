'use client';

import { useEffect, useId, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { TotpCodeField } from '@/components/shared/TotpCodeField';

export const MODERATION_TOTP_HINT = 'Requis pour toute action de modération, même si vous êtes déjà connecté.';

/**
 * Confirmation d'une écriture de modération sans saisie (masquage conservatoire, « Vu »,
 * reprise des fichiers) : avertissement, case facultative, code TOTP. [onConfirm] lève une Error
 * au message déjà en français ; le toast de succès est fait par le hook de mutation.
 */
export function ContentModerationConfirmModal({
  title,
  warning,
  confirmation,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  warning?: string;
  confirmation?: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: (totpCode: string) => Promise<void>;
  onClose: () => void;
}) {
  const checkId = useId();
  const warningId = useId();
  const [checked, setChecked] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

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

  const handleConfirm = async () => {
    if (pending) return;
    if (confirmation && !checked) {
      setError('Cochez la case de confirmation.');
      return;
    }
    if (code.length !== 6) {
      setError('Saisissez le code à 6 chiffres de votre application d’authentification.');
      return;
    }
    setError('');
    setPending(true);
    try {
      await onConfirm(code);
      onClose();
    } catch (e) {
      setCode('');
      setError(e instanceof Error ? e.message : "L'action a échoué.");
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
        aria-label={title}
        aria-describedby={warning ? warningId : undefined}
        className="relative bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90dvh] overflow-y-auto"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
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
          {warning && (
            <div id={warningId} className="flex gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-100 text-xs text-amber-800">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <p>{warning}</p>
            </div>
          )}
          {confirmation && (
            <label htmlFor={checkId} className="flex items-start gap-2.5 text-sm text-gray-700 cursor-pointer">
              <input
                id={checkId}
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-0.5 accent-[#FF6B35]"
              />
              <span>{confirmation}</span>
            </label>
          )}
          <TotpCodeField value={code} onChange={setCode} onSubmit={handleConfirm} busy={pending} hint={MODERATION_TOTP_HINT} />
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
              disabled={pending || code.length !== 6 || (!!confirmation && !checked)}
              className={`flex-1 px-4 py-2 text-sm font-medium text-white rounded-xl disabled:opacity-40 ${
                danger ? 'bg-red-600 hover:bg-red-700' : 'bg-gray-800 hover:bg-gray-900'
              }`}
            >
              {pending ? 'En cours…' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
