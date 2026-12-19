/**
 * Brouillon de carte lu par import-menu (mode admin) : relecture puis charge de
 * admin_import_listing_menu, mêmes règles que l'App (lib/features/menu_import/domain/
 * menu_import_draft.dart du dépôt theresto_app : prix de base, groupe tarifé, bornes).
 */
import {
  draftProblems, monthsSince, parseMenuDraft, parsePriceInput, toImportPayload,
} from '@/lib/listings/listingMenuDraft';

// Charge lue par les assertions (forme libre de import_menu).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Payload = any;

const RAW = {
  menuName: 'Carte',
  categories: [{
    name: 'Plats', destination: 'kitchen',
    dishes: [
      { name: 'Steak frites', description: 'Bœuf', price: 18.5, variantGroups: [], allergens: ['gluten', 'inconnu'], dietaryRestrictions: [], doubt: null },
      {
        name: 'Pizza', description: '', price: null, allergens: [], dietaryRestrictions: ['vegetarian'], doubt: 'Prix à vérifier',
        variantGroups: [
          { name: 'Taille', options: [{ name: 'Petite', price: 10 }, { name: 'Grande', price: 14 }] },
          { name: 'Pâte', options: [{ name: 'Fine', price: 1 }, { name: '', price: null }] },
          { name: '', options: [{ name: 'X', price: null }] },
        ],
      },
    ],
  }],
  fixedMenus: [{
    name: 'Menu midi', price: 22, description: '', doubt: null,
    courses: [
      { name: 'Entrée', destination: 'kitchen', dishes: [{ name: 'Salade', description: '', allergens: [], dietaryRestrictions: [] }] },
      { name: 'Vide', destination: 'kitchen', dishes: [] },
    ],
  }],
};

describe('parsePriceInput', () => {
  it('virgule ou point, vide = null, invalide = NaN', () => {
    expect(parsePriceInput('12,5')).toBe(12.5);
    expect(parsePriceInput(' 9.90 € ')).toBe(9.9);
    expect(parsePriceInput('')).toBeNull();
    expect(parsePriceInput('abc')).toBeNaN();
  });
});

describe('parseMenuDraft', () => {
  it('lit catégories, plats et menus ; réponse illisible → null', () => {
    const d = parseMenuDraft(RAW)!;
    expect(d.menuName).toBe('Carte');
    expect(d.categories[0].dishes.map((x) => x.name)).toEqual(['Steak frites', 'Pizza']);
    expect(d.categories[0].dishes[0].price).toBe('18,50');
    expect(d.categories[0].dishes[1].price).toBe('');
    expect(d.fixedMenus[0].price).toBe('22,00');
    expect(parseMenuDraft(null)).toBeNull();
    expect(parseMenuDraft({ categories: 'x' })).toBeNull();
  });
});

describe('toImportPayload', () => {
  it('prix de base = plus petit prix du groupe tarifé, écarts du seul groupe tarifé, groupes vides retirés', () => {
    const payload = toImportPayload(parseMenuDraft(RAW)!) as Payload;
    expect(payload.name).toBe('Carte');
    const [steak, pizza] = payload.categories[0].dishes;
    expect(steak).toEqual({
      name: 'Steak frites', description: 'Bœuf', price: 18.5, allergens: ['gluten'], dietary_restrictions: [], variant_groups: [],
    });
    expect(pizza.price).toBe(10);
    expect(pizza.dietary_restrictions).toEqual(['vegetarian']);
    expect(pizza.variant_groups).toHaveLength(2);
    expect(pizza.variant_groups[0]).toMatchObject({
      name: 'Taille', is_required: true, allow_multiple: false, min_selections: 1, max_selections: 1, sort_order: 0,
      variants: [
        { name: 'Petite', price_modifier: 0, is_default: true, sort_order: 0 },
        { name: 'Grande', price_modifier: 4, is_default: false, sort_order: 1 },
      ],
    });
    // Groupe non tarifé : écart 0, option sans nom retirée.
    expect(pizza.variant_groups[1].variants).toEqual([{ name: 'Fine', price_modifier: 0, is_default: true, sort_order: 0 }]);
    expect(payload.categories[0].destination).toBe('kitchen');
    expect(payload.fixed_menus).toEqual([{
      name: 'Menu midi', price: 22, description: '',
      courses: [{ name: 'Entrée', destination: 'kitchen', dishes: [{ name: 'Salade', description: '', allergens: [], dietary_restrictions: [] }] }],
    }]);
  });

  it('catégorie vide omise, pas de fixed_menus sans menu', () => {
    const d = parseMenuDraft({ ...RAW, fixedMenus: [] })!;
    d.categories.push({ key: 'k', name: 'Vide', destination: 'bar', dishes: [] });
    const payload = toImportPayload(d) as Payload;
    expect(payload.categories).toHaveLength(1);
    expect('fixed_menus' in payload).toBe(false);
  });
});

describe('draftProblems', () => {
  it('brouillon lu tel quel : publiable', () => {
    expect(draftProblems(parseMenuDraft(RAW)!)).toEqual([]);
  });

  it('plat sans prix, prix invalide, nom vide, option sous le prix du plat, menu sans prix, carte vide', () => {
    const d = parseMenuDraft(RAW)!;
    d.categories[0].dishes[0].price = '';
    d.categories[0].dishes[1].price = '12';
    d.categories[0].dishes.push({ ...d.categories[0].dishes[0], key: 'x', name: ' ', price: '5' });
    d.fixedMenus[0].price = '0';
    const problems = draftProblems(d);
    expect(problems).toEqual(expect.arrayContaining([
      '« Steak frites » : prix manquant ou invalide.',
      '« Pizza » : une option coûte moins que le prix du plat.',
      'Un plat sans nom dans « Plats ».',
      '« Menu midi » : prix du menu manquant ou invalide.',
    ]));
    expect(draftProblems({ menuName: 'Carte', categories: [], fixedMenus: [] })).toEqual(['La carte est vide.']);
  });

  it('option du groupe tarifé sans prix : à compléter', () => {
    const d = parseMenuDraft(RAW)!;
    d.categories[0].dishes[1].variantGroups[0].options[1].price = null;
    expect(draftProblems(d)).toContain('« Pizza » : une option sans prix.');
  });
});

describe('monthsSince', () => {
  it('mois pleins écoulés depuis le relevé', () => {
    const now = new Date('2026-12-19T12:00:00Z');
    expect(monthsSince('2026-05-19', now)).toBe(7);
    expect(monthsSince('2026-05-20', now)).toBe(6);
    expect(monthsSince('pas une date', now)).toBeNull();
  });
});
