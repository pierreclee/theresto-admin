/**
 * Garde-fou de la fiche client : les colonnes lues ne contiennent jamais de coordonnées
 * (réservation, organisateur), d'identifiant Stripe ni de trace de signature.
 */
import {
  BOOKING_DETAIL_COLUMNS, BOOKING_LIST_COLUMNS, PRIVATIZATION_DETAIL_COLUMNS, PRIVATIZATION_LIST_COLUMNS,
  QUOTE_VERSION_COLUMNS, REVIEW_COLUMNS,
} from '@/lib/utils/userCrm';

const FORBIDDEN_COLUMNS =
  /customer_phone|customer_email|stripe_|organizer_email|organizer_phone|signer_ip|signature_audit/;

describe('colonnes de la fiche client', () => {
  it.each([
    ['BOOKING_LIST_COLUMNS', BOOKING_LIST_COLUMNS],
    ['BOOKING_DETAIL_COLUMNS', BOOKING_DETAIL_COLUMNS],
    ['PRIVATIZATION_LIST_COLUMNS', PRIVATIZATION_LIST_COLUMNS],
    ['PRIVATIZATION_DETAIL_COLUMNS', PRIVATIZATION_DETAIL_COLUMNS],
    ['QUOTE_VERSION_COLUMNS', QUOTE_VERSION_COLUMNS],
    ['REVIEW_COLUMNS', REVIEW_COLUMNS],
  ])('%s sans colonne interdite', (_name, columns) => {
    expect(columns).not.toMatch(FORBIDDEN_COLUMNS);
    expect(columns).not.toContain('*');
  });
});
