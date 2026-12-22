/**
 * @jest-environment node
 *
 * Lecture et écriture du CSV de l'import des fiches : portage de scanCsv (listing-csv.ts,
 * dépôt theresto_app), mêmes numéros de ligne physiques, aller-retour sans perte.
 */
import { parseCsvTable, serializeCsvTable } from '@/lib/listings/csvTable';

describe('parseCsvTable (comme scanCsv)', () => {
  it('point-virgule, BOM, CRLF', () => {
    const t = parseCsvTable('\uFEFFref;nom\r\nA;Le Quai\r\nB;Chez Paul\r\n');
    expect(t.rows).toEqual([['ref', 'nom'], ['A', 'Le Quai'], ['B', 'Chez Paul']]);
    expect(t.lines).toEqual([1, 2, 3]);
    expect(t.unclosedLine).toBeNull();
  });

  it('lignes vides ignorées mais comptées, cellules multilignes comptées', () => {
    const t = parseCsvTable('ref;nom\n\nA;"Le\nQuai"\n;\nB;"x\r\ny\rz"\nC;ok');
    expect(t.rows).toEqual([['ref', 'nom'], ['A', 'Le\nQuai'], ['B', 'x\r\ny\rz'], ['C', 'ok']]);
    // A commence ligne 3 (une ligne vide avant), « ; » seul est une ligne vide (ligne 5),
    // B ligne 6 sur trois lignes physiques (\r\n puis \r), C ligne 9.
    expect(t.lines).toEqual([1, 3, 6, 9]);
  });

  it('guillemets doublés, guillemet hors début de cellule ordinaire', () => {
    const t = parseCsvTable('a;"Bar ""Le Quai""";x"y');
    expect(t.rows).toEqual([['a', 'Bar "Le Quai"', 'x"y']]);
  });

  it('guillemet non fermé : ligne de son ouverture', () => {
    expect(parseCsvTable('ref;nom\nA;"Le Quai\nB;x').unclosedLine).toBe(2);
  });

  it('dernière ligne sans fin de ligne, cellule finale vide gardée', () => {
    expect(parseCsvTable('a;b\nc;').rows).toEqual([['a', 'b'], ['c', '']]);
  });
});

describe('serializeCsvTable', () => {
  it('point-virgule, CRLF, guillemets seulement si nécessaire', () => {
    expect(serializeCsvTable([['ref', 'nom'], ['A', 'Bar "Le Quai"'], ['B', 'a;b'], ['C', ' espace'], ['D', 'fin ']]))
      .toBe('ref;nom\r\nA;"Bar ""Le Quai"""\r\nB;"a;b"\r\nC;" espace"\r\nD;"fin "');
  });

  it('aller-retour : multilignes, guillemets, cellules en trop', () => {
    const rows = [
      ['ref', 'nom', 'horaires'],
      ['A', 'Le\r\nQuai', 'lun-ven 12:00-14:00 ; sam 19:00-23:00'],
      ['B', '"cité"', 'x', 'en trop'],
      ['C', 'x"y', ''],
    ];
    const csv = serializeCsvTable(rows);
    const back = parseCsvTable(csv);
    expect(back.rows).toEqual(rows);
    expect(back.lines).toEqual([1, 2, 4, 5]);
    expect(back.unclosedLine).toBeNull();
  });

  it('relecture d’un fichier d’Excel (BOM, CRLF) puis réécriture : mêmes cellules', () => {
    const excel = '\uFEFFref;nom\r\nROU-001;"Bar ""Le Quai"""\r\n\r\nROU-002;"12 rue X;\r\nRouen"\r\n';
    const first = parseCsvTable(excel);
    expect(parseCsvTable(serializeCsvTable(first.rows)).rows).toEqual(first.rows);
  });
});
