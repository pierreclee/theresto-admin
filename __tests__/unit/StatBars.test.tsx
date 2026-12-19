import { fireEvent, render, screen, within } from '@testing-library/react';
import { DailyBars, PeriodTabs, Shares } from '@/components/shared/StatBars';

describe('PeriodTabs', () => {
  it('30 et 90 jours (liens)', () => {
    render(<PeriodTabs value={30} options={[30, 90] as const} onChange={() => {}} />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['30 jours', '90 jours']);
    expect(screen.getByRole('tab', { name: '30 jours' })).toHaveAttribute('aria-selected', 'true');
  });

  it('propose 30, 90 et 365 jours', () => {
    const onChange = jest.fn();
    render(<PeriodTabs value={30} options={[30, 90, 365] as const} onChange={onChange} />);
    fireEvent.click(screen.getByRole('tab', { name: /365/ }));
    expect(onChange).toHaveBeenCalledWith(365);
  });
});

describe('DailyBars', () => {
  it('barres par jour des liens : texte inchangé', () => {
    render(<DailyBars byDay={[{ day: '2026-12-02', hits: 4, botHits: 1 }]} />);
    expect(screen.getByTitle('2 déc. : 4 scan(s), 1 robot(s)')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Scans par jour' })).toBeInTheDocument();
  });

  it('barres par semaine', () => {
    render(<DailyBars unit="semaine" valueLabel="visites" points={[{ day: '2026-11-30', value: 4 }]} />);
    expect(screen.getByTitle('semaine du 30 nov. : 4 visites')).toBeInTheDocument();
  });

  it('tableau lisible par les lecteurs d’écran', () => {
    render(
      <DailyBars
        ariaLabel="Visites par jour"
        valueLabel="visites"
        points={[{ day: '2026-12-01', value: 2 }, { day: '2026-12-02', value: 1234 }]}
      />,
    );
    const table = screen.getByRole('table', { name: 'Visites par jour' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[2].textContent?.replace(/\s/g, ' ')).toContain('2 déc.');
    expect(rows[2].textContent?.replace(/[\s ]/g, '')).toContain('1234');
  });

  it('aucune barre : hauteurs à 0 sans division par zéro', () => {
    const { container } = render(<DailyBars points={[{ day: '2026-12-01', value: 0 }]} />);
    expect(container.querySelector('[title]')).toHaveStyle({ height: '0%' });
  });
});

describe('Shares', () => {
  it('libellé vide par défaut', () => {
    render(<Shares title="Origine" entries={[]} total={0} />);
    expect(screen.getByText('Aucune donnée.')).toBeInTheDocument();
  });

  it('libellé vide configurable', () => {
    render(<Shares title="Origine" entries={[]} total={0} emptyLabel="Aucune visite." />);
    expect(screen.getByText('Aucune visite.')).toBeInTheDocument();
  });

  it('parts en pourcentage', () => {
    render(<Shares title="Plateformes" entries={[{ key: 'ios', hits: 1 }, { key: 'web', hits: 3 }]} total={4} labelOf={(k) => k.toUpperCase()} />);
    expect(screen.getByText('WEB')).toBeInTheDocument();
    expect(screen.getByText(/3 · 75/)).toBeInTheDocument();
  });
});
