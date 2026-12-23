/**
 * Réponse de Claude collée par l'admin (parcours « copier-coller ») : extraction tolérante du
 * JSON, messages d'erreur, et même nettoyage que l'Edge Function import-menu (bornes).
 */
import { sanitizeMenuDraft } from '@/lib/listings/menuDraftSanitize';
import { draftProblems } from '@/lib/listings/listingMenuDraft';
import {
  PASTED_MENU_MAX_CHARS, PASTED_MENU_MESSAGES, extractJsonText, jsonErrorMessage, parsePastedMenu,
} from '@/lib/listings/pastedMenuDraft';

const dish = (name: string, price: number | null = 10, extra: Record<string, unknown> = {}) => ({
  name, description: '', price, variantGroups: [], allergens: [], dietaryRestrictions: [], doubt: null, ...extra,
});
const RESPONSE = {
  menuName: 'La carte',
  noMenuFound: false,
  categories: [{ name: 'Plats', destination: 'kitchen', dishes: [dish('Steak', 18.5)] }],
  fixedMenus: [],
};
const JSON_TEXT = JSON.stringify(RESPONSE, null, 2);

describe('extractJsonText', () => {
  it('retire les clôtures ```json et le texte autour', () => {
    const pasted = `Voici la carte :\n\`\`\`json\n${JSON_TEXT}\n\`\`\`\nBonne journée !`;
    const r = extractJsonText(pasted);
    expect(r.ok && JSON.parse(r.json)).toEqual(RESPONSE);
    expect(r.ok && r.offset).toBe(pasted.indexOf('{'));
  });

  it('sans accolade : aucun JSON ; sans accolade fermante : réponse coupée', () => {
    expect(extractJsonText('Désolé, je ne peux pas.')).toEqual({ ok: false, error: PASTED_MENU_MESSAGES.noJson });
    expect(extractJsonText('{ "menuName": "Carte", "categories": [')).toEqual({ ok: false, error: PASTED_MENU_MESSAGES.truncated });
  });
});

describe('jsonErrorMessage', () => {
  it('ligne du texte collé, depuis la position (V8) ou la ligne (Firefox)', () => {
    const pasted = 'Intro\n{\n"a": 1,\n"b" 2}';
    expect(jsonErrorMessage(new SyntaxError('Unexpected number in JSON at position 13'), pasted, 6, '')).toBe('JSON illisible : erreur de syntaxe ligne 4.');
    expect(jsonErrorMessage(new SyntaxError('JSON.parse: expected \':\' at line 3 column 5 of the JSON data'), pasted, 6, '')).toBe('JSON illisible : erreur de syntaxe ligne 4.');
    expect(jsonErrorMessage(new SyntaxError('Unexpected end of JSON input'), pasted, 6, pasted.slice(6))).toMatch(/fin inattendue ligne 4/);
    expect(jsonErrorMessage(new SyntaxError('?'), pasted, 6, '')).toBe('JSON illisible : vérifiez que la réponse est complète.');
  });
});

describe('parsePastedMenu', () => {
  it('réponse entourée de texte → brouillon de relecture', () => {
    const r = parsePastedMenu(`Bien sûr !\n\`\`\`json\n${JSON_TEXT}\n\`\`\``);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.draft.menuName).toBe('La carte');
    expect(r.draft.categories[0].dishes[0]).toMatchObject({ name: 'Steak', price: '18,50' });
    expect(draftProblems(r.draft)).toEqual([]);
  });

  it('JSON invalide : message avec la ligne', () => {
    const r = parsePastedMenu('Voici :\n{\n  "menuName": "Carte",\n  "categories" []\n}');
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/^JSON illisible : erreur de syntaxe ligne 4\.$/) });
  });

  it('vide, trop long', () => {
    expect(parsePastedMenu('   ')).toEqual({ ok: false, error: PASTED_MENU_MESSAGES.empty });
    expect(parsePastedMenu(`${JSON_TEXT}${' '.repeat(PASTED_MENU_MAX_CHARS)}`)).toEqual({ ok: false, error: PASTED_MENU_MESSAGES.tooLong });
  });

  it('forme invalide, carte non reconnue, aucun plat exploitable', () => {
    expect(parsePastedMenu('[{"a": 1}]')).toEqual({ ok: false, error: PASTED_MENU_MESSAGES.shape });
    expect(parsePastedMenu('{"menuName": "Carte", "categories": {}}')).toEqual({ ok: false, error: PASTED_MENU_MESSAGES.shape });
    expect(parsePastedMenu('{"menuName": "Carte", "categories": [], "fixedMenus": "x"}')).toEqual({ ok: false, error: PASTED_MENU_MESSAGES.shape });
    expect(parsePastedMenu('{"noMenuFound": true, "categories": [], "fixedMenus": []}')).toEqual({ ok: false, error: PASTED_MENU_MESSAGES.noMenuFound });
    expect(parsePastedMenu(JSON.stringify({ ...RESPONSE, categories: [{ name: 'Plats', dishes: [dish('  ')] }] })))
      .toEqual({ ok: false, error: PASTED_MENU_MESSAGES.emptyMenu });
  });
});

describe('sanitizeMenuDraft (copie du nettoyage serveur)', () => {
  it('bornes : 50 catégories, 500 plats, 10 groupes de 20 options, textes tronqués', () => {
    const categories = Array.from({ length: 60 }, (_, i) => ({
      name: `Cat ${i}`, destination: 'kitchen', dishes: Array.from({ length: 12 }, (_, j) => dish(`Plat ${i}-${j}`)),
    }));
    const groups = Array.from({ length: 12 }, (_, g) => ({ name: `G${g}`, options: Array.from({ length: 25 }, (_, o) => ({ name: `O${o}`, price: 1 })) }));
    categories[0].dishes[0] = dish('x'.repeat(200), 10, { description: 'd'.repeat(600), variantGroups: groups });
    const out = sanitizeMenuDraft({ menuName: 'Carte', categories, fixedMenus: [] })!;
    expect(out.categories.length).toBeLessThanOrEqual(50);
    expect(out.categories.reduce((n, c) => n + c.dishes.length, 0)).toBe(500);
    const first = out.categories[0].dishes[0];
    expect(first.name).toHaveLength(120);
    expect(first.description).toHaveLength(500);
    expect(first.variantGroups).toHaveLength(10);
    expect(first.variantGroups[0].options).toHaveLength(20);
  });

  it('prix hors bornes, listes fermées, destination, menus à prix unique', () => {
    const out = sanitizeMenuDraft({
      menuName: '',
      categories: [{
        name: 'Boissons', destination: 'cave',
        dishes: [dish('Vin', 12000, { allergens: ['sulfites', 'poison', 'sulfites'], dietaryRestrictions: ['vegan', 'paleo'] }), dish('Eau', -1)],
      }],
      fixedMenus: [
        { name: 'Menu midi', price: 0, description: '', doubt: null, courses: [{ name: 'Plat', destination: 'bar', dishes: [{ name: 'Steak', description: '', allergens: [], dietaryRestrictions: [] }] }] },
        { name: 'Vide', price: 20, description: '', doubt: null, courses: [{ name: 'Plat', destination: 'kitchen', dishes: [] }] },
      ],
    })!;
    expect(out.menuName).toBe('Carte');
    expect(out.categories[0].destination).toBe('kitchen');
    expect(out.categories[0].dishes[0]).toMatchObject({ price: null, doubt: 'Prix à vérifier', allergens: ['sulfites'], dietaryRestrictions: ['vegan'] });
    expect(out.categories[0].dishes[1].price).toBeNull();
    expect(out.fixedMenus).toHaveLength(1);
    expect(out.fixedMenus[0]).toMatchObject({ price: null, doubt: 'Prix à vérifier' });
    expect(out.fixedMenus[0].courses[0].destination).toBe('bar');
  });
});
