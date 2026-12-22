/**
 * @jest-environment node
 *
 * Fichier gardé dans la page d'import : CSV mis au bon format puis réécrit, cellules retrouvées
 * par le numéro de ligne renvoyé par le serveur, colonnes citées par ses erreurs.
 */
import {
  cellAt, correctedFileName, errorColumns, prepareImportCsv, rowErrorColumns, setCell,
} from '@/lib/listings/importEdits';

const HEADER = 'ref;nom;adresse;telephone;site_web;nb_avis_google;date_releve';

describe('prepareImportCsv', () => {
  it('met au bon format, réécrit le CSV, numéros de ligne de la table réécrite', () => {
    const p = prepareImportCsv(`${HEADER}\r\n\r\nA;"Le\nQuai";12 rue;0235000001;www.a.fr;1 234;21/12/2026\r\n`);
    expect(p.csv).toBe(`${HEADER}\r\nA;"Le\nQuai";12 rue;0235000001;https://www.a.fr;1234;2026-12-21`);
    expect(p.table?.lines).toEqual([1, 2]);
    expect(p.fixes).toEqual({ site_web: 1, nb_avis_google: 1, date_releve: 1 });
  });

  it('guillemet non fermé ou en-tête illisible : texte d’origine envoyé tel quel', () => {
    const unclosed = `${HEADER}\nA;"Le Quai`;
    expect(prepareImportCsv(unclosed)).toEqual({ csv: unclosed, table: null, fixes: {} });
    const commas = 'ref,nom,adresse,telephone\nA,B,C,D';
    expect(prepareImportCsv(commas)).toEqual({ csv: commas, table: null, fixes: {} });
  });
});

describe('prepareImportCsv sans colonne telephone (facultative)', () => {
  it('fichier sans téléphone mis au bon format comme les autres', () => {
    const p = prepareImportCsv('ref;nom;adresse;site_web\nA;Le Quai;12 rue;www.a.fr');
    expect(p.table).not.toBeNull();
    expect(p.csv).toBe('ref;nom;adresse;site_web\r\nA;Le Quai;12 rue;https://www.a.fr');
    expect(p.fixes).toEqual({ site_web: 1 });
  });
});

describe('cellAt et setCell', () => {
  const { table } = prepareImportCsv(`${HEADER}\nA;Le Quai;12 rue;0235000001;;12;\n\nB;Le Port;12 rue;0235000002`);

  it('cellule par numéro de ligne physique et colonne ; cellule absente de la ligne = vide', () => {
    expect(table!.lines).toEqual([1, 2, 3]);
    expect(cellAt(table!, 2, 'nb_avis_google')).toBe('12');
    expect(cellAt(table!, 3, 'date_releve')).toBe('');
    expect(cellAt(table!, 3, 'email')).toBeNull();
    expect(cellAt(table!, 1, 'ref')).toBeNull();
    expect(cellAt(table!, 9, 'ref')).toBeNull();
  });

  it('écrit la valeur mise au bon format, complète une ligne trop courte', () => {
    const next = setCell(table!, 3, 'date_releve', '01/12/2026');
    expect(next.csv).toBe(`${HEADER}\r\nA;Le Quai;12 rue;0235000001;;12;\r\nB;Le Port;12 rue;0235000002;;;2026-12-01`);
    expect(cellAt(next.table, 3, 'date_releve')).toBe('2026-12-01');
    expect(cellAt(table!, 3, 'date_releve')).toBe('');
  });
});

describe('errorColumns', () => {
  it.each([
    ['nb_avis_google : entier positif', ['nb_avis_google']],
    ['date_releve : format AAAA-MM-JJ', ['date_releve']],
    ['latitude, longitude : hors de France métropolitaine', ['latitude', 'longitude']],
    ["note_google : note, nombre d'avis et lien ensemble", ['note_google', 'nb_avis_google', 'lien_google']],
    ['note_tripadvisor : entre 0 et 5', ['note_tripadvisor']],
    ['ref : déjà utilisée ligne 3', ['ref']],
    ["ligne : plus de colonnes que l'en-tête", []],
    ['Position introuvable', []],
  ])('%j → %j', (error, expected) => expect(errorColumns(error)).toEqual(expected));

  it('colonnes d’une ligne sans doublon', () => {
    expect(rowErrorColumns(["note_google : note, nombre d'avis et lien ensemble", 'nb_avis_google : entier positif']))
      .toEqual(['note_google', 'nb_avis_google', 'lien_google']);
  });
});

it('nom du fichier corrigé', () => {
  expect(correctedFileName('fiches Rouen.CSV')).toBe('fiches Rouen-corrige.csv');
  expect(correctedFileName('liste')).toBe('liste-corrige.csv');
});
