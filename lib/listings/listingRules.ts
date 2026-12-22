// Règles de saisie d'une fiche non partenaire : celles de la base (listing_write_row,
// external_ratings_valid) et de l'import CSV (supabase/functions/_shared/listing-csv.ts, dépôt
// theresto_app), appliquées avant l'appel pour un message clair. La base reste juge.
import type { ListingInput, RatingSource } from '@/lib/types/listings';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LISTING_REF = /^[A-Za-z0-9_-]{1,64}$/;

/** Même motif que listing_write_row (c_https) et restaurants_menu_url_https. */
const HTTPS_LINK = /^https:\/\/[^\s/@:]+(\/[^\s]*)?$/;

/** Domaines contrôlés sur l'URL entière (`google.evil.com` ne passe jamais pour `google.com`). */
const LINKS = {
  instagram: /^https:\/\/(www\.)?instagram\.com(\/|$)/i,
  facebook: /^https:\/\/((www|m)\.)?(facebook|fb)\.com(\/|$)/i,
  tiktok: /^https:\/\/(www\.)?tiktok\.com(\/|$)/i,
  google: /^https:\/\/(www\.)?(google\.(com|fr)|maps\.google\.(com|fr)|goo\.gl\/maps|maps\.app\.goo\.gl)(\/|$)/i,
  tripadvisor: /^https:\/\/(www\.)?tripadvisor\.(fr|com|co\.uk|es|it|de|be|ch|ca|ie|nl|pt)(\/|$)/i,
  thefork: /^https:\/\/(www\.)?thefork\.(fr|com|co\.uk|es|it|de|be|ch|nl|pt|com\.au)(\/|$)/i,
} satisfies Record<string, RegExp> & Record<RatingSource, RegExp>;

const RATING_SOURCES: readonly RatingSource[] = ['google', 'tripadvisor', 'thefork'];
const MAX_ITEMS = 20;

/** Liste fermée de l'import CSV (CUISINES de listing-csv.ts, dépôt theresto_app), à garder identique. */
export const CUISINES = [
  'française', 'italienne', 'japonaise', 'chinoise', 'indienne', 'thaïlandaise', 'mexicaine',
  'libanaise', 'vietnamienne', 'coréenne', 'grecque', 'espagnole', 'portugaise', 'marocaine',
  'turque', 'américaine', 'brésilienne', 'africaine', 'fusion', 'végétarienne', 'fruits_de_mer', 'grill',
  'méditerranéenne', 'café', 'brunch', 'asiatique', 'taïwanaise', 'tibétaine', 'barbecue', 'pakistanaise',
  'latino_américaine', 'afghane', 'hawaïenne', 'moyen_orientale', 'malaisienne', 'éthiopienne', 'britannique',
] as const;

/** Libellés de l'App (FilterOptions.cuisines, filter_options.dart), à garder identiques. */
export const CUISINE_LABELS: Record<(typeof CUISINES)[number], string> = {
  française: 'Française', italienne: 'Italienne', japonaise: 'Japonaise', chinoise: 'Chinoise',
  indienne: 'Indienne', thaïlandaise: 'Thaïlandaise', mexicaine: 'Mexicaine', libanaise: 'Libanaise',
  vietnamienne: 'Vietnamienne', coréenne: 'Coréenne', grecque: 'Grecque', espagnole: 'Espagnole',
  portugaise: 'Portugaise', marocaine: 'Marocaine', turque: 'Turque', américaine: 'Américaine',
  brésilienne: 'Brésilienne', africaine: 'Africaine', fusion: 'Fusion', végétarienne: 'Végétarienne',
  fruits_de_mer: 'Fruits de mer', grill: 'Grill', méditerranéenne: 'Méditerranéenne', café: 'Café',
  brunch: 'Brunch', asiatique: 'Asiatique', taïwanaise: 'Taïwanaise', tibétaine: 'Tibétaine',
  barbecue: 'Barbecue', pakistanaise: 'Pakistanaise', latino_américaine: 'Latino-américaine',
  afghane: 'Afghane', hawaïenne: 'Hawaïenne', moyen_orientale: 'Moyen-orientale', malaisienne: 'Malaisienne',
  éthiopienne: 'Éthiopienne', britannique: 'Britannique',
};

const ESTABLISHMENT_TYPES = ['restaurant', 'bar', 'hybrid'];
const WEEK_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Horaires au format de l'app et du CSV : jours anglais, `HH:MM`, début ≠ fin (fin < début = après minuit). */
function validOpeningHours(v: unknown): boolean {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  return Object.entries(v as Record<string, unknown>).every(([day, d]) => {
    if (!WEEK_DAYS.includes(day) || typeof d !== 'object' || d === null) return false;
    const { isOpen, intervals } = d as { isOpen?: unknown; intervals?: unknown };
    if (typeof isOpen !== 'boolean' || !Array.isArray(intervals) || intervals.length > 6) return false;
    if (!isOpen) return intervals.length === 0;
    return intervals.length > 0 && intervals.every((i) => {
      const { start, end } = (i ?? {}) as { start?: unknown; end?: unknown };
      return typeof start === 'string' && typeof end === 'string' && TIME.test(start) && TIME.test(end) && start !== end;
    });
  });
}

/** Numéro français ou international → E.164 (`^\+[1-9][0-9]{7,14}$`, comme la base). */
export function normalizeFrenchPhone(raw: string): string | null {
  const digits = raw.replace(/\(0\)/g, '').replace(/[\s.\-()]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return digits;
  if (/^00[1-9]\d{7,14}$/.test(digits)) return '+' + digits.slice(2);
  if (/^0[1-9]\d{8}$/.test(digits)) return '+33' + digits.slice(1);
  return null;
}

/** null : champ vide (valeur effacée) ; false : lien refusé. */
function httpsLink(v: string | undefined, pattern?: RegExp): string | null | false {
  const t = v?.trim() ?? '';
  if (!t) return null;
  return HTTPS_LINK.test(t) && t.length <= 500 && (!pattern || pattern.test(t)) ? t : false;
}

/** AAAA-MM-JJ qui existe (« 2026-02-30 » refusé), jamais après aujourd'hui (UTC, comme le CSV). */
function validCaptureDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
    && v <= new Date().toISOString().slice(0, 10);
}

const LINK_LABELS: Record<string, string> = {
  website_url: 'site web', instagram_url: 'Instagram', facebook_url: 'Facebook', tiktok_url: 'TikTok',
  google_maps_url: 'Google Maps', menu_url: 'carte en ligne',
};

/**
 * Objet snake_case pour admin_upsert_listing (contrat de listing_write_row : clé absente =
 * valeur gardée, null ou vide = effacée). Nom, adresse, position, téléphone (null si vide :
 * facultatif), e-mail et liens toujours écrits ; type, cuisines, quartier, horaires, notes et fichiers seulement s'ils sont
 * fournis.
 */
export function validateListingInput(input: ListingInput):
  { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  if (input.id !== undefined && !UUID.test(input.id)) return { ok: false, error: 'Fiche introuvable.' };
  const listingRef = input.listingRef?.trim();
  if (listingRef !== undefined && !LISTING_REF.test(listingRef)) {
    return { ok: false, error: 'Référence invalide : 1 à 64 caractères A-Z, 0-9, _ ou -.' };
  }
  const name = input.name?.trim() ?? '';
  if (!name || name.length > 120) return { ok: false, error: 'Nom obligatoire (120 caractères au plus).' };
  const address = input.address?.trim() ?? '';
  if (address.length < 3 || address.length > 300) return { ok: false, error: 'Adresse obligatoire.' };
  if (!Number.isFinite(input.latitude) || !Number.isFinite(input.longitude)
      || Math.abs(input.latitude) > 90 || Math.abs(input.longitude) > 180) {
    return { ok: false, error: 'Position introuvable : choisissez l\'adresse dans la liste.' };
  }
  // Facultatif : certains restaurants n'ont pas de téléphone (vide → null, effacé en base).
  const phoneRaw = input.phone?.trim() ?? '';
  const phone = phoneRaw ? normalizeFrenchPhone(phoneRaw) : null;
  if (phoneRaw && !phone) return { ok: false, error: 'Téléphone invalide.' };
  const email = input.email?.trim().toLowerCase() || null;
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)) {
    return { ok: false, error: 'E-mail invalide.' };
  }

  const links = {
    website_url: httpsLink(input.websiteUrl), instagram_url: httpsLink(input.instagramUrl, LINKS.instagram),
    facebook_url: httpsLink(input.facebookUrl, LINKS.facebook), tiktok_url: httpsLink(input.tiktokUrl, LINKS.tiktok),
    google_maps_url: httpsLink(input.googleMapsUrl, LINKS.google), menu_url: httpsLink(input.menuUrl),
  };
  for (const [k, v] of Object.entries(links)) {
    if (v === false) return { ok: false, error: `Lien invalide (https seulement) : ${LINK_LABELS[k]}.` };
  }

  // Comme le CSV : « italienne » ou « italienne:pizza », partie avant « : » dans la liste fermée.
  const cuisines = input.cuisines?.map((c) => (typeof c === 'string' ? c.trim().toLowerCase() : ''));
  if (cuisines && (cuisines.length > MAX_ITEMS
      || cuisines.some((c) => !c || c.length > 60 || !(CUISINES as readonly string[]).includes(c.split(':')[0])))) {
    return { ok: false, error: 'Cuisines : 20 au plus, choisies dans la liste.' };
  }
  if (input.establishmentType !== undefined && !ESTABLISHMENT_TYPES.includes(input.establishmentType)) {
    return { ok: false, error: 'Type : restaurant, bar ou hybride.' };
  }
  const district = input.district === undefined ? undefined : (input.district?.trim() || null);
  if (district && district.length > 80) return { ok: false, error: 'Quartier : 80 caractères au plus.' };
  if (input.openingHours !== undefined && input.openingHours !== null && !validOpeningHours(input.openingHours)) {
    return { ok: false, error: 'Horaires invalides (HH:MM, début différent de la fin).' };
  }
  if (input.photoUrls !== undefined && input.photoUrls.length > MAX_ITEMS) {
    return { ok: false, error: 'Photos : 20 au plus.' };
  }

  const ratings: Record<string, unknown>[] = [];
  const sources = new Set<string>();
  for (const r of input.ratings ?? []) {
    if (!RATING_SOURCES.includes(r.source) || sources.has(r.source)) {
      return { ok: false, error: 'Une seule note par source (Google, Tripadvisor, TheFork).' };
    }
    sources.add(r.source);
    if (typeof r.rating !== 'number' || !(r.rating >= 0 && r.rating <= 5)
        || !Number.isInteger(r.count) || r.count < 0) {
      return { ok: false, error: 'Note invalide : de 0 à 5, nombre d\'avis entier.' };
    }
    const url = httpsLink(r.url, LINKS[r.source]);
    if (!url) return { ok: false, error: `Lien de la note ${r.source} invalide.` };
    if (!validCaptureDate(r.capturedAt ?? '')) {
      return { ok: false, error: 'Date de relevé invalide (AAAA-MM-JJ, pas dans le futur).' };
    }
    ratings.push({ source: r.source, rating: r.rating, count: r.count, url, captured_at: r.capturedAt });
  }

  return { ok: true, value: {
    ...(input.id ? { id: input.id } : {}),
    ...(listingRef !== undefined ? { listing_ref: listingRef } : {}),
    name, address, latitude: input.latitude, longitude: input.longitude, phone_number: phone, email, ...links,
    ...(input.menuFilePath !== undefined ? { menu_file_path: input.menuFilePath } : {}),
    ...(input.mainPhotoUrl !== undefined ? { main_photo_url: input.mainPhotoUrl } : {}),
    ...(input.photoUrls !== undefined ? { photo_urls: input.photoUrls } : {}),
    ...(cuisines !== undefined ? { cuisine_types: cuisines } : {}),
    ...(input.establishmentType !== undefined ? { establishment_type: input.establishmentType } : {}),
    ...(district !== undefined ? { district } : {}),
    ...(input.openingHours !== undefined ? { opening_hours: input.openingHours } : {}),
    ...(input.ratings !== undefined ? { external_ratings: ratings } : {}),
  } };
}
