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
