// Formats de la fiche client (dates à l'heure de Paris, montants en euros).

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Jour (AAAA-MM-JJ, lu tel quel) ou instant ISO (heure de Paris) ; « — » si absent. */
export function formatDay(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(DATE_ONLY.test(v) ? `${v}T12:00:00Z` : v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: DATE_ONLY.test(v) ? 'UTC' : 'Europe/Paris',
  });
}

/** Date et heure d'un instant ISO, heure de Paris. */
export function formatDateTime(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('fr-FR', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris',
  });
}

export function formatEuro(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}
