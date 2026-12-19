// Brouillon de carte lu par l'Edge Function import-menu (mode admin, fiches non partenaires) :
// relecture par l'admin (nom, prix, description, suppression d'une ligne) puis charge de la RPC
// admin_import_listing_menu (= import_menu). Mêmes règles que l'App, à garder alignées :
// lib/features/menu_import/domain/menu_import_draft.dart et supabase/functions/_shared/
// menu-import.ts du dépôt theresto_app (prix de base, groupe tarifé, bornes).

const ALLERGENS = [
  'gluten', 'lactose', 'eggs', 'fish', 'shellfish', 'nuts', 'peanuts',
  'soy', 'celery', 'mustard', 'sesame', 'sulfites', 'lupin', 'mollusks',
];
const DIETS = ['vegetarian', 'vegan', 'glutenFree', 'halal', 'kosher', 'lactoseFree'];
const MAX_PRICE = 9999;
const MAX_GROUPS = 10;
const MAX_OPTIONS = 20;
const MAX_CATEGORIES = 50;
const MAX_FIXED_MENUS = 20;
const MAX_COURSES = 10;
const MAX_COURSE_DISHES = 30;
const MAX_DISHES = 500;

export type Destination = 'kitchen' | 'bar';
export interface DraftOption { name: string; price: number | null }
export interface DraftGroup { name: string; options: DraftOption[] }
export interface DraftCourseDish { name: string; description: string; allergens: string[]; dietaryRestrictions: string[] }
export interface DraftCourse { name: string; destination: Destination; dishes: DraftCourseDish[] }

/** Plat relu : `price` est le texte saisi (« 12,50 », vide = prix des options). */
export interface EditableDish {
  key: string; name: string; description: string; price: string;
  variantGroups: DraftGroup[]; allergens: string[]; dietaryRestrictions: string[]; doubt: string | null;
}
export interface EditableCategory { key: string; name: string; destination: Destination; dishes: EditableDish[] }
/** Menu à prix unique : nom, prix et description modifiables, étapes gardées telles que lues. */
export interface EditableFixedMenu {
  key: string; name: string; price: string; description: string; courses: DraftCourse[]; doubt: string | null;
}
export interface EditableDraft { menuName: string; categories: EditableCategory[]; fixedMenus: EditableFixedMenu[] }

const round2 = (v: number) => Math.round(v * 100 + (v < 0 ? -1e-7 : 1e-7)) / 100;
const validPrice = (v: number) => Number.isFinite(v) && v >= 0 && v <= MAX_PRICE;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const only = (v: unknown, allowed: string[]) => [...new Set(arr(v).filter((x): x is string => typeof x === 'string' && allowed.includes(x)))];
const dest = (v: unknown): Destination => (v === 'bar' ? 'bar' : 'kitchen');
let keySeq = 0;
const newKey = () => `l${(keySeq += 1)}`;

/** Prix affiché dans un champ : « 12,50 », vide sans prix. */
export function formatPriceInput(v: number | null): string {
  return v === null ? '' : round2(v).toFixed(2).replace('.', ',');
}

/** Saisie d'un prix : virgule ou point, « € » toléré ; vide = null, illisible = NaN. */
export function parsePriceInput(text: string): number | null {
  const t = text.replace(/€/g, '').replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : Number.NaN;
}

/** Réponse `draft` d'import-menu → brouillon relu ; null si elle n'a pas la forme attendue. */
export function parseMenuDraft(raw: unknown): EditableDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.categories) || (r.fixedMenus !== undefined && !Array.isArray(r.fixedMenus))) return null;
  const courseDish = (d: unknown): DraftCourseDish => {
    const x = (d ?? {}) as Record<string, unknown>;
    return { name: str(x.name), description: str(x.description), allergens: only(x.allergens, ALLERGENS), dietaryRestrictions: only(x.dietaryRestrictions, DIETS) };
  };
  return {
    menuName: str(r.menuName) || 'Carte',
    categories: r.categories.map((c) => {
      const cat = (c ?? {}) as Record<string, unknown>;
      return {
        key: newKey(),
        name: str(cat.name),
        destination: dest(cat.destination),
        dishes: arr(cat.dishes).map((d) => {
          const dish = (d ?? {}) as Record<string, unknown>;
          return {
            key: newKey(),
            name: str(dish.name),
            description: str(dish.description),
            price: formatPriceInput(num(dish.price)),
            variantGroups: arr(dish.variantGroups).map((g) => {
              const group = (g ?? {}) as Record<string, unknown>;
              return {
                name: str(group.name),
                options: arr(group.options).map((o) => ({ name: str((o as Record<string, unknown>)?.name), price: num((o as Record<string, unknown>)?.price) })),
              };
            }),
            allergens: only(dish.allergens, ALLERGENS),
            dietaryRestrictions: only(dish.dietaryRestrictions, DIETS),
            doubt: typeof dish.doubt === 'string' && dish.doubt ? dish.doubt : null,
          };
        }),
      };
    }),
    fixedMenus: arr(r.fixedMenus).map((m) => {
      const menu = (m ?? {}) as Record<string, unknown>;
      return {
        key: newKey(),
        name: str(menu.name),
        price: formatPriceInput(num(menu.price)),
        description: str(menu.description),
        courses: arr(menu.courses).map((c) => {
          const course = (c ?? {}) as Record<string, unknown>;
          return { name: str(course.name), destination: dest(course.destination), dishes: arr(course.dishes).map(courseDish) };
        }),
        doubt: typeof menu.doubt === 'string' && menu.doubt ? menu.doubt : null,
      };
    }),
  };
}

/** Groupes envoyés : sans nom ou sans option nommée retirés, 10 groupes de 20 options au plus. */
function cleanGroups(groups: DraftGroup[]): DraftGroup[] {
  const out: DraftGroup[] = [];
  for (const g of groups) {
    if (out.length === MAX_GROUPS) break;
    if (!g.name.trim()) continue;
    const options = g.options.filter((o) => o.name.trim()).slice(0, MAX_OPTIONS).map((o) => ({ name: o.name.trim(), price: o.price }));
    if (options.length > 0) out.push({ name: g.name.trim(), options });
  }
  return out;
}

/** Prix d'un plat : celui du plat, sinon le plus petit du groupe tarifé (premier groupe avec un prix). */
function dishPricing(dish: EditableDish) {
  const groups = cleanGroups(dish.variantGroups);
  const priceIndex = groups.findIndex((g) => g.options.some((o) => o.price !== null));
  const priceGroup = priceIndex >= 0 ? groups[priceIndex] : null;
  const own = parsePriceInput(dish.price);
  const optionPrices = (priceGroup?.options ?? []).map((o) => o.price).filter((p): p is number => p !== null);
  const base = own !== null ? own : optionPrices.length > 0 ? Math.min(...optionPrices) : null;
  return { groups, priceIndex, priceGroup, own, base };
}

function dishProblem(dish: EditableDish, category: string): string | null {
  const name = dish.name.trim();
  if (name.length < 1) return `Un plat sans nom dans « ${category || 'catégorie sans nom'} ».`;
  if (name.length > 120) return `« ${name.slice(0, 40)}… » : nom trop long (120 caractères au plus).`;
  if (dish.description.trim().length > 500) return `« ${name} » : description trop longue (500 caractères au plus).`;
  const { priceGroup, own, base } = dishPricing(dish);
  if (base === null || Number.isNaN(base) || !validPrice(base)) return `« ${name} » : prix manquant ou invalide.`;
  if (priceGroup?.options.some((o) => o.price === null)) return `« ${name} » : une option sans prix.`;
  if (priceGroup?.options.some((o) => o.price !== null && !validPrice(o.price))) return `« ${name} » : prix d’option invalide.`;
  if (own !== null && priceGroup?.options.some((o) => o.price !== null && round2(o.price) < round2(own))) {
    return `« ${name} » : une option coûte moins que le prix du plat.`;
  }
  return null;
}

function fixedMenuProblem(menu: EditableFixedMenu): string | null {
  const name = menu.name.trim();
  if (name.length < 1 || name.length > 120) return 'Un menu à prix unique sans nom (ou de plus de 120 caractères).';
  if (menu.description.trim().length > 500) return `« ${name} » : description trop longue (500 caractères au plus).`;
  const price = parsePriceInput(menu.price);
  if (price === null || Number.isNaN(price) || price <= 0 || price > MAX_PRICE) return `« ${name} » : prix du menu manquant ou invalide.`;
  const kept = menu.courses.filter((c) => c.dishes.length > 0);
  if (kept.length === 0 || kept.length > MAX_COURSES) return `« ${name} » : 1 à 10 étapes avec des plats.`;
  const ok = kept.every((c) => {
    const n = c.name.trim().length;
    return n >= 1 && n <= 80 && c.dishes.length <= MAX_COURSE_DISHES
      && c.dishes.every((d) => d.name.trim().length >= 1 && d.name.trim().length <= 120 && d.description.trim().length <= 500);
  });
  return ok ? null : `« ${name} » : étape ou plat d’étape invalide.`;
}

/** Ce qui empêche la publication (liste vide = publiable), en français. */
export function draftProblems(draft: EditableDraft): string[] {
  const problems: string[] = [];
  const cats = draft.categories.filter((c) => c.dishes.length > 0);
  const dishCount = cats.reduce((n, c) => n + c.dishes.length, 0)
    + draft.fixedMenus.reduce((n, m) => n + m.courses.reduce((k, c) => k + c.dishes.length, 0), 0);
  if (cats.length === 0 && draft.fixedMenus.length === 0) return ['La carte est vide.'];
  if (cats.length > 0 && (draft.menuName.trim().length < 1 || draft.menuName.trim().length > 120)) {
    problems.push('Nom de la carte manquant (120 caractères au plus).');
  }
  if (cats.length > MAX_CATEGORIES) problems.push('50 catégories au plus.');
  if (draft.fixedMenus.length > MAX_FIXED_MENUS) problems.push('20 menus à prix unique au plus.');
  if (dishCount > MAX_DISHES) problems.push('500 plats au plus.');
  for (const c of cats) {
    const n = c.name.trim().length;
    if (n < 1 || n > 80) problems.push('Une catégorie sans nom (ou de plus de 80 caractères).');
    for (const d of c.dishes) {
      const p = dishProblem(d, c.name.trim());
      if (p) problems.push(p);
    }
  }
  for (const m of draft.fixedMenus) {
    const p = fixedMenuProblem(m);
    if (p) problems.push(p);
  }
  return problems;
}

/** Charge de admin_import_listing_menu (catégories et étapes vides omises). Suppose `draftProblems` vide. */
export function toImportPayload(draft: EditableDraft): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: draft.menuName.trim(),
    categories: draft.categories.filter((c) => c.dishes.length > 0).map((c) => ({
      name: c.name.trim(),
      destination: c.destination,
      dishes: c.dishes.map((d) => {
        const { groups, priceIndex, base: rawBase } = dishPricing(d);
        const base = round2(rawBase as number);
        return {
          name: d.name.trim(),
          description: d.description.trim(),
          price: base,
          allergens: d.allergens,
          dietary_restrictions: d.dietaryRestrictions,
          variant_groups: groups.map((g, i) => ({
            name: g.name,
            is_required: true,
            allow_multiple: false,
            min_selections: 1,
            max_selections: 1,
            sort_order: i,
            variants: g.options.map((o, j) => ({
              name: o.name,
              price_modifier: i === priceIndex && o.price !== null ? round2(round2(o.price) - base) : 0,
              is_default: j === 0,
              sort_order: j,
            })),
          })),
        };
      }),
    })),
  };
  if (draft.fixedMenus.length > 0) {
    payload.fixed_menus = draft.fixedMenus.map((m) => ({
      name: m.name.trim(),
      price: round2(parsePriceInput(m.price) as number),
      description: m.description.trim(),
      courses: m.courses.filter((c) => c.dishes.length > 0).map((c) => ({
        name: c.name.trim(),
        destination: c.destination,
        dishes: c.dishes.map((d) => ({
          name: d.name.trim(), description: d.description.trim(), allergens: d.allergens, dietary_restrictions: d.dietaryRestrictions,
        })),
      })),
    }));
  }
  return payload;
}

/** Mois pleins écoulés depuis un relevé « AAAA-MM-JJ » ; null si la date est illisible. */
export function monthsSince(date: string, now: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let months = (now.getUTCFullYear() - y) * 12 + (now.getUTCMonth() + 1 - mo);
  if (now.getUTCDate() < d) months -= 1;
  return months;
}
