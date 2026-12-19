'use client';

// Graphiques simples des statistiques (liens courts, audience des fiches) : barres par jour ou
// par semaine, parts d'un total, onglets de période. Sans bibliothèque de graphiques : des blocs
// dessinés en CSS, doublés d'un tableau masqué lu par les lecteurs d'écran.

const nf = new Intl.NumberFormat('fr-FR');
const pct = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 });

/** Périodes des liens courts, choix par défaut des onglets. */
const DEFAULT_PERIODS = [30, 90] as const;

/** Onglets de période en jours ; `options` : 30 et 90 par défaut (liens), 365 en plus pour l'audience. */
export function PeriodTabs<P extends number>({
  value,
  onChange,
  options = DEFAULT_PERIODS as unknown as readonly P[],
}: {
  value: P;
  onChange: (p: P) => void;
  options?: readonly P[];
}) {
  return (
    <div role="tablist" aria-label="Période" className="flex gap-1">
      {options.map((p) => (
        <button
          key={p}
          type="button"
          role="tab"
          aria-selected={value === p}
          onClick={() => onChange(p)}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg ${value === p ? 'bg-[#FF6B35] text-white' : 'text-gray-600 bg-gray-50 hover:bg-gray-100'}`}
        >
          {p} jours
        </button>
      ))}
    </div>
  );
}

/** Entrée d'une répartition (clé et nombre). */
export interface ShareEntry {
  key: string;
  hits: number;
}

/** Parts d'un total (12 premières entrées), barre horizontale par entrée. */
export function Shares({
  title,
  entries,
  total,
  labelOf,
  emptyLabel = 'Aucun scan.',
}: {
  title: string;
  entries: ShareEntry[];
  total: number;
  labelOf?: (k: string) => string;
  emptyLabel?: string;
}) {
  return (
    <div>
      <h4 className="text-xs font-semibold text-gray-700 mb-2">{title}</h4>
      {entries.length === 0 ? (
        <p className="text-xs text-gray-400">{emptyLabel}</p>
      ) : (
        <ul className="space-y-1.5">
          {entries.slice(0, 12).map((e) => (
            <li key={e.key} className="text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-gray-700 truncate">{labelOf ? labelOf(e.key) : e.key}</span>
                <span className="text-gray-500 tabular-nums">{nf.format(e.hits)} · {pct.format(total ? e.hits / total : 0)}</span>
              </div>
              <div className="h-1.5 bg-gray-100 rounded-full mt-1 overflow-hidden" aria-hidden="true">
                <div className="h-full bg-[#FF6B35]" style={{ width: `${total ? (e.hits / total) * 100 : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Point d'une série : jour (YYYY-MM-DD ; pour une semaine, son lundi) et valeur. */
export interface BarPoint {
  day: string;
  value: number;
  /** Texte de l'infobulle et du tableau après la date ; défaut « <valeur> <valueLabel> ». */
  detail?: string;
}

/** Ligne des scans par jour des liens courts (forme d'origine, gardée). */
export interface LinkDayHits {
  day: string;
  hits: number;
  botHits: number;
}

/** « 2 déc. » */
function shortDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/**
 * Barres verticales par jour ou par semaine (`unit`, infobulle « semaine du 2 déc. »).
 * `points` : série générique ; `byDay` : forme des liens courts (scans et robots), gardée.
 * Le graphique est une image décrite par `ariaLabel`, doublée d'un tableau masqué.
 */
export function DailyBars({
  points,
  byDay,
  unit = 'jour',
  valueLabel = 'scan(s)',
  ariaLabel,
}: {
  points?: BarPoint[];
  byDay?: LinkDayHits[];
  unit?: 'jour' | 'semaine';
  valueLabel?: string;
  ariaLabel?: string;
}) {
  const series: BarPoint[] = points
    ?? (byDay ?? []).map((d) => ({
      day: d.day,
      value: d.hits,
      detail: `${nf.format(d.hits)} scan(s), ${nf.format(d.botHits)} robot(s)`,
    }));
  const label = ariaLabel ?? (byDay && !points ? 'Scans par jour' : `Valeurs par ${unit}`);
  const dateOf = (day: string) => (unit === 'semaine' ? `semaine du ${shortDate(day)}` : shortDate(day));
  const detailOf = (p: BarPoint) => p.detail ?? `${nf.format(p.value)} ${valueLabel}`;
  const max = Math.max(1, ...series.map((d) => d.value));

  return (
    <div>
      <div className="flex items-end gap-px h-32" role="img" aria-label={label}>
        {series.map((d) => (
          <div
            key={d.day}
            title={`${dateOf(d.day)} : ${detailOf(d)}`}
            className="flex-1 bg-[#FF6B35]/80 hover:bg-[#FF6B35] rounded-t-sm min-h-px"
            style={{ height: `${(d.value / max) * 100}%` }}
          />
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-gray-400 mt-1" aria-hidden="true">
        <span>{series[0]?.day}</span>
        <span>{series[series.length - 1]?.day}</span>
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">{unit === 'semaine' ? 'Semaine' : 'Jour'}</th>
            <th scope="col">Valeur</th>
          </tr>
        </thead>
        <tbody>
          {series.map((d) => (
            <tr key={d.day}>
              <th scope="row">{dateOf(d.day)}</th>
              <td>{detailOf(d)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
