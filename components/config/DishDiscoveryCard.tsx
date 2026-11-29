'use client';

import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { OntimeActionModal } from '@/components/ontime/OntimeActionModal';
import { usePlatformStatus, useUpdatePlatformFeatures } from '@/lib/hooks/usePlatformStatus';
import { ActionError } from '@/lib/api/actionResult';
import { formatInstant } from '@/lib/utils/restaurantAlerts';
import { dishDiscoverySwitch, featuresInput, type DishDiscoverySwitch } from '@/lib/utils/platformStatus';

/**
 * Interrupteur de l'écran Plats de l'accueil de l'App client (Edge Function
 * platform-status-settings, action updateFeatures). Coupé par défaut. Allumer ou éteindre
 * demande un code TOTP ; la fonction journalise elle-même (update_platform_features).
 */
export function DishDiscoveryCard() {
  const { data, isPending, error } = usePlatformStatus();
  const update = useUpdatePlatformFeatures();
  // Valeur visée et version lue, figées à l'ouverture : l'état relu chaque minute ne change ni
  // l'action ni la version envoyée (une modification faite ailleurs donne un conflit 409).
  const [target, setTarget] = useState<{ enabled: boolean; current: DishDiscoverySwitch } | null>(null);
  const current = dishDiscoverySwitch(data);

  return (
    <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-50">
        <h3 className="text-sm font-semibold text-gray-900">Écran Plats de l&apos;accueil</h3>
        <p className="text-xs text-gray-400 mt-0.5">
          Mode Plats de l&apos;App client, coupé par défaut. À allumer quand assez de restaurants ont une carte
          complète avec photos : seuls les plats avec une photo déposée sont proposés. Les anciennes versions de
          l&apos;app mobile gardent le mode Plats, quel que soit ce réglage.
        </p>
      </div>

      {error ? (
        <div className="m-5 p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          {error instanceof ActionError && error.code === 'unauthenticated'
            ? error.message
            : 'Impossible de lire le réglage de l’écran Plats.'}
        </div>
      ) : isPending || !data ? (
        <div className="p-5 animate-pulse"><div className="h-14 bg-gray-100 rounded-xl" /></div>
      ) : (
        <div className="m-5 flex items-center justify-between gap-3 p-3 rounded-xl border border-gray-100 bg-gray-50">
          <div className="min-w-0">
            <p className="text-xs" data-testid="dish-discovery-state">
              {current ? (
                <>
                  <span className={`font-semibold ${current.enabled ? 'text-green-700' : 'text-gray-500'}`}>
                    {current.enabled ? 'Allumé' : 'Éteint'}
                  </span>
                  {current.featuresUpdatedAt && (
                    <span className="text-gray-400"> depuis le {formatInstant(current.featuresUpdatedAt)}</span>
                  )}
                </>
              ) : (
                <span className="font-semibold text-gray-500">Indisponible</span>
              )}
            </p>
            {!current && (
              <p className="text-xs text-gray-400 mt-0.5">
                L&apos;Edge Function déployée ne gère pas encore ce réglage.
              </p>
            )}
          </div>
          <button
            onClick={() => current && setTarget({ enabled: !current.enabled, current })}
            disabled={!current}
            className="px-3 py-1.5 text-xs font-medium text-gray-600 border border-gray-200 bg-white rounded-lg hover:text-[#FF6B35] hover:border-[#FF6B35]/30 hover:bg-orange-50 transition-colors flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-gray-600 disabled:hover:border-gray-200 disabled:hover:bg-white"
          >
            {current?.enabled ? 'Éteindre' : 'Allumer'}
          </button>
        </div>
      )}

      {target !== null && (
        <OntimeActionModal
          title={target.enabled ? 'Allumer l’écran Plats' : 'Éteindre l’écran Plats'}
          warning={
            target.enabled
              ? 'L’accueil de l’App client propose les plats des restaurants : seuls ceux avec une photo déposée apparaissent. Vérifiez qu’assez de restaurants ont une carte complète avec photos.'
              : 'L’écran Plats disparaît de l’accueil des versions récentes de l’App client. Les anciennes versions de l’app mobile le gardent.'
          }
          confirmLabel={target.enabled ? 'Allumer' : 'Éteindre'}
          totpHint="Requis pour toute modification : code de moins de 5 minutes, même si vous êtes déjà connecté."
          onConfirm={async (_reason, totpCode) => {
            await update.mutateAsync({ totpCode, input: featuresInput(target.current, target.enabled) });
          }}
          onClose={() => setTarget(null)}
        />
      )}
    </div>
  );
}
