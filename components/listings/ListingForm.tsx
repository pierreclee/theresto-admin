'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { MapPin, X } from 'lucide-react';
import { CUISINE_LABELS, CUISINES, validateListingInput } from '@/lib/listings/listingRules';
import {
  emptyListingFormValues,
  formValuesToInput,
  listingToFormValues,
  MAX_EXTRA_PHOTOS,
  type EstablishmentType,
  type ListingFormValues,
} from '@/lib/listings/listingFormValues';
import { ADDRESS_MIN_LENGTH, searchAddressGeoplateforme, type AddressSuggestion, type SearchAddress } from '@/lib/listings/addressSearch';
import type { uploadListingFile } from '@/lib/listings/uploadListingFile';
import type { prepareListingFile } from '@/lib/listings/compressImage';
import type { Listing, ListingInput } from '@/lib/types/listings';
import { ListingFileField } from '@/components/listings/ListingFileField';
import { OpeningHoursEditor } from '@/components/listings/OpeningHoursEditor';
import { RatingsEditor } from '@/components/listings/RatingsEditor';

const inputClass = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-[#FF6B35]/20 disabled:bg-gray-50 disabled:text-gray-500';
const TYPE_LABELS: Record<EstablishmentType, string> = { restaurant: 'Restaurant', bar: 'Bar', hybrid: 'Restaurant et bar' };

function cuisineLabel(c: (typeof CUISINES)[number]): string {
  return CUISINE_LABELS[c];
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4 sm:p-5 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        {hint && <p className="text-xs text-gray-400 mt-0.5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function TextField({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  inputMode,
  autoComplete = 'off',
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  inputMode?: 'text' | 'tel' | 'email' | 'url';
  autoComplete?: string;
  /** Aide affichée sous le champ, reliée par aria-describedby. */
  hint?: string;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-xs font-medium text-gray-600 mb-1.5">{label}</label>
      <input
        id={id}
        type={type}
        value={value}
        inputMode={inputMode}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-describedby={hint ? hintId : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      />
      {hint && <p id={hintId} className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

/**
 * Saisie d'une fiche non partenaire (création ou modification). Les règles sont celles de
 * validateListingInput (puis de la base) : nom, adresse choisie dans les suggestions de la
 * Géoplateforme (position) obligatoires ; téléphone facultatif (certains restaurants n'en ont
 * pas), vérifié s'il est rempli ; liens https. Photos et carte : déposées
 * seulement une fois la fiche créée (`restaurantId`). `readOnly` : fiche qui n'est plus `listed`.
 */
export function ListingForm({
  initial,
  restaurantId,
  readOnly,
  onSubmit,
  searchAddress = searchAddressGeoplateforme,
  upload,
  prepare,
  submitLabel = 'Enregistrer',
}: {
  initial?: Listing;
  restaurantId?: string;
  readOnly?: boolean;
  /** Lève une Error au message en français : affichée sous le bouton. */
  onSubmit: (input: ListingInput) => unknown;
  searchAddress?: SearchAddress;
  upload?: typeof uploadListingFile;
  /** Réduction d'une image avant l'envoi (défaut : prepareListingFile). */
  prepare?: typeof prepareListingFile;
  submitLabel?: string;
}) {
  const [values, setValues] = useState<ListingFormValues>(() => (initial ? listingToFormValues(initial) : emptyListingFormValues()));
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [addressNote, setAddressNote] = useState('');
  const searchSeq = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addressId = useId();
  const suggestionsId = useId();
  const typeId = useId();

  useEffect(() => () => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
  }, []);

  const set = <K extends keyof ListingFormValues>(key: K, v: ListingFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: v }));

  const onAddressChange = (text: string) => {
    // Adresse modifiée : l'ancienne position ne vaut plus, il faut choisir une suggestion.
    setValues((prev) => ({ ...prev, address: text, latitude: null, longitude: null }));
    setAddressNote('');
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const seq = ++searchSeq.current;
    if (text.trim().length < ADDRESS_MIN_LENGTH) {
      setSuggestions([]);
      return;
    }
    searchTimer.current = setTimeout(async () => {
      try {
        const found = await searchAddress(text);
        if (seq !== searchSeq.current) return;
        setSuggestions(found);
        if (found.length === 0) setAddressNote('Aucune adresse trouvée.');
      } catch {
        if (seq !== searchSeq.current) return;
        setSuggestions([]);
        setAddressNote('Suggestions d’adresse indisponibles. Réessayez dans un instant.');
      }
    }, 300);
  };

  const pickAddress = (s: AddressSuggestion) => {
    searchSeq.current++;
    setSuggestions([]);
    setAddressNote('');
    setValues((prev) => ({
      ...prev,
      address: s.label,
      latitude: s.latitude,
      longitude: s.longitude,
      // Quartier saisi à la main : gardé. Sinon celui de la suggestion (changement
      // d'arrondissement) ; une adresse sans arrondissement efface un quartier pris d'une suggestion.
      ...(prev.districtSource === 'manual'
        ? {}
        : s.district
          ? { district: s.district, districtSource: 'suggestion' as const }
          : prev.districtSource === 'suggestion' ? { district: '' } : {}),
    }));
  };

  const toggleCuisine = (c: string, checked: boolean) =>
    set('cuisines', checked ? [...values.cuisines, c] : values.cuisines.filter((x) => x !== c));
  const otherCuisines = values.cuisines.filter((c) => !(CUISINES as readonly string[]).includes(c));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || pending) return;
    const input = formValuesToInput(values, {
      id: restaurantId,
      initialOpeningHours: initial?.opening_hours ?? null,
    });
    const check = validateListingInput(input);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setError('');
    setPending(true);
    try {
      await onSubmit(input);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enregistrement impossible. Réessayez.');
    } finally {
      setPending(false);
    }
  };

  const extraPhotos = values.photoUrls;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <fieldset disabled={readOnly} className="space-y-4 min-w-0">
        <Section title="Identité">
          {initial?.listing_ref && (
            <p className="text-xs text-gray-500">Référence d’import : <span className="font-mono">{initial.listing_ref}</span></p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextField label="Nom" value={values.name} onChange={(v) => set('name', v)} />
            <div>
              <label htmlFor={typeId} className="block text-xs font-medium text-gray-600 mb-1.5">Type</label>
              <select
                id={typeId}
                value={values.establishmentType}
                onChange={(e) => set('establishmentType', e.target.value as EstablishmentType)}
                className={inputClass}
              >
                {(Object.keys(TYPE_LABELS) as EstablishmentType[]).map((t) => (
                  <option key={t} value={t}>{TYPE_LABELS[t]}</option>
                ))}
              </select>
            </div>
          </div>
          <fieldset className="min-w-0">
            <legend className="text-xs font-medium text-gray-600 mb-2">Cuisines</legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-1.5">
              {CUISINES.map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={values.cuisines.includes(c)}
                    onChange={(e) => toggleCuisine(c, e.target.checked)}
                    className="accent-[#FF6B35]"
                  />
                  {cuisineLabel(c)}
                </label>
              ))}
            </div>
            {otherCuisines.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <span className="text-xs text-gray-400">Précisions gardées :</span>
                {otherCuisines.map((c) => (
                  <span key={c} className="inline-flex items-center gap-1 px-2 py-0.5 text-xs text-gray-700 bg-gray-100 rounded-md">
                    {c}
                    {!readOnly && (
                      <button
                        type="button"
                        aria-label={`Retirer la cuisine ${c}`}
                        onClick={() => toggleCuisine(c, false)}
                        className="text-gray-400 hover:text-red-600"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </fieldset>
        </Section>

        <Section title="Adresse" hint="Choisissez l’adresse dans la liste : sa position place la fiche sur la carte.">
          <div className="relative">
            <label htmlFor={addressId} className="block text-xs font-medium text-gray-600 mb-1.5">Adresse</label>
            <input
              id={addressId}
              value={values.address}
              autoComplete="off"
              role="combobox"
              aria-expanded={suggestions.length > 0}
              aria-controls={suggestionsId}
              aria-autocomplete="list"
              onChange={(e) => onAddressChange(e.target.value)}
              className={inputClass}
              placeholder="12 rue du Gros-Horloge, Rouen"
            />
            {suggestions.length > 0 && (
              <ul
                id={suggestionsId}
                role="listbox"
                aria-label="Adresses proposées"
                className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-100 rounded-lg shadow-lg overflow-hidden"
              >
                {suggestions.map((s) => (
                  <li key={`${s.label}-${s.latitude}-${s.longitude}`} role="option" aria-selected={false}>
                    <button
                      type="button"
                      onClick={() => pickAddress(s)}
                      className="w-full flex items-center gap-2 text-left px-3 py-2 text-sm text-gray-700 hover:bg-orange-50"
                    >
                      <MapPin size={13} className="text-gray-400 flex-shrink-0" />
                      {s.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs mt-1.5 text-gray-400" aria-live="polite">
              {addressNote
                || (values.latitude !== null && values.longitude !== null
                  ? `Position : ${values.latitude.toFixed(5)}, ${values.longitude.toFixed(5)}`
                  : values.address.trim() ? 'Position inconnue : choisissez une adresse proposée.' : '')}
            </p>
          </div>
          <TextField
            label="Quartier"
            value={values.district}
            onChange={(v) => setValues((prev) => ({ ...prev, district: v, districtSource: 'manual' }))}
            placeholder="Vieux-Marché"
          />
        </Section>

        <Section title="Contact">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <TextField
              label="Téléphone"
              value={values.phone}
              onChange={(v) => set('phone', v)}
              type="tel"
              inputMode="tel"
              placeholder="02 35 00 00 00"
              hint="Laisser vide si le restaurant n'a pas de téléphone."
            />
            <TextField label="E-mail" value={values.email} onChange={(v) => set('email', v)} type="email" inputMode="email" />
            <TextField label="Site web" value={values.websiteUrl} onChange={(v) => set('websiteUrl', v)} type="url" inputMode="url" placeholder="https://" />
          </div>
        </Section>

        <Section title="Réseaux">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextField label="Instagram" value={values.instagramUrl} onChange={(v) => set('instagramUrl', v)} type="url" inputMode="url" placeholder="https://www.instagram.com/…" />
            <TextField label="Facebook" value={values.facebookUrl} onChange={(v) => set('facebookUrl', v)} type="url" inputMode="url" placeholder="https://www.facebook.com/…" />
            <TextField label="TikTok" value={values.tiktokUrl} onChange={(v) => set('tiktokUrl', v)} type="url" inputMode="url" placeholder="https://www.tiktok.com/@…" />
            <TextField label="Lien Google Maps" value={values.googleMapsUrl} onChange={(v) => set('googleMapsUrl', v)} type="url" inputMode="url" placeholder="https://maps.app.goo.gl/…" />
          </div>
        </Section>

        <Section
          title="Carte"
          hint="Dans l’App : la carte TheResto d’abord, sinon le fichier, sinon le lien."
        >
          {initial?.has_theresto_menu && (
            <p className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-lg px-3 py-2">Carte TheResto active.</p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextField label="Lien vers la carte" value={values.menuUrl} onChange={(v) => set('menuUrl', v)} type="url" inputMode="url" placeholder="https://" />
            <ListingFileField
              restaurantId={restaurantId}
              kind="menu"
              label="Fichier de la carte"
              value={values.menuFilePath}
              onChange={(v) => set('menuFilePath', v)}
              disabled={readOnly}
              upload={upload}
              prepare={prepare}
            />
          </div>
        </Section>

        <Section title="Photos" hint={`Une photo principale et ${MAX_EXTRA_PHOTOS} autres au plus.`}>
          <ListingFileField
            restaurantId={restaurantId}
            kind="photo"
            label="Photo principale"
            value={values.mainPhotoUrl}
            onChange={(v) => set('mainPhotoUrl', v)}
            disabled={readOnly}
            upload={upload}
            prepare={prepare}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {extraPhotos.map((url, i) => (
              <ListingFileField
                key={`${i}-${url}`}
                restaurantId={restaurantId}
                kind="photo"
                label={`Photo ${i + 2}`}
                value={url}
                onChange={(v) => set('photoUrls', v ? extraPhotos.map((x, k) => (k === i ? v : x)) : extraPhotos.filter((_, k) => k !== i))}
                disabled={readOnly}
                upload={upload}
                prepare={prepare}
              />
            ))}
            {restaurantId && !readOnly && extraPhotos.length < MAX_EXTRA_PHOTOS && (
              <ListingFileField
                key={`new-${extraPhotos.length}`}
                restaurantId={restaurantId}
                kind="photo"
                label="Ajouter une photo"
                value={null}
                onChange={(v) => v && set('photoUrls', [...extraPhotos, v])}
                upload={upload}
                prepare={prepare}
              />
            )}
          </div>
        </Section>

        <Section title="Horaires">
          <OpeningHoursEditor
            value={values.openingHours}
            onChange={(v) => setValues((prev) => ({ ...prev, openingHours: v, openingHoursTouched: true }))}
            disabled={readOnly}
          />
        </Section>

        <Section title="Notes" hint="Relevées à la main sur chaque site ; un relevé de plus de 6 mois est signalé.">
          <RatingsEditor value={values.ratings} onChange={(v) => set('ratings', v)} disabled={readOnly} />
        </Section>
      </fieldset>

      {!readOnly && (
        <div className="space-y-2">
          <button
            type="submit"
            disabled={pending}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#FF6B35] hover:bg-[#e85d2a] rounded-lg disabled:opacity-50"
          >
            {pending ? 'Enregistrement…' : submitLabel}
          </button>
          {error && (
            <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{error}</p>
          )}
        </div>
      )}
    </form>
  );
}
