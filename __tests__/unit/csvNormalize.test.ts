/**
 * @jest-environment node
 *
 * Mise au bon format des valeurs écrites par Excel avant l'envoi à listing-import : seules les
 * valeurs dont le sens est sûr sont corrigées, les autres restent telles quelles.
 */
import {
  fixesSummary, normalizeCount, normalizeDate, normalizeLink, normalizeListingCell, normalizeListingCsv,
  normalizeOpeningHours, normalizeRating,
} from '@/lib/listings/csvNormalize';

describe('nombres d’avis', () => {
  it.each([
    ['1234', '1234'],
    ['1 234', '1234'],
    ['1\u00A0234', '1234'],
    ['1\u202F234', '1234'],
    ['12 345 678', '12345678'],
    ['1.234', '1234'],
    ['1,234', '1234'],
    ['1.000', '1000'],
    ['(1 234)', '1234'],
    ['1 234 avis', '1234'],
    ['(312 avis)', '312'],
    ['1234,0', '1234'],
    ['1234.00', '1234'],
    ['1.234,00', '1234'],
    [' 312 ', '312'],
  ])('%j → %j', (raw, expected) => expect(normalizeCount(raw)).toBe(expected));

  it.each(['1,2 k', '-5', '12,5', '1234,5', '12 34', '1.23', '1,234,00', 'beaucoup', '1.234.5'])(
    '%j laissé tel quel', (raw) => expect(normalizeCount(raw)).toBeNull(),
  );
});

describe('notes', () => {
  it.each([
    ['4,5/5', '4,5'],
    ['4.5 / 5', '4.5'],
    ['4,5 ★', '4,5'],
    ['★ 4', '4'],
    ['4,5 étoiles', '4,5'],
    [' 4 ', '4'],
  ])('%j → %j', (raw, expected) => expect(normalizeRating(raw)).toBe(expected));

  it.each(['quatre', '4,5,1', '4/10'])('%j laissée telle quelle', (raw) => expect(normalizeRating(raw)).toBeNull());
});

describe('dates', () => {
  it.each([
    ['2026-12-21', '2026-12-21'],
    ['2026-12-21 10:30', '2026-12-21'],
    ['2026-12-21 10:30:15', '2026-12-21'],
    ['2026-12-21T10:30:15', '2026-12-21'],
    ['2026/12/21', '2026-12-21'],
    ['21/12/2026', '2026-12-21'],
    ['21-12-2026', '2026-12-21'],
    ['21.12.2026', '2026-12-21'],
    ['1/2/2026', '2026-02-01'],
    ['01/02/2026', '2026-02-01'],
    ['21/12/26', '2026-12-21'],
    ['21/12/2026 00:00', '2026-12-21'],
    ['46377', '2026-12-21'],
    ['46377,0', '2026-12-21'],
    ['29/02/2024', '2024-02-29'],
  ])('%j → %j', (raw, expected) => expect(normalizeDate(raw)).toBe(expected));

  it.each(['31/02/2026', '12/31/2026', '2026-13-01', '29/02/2026', '29999', '80001', '21/12', 'hier', '21/12-2026'])(
    '%j laissée telle quelle', (raw) => expect(normalizeDate(raw)).toBeNull(),
  );
});

describe('liens', () => {
  it.each([
    ['site_web', 'http://petitbouchon.fr', 'https://petitbouchon.fr'],
    ['site_web', 'HTTPS://petitbouchon.fr/Carte', 'https://petitbouchon.fr/Carte'],
    ['site_web', 'Http://petitbouchon.fr', 'https://petitbouchon.fr'],
    ['site_web', 'www.petitbouchon.fr', 'https://www.petitbouchon.fr'],
    ['lien_carte', 'petitbouchon.fr/carte', 'https://petitbouchon.fr/carte'],
    ['instagram', 'instagram.com/petitbouchon', 'https://instagram.com/petitbouchon'],
    ['instagram', '@petit.bouchon', 'https://www.instagram.com/petit.bouchon'],
    ['tiktok', '@lequai', 'https://www.tiktok.com/@lequai'],
    ['tiktok', 'tiktok.com/@lequai', 'https://tiktok.com/@lequai'],
    ['lien_google', 'maps.app.goo.gl/abc123', 'https://maps.app.goo.gl/abc123'],
    ['site_web', ' https://petitbouchon.fr ', 'https://petitbouchon.fr'],
  ])('%s %j → %j', (column, raw, expected) => expect(normalizeLink(column, raw)).toBe(expected));

  it.each([
    ['site_web', 'contact@petitbouchon.fr'],
    ['site_web', 'petit bouchon.fr'],
    ['site_web', 'petitbouchon'],
    ['site_web', '4.5'],
    ['site_web', 'ftp://petitbouchon.fr'],
    ['site_web', '@petitbouchon'],
    ['facebook', '@petitbouchon'],
    ['site_web', 'localhost:3000/carte'],
  ])('%s %j laissé tel quel', (column, raw) => expect(normalizeLink(column, raw)).toBeNull());
});

describe('horaires', () => {
  it.each([
    // Cas de Pierre : 24:00 en fin = minuit (00:00), fin < début = passage de minuit.
    ['mar-jeu 15:00-01:00 ; ven 15:00-24:00 ; sam 14:00-02:00 ; dim 14:00-24:00',
      'mar-jeu 15:00-01:00 ; ven 15:00-00:00 ; sam 14:00-02:00 ; dim 14:00-00:00'],
    ['lun-ven 12h-14h30, 19h-22h30 ; sam 19h00-23h', 'lun-ven 12:00-14:30,19:00-22:30 ; sam 19:00-23:00'],
    ['Lun.-Ven. 9:00-14:00', 'lun-ven 09:00-14:00'],
    ['LUN 9h – 14h', 'lun 09:00-14:00'],
    ['sam 19:00—24:00', 'sam 19:00-00:00'],
    ['lun - ven 12:00 - 14:00 , 19:00 - 22:30;sam 19:00-23:00', 'lun-ven 12:00-14:00,19:00-22:30 ; sam 19:00-23:00'],
  ])('%j → %j', (raw, expected) => expect(normalizeOpeningHours(raw)).toBe(expected));

  it.each([
    'lundi 12:00-14:00', // jour en toutes lettres : pas deviné
    'lun 12-14', // heure sans h ni :
    'lun 24:00-02:00', // 24:00 en début
    'lun 00:00-24:00', // fin égale au début
    'lun 12:00-24:30',
    'lun 12:00-14:00-16:00',
    'xyz 12:00-14:00',
    '',
  ])('%j laissé tel quel', (raw) => expect(normalizeOpeningHours(raw)).toBeNull());

  it('compté dans les valeurs mises au bon format', () => {
    const { rows, fixes } = normalizeListingCsv([
      ['ref', 'horaires'],
      ['A', 'ven 15:00-24:00'],
      ['B', 'lun-ven 12:00-14:00'],
      ['C', 'lundi midi'],
    ]);
    expect(rows.map((r) => r[1])).toEqual(['horaires', 'ven 15:00-00:00', 'lun-ven 12:00-14:00', 'lundi midi']);
    expect(fixes).toEqual({ horaires: 1 });
    expect(fixesSummary(fixes)).toBe('1 valeur mise au bon format : horaires (1).');
  });
});

describe('normalizeListingCell', () => {
  it('ne touche ni au téléphone, ni aux cuisines ; horaires déjà bons gardés', () => {
    expect(normalizeListingCell('telephone', '02.35.00.00.01')).toBe('02.35.00.00.01');
    expect(normalizeListingCell('horaires', 'lun-ven 12:00-14:00')).toBe('lun-ven 12:00-14:00');
    expect(normalizeListingCell('cuisines', 'Française')).toBe('Française');
  });

  it('valeur déjà bonne ou cellule vide gardée telle quelle (espaces compris)', () => {
    expect(normalizeListingCell('nb_avis_google', ' 312 ')).toBe(' 312 ');
    expect(normalizeListingCell('date_releve', '')).toBe('');
  });

  it('en-tête comparé en minuscules sans espaces autour', () => {
    expect(normalizeListingCell(' Date_Releve ', '21/12/2026')).toBe('2026-12-21');
  });
});

describe('normalizeListingCsv', () => {
  it('corrige les colonnes connues, compte par colonne, garde en-tête et cellules en trop', () => {
    const rows = [
      ['ref', 'Date_releve', 'site_web', 'nb_avis_google', 'telephone'],
      ['A', '21/12/2026', 'www.a.fr', '1 234', '02 35 00 00 01'],
      ['B', '2026-12-01', 'https://b.fr', '12', '0235000002', 'en trop'],
      ['C', '31/02/2026', 'http://c.fr', '1,2 k', ''],
    ];
    const { rows: out, fixes } = normalizeListingCsv(rows);
    expect(out).toEqual([
      rows[0],
      ['A', '2026-12-21', 'https://www.a.fr', '1234', '02 35 00 00 01'],
      ['B', '2026-12-01', 'https://b.fr', '12', '0235000002', 'en trop'],
      ['C', '31/02/2026', 'https://c.fr', '1,2 k', ''],
    ]);
    expect(fixes).toEqual({ date_releve: 1, site_web: 2, nb_avis_google: 1 });
    expect(rows[1][1]).toBe('21/12/2026');
  });

  it('table vide', () => {
    expect(normalizeListingCsv([])).toEqual({ rows: [], fixes: {} });
  });
});

describe('fixesSummary', () => {
  it('regroupe par sorte de valeur', () => {
    expect(fixesSummary({ date_releve: 12, site_web: 15, instagram: 5, nb_avis_google: 3, nb_avis_tripadvisor: 2 }))
      .toBe('37 valeurs mises au bon format : dates (12), liens (20), nombres d’avis (5).');
    expect(fixesSummary({ note_google: 1 })).toBe('1 valeur mise au bon format : notes (1).');
    expect(fixesSummary({})).toBe('');
  });
});
