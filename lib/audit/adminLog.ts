// Journal d'administration (RGPD-29, lot 9) : chaque consultation d'une donnée personnelle et
// chaque écriture d'un admin écrit une ligne de platform_logs (inaltérable, purgée à 1 an).
// Identifiants, noms de champs et valeurs non personnelles seulement : jamais un nom, un
// e-mail (hors celui de l'admin), un téléphone ni le texte d'un motif (D3).
// created_at est fixé par la base : ne pas l'envoyer.
import { getAdminClient } from '@/lib/supabase/server';
import { ADMIN_LOG_FAILED_MESSAGE } from '@/lib/audit/messages';

// link : liens courts et QR codes (P10), réglages des stores compris (target_id 'short_link_settings').
// access_request : demandes d'ouverture d'un espace restaurant (target_id : id de la demande).
// booking, privatization : fiche client (réservation, privatisation, conversation et fichiers liés).
export type AdminTargetType =
  | 'user' | 'restaurant' | 'kbis' | 'config' | 'link' | 'access_request' | 'booking' | 'privatization' | 'content';

export interface AdminLogEntry {
  action: string;
  targetType: AdminTargetType;
  targetId?: string | null;
  details?: Record<string, unknown>;
}

export interface AdminActor {
  id: string;
  email?: string | null;
}

export { ADMIN_LOG_FAILED_MESSAGE } from '@/lib/audit/messages';

/**
 * Refus d'une consultation, ou d'une modification annulée, faute de journal (D2). Renvoyé,
 * jamais levé : Next.js masque en production le message d'une exception levée par une
 * Server Action. Modification : message ADMIN_LOG_WRITE_FAILED_MESSAGE.
 */
export interface AdminLogRefusal {
  ok: false;
  code: 'audit-log-failed';
  error: string;
}

export function adminLogRefusal(message: string = ADMIN_LOG_FAILED_MESSAGE): AdminLogRefusal {
  return { ok: false, code: 'audit-log-failed', error: message };
}

/** Écrit la ligne ; false si l'écriture échoue (jamais d'exception). */
export async function logAdminAction(admin: AdminActor, entry: AdminLogEntry): Promise<boolean> {
  try {
    const db = await getAdminClient();
    const { error } = await db.from('platform_logs').insert({
      action: entry.action,
      target_type: entry.targetType,
      target_id: entry.targetId ?? null,
      performed_by: admin.id,
      performed_by_email: admin.email ?? null,
      details: entry.details ?? {},
    });
    if (error) console.error(`[admin-log] ${entry.action} non journalisé :`, error.code ?? 'erreur');
    return !error;
  } catch (e) {
    console.error(`[admin-log] ${entry.action} non journalisé :`, e instanceof Error ? e.name : 'erreur');
    return false;
  }
}
