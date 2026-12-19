'use client';

import { createClient } from '@/lib/supabase/client';
import {
  EDGE_FUNCTION_UNREACHABLE_MESSAGE, edgeFunctionResult, type EdgeFunctionResult,
} from '@/lib/supabase/edgeFunctionResult';

/**
 * Appel d'une Edge Function depuis le navigateur, avec la session de l'admin (jeton relu par
 * le client Supabase, donc le second facteur tout juste vérifié par verifyTotpCode). Réservé
 * aux corps trop gros pour une action serveur (Next.js : 1 Mo par défaut ; Vercel : 4,5 Mo)
 * ou aux appels longs : l'Edge Function vérifie elle-même l'admin, le TOTP et le journal.
 */
export async function invokeEdgeFunctionFromBrowser<T>(
  name: string,
  body: Record<string, unknown>,
): Promise<EdgeFunctionResult<T>> {
  try {
    const { data, error } = await createClient().functions.invoke(name, { body });
    return edgeFunctionResult<T>(data, error);
  } catch {
    // fetch qui lève (réseau coupé, requête bloquée) : même repli qu'une panne réseau.
    return { ok: false, code: 'unavailable', error: EDGE_FUNCTION_UNREACHABLE_MESSAGE };
  }
}
