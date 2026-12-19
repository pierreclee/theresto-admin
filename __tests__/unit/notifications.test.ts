/**
 * Cloche : titres et ancienneté des sortes des fiches non partenaires (listing_removal,
 * listing_ratings_stale ; contrat docs/features/admin-notifications.md du dépôt theresto_app).
 */
import { notificationTitle, notificationWhen, safeHref } from '@/lib/utils/notifications';

const base = { subkind: null, severity: 'warning', count: 1, dueAt: null } as const;

describe('notificationTitle : fiches non partenaires', () => {
  it('demandes de retrait d’une fiche : singulier et pluriel', () => {
    expect(notificationTitle({ ...base, kind: 'listing_removal', count: 1 })).toBe('1 demande de retrait de fiche');
    expect(notificationTitle({ ...base, kind: 'listing_removal', count: 3 })).toBe('3 demandes de retrait de fiche');
  });

  it('notes à mettre à jour : singulier et pluriel', () => {
    expect(notificationTitle({ ...base, kind: 'listing_ratings_stale', severity: 'info', count: 1 }))
      .toBe('1 fiche aux notes à mettre à jour');
    expect(notificationTitle({ ...base, kind: 'listing_ratings_stale', severity: 'info', count: 2 }))
      .toBe('2 fiches aux notes à mettre à jour');
  });

  it('une sorte inconnue garde le titre générique', () => {
    expect(notificationTitle({ ...base, kind: 'sorte_future' })).toBe('Élément à traiter');
  });
});

describe('notificationWhen : fiches non partenaires', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  it('retrait : date de la demande la plus récente, dite comme telle', () => {
    expect(notificationWhen({ kind: 'listing_removal', occurredAt: '2026-12-17T12:00:00Z' }, now))
      .toBe('dernière demande avant-hier');
  });
  it('notes : relevé le plus ancien', () => {
    expect(notificationWhen({ kind: 'listing_ratings_stale', occurredAt: '2026-12-12T12:00:00Z' }, now))
      .toBe('relevé le plus ancien il y a 7 jours');
  });
});

describe('liens de la base', () => {
  it('chemins des fiches gardés tels quels', () => {
    expect(safeHref('/listings/removals')).toBe('/listings/removals');
    expect(safeHref('/listings?filtre=notes')).toBe('/listings?filtre=notes');
  });
});
