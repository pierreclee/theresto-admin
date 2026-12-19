import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AudienceSummary } from '@/lib/types/listings';

const audienceHook = jest.fn();
const createLink = jest.fn();

jest.mock('@/lib/hooks/useListings', () => ({
  useListingAudience: (...args: unknown[]) => audienceHook(...args),
  useCreateAudienceLink: () => ({ mutateAsync: createLink }),
}));

import { ListingAudiencePanel } from '@/components/listings/ListingAudiencePanel';

const RID = '11111111-2222-4333-8444-555555555555';
const zeros = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, 0]));

function summary(over: Partial<AudienceSummary> = {}): AudienceSummary {
  return {
    from: '2026-11-20', to: '2026-12-19', bucket: 'day',
    totals: { ...zeros(['page_view', 'call_click', 'menu_click']), list_impression: 30, map_impression: 12, page_view: 9, claim_request: 2 },
    byOrigin: { home: 5, search_name: 4, search_filter: 0, map: 0, offers: 0, direct: 0 },
    byPlatform: { android: 6, ios: 3, web: 0 },
    byMenuKind: { theresto: 0, file: 1, link: 0 },
    series: [{ start: '2026-12-18', impressions: 20, views: 4, calls: 0, menu: 0 }, { start: '2026-12-19', impressions: 22, views: 5, calls: 0, menu: 1 }],
    neighbourhood: { peers: 3, percentile: null, median: null },
    ...over,
  };
}

beforeEach(() => jest.clearAllMocks());

it('compteurs (apparitions = liste + carte, intérêt pour la réclamation), répartitions, quartier', () => {
  audienceHook.mockReturnValue({ data: summary(), isPending: false, error: null });
  render(<ListingAudiencePanel restaurantId={RID} />);
  expect(audienceHook).toHaveBeenLastCalledWith(RID, 30);
  expect(screen.getByText('Apparitions (liste et carte)').nextSibling).toHaveTextContent('42');
  expect(screen.getByText('Intérêt pour la réclamation').nextSibling).toHaveTextContent('2');
  expect(screen.getByText('Recherche par nom')).toBeInTheDocument();
  expect(screen.getByText('iPhone')).toBeInTheDocument();
  expect(screen.getByText(/Moins de 5 restaurants voisins/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: '365 jours' }));
  expect(audienceHook).toHaveBeenLastCalledWith(RID, 365);
});

it('comparaison au quartier avec médiane', () => {
  audienceHook.mockReturnValue({ data: summary({ neighbourhood: { peers: 12, percentile: 75, median: 8 } }), isPending: false, error: null });
  render(<ListingAudiencePanel restaurantId={RID} />);
  expect(screen.getByText(/Plus consultée que 75 % des 12 restaurants voisins/)).toHaveTextContent('médiane du quartier : 8 visite(s)');
});

it('lien de la page d’audience : code TOTP, URL et date d’expiration', async () => {
  audienceHook.mockReturnValue({ data: summary(), isPending: false, error: null });
  createLink.mockResolvedValue({ url: 'https://hub.theresto.fr/audience/abc', expiresAt: '2027-01-18T10:00:00Z' });
  render(<ListingAudiencePanel restaurantId={RID} />);
  fireEvent.click(screen.getByRole('button', { name: /Lien de la page d’audience/ }));
  fireEvent.change(screen.getByPlaceholderText('000000'), { target: { value: '654321' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Créer le lien' })); });
  await waitFor(() => expect(createLink).toHaveBeenCalledWith({ id: RID, totpCode: '654321' }));
  expect(screen.getByLabelText('Adresse du lien')).toHaveValue('https://hub.theresto.fr/audience/abc');
  expect(screen.getByText('Expire le 18 janvier 2027.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Copier/ })).toBeInTheDocument();
});

it('sans lien partageable (fiche réclamée) : pas de bouton', () => {
  audienceHook.mockReturnValue({ data: summary(), isPending: false, error: null });
  render(<ListingAudiencePanel restaurantId={RID} canShareLink={false} />);
  expect(screen.queryByRole('button', { name: /Lien de la page d’audience/ })).not.toBeInTheDocument();
});
