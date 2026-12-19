import { createClient } from '@/lib/supabase/server';
import { edgeFunctionResult, type ActionResult } from '@/lib/supabase/edgeFunctionResult';

// Appel d'une Edge Function avec la session de l'admin (côté serveur).
// Errors are returned, not thrown: production hides thrown messages.

export type { ActionResult };

export async function invokeEdgeFunction<T>(
  name: string,
  body: Record<string, unknown>,
): Promise<ActionResult<T>> {
  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke(name, { body });
  return edgeFunctionResult<T>(data, error);
}
