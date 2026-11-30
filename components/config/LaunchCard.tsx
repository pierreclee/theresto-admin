'use client';

import { useId, useState } from 'react';
import { AlertTriangle, Rocket, UserPlus } from 'lucide-react';
import { OntimeActionModal } from '@/components/ontime/OntimeActionModal';
import { usePlatformStatus } from '@/lib/hooks/usePlatformStatus';
import {
  useAddPrelaunchTester,
  usePrelaunchTesters,
  useRemovePrelaunchTester,
  useUpdatePlatformLaunch,
} from '@/lib/hooks/usePrelaunch';
import { ActionError } from '@/lib/api/actionResult';
import { formatInstant } from '@/lib/utils/restaurantAlerts';
import {
  launchInput,
  launchSwitch,
  MAX_TESTER_EMAIL_LENGTH,
  MAX_TESTER_LABEL_LENGTH,
  parseTesterDraft,
  type LaunchSwitch,
} from '@/lib/utils/prelaunch';
import type { PrelaunchTester, PrelaunchTesterInput } from '@/lib/types/platformStatus';

const TOTP_HINT = 'Requis pour toute modification : code de moins de 5 minutes, même si vous êtes déjà connecté.';

export const CLOSE_APP_WARNING =
  'L’App client (mobile et app.theresto.fr) affiche l’écran « Bientôt disponible » : les clients ne peuvent plus '
  + 'réserver, payer ni écrire, et les inscriptions sont fermées. Seuls les admins et les testeurs listés ci-dessous '
  + '(reconnus à l’adresse vérifiée de leur compte) gardent l’accès. Le widget, le Hub et l’espace employé restent ouverts.';
export const OPEN_APP_WARNING =
  'L’App client s’ouvre à tout le monde : réservations, paiements et inscriptions sont permis à tous les clients. '
  + 'La liste des testeurs n’a plus d’effet ; elle sera supprimée 30 jours après l’ouverture.';
export const CLOSE_APP_CONFIRMATION =
  'Je confirme fermer l’App client au public (clients bloqués et inscriptions fermées, sauf testeurs).';
export const OPEN_APP_CONFIRMATION = 'Je confirme ouvrir l’App client au public.';

/**
 * Pré-ouverture de l'App client (Edge Function platform-status-settings, actions updateLaunch
 * et *PrelaunchTester*). Fermer ou ouvrir l'App demande une confirmation explicite puis un
 * code TOTP ; la fonction journalise elle-même chaque action.
 */
export function LaunchCard() {
  const { data, isPending, error } = usePlatformStatus();
  const update = useUpdatePlatformLaunch();
  // Valeur visée et version lue, figées à l'ouverture de la fenêtre : l'état relu chaque
  // minute ne change pas la version envoyée (une modification faite ailleurs donne un 409).
  const [target, setTarget] = useState<{ launched: boolean; current: LaunchSwitch } | null>(null);
  const current = launchSwitch(data);

  return (
    <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-50">
        <h3 className="text-sm font-semibold text-gray-900">Ouverture de l&apos;App client</h3>
        <p className="text-xs text-gray-400 mt-0.5">
          Avant l&apos;ouverture au public, l&apos;App client peut être fermée : écran « Bientôt disponible »,
          inscriptions fermées. Admins et testeurs gardent l&apos;accès ; le widget et le Hub ne sont pas concernés.
        </p>
      </div>

      {error ? (
        <div className="m-5 p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          {error instanceof ActionError && error.code === 'unauthenticated'
            ? error.message
            : 'Impossible de lire l’état de l’ouverture de l’App.'}
        </div>
      ) : isPending || !data ? (
        <div className="p-5 animate-pulse"><div className="h-14 bg-gray-100 rounded-xl" /></div>
      ) : (
        <div
          className={`m-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border ${
            current && !current.launched ? 'border-amber-100 bg-amber-50' : 'border-gray-100 bg-gray-50'
          }`}
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold" data-testid="launch-state">
              {current ? (
                current.launched ? (
                  <span className="text-green-700">App client ouverte au public</span>
                ) : (
                  <span className="text-amber-800">App client fermée — écran « Bientôt disponible »</span>
                )
              ) : (
                <span className="text-gray-500">Indisponible</span>
              )}
            </p>
            {current ? (
              <p className="text-xs text-gray-500 mt-0.5 space-x-2">
                {current.launchedAt && <span>Dernière ouverture le {formatInstant(current.launchedAt)}.</span>}
                {current.launchUpdatedAt && <span>Modifié le {formatInstant(current.launchUpdatedAt)}.</span>}
                {!current.launchUpdatedAt && <span>Jamais modifié depuis la mise en place.</span>}
              </p>
            ) : (
              <p className="text-xs text-gray-400 mt-0.5">L&apos;Edge Function déployée ne gère pas encore ce réglage.</p>
            )}
          </div>
          <button
            onClick={() => current && setTarget({ launched: !current.launched, current })}
            disabled={!current}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors flex-shrink-0 self-start sm:self-auto disabled:opacity-40 disabled:cursor-not-allowed ${
              current && !current.launched
                ? 'text-white bg-gray-800 border-gray-800 hover:bg-gray-900'
                : 'text-gray-600 border-gray-200 bg-white hover:text-red-600 hover:border-red-200 hover:bg-red-50'
            }`}
          >
            {current && !current.launched ? 'Ouvrir l’App au public' : 'Fermer l’App client'}
          </button>
        </div>
      )}

      {current !== null && <PrelaunchTestersSection />}

      {target !== null && (
        <OntimeActionModal
          title={target.launched ? 'Ouvrir l’App au public' : 'Fermer l’App client'}
          warning={target.launched ? OPEN_APP_WARNING : CLOSE_APP_WARNING}
          confirmation={target.launched ? OPEN_APP_CONFIRMATION : CLOSE_APP_CONFIRMATION}
          confirmLabel={target.launched ? 'Ouvrir l’App' : 'Fermer l’App'}
          danger={!target.launched}
          totpHint={TOTP_HINT}
          onConfirm={async (_reason, totpCode) => {
            await update.mutateAsync({ totpCode, input: launchInput(target.current, target.launched) });
          }}
          onClose={() => setTarget(null)}
        >
          <p className="text-xs text-gray-500 flex items-center gap-1.5">
            <Rocket size={13} className="shrink-0" />
            Étape 1 : vérifiez les effets et cochez la case. Étape 2 : saisissez votre code.
          </p>
        </OntimeActionModal>
      )}
    </div>
  );
}

// ─── Testeurs ────────────────────────────────────────────────────────────────

/**
 * Testeurs exemptés pendant la fermeture. La liste (adresses e-mail) n'est lue qu'à la demande :
 * chaque lecture est journalisée par la fonction (view_prelaunch_testers).
 */
export function PrelaunchTestersSection() {
  const emailId = useId();
  const labelId = useId();
  const [shown, setShown] = useState(false);
  const testers = usePrelaunchTesters(shown);
  const add = useAddPrelaunchTester();
  const remove = useRemovePrelaunchTester();
  const [email, setEmail] = useState('');
  const [label, setLabel] = useState('');
  const [formError, setFormError] = useState('');
  const [adding, setAdding] = useState<PrelaunchTesterInput | null>(null);
  const [removing, setRemoving] = useState<PrelaunchTester | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseTesterDraft(email, label);
    if (!parsed.ok) {
      setFormError(parsed.error);
      return;
    }
    setFormError('');
    setAdding(parsed.value);
  };

  return (
    <div className="px-5 pb-5 border-t border-gray-50 pt-4 space-y-4">
      <div>
        <h4 className="text-sm font-semibold text-gray-900">Testeurs</h4>
        <p className="text-xs text-gray-400 mt-0.5">
          Comptes qui gardent l&apos;accès à l&apos;App client fermée, reconnus à l&apos;adresse vérifiée de leur compte
          (inscription comprise). Supprimés 30 jours après l&apos;ouverture.
        </p>
      </div>

      <form onSubmit={submit} noValidate className="flex flex-col md:flex-row md:items-end gap-3">
        <div className="flex-1 min-w-0">
          <label htmlFor={emailId} className="block text-xs font-medium text-gray-600 mb-1.5">Adresse e-mail</label>
          <input
            id={emailId}
            type="email"
            inputMode="email"
            autoComplete="off"
            value={email}
            maxLength={MAX_TESTER_EMAIL_LENGTH}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="testeur@exemple.fr"
            className="w-full text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20"
          />
        </div>
        <div className="md:w-56">
          <label htmlFor={labelId} className="block text-xs font-medium text-gray-600 mb-1.5">
            Libellé <span className="font-normal text-gray-400">(facultatif)</span>
          </label>
          <input
            id={labelId}
            type="text"
            value={label}
            maxLength={MAX_TESTER_LABEL_LENGTH}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Apple, Recette…"
            className="w-full text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 text-sm font-medium text-white bg-gray-800 hover:bg-gray-900 rounded-xl transition-colors flex items-center justify-center gap-1.5 flex-shrink-0"
        >
          <UserPlus size={14} />
          Ajouter
        </button>
      </form>
      <p className="text-xs text-gray-400 -mt-2">
        Libellé court, sans donnée personnelle (ni nom ni prénom) : par exemple « Apple » ou « Recette ».
      </p>
      {formError && (
        <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
          {formError}
        </p>
      )}

      {!shown ? (
        <button
          onClick={() => setShown(true)}
          className="px-3 py-1.5 text-xs font-medium text-gray-600 border border-gray-200 bg-white rounded-lg hover:text-[#FF6B35] hover:border-[#FF6B35]/30 hover:bg-orange-50 transition-colors"
        >
          Afficher les testeurs
        </button>
      ) : testers.error ? (
        <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span className="flex-1">{testers.error.message}</span>
          <button onClick={() => testers.refetch()} className="text-xs font-medium underline">Réessayer</button>
        </div>
      ) : testers.isPending ? (
        <div className="animate-pulse h-12 bg-gray-100 rounded-xl" />
      ) : testers.data.length === 0 ? (
        <p className="text-sm text-gray-500">Aucun testeur.</p>
      ) : (
        <>
          <ul aria-label="Testeurs" className="md:hidden space-y-2">
            {testers.data.map((t) => (
              <li key={t.id} className="p-3 rounded-xl border border-gray-100 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-800 break-all">{t.email}</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {t.label ? `${t.label} · ` : ''}Ajouté le {formatInstant(t.createdAt, false)}
                  </p>
                </div>
                <RemoveButton tester={t} onClick={setRemoving} />
              </li>
            ))}
          </ul>
          <table className="hidden md:table w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-400 border-b border-gray-50">
                <th className="py-2 font-medium">Adresse</th>
                <th className="py-2 font-medium">Libellé</th>
                <th className="py-2 font-medium">Ajouté le</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {testers.data.map((t) => (
                <tr key={t.id} className="border-b border-gray-50 last:border-0">
                  <td className="py-2 pr-3 text-gray-800 break-all">{t.email}</td>
                  <td className="py-2 pr-3 text-gray-500">{t.label ?? '—'}</td>
                  <td className="py-2 pr-3 text-gray-500 whitespace-nowrap">{formatInstant(t.createdAt, false)}</td>
                  <td className="py-2 text-right"><RemoveButton tester={t} onClick={setRemoving} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {adding && (
        <OntimeActionModal
          title="Ajouter un testeur"
          subtitle={adding.email}
          warning="Ce compte pourra utiliser l’App client fermée (réserver, payer, s’inscrire) dès que son adresse est vérifiée."
          confirmLabel="Ajouter"
          totpHint={TOTP_HINT}
          onConfirm={async (_reason, totpCode) => {
            await add.mutateAsync({ totpCode, input: adding });
            setEmail('');
            setLabel('');
          }}
          onClose={() => setAdding(null)}
        />
      )}

      {removing && (
        <OntimeActionModal
          title="Retirer le testeur"
          subtitle={removing.email}
          warning="Pendant la fermeture, ce compte n’aura plus accès à l’App client."
          confirmLabel="Retirer"
          danger
          totpHint={TOTP_HINT}
          onConfirm={async (_reason, totpCode) => {
            await remove.mutateAsync({ totpCode, id: removing.id });
          }}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}

function RemoveButton({ tester, onClick }: { tester: PrelaunchTester; onClick: (t: PrelaunchTester) => void }) {
  return (
    <button
      onClick={() => onClick(tester)}
      aria-label={`Retirer ${tester.email}`}
      className="px-2.5 py-1 text-xs font-medium text-gray-600 border border-gray-200 bg-white rounded-lg hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors flex-shrink-0"
    >
      Retirer
    </button>
  );
}
