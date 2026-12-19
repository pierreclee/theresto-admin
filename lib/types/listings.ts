// Fiches de restaurants non partenaires (contrat : docs/features/restaurant-listings.md,
// dépôt theresto_app ; migrations 20261231100000_* à 20261231140000_*).

/**
 * listed : fiche publiée ; delisted : retirée (nom, adresse, GPS et ref gardés 3 ans) ;
 * pending, pending_admin_review, rejected : fiche réclamée par l'onboarding, en cours de
 * validation ; approved : devenue partenaire.
 */
export type ListingStatus = 'listed' | 'pending' | 'pending_admin_review' | 'rejected' | 'approved' | 'delisted';
export type RatingSource = 'google' | 'tripadvisor' | 'thefork';

export interface ExternalRating { source: RatingSource; rating: number; count: number; url: string; captured_at: string }

export interface OpeningDay { isOpen: boolean; intervals: { start: string; end: string }[] }

export interface Listing {
  id: string; name: string; slug: string | null; address: string | null; latitude: number | null; longitude: number | null;
  phone_number: string | null; email: string | null; website_url: string | null; instagram_url: string | null;
  facebook_url: string | null; social_media: { tiktok?: string } | null; google_maps_url: string | null;
  menu_url: string | null; menu_file_path: string | null; main_photo_url: string | null; photo_urls: string[] | null;
  cuisine_types: string[] | null; establishment_type: string | null; district: string | null;
  opening_hours: Record<string, OpeningDay> | null;
  external_ratings: ExternalRating[]; listing_ref: string | null; listing_source: 'csv' | 'manuel' | null;
  approval_status: ListingStatus; listed_at: string | null; delisted_at: string | null;
  /** Carte TheResto active (lue par l'action, embarquement `menus`) : prioritaire sur le fichier et le lien dans l'App. */
  has_theresto_menu: boolean;
}

/**
 * Saisie d'une fiche. Contrat de listing_write_row : e-mail et liens omis sont envoyés vides
 * (effacés) ; type, cuisines, quartier, horaires, notes et fichiers omis ne sont pas envoyés
 * (valeur gardée, défaut de la base à la création) ; `null` ou vide les efface.
 */
export interface ListingInput {
  id?: string; listingRef?: string; name: string; address: string; latitude: number; longitude: number; phone: string;
  email?: string; websiteUrl?: string; instagramUrl?: string; facebookUrl?: string; tiktokUrl?: string;
  googleMapsUrl?: string; menuUrl?: string; menuFilePath?: string | null; mainPhotoUrl?: string | null; photoUrls?: string[];
  cuisines?: string[]; establishmentType?: 'restaurant' | 'bar' | 'hybrid'; district?: string | null;
  openingHours?: Listing['opening_hours']; ratings?: { source: RatingSource; rating: number; count: number; url: string; capturedAt: string }[];
}

export type AudienceDays = 30 | 90 | 365;

/** Résumé d'audience (admin_listing_audience) : clés toujours présentes, à 0. */
export interface AudienceSummary {
  from: string; to: string; bucket: 'day' | 'week';
  totals: Record<string, number>; byOrigin: Record<string, number>; byPlatform: Record<string, number>;
  byMenuKind: Record<string, number>;
  series: { start: string; impressions: number; views: number; calls: number; menu: number }[];
  /** percentile et median à null sous 5 voisins ; la médiane n'est rendue qu'à theresto-admin. */
  neighbourhood: { peers: number; percentile: number | null; median: number | null };
}

export interface AudienceRankingRow {
  restaurant_id: string; name: string; district: string | null; views: number; impressions: number; calls: number; menu: number;
}

export type ListingRemovalStatus = 'pending' | 'removed' | 'declined';

export interface ListingRemovalRequest {
  id: string; restaurant_id: string; restaurant_name: string; restaurant_status: ListingStatus;
  reason: 'owner_request' | 'closed' | 'wrong_information' | 'other';
  has_contact: boolean; status: ListingRemovalStatus; created_at: string; decided_at: string | null;
}

/** Demande d'espace restaurant rattachée à une fiche (admin_listing_claims). */
export interface ListingClaim { id: string; status: string; created_at: string; restaurant_name: string; city: string }

/** Fiche dont un relevé de note a plus de 6 mois (listing_ratings_stale, seule règle des 6 mois). */
export interface StaleListingRatings {
  restaurant_id: string; name: string; oldest_captured_at: string | null; ratings: ExternalRating[];
}

export type ListingFileKind = 'photo' | 'menu';
