// lib/listings/pastedMenuDraft.ts
// Parcours « copier-coller » de la carte d'une fiche non partenaire : réponse de Claude collée
// par l'admin (consignes de menuImportPrompt.ts) → brouillon de relecture. Analyse tolérante
// (clôtures ```json, texte avant le premier « { » et après le dernier « } »), puis même
// nettoyage que l'Edge Function import-menu (menuDraftSanitize.ts) et même mise en forme que
// le parcours par fichiers (parseMenuDraft). Rien n'est écrit : la publication garde ses
// propres contrôles (draftProblems, puis admin_import_listing_menu côté serveur).

import { sanitizeMenuDraft } from '@/lib/listings/menuDraftSanitize';
import { parseMenuDraft, type EditableDraft } from '@/lib/listings/listingMenuDraft';

/** Taille maximale du texte collé (caractères). */
export const PASTED_MENU_MAX_CHARS = 500_000;

export const PASTED_MENU_MESSAGES = {
  empty: 'Collez la réponse de Claude.',
  tooLong: 'Réponse trop longue (500 000 caractères au plus).',
  noJson: 'Aucun JSON trouvé dans la réponse : collez la réponse complète de Claude.',
  truncated: 'JSON illisible : la réponse semble coupée (pas d’accolade fermante).',
  shape: 'Réponse illisible : elle ne suit pas le format des consignes (menuName, categories, fixedMenus).',
  noMenuFound: 'Claude n’a pas reconnu de carte sur ces photos (noMenuFound). Essayez des photos plus nettes.',
  emptyMenu: 'Aucun plat exploitable dans cette réponse (plats ou catégories sans nom).',
} as const;

export type ExtractedJson = { ok: true; json: string; offset: number } | { ok: false; error: string };

/** Texte JSON de la réponse collée (du premier « { » au dernier « } »), avec sa position. */
export function extractJsonText(pasted: string): ExtractedJson {
  const start = pasted.indexOf('{');
  if (start < 0) return { ok: false, error: PASTED_MENU_MESSAGES.noJson };
  const end = pasted.lastIndexOf('}');
  if (end < start) return { ok: false, error: PASTED_MENU_MESSAGES.truncated };
  return { ok: true, json: pasted.slice(start, end + 1), offset: start };
}

/** Ligne (1 à n) d'une position du texte. */
function lineAt(text: string, position: number): number {
  return text.slice(0, Math.max(0, Math.min(position, text.length))).split('\n').length;
}

/**
 * Message d'une erreur de JSON.parse, avec la ligne du texte collé : V8 donne « position n »
 * (et parfois « line n column m »), Firefox « at line n column m of the JSON data ».
 */
export function jsonErrorMessage(error: unknown, pasted: string, offset: number, json: string): string {
  const message = error instanceof Error ? error.message : '';
  const position = /position (\d+)/.exec(message);
  if (position) return `JSON illisible : erreur de syntaxe ligne ${lineAt(pasted, offset + Number(position[1]))}.`;
  const line = /line (\d+)/.exec(message);
  if (line) {
    const firstLine = lineAt(pasted, offset);
    return `JSON illisible : erreur de syntaxe ligne ${firstLine + Number(line[1]) - 1}.`;
  }
  // Fin de texte inattendue sans position : la réponse est le plus souvent coupée.
  if (/end of (JSON )?input|unexpected end/i.test(message)) {
    return `JSON illisible : fin inattendue ligne ${lineAt(pasted, offset + json.length)} (réponse coupée ?).`;
  }
  return 'JSON illisible : vérifiez que la réponse est complète.';
}

export type PastedMenuResult = { ok: true; draft: EditableDraft } | { ok: false; error: string };

/** Réponse collée → brouillon de relecture, ou message en français. */
export function parsePastedMenu(pasted: string): PastedMenuResult {
  if (pasted.length > PASTED_MENU_MAX_CHARS) return { ok: false, error: PASTED_MENU_MESSAGES.tooLong };
  if (!pasted.trim()) return { ok: false, error: PASTED_MENU_MESSAGES.empty };
  const extracted = extractJsonText(pasted);
  if (!extracted.ok) return extracted;
  let raw: unknown;
  try {
    raw = JSON.parse(extracted.json);
  } catch (e) {
    return { ok: false, error: jsonErrorMessage(e, pasted, extracted.offset, extracted.json) };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: PASTED_MENU_MESSAGES.shape };
  const r = raw as Record<string, unknown>;
  if (r.noMenuFound === true) return { ok: false, error: PASTED_MENU_MESSAGES.noMenuFound };
  if (!Array.isArray(r.categories) || (r.fixedMenus !== undefined && !Array.isArray(r.fixedMenus))) {
    return { ok: false, error: PASTED_MENU_MESSAGES.shape };
  }
  const sanitized = sanitizeMenuDraft(raw);
  if (!sanitized) return { ok: false, error: PASTED_MENU_MESSAGES.emptyMenu };
  const draft = parseMenuDraft(sanitized);
  return draft ? { ok: true, draft } : { ok: false, error: PASTED_MENU_MESSAGES.shape };
}
