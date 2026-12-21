// Valeurs du formulaire d'une fiche non partenaire (ListingForm) : lecture d'une fiche,
// conversion en ListingInput pour saveListingAction. Les règles restent celles de
// validateListingInput (listingRules.ts) et, en dernier ressort, de la base.
import type { Listing, ListingInput, OpeningDay, RatingSource } from '@/lib/types/listings';

export type EstablishmentType = 'restaurant' | 'bar' | 'hybrid';
export type OpeningHours = Record<string, OpeningDay>;

/** Ligne de note en cours de saisie (chaînes : la note accepte la virgule). */
export interface RatingRowValue { source: RatingSource; rating: string; count: string; url: string; capturedAt: string }

export interface ListingFormValues {
  name: string;
  establishmentType: EstablishmentType;
  cuisines: string[];
  address: string;
  latitude: number | null;
  longitude: number | null;
  district: string;
  phone: string;
  email: string;
  websiteUrl: string;
  instagramUrl: string;
  facebookUrl: string;
  tiktokUrl: string;
  googleMapsUrl: string;
  menuUrl: string;
  menuFilePath: string | null;
  mainPhotoUrl: string | null;
  photoUrls: string[];
  /** null : horaires non renseignés. */
  openingHours: OpeningHours | null;
  /**
   * Horaires modifiés dans l'éditeur. Faux : la valeur lue est renvoyée telle quelle (une fiche
   * du CSV aux horaires partiels n'est pas complétée de jours « fermés »).
   */
  openingHoursTouched: boolean;
  /** Origine du quartier : lu sur la fiche, pris d'une suggestion d'adresse ou saisi à la main. */
  districtSource: 'initial' | 'suggestion' | 'manual';
  ratings: RatingRowValue[];
}

/** Photos en plus de la photo principale. */
export const MAX_EXTRA_PHOTOS = 5;

export const WEEK_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export const WEEK_DAY_LABELS: Record<(typeof WEEK_DAYS)[number], string> = {
  monday: 'Lundi', tuesday: 'Mardi', wednesday: 'Mercredi', thursday: 'Jeudi',
  friday: 'Vendredi', saturday: 'Samedi', sunday: 'Dimanche',
};

export const RATING_SOURCE_LABELS: Record<RatingSource, string> = {
  google: 'Google', tripadvisor: 'Tripadvisor', thefork: 'TheFork',
};

const ESTABLISHMENT_TYPES: readonly EstablishmentType[] = ['restaurant', 'bar', 'hybrid'];

export function emptyListingFormValues(): ListingFormValues {
  return {
    name: '', establishmentType: 'restaurant', cuisines: [], address: '', latitude: null, longitude: null,
    district: '', phone: '', email: '', websiteUrl: '', instagramUrl: '', facebookUrl: '', tiktokUrl: '',
    googleMapsUrl: '', menuUrl: '', menuFilePath: null, mainPhotoUrl: null, photoUrls: [], openingHours: null,
    openingHoursTouched: false, districtSource: 'initial', ratings: [],
  };
}

/** Semaine entière fermée (point de départ de l'éditeur d'horaires). */
export function closedWeek(): OpeningHours {
  return Object.fromEntries(WEEK_DAYS.map((d) => [d, { isOpen: false, intervals: [] }]));
}

/** Date du jour en AAAA-MM-JJ (UTC, comme la règle de la date de relevé). */
export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Fiche lue → valeurs du formulaire. Les jours absents des horaires sont lus fermés. */
export function listingToFormValues(l: Listing): ListingFormValues {
  const hours = l.opening_hours && Object.keys(l.opening_hours).length > 0
    ? { ...closedWeek(), ...l.opening_hours }
    : null;
  return {
    name: l.name ?? '',
    establishmentType: ESTABLISHMENT_TYPES.includes(l.establishment_type as EstablishmentType)
      ? (l.establishment_type as EstablishmentType) : 'restaurant',
    cuisines: l.cuisine_types ?? [],
    address: l.address ?? '',
    latitude: l.latitude,
    longitude: l.longitude,
    district: l.district ?? '',
    phone: l.phone_number ?? '',
    email: l.email ?? '',
    websiteUrl: l.website_url ?? '',
    instagramUrl: l.instagram_url ?? '',
    facebookUrl: l.facebook_url ?? '',
    tiktokUrl: l.social_media?.tiktok ?? '',
    googleMapsUrl: l.google_maps_url ?? '',
    menuUrl: l.menu_url ?? '',
    menuFilePath: l.menu_file_path,
    mainPhotoUrl: l.main_photo_url,
    photoUrls: l.photo_urls ?? [],
    openingHours: hours,
    openingHoursTouched: false,
    districtSource: 'initial',
    ratings: (l.external_ratings ?? []).map((r) => ({
      source: r.source, rating: String(r.rating), count: String(r.count), url: r.url, capturedAt: r.captured_at,
    })),
  };
}

const num = (v: string) => (v.trim() === '' ? NaN : Number(v.trim().replace(',', '.')));

/**
 * Valeurs → ListingInput. Position inconnue → NaN (refusée par validateListingInput : choisir
 * l'adresse dans la liste). Horaires non modifiés : valeur lue renvoyée telle quelle
 * (`initialOpeningHours`), rien à la création. Modifiés : création sans horaires non envoyés
 * (défaut de la base) ; modification envoyée à null (effacés) seulement si la fiche en avait.
 */
export function formValuesToInput(
  v: ListingFormValues,
  options: { id?: string; initialOpeningHours?: OpeningHours | null } = {},
): ListingInput {
  const initial = options.initialOpeningHours;
  const hadOpeningHours = !!initial && Object.keys(initial).length > 0;
  const openingHours = !v.openingHoursTouched
    ? (options.id && hadOpeningHours ? initial : undefined)
    : v.openingHours ?? (options.id && hadOpeningHours ? null : undefined);
  return {
    ...(options.id ? { id: options.id } : {}),
    name: v.name,
    address: v.address,
    latitude: v.latitude ?? NaN,
    longitude: v.longitude ?? NaN,
    phone: v.phone,
    email: v.email,
    websiteUrl: v.websiteUrl,
    instagramUrl: v.instagramUrl,
    facebookUrl: v.facebookUrl,
    tiktokUrl: v.tiktokUrl,
    googleMapsUrl: v.googleMapsUrl,
    menuUrl: v.menuUrl,
    menuFilePath: v.menuFilePath,
    mainPhotoUrl: v.mainPhotoUrl,
    photoUrls: v.photoUrls,
    cuisines: v.cuisines,
    establishmentType: v.establishmentType,
    district: v.district.trim() || null,
    ...(openingHours !== undefined ? { openingHours } : {}),
    ratings: v.ratings.map((r) => ({
      source: r.source,
      rating: num(r.rating),
      count: r.count.trim() === '' ? NaN : Number(r.count.trim()),
      url: r.url,
      capturedAt: r.capturedAt,
    })),
  };
}

/** Date du relevé le plus ancien (AAAA-MM-JJ), ou null sans note. */
export function oldestRatingDate(ratings: { captured_at: string }[] | null | undefined): string | null {
  const dates = (ratings ?? []).map((r) => r.captured_at).filter(Boolean).sort();
  return dates[0] ?? null;
}

/**
 * Relevé de plus de 6 mois (mise en couleur de la liste seulement : la règle qui fait foi,
 * cloche et filtre « notes », est listing_ratings_stale en base).
 */
export function isRatingDateOld(date: string | null, now: Date = new Date()): boolean {
  if (!date) return false;
  // Comme `date - interval '6 months'` : jour ramené au dernier du mois (31 août → 28 février).
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() - 6;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const limit = new Date(Date.UTC(year, month, Math.min(now.getUTCDate(), lastDay)));
  return date < limit.toISOString().slice(0, 10);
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
