// lib/listings/menuDraftSanitize.ts
// Copie de sanitizeMenuDraft de supabase/functions/_shared/menu-import.ts (dépôt theresto_app),
// à garder alignée. L'Edge Function import-menu nettoie la réponse de Claude avant de la rendre
// au navigateur ; une réponse collée par l'admin (parcours « copier-coller ») ne passe pas par
// le serveur avant la publication : elle reçoit ici le même nettoyage (textes bornés, prix
// entre 0 et 9 999 €, listes fermées d'allergènes et de régimes, 50 catégories, 500 plats,
// 10 groupes de 20 options, 20 menus à prix unique de 10 étapes de 30 plats), puis passe par
// parseMenuDraft et draftProblems comme une lecture par fichiers. La publication garde ses
// contrôles serveur (admin_import_listing_menu).

import { MENU_IMPORT_ALLERGENS, MENU_IMPORT_DIETS } from '@/lib/listings/menuImportPrompt';

const MAX_CATEGORIES = 50;
const MAX_DISHES = 500;
const MAX_GROUPS = 10;
const MAX_OPTIONS = 20;
const MAX_FIXED_MENUS = 20;
const MAX_COURSES = 10;
const MAX_COURSE_DISHES = 30;

type DraftOption = { name: string; price: number | null };
type DraftGroup = { name: string; options: DraftOption[] };
type DraftDish = {
  name: string;
  description: string;
  price: number | null;
  variantGroups: DraftGroup[];
  allergens: string[];
  dietaryRestrictions: string[];
  doubt: string | null;
};
type DraftCategory = { name: string; destination: 'kitchen' | 'bar'; dishes: DraftDish[] };
type DraftCourseDish = {
  name: string;
  description: string;
  allergens: string[];
  dietaryRestrictions: string[];
};
type DraftCourse = { name: string; destination: 'kitchen' | 'bar'; dishes: DraftCourseDish[] };
type DraftFixedMenu = {
  name: string;
  price: number | null;
  description: string;
  courses: DraftCourse[];
  doubt: string | null;
};
export type MenuDraft = { menuName: string; categories: DraftCategory[]; fixedMenus: DraftFixedMenu[] };

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
function price(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 9999) return null;
  return Math.round(v * 100) / 100;
}
function list<T extends string>(v: unknown, allowed: readonly T[]): T[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is T => allowed.includes(x as T)))];
}
function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/** Revérifie la réponse de Claude ; null si aucune carte exploitable. */
export function sanitizeMenuDraft(raw: unknown): MenuDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.noMenuFound === true) return null;
  let dishCount = 0;
  const categories: DraftCategory[] = [];
  for (const c of arr(r.categories).slice(0, MAX_CATEGORIES)) {
    const cat = c as Record<string, unknown>;
    const name = text(cat?.name, 80);
    if (!name) continue;
    const dishes: DraftDish[] = [];
    for (const d of arr(cat.dishes)) {
      if (dishCount >= MAX_DISHES) break;
      const dish = d as Record<string, unknown>;
      const dishName = text(dish?.name, 120);
      if (!dishName) continue;
      const rawPrice = dish.price;
      const p = price(rawPrice);
      const variantGroups: DraftGroup[] = arr(dish.variantGroups).slice(0, MAX_GROUPS).flatMap((g) => {
        const group = g as Record<string, unknown>;
        const options = arr(group?.options).slice(0, MAX_OPTIONS).flatMap((o) => {
          const opt = o as Record<string, unknown>;
          const optName = text(opt?.name, 60);
          return optName ? [{ name: optName, price: price(opt.price) }] : [];
        });
        const groupName = text(group?.name, 60);
        return groupName && options.length > 0 ? [{ name: groupName, options }] : [];
      });
      const doubt = text(dish.doubt, 200) ||
        (p === null && typeof rawPrice === 'number' ? 'Prix à vérifier' : '');
      dishes.push({
        name: dishName,
        description: text(dish.description, 500),
        price: p,
        variantGroups,
        allergens: list(dish.allergens, MENU_IMPORT_ALLERGENS),
        dietaryRestrictions: list(dish.dietaryRestrictions, MENU_IMPORT_DIETS),
        doubt: doubt || null,
      });
      dishCount++;
    }
    if (dishes.length === 0) continue;
    categories.push({ name, destination: cat.destination === 'bar' ? 'bar' : 'kitchen', dishes });
  }
  // Menus à prix unique : plats sans prix, comptés dans le plafond de plats.
  const fixedMenus: DraftFixedMenu[] = [];
  for (const m of arr(r.fixedMenus).slice(0, MAX_FIXED_MENUS)) {
    const menu = m as Record<string, unknown>;
    const name = text(menu?.name, 120);
    if (!name) continue;
    const courses: DraftCourse[] = [];
    for (const c of arr(menu.courses).slice(0, MAX_COURSES)) {
      const course = c as Record<string, unknown>;
      const courseName = text(course?.name, 80);
      if (!courseName) continue;
      const dishes: DraftCourseDish[] = [];
      for (const d of arr(course.dishes).slice(0, MAX_COURSE_DISHES)) {
        if (dishCount >= MAX_DISHES) break;
        const dish = d as Record<string, unknown>;
        const dishName = text(dish?.name, 120);
        if (!dishName) continue;
        dishes.push({
          name: dishName,
          description: text(dish.description, 500),
          allergens: list(dish.allergens, MENU_IMPORT_ALLERGENS),
          dietaryRestrictions: list(dish.dietaryRestrictions, MENU_IMPORT_DIETS),
        });
        dishCount++;
      }
      if (dishes.length > 0) {
        courses.push({ name: courseName, destination: course.destination === 'bar' ? 'bar' : 'kitchen', dishes });
      }
    }
    if (courses.length === 0) continue;
    const rawPrice = menu.price;
    // Prix d'un menu : strictement positif (0 ou illisible : à saisir).
    const p = price(rawPrice);
    const menuPrice = p !== null && p > 0 ? p : null;
    const doubt = text(menu.doubt, 200) || (menuPrice === null && typeof rawPrice === 'number' ? 'Prix à vérifier' : '');
    fixedMenus.push({
      name,
      price: menuPrice,
      description: text(menu.description, 500),
      courses,
      doubt: doubt || null,
    });
  }
  if (categories.length === 0 && fixedMenus.length === 0) return null;
  return { menuName: text(r.menuName, 120) || 'Carte', categories, fixedMenus };
}
