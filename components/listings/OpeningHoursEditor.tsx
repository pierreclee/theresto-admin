'use client';

import { Plus, X } from 'lucide-react';
import { closedWeek, WEEK_DAYS, WEEK_DAY_LABELS, type OpeningHours } from '@/lib/listings/listingFormValues';

const MAX_INTERVALS = 6;
const inputClass = 'border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20';

/**
 * Horaires d'une fiche, même forme que `restaurants.opening_hours` (jours anglais,
 * `{ isOpen, intervals: [{ start, end }] }`, HH:MM ; fin avant début = après minuit).
 * `null` : horaires non renseignés (l'App n'affiche rien).
 */
export function OpeningHoursEditor({
  value,
  onChange,
  disabled,
}: {
  value: OpeningHours | null;
  onChange: (value: OpeningHours | null) => void;
  disabled?: boolean;
}) {
  const setDay = (day: string, next: OpeningHours[string]) => value && onChange({ ...value, [day]: next });

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={value !== null}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked ? closedWeek() : null)}
          className="accent-[#FF6B35]"
        />
        Horaires renseignés
      </label>
      {value && (
        <ul className="divide-y divide-gray-50 border border-gray-100 rounded-lg">
          {WEEK_DAYS.map((day) => {
            const d = value[day] ?? { isOpen: false, intervals: [] };
            const label = WEEK_DAY_LABELS[day];
            return (
              <li key={day} className="flex flex-col sm:flex-row sm:items-start gap-2 px-3 py-2.5">
                <div className="flex items-center gap-3 sm:w-40 flex-shrink-0">
                  <span className="text-sm font-medium text-gray-800 w-20">{label}</span>
                  <label className="flex items-center gap-1.5 text-xs text-gray-600">
                    <input
                      type="checkbox"
                      checked={d.isOpen}
                      disabled={disabled}
                      aria-label={`${label} ouvert`}
                      onChange={(e) => setDay(day, e.target.checked
                        ? { isOpen: true, intervals: d.intervals.length ? d.intervals : [{ start: '12:00', end: '14:00' }] }
                        : { isOpen: false, intervals: [] })}
                      className="accent-[#FF6B35]"
                    />
                    Ouvert
                  </label>
                </div>
                {d.isOpen ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {d.intervals.map((it, i) => (
                      <span key={i} className="flex items-center gap-1">
                        <input
                          type="time"
                          value={it.start}
                          disabled={disabled}
                          aria-label={`${label}, plage ${i + 1}, début`}
                          onChange={(e) => setDay(day, {
                            isOpen: true,
                            intervals: d.intervals.map((x, k) => (k === i ? { ...x, start: e.target.value } : x)),
                          })}
                          className={inputClass}
                        />
                        <span className="text-gray-400 text-xs">à</span>
                        <input
                          type="time"
                          value={it.end}
                          disabled={disabled}
                          aria-label={`${label}, plage ${i + 1}, fin`}
                          onChange={(e) => setDay(day, {
                            isOpen: true,
                            intervals: d.intervals.map((x, k) => (k === i ? { ...x, end: e.target.value } : x)),
                          })}
                          className={inputClass}
                        />
                        {d.intervals.length > 1 && !disabled && (
                          <button
                            type="button"
                            aria-label={`Retirer la plage ${i + 1} du ${label.toLowerCase()}`}
                            onClick={() => setDay(day, { isOpen: true, intervals: d.intervals.filter((_, k) => k !== i) })}
                            className="p-1 text-gray-400 hover:text-red-600"
                          >
                            <X size={13} />
                          </button>
                        )}
                      </span>
                    ))}
                    {d.intervals.length < MAX_INTERVALS && !disabled && (
                      <button
                        type="button"
                        onClick={() => setDay(day, { isOpen: true, intervals: [...d.intervals, { start: '19:00', end: '22:00' }] })}
                        className="flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-[#FF6B35]"
                      >
                        <Plus size={12} />
                        Plage
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="text-xs text-gray-400 sm:pt-0.5">Fermé</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
