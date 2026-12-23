/**
 * Consignes du parcours « copier-coller » de la carte : copie de MENU_IMPORT_SYSTEM_PROMPT et
 * de MENU_DRAFT_SCHEMA (supabase/functions/_shared/menu-import.ts du dépôt theresto_app).
 */
import { MENU_DRAFT_SCHEMA, MENU_IMPORT_COPY_PROMPT, MENU_IMPORT_SYSTEM_PROMPT } from '@/lib/listings/menuImportPrompt';

describe('MENU_IMPORT_COPY_PROMPT', () => {
  it('contient les règles, toutes les clés de premier niveau du schéma et la consigne finale', () => {
    expect(MENU_IMPORT_COPY_PROMPT.startsWith(MENU_IMPORT_SYSTEM_PROMPT)).toBe(true);
    for (const key of Object.keys(MENU_DRAFT_SCHEMA.properties)) {
      expect(MENU_IMPORT_COPY_PROMPT).toContain(`"${key}"`);
    }
    expect(MENU_DRAFT_SCHEMA.required).toEqual(['menuName', 'noMenuFound', 'categories', 'fixedMenus']);
    expect(MENU_IMPORT_COPY_PROMPT.trimEnd().endsWith('Réponds uniquement par le JSON, sans texte autour.')).toBe(true);
  });

  it('le schéma copié est du JSON valide et relisible tel quel', () => {
    const start = MENU_IMPORT_COPY_PROMPT.indexOf('{\n');
    const end = MENU_IMPORT_COPY_PROMPT.lastIndexOf('}');
    expect(JSON.parse(MENU_IMPORT_COPY_PROMPT.slice(start, end + 1))).toEqual(JSON.parse(JSON.stringify(MENU_DRAFT_SCHEMA)));
  });
});
