import {
  emptyListingFormValues,
  formValuesToInput,
  isRatingDateOld,
  oldestRatingDate, monthsSince } from '@/lib/listings/listingFormValues';
import { parseAddressSuggestions, searchAddressGeoplateforme } from '@/lib/listings/addressSearch';

describe('valeurs du formulaire d’une fiche', () => {
  it('position inconnue → NaN (refusée par validateListingInput)', () => {
    const input = formValuesToInput(emptyListingFormValues());
    expect(input.latitude).toBeNaN();
    expect(input.longitude).toBeNaN();
    expect(input).not.toHaveProperty('openingHours');
  });

  it('note à virgule, nombre d’avis vide → NaN, quartier vide → null', () => {
    const v = { ...emptyListingFormValues(), district: '  ', ratings: [
      { source: 'google' as const, rating: '4,2', count: '', url: 'https://maps.app.goo.gl/x', capturedAt: '2026-01-01' },
    ] };
    const input = formValuesToInput(v, { id: 'x' });
    expect(input.district).toBeNull();
    expect(input.ratings?.[0].rating).toBe(4.2);
    expect(input.ratings?.[0].count).toBeNaN();
  });

  it('horaires modifiés et vidés : rien à la création, null en modification seulement si la fiche en avait', () => {
    const cleared = { ...emptyListingFormValues(), openingHoursTouched: true };
    const had = { monday: { isOpen: false, intervals: [] } };
    expect(formValuesToInput(cleared)).not.toHaveProperty('openingHours');
    expect(formValuesToInput(cleared, { id: 'x', initialOpeningHours: null })).not.toHaveProperty('openingHours');
    expect(formValuesToInput(cleared, { id: 'x', initialOpeningHours: had }).openingHours).toBeNull();
  });

  it('horaires non modifiés : valeur lue renvoyée telle quelle (jours absents non complétés)', () => {
    const partial = { friday: { isOpen: true, intervals: [{ start: '19:00', end: '23:00' }] } };
    const v = { ...emptyListingFormValues(), openingHours: { monday: { isOpen: false, intervals: [] }, ...partial } };
    expect(formValuesToInput(v, { id: 'x', initialOpeningHours: partial }).openingHours).toBe(partial);
  });

  it('relevé le plus ancien et seuil de 6 mois (jour ramené au dernier du mois)', () => {
    expect(oldestRatingDate([{ captured_at: '2026-05-01' }, { captured_at: '2025-11-30' }])).toBe('2025-11-30');
    expect(oldestRatingDate([])).toBeNull();
    const now = new Date('2026-08-31T10:00:00Z');
    expect(isRatingDateOld('2026-02-27', now)).toBe(true);
    expect(isRatingDateOld('2026-02-28', now)).toBe(false);
    expect(isRatingDateOld(null, now)).toBe(false);
  });
});

describe('suggestions d’adresse (Géoplateforme)', () => {
  const body = {
    features: [
      { properties: { label: '1 Rue de Rivoli 75001 Paris', district: 'Paris 1er Arrondissement' }, geometry: { coordinates: [2.35, 48.86] } },
      { properties: { label: 'incomplète' }, geometry: {} },
      { properties: { label: '2 Place du Vieux-Marché 76000 Rouen' }, geometry: { coordinates: [1.09, 49.44] } },
    ],
  };

  it('lit le GeoJSON, ignore les entrées incomplètes', () => {
    expect(parseAddressSuggestions(body)).toEqual([
      { label: '1 Rue de Rivoli 75001 Paris', latitude: 48.86, longitude: 2.35, district: 'Paris 1er Arrondissement' },
      { label: '2 Place du Vieux-Marché 76000 Rouen', latitude: 49.44, longitude: 1.09, district: null },
    ]);
    expect(parseAddressSuggestions(null)).toEqual([]);
  });

  it('appelle data.geopf.fr sans cookie ; moins de 3 caractères : rien', async () => {
    const fetchFn = jest.fn().mockResolvedValue({ status: 200, json: async () => body });
    expect(await searchAddressGeoplateforme('ab', fetchFn as unknown as typeof fetch)).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
    const r = await searchAddressGeoplateforme(' 1 rue de Rivoli ', fetchFn as unknown as typeof fetch);
    expect(r).toHaveLength(2);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toMatch(/^https:\/\/data\.geopf\.fr\/geocodage\/search\?/);
    expect(url).toContain('q=1+rue+de+Rivoli');
    expect(url).toContain('autocomplete=1');
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
  });

  it('statut autre que 200 : erreur', async () => {
    const fetchFn = jest.fn().mockResolvedValue({ status: 503, json: async () => ({}) });
    await expect(searchAddressGeoplateforme('1 rue', fetchFn as unknown as typeof fetch)).rejects.toThrow('503');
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
