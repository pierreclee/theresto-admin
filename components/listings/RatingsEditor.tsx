'use client';

import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { isRatingDateOld, RATING_SOURCE_LABELS, todayIso, type RatingRowValue } from '@/lib/listings/listingFormValues';
import { monthsSince } from '@/lib/listings/listingMenuDraft';
import type { RatingSource } from '@/lib/types/listings';

const SOURCES = Object.keys(RATING_SOURCE_LABELS) as RatingSource[];
const inputClass = 'w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20 disabled:bg-gray-50';

/**
 * Notes relevées sur Google, Tripadvisor et TheFork (une par source) : note de 0 à 5, nombre
 * d'avis, lien vers la page de la note et date du relevé (affichée dans l'App ; relevé de plus
 * de 6 mois signalé par la cloche). « Relevé aujourd'hui » met la date du jour.
 */
export function RatingsEditor({
  value,
  onChange,
  disabled,
}: {
  value: RatingRowValue[];
  onChange: (value: RatingRowValue[]) => void;
  disabled?: boolean;
}) {
  const used = new Set(value.map((r) => r.source));
  const free = SOURCES.filter((s) => !used.has(s));
  const update = (i: number, patch: Partial<RatingRowValue>) =>
    onChange(value.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-3">
      {value.length === 0 && <p className="text-xs text-gray-400">Aucune note relevée.</p>}
      {value.map((r, i) => {
        const name = RATING_SOURCE_LABELS[r.source];
        return (
          <fieldset key={r.source} className="border border-gray-100 rounded-lg p-3">
            <legend className="px-1 text-xs font-semibold text-gray-700">{name}</legend>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
              <label className="text-xs text-gray-500 sm:col-span-1">
                Note sur 5
                <input
                  inputMode="decimal"
                  value={r.rating}
                  disabled={disabled}
                  aria-label={`Note ${name}`}
                  onChange={(e) => update(i, { rating: e.target.value })}
                  className={`${inputClass} mt-1`}
                  placeholder="4,5"
                />
              </label>
              <label className="text-xs text-gray-500 sm:col-span-1">
                Nombre d’avis
                <input
                  inputMode="numeric"
                  value={r.count}
                  disabled={disabled}
                  aria-label={`Nombre d’avis ${name}`}
                  onChange={(e) => update(i, { count: e.target.value.replace(/\D/g, '') })}
                  className={`${inputClass} mt-1`}
                  placeholder="120"
                />
              </label>
              <label className="text-xs text-gray-500 col-span-2 sm:col-span-2">
                Lien de la note
                <input
                  type="url"
                  value={r.url}
                  disabled={disabled}
                  aria-label={`Lien de la note ${name}`}
                  onChange={(e) => update(i, { url: e.target.value })}
                  className={`${inputClass} mt-1`}
                  placeholder="https://"
                />
              </label>
              <label className="text-xs text-gray-500 col-span-2 sm:col-span-2">
                Date du relevé
                <span className="flex gap-2 mt-1">
                  <input
                    type="date"
                    value={r.capturedAt}
                    max={todayIso()}
                    disabled={disabled}
                    aria-label={`Date du relevé ${name}`}
                    onChange={(e) => update(i, { capturedAt: e.target.value })}
                    className={inputClass}
                  />
                </span>
              </label>
            </div>
            <StaleRatingNotice row={r} />
            {!disabled && (
              <div className="flex flex-wrap gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => update(i, { capturedAt: todayIso() })}
                  className="text-xs font-medium text-[#FF6B35] hover:underline"
                >
                  Relevé aujourd’hui
                </button>
                <button
                  type="button"
                  aria-label={`Retirer la note ${name}`}
                  onClick={() => onChange(value.filter((_, k) => k !== i))}
                  className="flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-red-600"
                >
                  <Trash2 size={12} />
                  Retirer
                </button>
              </div>
            )}
          </fieldset>
        );
      })}
      {!disabled && free.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {free.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChange([...value, { source: s, rating: '', count: '', url: '', capturedAt: todayIso() }])}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-600 border border-gray-200 rounded-lg hover:border-[#FF6B35]/40 hover:text-[#FF6B35]"
            >
              <Plus size={12} />
              Note {RATING_SOURCE_LABELS[s]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Relevé de plus de 6 mois (même limite que listing_ratings_stale, qui fait foi pour la cloche) :
 * « Relevé il y a 7 mois : mettre à jour », lien vers la page de la note dans un nouvel onglet.
 */
export function StaleRatingNotice({ row, now = new Date() }: { row: RatingRowValue; now?: Date }) {
  if (!isRatingDateOld(row.capturedAt || null, now)) return null;
  const months = monthsSince(row.capturedAt, now);
  const label = months === null ? 'Relevé ancien' : `Relevé il y a ${months} mois`;
  const url = /^https:\/\//i.test(row.url) ? row.url : null;
  return (
    <p className="mt-2 text-xs text-orange-700">
      {label} :{' '}
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-medium underline">
          mettre à jour
          <ExternalLink size={11} />
        </a>
      ) : 'mettre à jour'}
    </p>
  );
}
