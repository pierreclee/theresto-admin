import { render, screen, fireEvent, within } from '@testing-library/react';
import { ImportPreview } from '@/components/listings/ImportPreview';
import type { ImportAnalysis } from '@/lib/listings/listingImport';

const analysis: ImportAnalysis = {
  fileErrors: [],
  rows: [
    {
      line: 2, ref: 'ROU-001', name: 'Le Petit Bouchon', action: 'create', errors: [],
      warnings: ['position approximative, vérifiez sur la carte'], latitude: 49.44, longitude: 1.09,
    },
    {
      line: 3, ref: 'ROU-002', name: 'Le Quai', action: 'invalid', errors: ['Téléphone invalide'],
      warnings: [], latitude: null, longitude: null,
    },
  ],
  counts: { create: 1, update: 0, blocked: 0, invalid: 1 },
};

it('annonce le nombre de fiches importables et affiche les erreurs', () => {
  const onImport = jest.fn();
  render(<ImportPreview analysis={analysis} onImport={onImport} />);
  expect(screen.getByText('Téléphone invalide')).toBeInTheDocument();
  expect(screen.getByText('position approximative, vérifiez sur la carte')).toBeInTheDocument();
  expect(screen.getByText('Position trouvée')).toBeInTheDocument();
  // Ligne invalide : « — », jamais « Position introuvable ».
  expect(screen.queryByText('Position introuvable')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Importer 1 fiche' }));
  expect(onImport).toHaveBeenCalledTimes(1);
});

it('filtre les lignes par action', () => {
  render(<ImportPreview analysis={analysis} onImport={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Invalides/ }));
  const table = screen.getByRole('table');
  expect(within(table).getByText('ROU-002')).toBeInTheDocument();
  expect(within(table).queryByText('ROU-001')).not.toBeInTheDocument();
});

it('aucune ligne importable : bouton désactivé', () => {
  const none: ImportAnalysis = {
    ...analysis, rows: [analysis.rows[1]], counts: { create: 0, update: 0, blocked: 0, invalid: 1 },
  };
  render(<ImportPreview analysis={none} onImport={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'Importer 0 fiche' })).toBeDisabled();
});

it('erreurs du fichier : affichées, pas de bouton d’import', () => {
  const bad: ImportAnalysis = {
    fileErrors: ['Colonne inconnue : prix'], rows: [], counts: { create: 0, update: 0, blocked: 0, invalid: 0 },
  };
  render(<ImportPreview analysis={bad} onImport={jest.fn()} />);
  expect(screen.getByText('Colonne inconnue : prix')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Importer/ })).not.toBeInTheDocument();
});

describe('correction des lignes invalides', () => {
  const invalid: ImportAnalysis = {
    fileErrors: [],
    rows: [
      analysis.rows[0],
      {
        line: 3, ref: 'ROU-002', name: 'Le Quai', action: 'invalid',
        errors: ['nb_avis_google : entier positif', "ligne : plus de colonnes que l'en-tête", 'date_releve : obligatoire avec une note'],
        warnings: [], latitude: null, longitude: null,
      },
    ],
    counts: { create: 1, update: 0, blocked: 0, invalid: 1 },
  };
  const cells: Record<string, string> = { nb_avis_google: '1,2 k' };

  it('un champ par colonne citée, prérempli ; colonne absente du fichier signalée', () => {
    const onCommit = jest.fn();
    render(
      <ImportPreview
        analysis={invalid}
        onImport={jest.fn()}
        editor={{ header: ['ref', 'nb_avis_google'], cellOf: (_l, c) => cells[c] ?? '', onCommit }}
      />,
    );
    const field = screen.getByLabelText('nb_avis_google, ligne 3') as HTMLInputElement;
    expect(field.value).toBe('1,2 k');
    expect(field.placeholder).toBe('1234');
    expect(screen.getByText('Ajoutez la colonne date_releve au fichier.')).toBeInTheDocument();
    // Ligne valide : aucun champ.
    expect(screen.getAllByRole('textbox')).toHaveLength(1);

    fireEvent.change(field, { target: { value: '1 234' } });
    fireEvent.blur(field);
    expect(onCommit).toHaveBeenCalledWith(3, 'nb_avis_google', '1234');
  });

  it('valeur inchangée : rien n’est écrit', () => {
    const onCommit = jest.fn();
    render(
      <ImportPreview
        analysis={invalid}
        onImport={jest.fn()}
        editor={{ header: ['nb_avis_google'], cellOf: (_l, c) => cells[c] ?? '', onCommit }}
      />,
    );
    fireEvent.blur(screen.getByLabelText('nb_avis_google, ligne 3'));
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('fichier modifié depuis l’analyse : import désactivé', () => {
    render(<ImportPreview analysis={analysis} onImport={jest.fn()} locked />);
    expect(screen.getByRole('button', { name: 'Importer 1 fiche' })).toBeDisabled();
  });

  it('sans éditeur : aucune saisie', () => {
    render(<ImportPreview analysis={invalid} onImport={jest.fn()} />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

it('ligne invalide sans ref ni nom renvoyés : lus dans le fichier', () => {
  const noIdentity: ImportAnalysis = {
    fileErrors: [],
    rows: [{
      line: 4, ref: null, name: null, action: 'invalid', errors: ['telephone : numéro invalide'],
      warnings: [], latitude: null, longitude: null,
    }],
    counts: { create: 0, update: 0, blocked: 0, invalid: 1 },
  };
  const file: Record<string, string> = { ref: 'ROU-004', nom: 'Café crème', telephone: '' };
  render(
    <ImportPreview
      analysis={noIdentity}
      onImport={jest.fn()}
      editor={{ header: ['ref', 'nom', 'telephone'], cellOf: (_l, c) => file[c] ?? '', onCommit: jest.fn() }}
    />,
  );
  expect(screen.getByText('ROU-004')).toBeInTheDocument();
  expect(screen.getByText('Café crème')).toBeInTheDocument();
});
