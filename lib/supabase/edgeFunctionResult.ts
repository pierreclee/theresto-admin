import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js';
import { ADMIN_LOG_FAILED_MESSAGE, EDGE_AUDIT_LOG_UNAVAILABLE } from '@/lib/audit/messages';

// Réponse d'une Edge Function ({ data } ou { error: { code, message, details? } }) en résultat
// typé, commun aux appels du serveur (invokeEdgeFunction) et du navigateur
// (invokeEdgeFunctionFromBrowser). Les erreurs sont renvoyées, jamais levées.

/** Panne réseau (fonction injoignable, relais Supabase en erreur) : message lisible, jamais le texte anglais du client. */
export const EDGE_FUNCTION_UNREACHABLE_MESSAGE =
  'Impossible de joindre le serveur. Vérifiez votre connexion puis réessayez.';

export type ActionResult<T> = { ok: true; data: T } | { ok: false; code?: string; error: string };

/** Refus avec les détails éventuels de l'Edge Function (ex. lot refusé d'un import). */
export type EdgeFunctionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code?: string; error: string; details?: Record<string, unknown> };

export async function edgeFunctionResult<T>(data: unknown, error: unknown): Promise<EdgeFunctionResult<T>> {
  if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
    return { ok: false, code: 'unavailable', error: EDGE_FUNCTION_UNREACHABLE_MESSAGE };
  }
  if (error) {
    let message = error instanceof Error ? error.message : String(error);
    let code: string | undefined;
    let details: Record<string, unknown> | undefined;
    if (error instanceof FunctionsHttpError) {
      const payload = await error.context.json().catch(() => null);
      message = payload?.error?.message ?? message;
      code = payload?.error?.code;
      const d = payload?.error?.details;
      if (d && typeof d === 'object' && !Array.isArray(d)) details = d as Record<string, unknown>;
    }
    // Consultation refusée par l'Edge Function faute de journal (RGPD-29, D2) : même refus
    // que les lectures de l'admin, affiché par les écrans. Code stable (503) en priorité ;
    // la comparaison du message reconnaît les fonctions déployées avant la PR #60 (500
    // « internal ») et pourra être retirée une fois la PR #60 déployée.
    if (code === 'audit-log-failed' || message === EDGE_AUDIT_LOG_UNAVAILABLE) {
      return { ok: false, code: 'audit-log-failed', error: ADMIN_LOG_FAILED_MESSAGE };
    }
    return details ? { ok: false, code, error: message, details } : { ok: false, code, error: message };
  }
  return { ok: true, data: (data as { data?: unknown } | null)?.data as T };
}
