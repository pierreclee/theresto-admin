/**
 * Saisie d'une fiche non partenaire : mêmes règles que la base (listing_write_row,
 * external_ratings_valid) et que l'import CSV (supabase/functions/_shared/listing-csv.ts,
 * dépôt theresto_app), pour refuser avant l'appel ce que la base refuserait.
 */
import { CUISINE_LABELS, CUISINES, normalizeFrenchPhone, validateListingInput } from '@/lib/listings/listingRules';
import type { ListingInput } from '@/lib/types/listings';

const base: ListingInput = {
  name: 'Le Petit Bouchon', address: '12 rue du Gros-Horloge, Rouen', latitude: 49.44, longitude: 1.09,
  phone: '02 35 00 00 01',
};
const rating = { source: 'google' as const, rating: 4.5, count: 120, url: 'https://maps.app.goo.gl/a', capturedAt: '2026-11-02' };

describe('normalizeFrenchPhone', () => {
  it.each([
    ['02 35 00 00 01', '+33235000001'],
    ['02.35.00.00.01', '+33235000001'],
    ['+33 (0)2 35 00 00 01', '+33235000001'],
    ['0033 2 35 00 00 01', '+33235000001'],
    ['+44 20 7946 0958', '+442079460958'],
  ])('%s → %s', (raw, e164) => expect(normalizeFrenchPhone(raw)).toBe(e164));

  it.each(['', '12345', '0035', '+0123456789'])('refuse %p', (raw) => expect(normalizeFrenchPhone(raw)).toBeNull());
});

describe('validateListingInput', () => {
  it('normalise le téléphone et écrit en snake_case', () => {
    const r = validateListingInput({ ...base, instagramUrl: 'https://www.instagram.com/x', tiktokUrl: '' });
    expect(r).toEqual({ ok: true, value: expect.objectContaining({
      name: 'Le Petit Bouchon', phone_number: '+33235000001', instagram_url: 'https://www.instagram.com/x', tiktok_url: null,
    }) });
  });

  it('refuse un lien Instagram d\'un autre site, un http, une note sans date', () => {
    expect(validateListingInput({ ...base, instagramUrl: 'https://evil.com/x' }).ok).toBe(false);
    expect(validateListingInput({ ...base, websiteUrl: 'http://site.fr' }).ok).toBe(false);
    expect(validateListingInput({ ...base, ratings: [{ ...rating, capturedAt: '' }] }).ok).toBe(false);
  });

  it('garde l\'id pour une modification', () => {
    const r = validateListingInput({ ...base, id: '00000000-0000-4000-8000-00000000f001' });
    expect(r.ok && r.value.id).toBe('00000000-0000-4000-8000-00000000f001');
  });

  it('refuse un id qui n est pas un uuid', () => {
    expect(validateListingInput({ ...base, id: 'abc' })).toEqual({ ok: false, error: 'Fiche introuvable.' });
  });

  it('téléphone facultatif : vide ou absent → null ; rempli, vérifié', () => {
    for (const phone of ['', '   ', undefined]) {
      const r = validateListingInput({ ...base, phone: phone as string });
      expect(r).toEqual({ ok: true, value: expect.objectContaining({ phone_number: null }) });
    }
    expect(validateListingInput({ ...base, phone: '12' })).toEqual({ ok: false, error: 'Téléphone invalide.' });
  });

  it('nom, adresse et position obligatoires ; téléphone invalide refusé', () => {
    expect(validateListingInput({ ...base, name: '  ' }).ok).toBe(false);
    expect(validateListingInput({ ...base, name: 'x'.repeat(121) }).ok).toBe(false);
    expect(validateListingInput({ ...base, address: 'ab' }).ok).toBe(false);
    expect(validateListingInput({ ...base, latitude: Number.NaN }).ok).toBe(false);
    expect(validateListingInput({ ...base, phone: '12' }).ok).toBe(false);
  });

  it('domaine contrôlé sur l URL entière (google.evil.com refusé)', () => {
    expect(validateListingInput({ ...base, googleMapsUrl: 'https://google.evil.com/maps' }).ok).toBe(false);
    expect(validateListingInput({ ...base, googleMapsUrl: 'https://maps.app.goo.gl/abc' }).ok).toBe(true);
    expect(validateListingInput({ ...base, facebookUrl: 'https://m.facebook.com/resto' }).ok).toBe(true);
    expect(validateListingInput({ ...base, facebookUrl: 'https://facebook.com.evil.fr/resto' }).ok).toBe(false);
  });

  it('lien refusé : identifiants, port, plus de 500 caractères', () => {
    expect(validateListingInput({ ...base, websiteUrl: 'https://a@site.fr/' }).ok).toBe(false);
    expect(validateListingInput({ ...base, websiteUrl: 'https://site.fr:8443/' }).ok).toBe(false);
    expect(validateListingInput({ ...base, websiteUrl: `https://site.fr/${'a'.repeat(500)}` }).ok).toBe(false);
  });

  it('e-mail en minuscules, refusé s il est mal formé', () => {
    const r = validateListingInput({ ...base, email: ' Contact@Bouchon.FR ' });
    expect(r.ok && r.value.email).toBe('contact@bouchon.fr');
    expect(validateListingInput({ ...base, email: 'pas-une-adresse' }).ok).toBe(false);
  });

  it('notes : écrites avec captured_at, au plus une par source', () => {
    const r = validateListingInput({ ...base, ratings: [rating] });
    expect(r.ok && r.value.external_ratings).toEqual([
      { source: 'google', rating: 4.5, count: 120, url: 'https://maps.app.goo.gl/a', captured_at: '2026-11-02' },
    ]);
    expect(validateListingInput({ ...base, ratings: [rating, rating] }).ok).toBe(false);
  });

  it('notes : note hors 0-5, nombre non entier, date future ou inexistante refusés', () => {
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    for (const bad of [
      { ...rating, rating: 5.1 }, { ...rating, count: 1.5 }, { ...rating, count: -1 },
      { ...rating, capturedAt: future }, { ...rating, capturedAt: '2026-02-30' },
      { ...rating, url: 'https://evil.com/maps' },
    ]) {
      expect(validateListingInput({ ...base, ratings: [bad] }).ok).toBe(false);
    }
    expect(validateListingInput({
      ...base, ratings: [{ source: 'thefork', rating: 9, count: 3, url: 'https://www.thefork.fr/r', capturedAt: '2026-11-02' }],
    }).ok).toBe(false);
    expect(validateListingInput({
      ...base, ratings: [{ source: 'thefork', rating: 4.6, count: 3, url: 'https://www.thefork.fr/r', capturedAt: '2026-11-02' }],
    }).ok).toBe(true);
  });

  it('photos et cuisines bornées à 20', () => {
    const many = Array.from({ length: 21 }, (_, i) => `c${i}`);
    expect(validateListingInput({ ...base, cuisines: Array.from({ length: 21 }, () => 'grill') }).ok).toBe(false);
    expect(validateListingInput({ ...base, cuisines: [`française:${'x'.repeat(60)}`] }).ok).toBe(false);
    expect(validateListingInput({ ...base, photoUrls: many.map((c) => `https://x.supabase.co/${c}`) }).ok).toBe(false);
  });

  it('référence : nettoyée, 1 à 64 caractères A-Z, 0-9, _ ou -', () => {
    const r = validateListingInput({ ...base, listingRef: ' ROU-001 ' });
    expect(r.ok && r.value.listing_ref).toBe('ROU-001');
    expect(validateListingInput({ ...base, listingRef: 'rou 001' }).ok).toBe(false);
  });

  it('clés facultatives absentes : non envoyées (valeur gardée par la base)', () => {
    const r = validateListingInput(base);
    for (const key of ['establishment_type', 'cuisine_types', 'external_ratings', 'opening_hours', 'district', 'photo_urls']) {
      expect(r.ok && key in r.value).toBe(false);
    }
    const cleared = validateListingInput({ ...base, district: '  ', cuisines: [], ratings: [], openingHours: null });
    expect(cleared.ok && cleared.value).toMatchObject({ district: null, cuisine_types: [], external_ratings: [], opening_hours: null });
  });

  it('cuisines en minuscules, de la liste fermée du CSV', () => {
    const r = validateListingInput({ ...base, cuisines: [' Française ', 'italienne:pizza'] });
    expect(r.ok && r.value.cuisine_types).toEqual(['française', 'italienne:pizza']);
    expect(validateListingInput({ ...base, cuisines: ['moléculaire'] }).ok).toBe(false);
  });

  it('type d’établissement de la liste, quartier de 80 caractères au plus', () => {
    expect(validateListingInput({ ...base, establishmentType: 'bar' }).ok).toBe(true);
    expect(validateListingInput({ ...base, establishmentType: 'cave' as 'bar' }).ok).toBe(false);
    expect(validateListingInput({ ...base, district: 'x'.repeat(80) }).ok).toBe(true);
    expect(validateListingInput({ ...base, district: 'x'.repeat(81) }).ok).toBe(false);
  });

  it('latitude ±90, longitude ±180', () => {
    expect(validateListingInput({ ...base, latitude: 91 }).ok).toBe(false);
    expect(validateListingInput({ ...base, longitude: -181 }).ok).toBe(false);
  });

  it('horaires : jours de la semaine, HH:MM, jour fermé sans créneau', () => {
    const ok = {
      monday: { isOpen: true, intervals: [{ start: '12:00', end: '14:00' }, { start: '19:00', end: '01:00' }] },
      sunday: { isOpen: false, intervals: [] },
    };
    expect(validateListingInput({ ...base, openingHours: ok })).toMatchObject({ ok: true, value: { opening_hours: ok } });
    for (const bad of [
      { lundi: { isOpen: true, intervals: [{ start: '12:00', end: '14:00' }] } },
      { monday: { isOpen: true, intervals: [{ start: '12h', end: '14:00' }] } },
      { monday: { isOpen: true, intervals: [{ start: '24:00', end: '14:00' }] } },
      { monday: { isOpen: true, intervals: [{ start: '12:00', end: '12:00' }] } },
      { monday: { isOpen: true, intervals: [] } },
      { monday: { isOpen: false, intervals: [{ start: '12:00', end: '14:00' }] } },
    ]) {
      expect(validateListingInput({ ...base, openingHours: bad }).ok).toBe(false);
    }
  });

  it('fichiers : clé absente si non fournie (valeur gardée), null pour effacer', () => {
    const kept = validateListingInput(base);
    expect(kept.ok && 'main_photo_url' in kept.value).toBe(false);
    expect(kept.ok && 'menu_file_path' in kept.value).toBe(false);
    const cleared = validateListingInput({ ...base, mainPhotoUrl: null, menuFilePath: null });
    expect(cleared.ok && cleared.value.main_photo_url).toBeNull();
    expect(cleared.ok && cleared.value.menu_file_path).toBeNull();
  });
});

describe('cuisines', () => {
  it('quinze cuisines ajoutées, sans doublon (fruits de mer et grill déjà là)', () => {
    expect(CUISINES).toHaveLength(37);
    expect(new Set(CUISINES).size).toBe(CUISINES.length);
    expect(CUISINE_LABELS.latino_américaine).toBe('Latino-américaine');
    expect(CUISINE_LABELS.moyen_orientale).toBe('Moyen-orientale');
    expect(CUISINE_LABELS.fruits_de_mer).toBe('Fruits de mer');
    expect(CUISINE_LABELS.barbecue).toBe('Barbecue');
    expect(CUISINE_LABELS.grill).toBe('Grill');
  });

  it('cuisines ajoutées acceptées avec une sous-catégorie existante', () => {
    const r = validateListingInput({ ...base, cuisines: ['Café', 'latino_américaine', 'française:bistrot'] });
    expect(r.ok && r.value.cuisine_types).toEqual(['café', 'latino_américaine', 'française:bistrot']);
  });
});
