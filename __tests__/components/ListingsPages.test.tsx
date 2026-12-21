import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Listing } from '@/lib/types/listings';

// Pages « Fiches non partenaires » : liste (onglets, filtre de la cloche `?filtre=notes`,
// classement d'audience), fiche (lecture seule hors `listed`, retrait avec code TOTP).

const listingsHook = jest.fn();
const listingHook = jest.fn();
const staleHook = jest.fn();
const rankingHook = jest.fn();
const delist = jest.fn();
const saveListing = jest.fn();
const push = jest.fn();
let searchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
  usePathname: () => '/listings',
  useRouter: () => ({ push, replace: jest.fn() }),
}));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
jest.mock('@/lib/supabase/client', () => ({ getClientEnvironment: () => 'staging', createClient: jest.fn() }));
jest.mock('@/lib/listings/uploadListingFile', () => ({ uploadListingFile: jest.fn(), LISTING_FILE_BUCKETS: {} }));
jest.mock('@/components/listings/ListingAudiencePanel', () => ({
  ListingAudiencePanel: ({ canShareLink }: { canShareLink: boolean }) => <div>Audience (lien : {String(canShareLink)})</div>,
}));
jest.mock('@/lib/hooks/useListings', () => ({
  useListings: (...args: unknown[]) => listingsHook(...args),
  useListing: (...args: unknown[]) => listingHook(...args),
  useStaleListingRatings: () => staleHook(),
  useAudienceRanking: (...args: unknown[]) => rankingHook(...args),
  useSaveListing: () => ({ mutateAsync: saveListing }),
  useDelistListing: () => ({ mutateAsync: delist }),
  useReleaseClaimedListing: () => ({ mutateAsync: jest.fn() }),
  useRefreshListing: () => jest.fn(),
}));
const notificationsHook = jest.fn();
jest.mock('@/lib/hooks/useNotifications', () => ({ useNotifications: () => notificationsHook() }));
jest.mock('@/components/listings/MergeListingModal', () => ({
  MergeListingModal: ({ listing }: { listing: { id: string } }) => <div data-testid="merge">{listing.id}</div>,
}));
jest.mock('@/components/listings/ListingMenuImport', () => ({
  ListingMenuImport: ({ restaurantId, hasTheRestoMenu }: { restaurantId: string; hasTheRestoMenu: boolean }) => (
    <div data-testid="menu-import">{restaurantId}|{String(hasTheRestoMenu)}</div>
  ),
}));
jest.mock('@/components/listings/InviteListingOwner', () => ({
  InviteListingOwner: ({ listing }: { listing: { id: string; name: string } }) => <div data-testid="invite">{listing.id}|{listing.name}</div>,
}));


import ListingsPage from '@/app/listings/page';
import ListingDetailPage from '@/app/listings/[id]/page';

const RID = '11111111-2222-4333-8444-555555555555';
const OTHER = '22222222-2222-4333-8444-555555555555';

function listing(over: Partial<Listing> = {}): Listing {
  return {
    id: RID, name: 'Le Petit Bouchon', slug: 'le-petit-bouchon', address: '12 Rue du Gros Horloge 76000 Rouen',
    latitude: 49.44, longitude: 1.09, phone_number: '+33235000001', email: null, website_url: null,
    instagram_url: null, facebook_url: null, social_media: null, google_maps_url: null, menu_url: null,
    menu_file_path: null, main_photo_url: null, photo_urls: [], cuisine_types: [], establishment_type: 'restaurant',
    district: 'Vieux-Marché', opening_hours: null, external_ratings: [], listing_ref: 'R-1', listing_source: 'manuel',
    approval_status: 'listed', listed_at: null, delisted_at: null, has_theresto_menu: false, ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  searchParams = new URLSearchParams();
  listingsHook.mockReturnValue({ data: [], isPending: false, error: null });
  staleHook.mockReturnValue({ data: [], isPending: false, error: null });
  rankingHook.mockReturnValue({ data: [], isPending: false, error: null });
  notificationsHook.mockReturnValue({ data: undefined });
});

describe('liste des fiches', () => {
  it('onglets de statut, colonnes carte et notes, ouverture de la fiche', () => {
    listingsHook.mockReturnValue({
      data: [
        listing({ has_theresto_menu: true, external_ratings: [{ source: 'google', rating: 4, count: 3, url: 'https://maps.app.goo.gl/x', captured_at: '2020-01-01' }] }),
        listing({ id: OTHER, name: 'Chez Lise', menu_url: 'https://chezlise.fr/carte', listing_source: 'csv' }),
      ],
      isPending: false,
      error: null,
    });
    render(<ListingsPage />);
    expect(listingsHook).toHaveBeenLastCalledWith('listed', '');
    expect(screen.getByText('TheResto')).toBeInTheDocument();
    expect(screen.getByText('Lien')).toBeInTheDocument();
    expect(screen.getAllByText('02 35 00 00 01')).toHaveLength(2);
    expect(screen.getByTitle('Relevé de plus de 6 mois')).toHaveClass('text-orange-600');
    expect(screen.getByRole('link', { name: /Importer un CSV/ })).toHaveAttribute('href', '/listings/import');
    expect(screen.getByRole('link', { name: /Nouvelle fiche/ })).toHaveAttribute('href', '/listings/new');
    fireEvent.click(screen.getByText('Chez Lise'));
    expect(push).toHaveBeenCalledWith(`/listings/${OTHER}`);
    fireEvent.click(screen.getByRole('tab', { name: 'Retirées' }));
    expect(listingsHook).toHaveBeenLastCalledWith('delisted', '');
  });

  it('lien « Demandes de retrait » : nombre pris dans la cloche (somme des count listing_removal)', () => {
    notificationsHook.mockReturnValue({
      data: { items: [
        { kind: 'listing_removal', count: 2 }, { kind: 'listing_removal', count: 1 }, { kind: 'access_request', count: 5 },
      ] },
    });
    render(<ListingsPage />);
    expect(screen.getByRole('link', { name: /Demandes de retrait \(3\)/ })).toHaveAttribute('href', '/listings/removals');
  });

  it('cloche coupée ou en erreur : lien sans nombre', () => {
    render(<ListingsPage />);
    expect(screen.getByRole('link', { name: /Demandes de retrait/ }).textContent).toBe('Demandes de retrait');
  });

  it('recherche par nom transmise après une courte pause', () => {
    jest.useFakeTimers();
    try {
      render(<ListingsPage />);
      fireEvent.change(screen.getByLabelText('Rechercher par nom'), { target: { value: ' bouchon ' } });
      act(() => { jest.advanceTimersByTime(350); });
      expect(listingsHook).toHaveBeenLastCalledWith('listed', 'bouchon');
    } finally {
      jest.useRealTimers();
    }
  });

  it('?filtre=notes : lignes de listing_ratings_stale telles quelles, sans lire la liste', () => {
    searchParams = new URLSearchParams('filtre=notes');
    staleHook.mockReturnValue({ data: [{ restaurant_id: OTHER, name: 'Chez Lise', oldest_captured_at: '2025-01-01', ratings: [] }], isPending: false, error: null });
    render(<ListingsPage />);
    expect(listingsHook).not.toHaveBeenCalled();
    expect(screen.getByText('Chez Lise')).toBeInTheDocument();
    expect(screen.getByText('1 janv. 2025')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Chez Lise'));
    expect(push).toHaveBeenCalledWith(`/listings/${OTHER}`);
    expect(screen.getByRole('link', { name: 'Voir toutes les fiches' })).toHaveAttribute('href', '/listings');
  });

  it('onglet Audience : classement par période', () => {
    rankingHook.mockReturnValue({
      data: [{ restaurant_id: RID, name: 'Le Petit Bouchon', district: null, views: 1234, impressions: 10, calls: 2, menu: 1 }],
      isPending: false,
      error: null,
    });
    render(<ListingsPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Audience' }));
    expect(rankingHook).toHaveBeenLastCalledWith(30);
    expect(screen.getByText(/1\s234/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '365 jours' }));
    expect(rankingHook).toHaveBeenLastCalledWith(365);
  });
});

describe('fiche', () => {
  const page = () => render(<ListingDetailPage params={Promise.resolve({ id: RID })} />);

  it('fiche en ligne : lien vers l’App, formulaire modifiable, retrait avec code TOTP', async () => {
    listingHook.mockReturnValue({ data: { listing: listing(), claims: [] }, isPending: false, error: null });
    delist.mockResolvedValue(null);
    await act(async () => { page(); });
    expect(await screen.findByRole('link', { name: /Voir dans l’App/ }))
      .toHaveAttribute('href', 'https://staging.theresto-client.pages.dev/r/le-petit-bouchon');
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeInTheDocument();
    expect(screen.getByText('Audience (lien : true)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retirer la fiche/ }));
    fireEvent.change(screen.getByPlaceholderText('000000'), { target: { value: '123456' } });
    const buttons = screen.getAllByRole('button', { name: 'Retirer la fiche' });
    await act(async () => { fireEvent.click(buttons[buttons.length - 1]); });
    await waitFor(() => expect(delist).toHaveBeenCalledWith({ id: RID, totpCode: '123456' }));
  });

  it('fiche réclamée : lecture seule, « Rendre à la liste », demandes rattachées', async () => {
    listingHook.mockReturnValue({
      data: {
        listing: listing({ approval_status: 'pending_admin_review' }),
        claims: [{ id: 'q1', status: 'invited', created_at: '2026-12-01T10:00:00Z', restaurant_name: 'Le Petit Bouchon', city: 'Rouen' }],
      },
      isPending: false, error: null,
    });
    await act(async () => { page(); });
    expect(await screen.findByText(/Cette fiche n’est plus modifiable/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nom')).toBeDisabled();
    expect(screen.getByRole('button', { name: /Rendre à la liste/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Retirer la fiche/ })).not.toBeInTheDocument();
    expect(screen.getByText('Invitée')).toBeInTheDocument();
    expect(screen.getByText('Rouen')).toBeInTheDocument();
    expect(screen.getByText('Audience (lien : false)')).toBeInTheDocument();
  });

  it('formulaire remonté seulement après une sauvegarde faite ici, jamais sur une autre relecture', async () => {
    listingHook.mockReturnValue({ data: { listing: listing(), claims: [] }, isPending: false, error: null });
    let view: ReturnType<typeof render> | undefined;
    await act(async () => { view = page(); });
    fireEvent.change(await screen.findByLabelText('Nom'), { target: { value: 'Saisie en cours' } });
    // Relecture (autre onglet, retour du réseau…) : la saisie reste.
    listingHook.mockReturnValue({ data: { listing: listing({ name: 'Relu ailleurs' }), claims: [] }, isPending: false, error: null });
    await act(async () => { view!.rerender(<ListingDetailPage params={Promise.resolve({ id: RID })} />); });
    expect(screen.getByLabelText('Nom')).toHaveValue('Saisie en cours');
    // Sauvegarde : la mutation rend la main après la relecture, le formulaire reprend la valeur du serveur.
    saveListing.mockImplementation(async () => {
      listingHook.mockReturnValue({ data: { listing: listing({ name: 'Saisie en cours enregistrée' }), claims: [] }, isPending: false, error: null });
      return { id: RID };
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' })); });
    await waitFor(() => expect(screen.getByLabelText('Nom')).toHaveValue('Saisie en cours enregistrée'));
  });

  it('fiche en ligne : inviter (fiche liée) et fusionner ouvrent leur fenêtre', async () => {
    listingHook.mockReturnValue({ data: { listing: listing(), claims: [] }, isPending: false, error: null });
    await act(async () => { page(); });
    fireEvent.click(await screen.findByRole('button', { name: /Inviter le restaurateur/ }));
    expect(screen.getByTestId('invite').textContent).toBe(`${RID}|Le Petit Bouchon`);
    fireEvent.click(screen.getByRole('button', { name: /Fusionner avec un restaurant partenaire/ }));
    expect(screen.getByTestId('merge').textContent).toBe(RID);
    expect(screen.getByTestId('menu-import').textContent).toBe(`${RID}|false`);
  });

  it('note relevée il y a plus de 6 mois : « mettre à jour » vers la page de la note', async () => {
    listingHook.mockReturnValue({
      data: {
        listing: listing({ external_ratings: [{ source: 'google', rating: 4.5, count: 10, url: 'https://maps.app.goo.gl/x', captured_at: '2020-01-01' }] }),
        claims: [],
      },
      isPending: false, error: null,
    });
    await act(async () => { page(); });
    const link = await screen.findByRole('link', { name: /mettre à jour/ });
    expect(link).toHaveAttribute('href', 'https://maps.app.goo.gl/x');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByText(/Relevé il y a \d+ mois/)).toBeInTheDocument();
  });

  it('demande rattachée en attente : « Inviter depuis les demandes » ; aucun lien pour un autre statut', async () => {
    listingHook.mockReturnValue({
      data: {
        listing: listing(),
        claims: [
          { id: 'q1', status: 'pending', created_at: '2026-12-01T10:00:00Z', restaurant_name: 'A', city: 'Rouen' },
          { id: 'q2', status: 'declined', created_at: '2026-11-01T10:00:00Z', restaurant_name: 'B', city: 'Rouen' },
        ],
      },
      isPending: false, error: null,
    });
    await act(async () => { page(); });
    const links = await screen.findAllByRole('link', { name: 'Inviter depuis les demandes' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/access-requests');
  });

  it('fiche réclamée : ni invitation ni fusion', async () => {
    listingHook.mockReturnValue({ data: { listing: listing({ approval_status: 'pending' }), claims: [] }, isPending: false, error: null });
    await act(async () => { page(); });
    await screen.findByText(/Cette fiche n’est plus modifiable/);
    expect(screen.queryByRole('button', { name: /Inviter le restaurateur/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Fusionner/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('menu-import')).not.toBeInTheDocument();
  });

  it('fiche retirée : ni App ni audience', async () => {
    listingHook.mockReturnValue({
      data: { listing: listing({ approval_status: 'delisted', delisted_at: '2026-12-01T10:00:00Z' }), claims: [] },
      isPending: false, error: null,
    });
    await act(async () => { page(); });
    expect(await screen.findByText('Retirée')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Voir dans l’App/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Audience/)).not.toBeInTheDocument();
    // Les demandes de retrait d'une fiche retirée restent accessibles (« Retirer » les clôt).
    expect(screen.getByRole('link', { name: 'Demandes de retrait de cette fiche' })).toHaveAttribute('href', `/listings/removals?fiche=${RID}`);
  });
});
