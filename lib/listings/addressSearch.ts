// Suggestions d'adresse de la saisie d'une fiche non partenaire : Géoplateforme de l'IGN
// (data.geopf.fr, Base adresse nationale), comme la saisie d'adresse de l'app
// (AddressSearchService) et le géocodage de l'import CSV. Service public sans clé ni cookie,
// appelé par le navigateur (connect-src de la CSP) : seul le texte saisi part, adresse d'un
// établissement, jamais celle d'une personne.

export interface AddressSuggestion {
  label: string;
  latitude: number;
  longitude: number;
  /** Arrondissement (Paris, Lyon, Marseille) quand la Géoplateforme le donne. */
  district: string | null;
}

export type SearchAddress = (text: string) => Promise<AddressSuggestion[]>;

export const ADDRESS_MIN_LENGTH = 3;

/** Lit une réponse GeoJSON de la Géoplateforme ; ignore les entrées incomplètes. */
export function parseAddressSuggestions(body: unknown): AddressSuggestion[] {
  const features = (body as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const out: AddressSuggestion[] = [];
  for (const f of features) {
    const props = (f as { properties?: Record<string, unknown> } | null)?.properties;
    const coords = (f as { geometry?: { coordinates?: unknown } } | null)?.geometry?.coordinates;
    const label = props?.label;
    if (typeof label !== 'string' || !Array.isArray(coords) || coords.length < 2) continue;
    const [longitude, latitude] = coords;
    if (typeof latitude !== 'number' || typeof longitude !== 'number') continue;
    const district = typeof props?.district === 'string' && props.district.trim() ? props.district.trim() : null;
    out.push({ label, latitude, longitude, district });
  }
  return out;
}

/** 5 suggestions au plus ; texte de moins de 3 caractères : aucune. Lève sur un statut autre que 200. */
export async function searchAddressGeoplateforme(
  text: string,
  fetchFn: typeof fetch = fetch,
): Promise<AddressSuggestion[]> {
  const q = text.trim();
  if (q.length < ADDRESS_MIN_LENGTH) return [];
  const params = new URLSearchParams({ q, autocomplete: '1', limit: '5', index: 'address' });
  const res = await fetchFn(`https://data.geopf.fr/geocodage/search?${params}`, {
    signal: AbortSignal.timeout(5000),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (res.status !== 200) throw new Error(`Géoplateforme : HTTP ${res.status}`);
  return parseAddressSuggestions(await res.json());
}
