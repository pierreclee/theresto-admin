'use client';

import { useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '@/components/shared/Modal';
import { TotpCodeField } from '@/components/shared/TotpCodeField';

export const LISTING_TOTP_HINT = 'Requis pour cette action, même si vous êtes déjà connecté.';

/**
 * Confirmation d'une action sur une fiche qui exige un second facteur de moins de 5 min
 * (retrait, rendu à la liste, lien d'audience…) : avertissement, contenu libre, code TOTP.
 * [onConfirm] lève une Error au message déjà en français (affiché ici) ; la fenêtre se ferme
 * après un succès, sauf si [keepOpenOnSuccess] (résultat affiché dans [children]).
 */
export function ListingTotpModal({
  title,
  warning,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
  children,
  keepOpenOnSuccess,
  confirmDisabled,
}: {
  title: string;
  warning?: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: (totpCode: string) => Promise<void>;
  onClose: () => void;
  children?: ReactNode;
  keepOpenOnSuccess?: boolean;
  /** Confirmation impossible tant qu'un choix manque (ex. restaurant cible d'une fusion). */
  confirmDisabled?: boolean;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  const confirm = async () => {
    if (pending || code.length !== 6 || confirmDisabled) return;
    setError('');
    setPending(true);
    try {
      await onConfirm(code);
      if (keepOpenOnSuccess) setDone(true);
      else onClose();
    } catch (e) {
      setCode('');
      setError(e instanceof Error ? e.message : 'L’action a échoué.');
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={pending ? () => {} : onClose}
      title={title}
      footer={done ? (
        <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-lg">
          Fermer
        </button>
      ) : (
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-lg disabled:opacity-50"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={pending || code.length !== 6 || confirmDisabled}
            className={`px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-40 ${
              danger ? 'bg-red-600 hover:bg-red-700' : 'bg-[#FF6B35] hover:bg-[#e85d2a]'
            }`}
          >
            {pending ? 'En cours…' : confirmLabel}
          </button>
        </>
      )}
    >
      <div className="space-y-4">
        {warning && !done && (
          <div className="flex gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-100 text-xs text-amber-800">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <p>{warning}</p>
          </div>
        )}
        {children}
        {!done && <TotpCodeField value={code} onChange={setCode} onSubmit={confirm} busy={pending} hint={LISTING_TOTP_HINT} />}
        {error && (
          <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{error}</p>
        )}
      </div>
    </Modal>
  );
}
