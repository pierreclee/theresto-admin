// Fiche client de l'admin : cartes, dernières réservations (convives), détail à la demande,
// privatisation et conversation chargée seulement au clic.
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserDetailModal } from '@/components/users/UserDetailModal';
import type { AppUser, UserCrmProfile } from '@/lib/types/user';

const api = {
  getCrmProfile: jest.fn(),
  getBookingDetail: jest.fn(),
  getPrivatizationDetail: jest.fn(),
  getPrivatizationConversation: jest.fn(),
  getChatFileUrl: jest.fn(),
  moderateUser: jest.fn(),
};
jest.mock('@/lib/api/users', () => ({ usersApi: new Proxy({}, { get: (_t, k: string) => api[k as keyof typeof api] }) }));
jest.mock('@/components/shared/Toaster', () => ({ useToast: () => jest.fn() }));
jest.mock('@/components/restaurants/InviteRestaurantModal', () => ({ InviteRestaurantModal: () => null }));

const user: AppUser = {
  id: 'u1', email: 'client@exemple.fr', name: 'Alice Client', roles: ['customer'],
  loyaltyPoints: 0, lifetimePoints: 0, moderationStatus: 'active', restaurantId: 'r9',
};

const profile: UserCrmProfile = {
  user,
  stats: {
    totalBookings: 12, completedBookings: 6, noShowBookings: 2, cancelledBookings: 3, refusedBookings: 1,
    upcomingBookings: 0, arrivalRate: 75, totalSpent: 60.5,
  },
  recentBookings: [{
    id: 'b1', restaurantId: 'r1', restaurantName: 'Chez Paul', bookingDate: '2026-11-20', bookingTime: '19:30',
    numberOfGuests: 4, reservationType: 'tableReservation', status: 'refused', autoCloseReason: 'pending_expired',
    totalAmount: null, paidAmount: null, paymentStatus: null,
  }],
  favoriteRestaurants: [{ restaurantId: 'r1', restaurantName: 'Chez Paul', bookingCount: 6 }],
  privatizations: [{
    id: 'p1', restaurantId: 'r2', restaurantName: 'Le Rouennais', date: '2026-12-15T11:00:00Z', startTime: '19:00',
    endTime: '23:00', guestCount: 30, formulaName: 'Cocktail', status: 'confirmed', totalPrice: 1200,
  }],
  reviews: [{
    id: 'rv1', restaurantId: 'r1', restaurantName: 'Chez Paul', rating: 4, comment: 'Très bon', reply: 'Merci !',
    repliedAt: null, isHidden: true, reportedCount: 2, createdAt: '2026-11-21T10:00:00Z',
  }],
};

function renderModal() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <UserDetailModal user={user} onClose={jest.fn()} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  api.getCrmProfile.mockResolvedValue(profile);
});

describe('UserDetailModal', () => {
  it('cartes, convives, statut auto-clôturé, favoris et avis', async () => {
    renderModal();
    expect(await screen.findByText('12')).toBeInTheDocument();
    expect(screen.getByText('75 %')).toBeInTheDocument();
    expect(screen.getByText(/60,50/)).toBeInTheDocument();
    expect(screen.getByText(/4 convives/)).toBeInTheDocument();
    expect(screen.getByText('Non confirmée')).toBeInTheDocument();
    expect(screen.getByText('6 visites')).toBeInTheDocument();
    expect(screen.getByText('Très bon')).toBeInTheDocument();
    expect(screen.getByText('Merci !')).toBeInTheDocument();
    expect(screen.getByText('Masqué')).toBeInTheDocument();
    expect(screen.getByText(/2 signalements/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Note 4 sur 5' })).toBeInTheDocument();
    expect(screen.getByText('Taux d’arrivée').parentElement).toHaveAttribute('title', expect.stringMatching(/réputées honorées/));
    expect(screen.getByText('Dépensé').parentElement).toHaveAttribute('title', expect.stringMatching(/hors privatisations et parts d’invité/));
    expect(api.getBookingDetail).not.toHaveBeenCalled();
    expect(api.getPrivatizationDetail).not.toHaveBeenCalled();
  });

  it('listes illisibles : « Illisible », jamais « Aucune réservation »', async () => {
    api.getCrmProfile.mockResolvedValue({ ...profile, recentBookings: null, reviews: null, privatizations: null, favoriteRestaurants: null });
    renderModal();
    expect(await screen.findAllByText('Illisible pour le moment.')).toHaveLength(4);
    expect(screen.queryByText(/Aucune réservation/)).not.toBeInTheDocument();
    expect(screen.queryByText('Aucun avis.')).not.toBeInTheDocument();
  });

  it('taux d arrivée inconnu : « — »', async () => {
    api.getCrmProfile.mockResolvedValue({ ...profile, stats: { ...profile.stats, arrivalRate: null } });
    renderModal();
    expect(await screen.findByText('Taux d’arrivée')).toBeInTheDocument();
    expect(screen.getByText('Taux d’arrivée').previousSibling).toHaveTextContent('—');
  });

  it('clic sur une réservation : détail chargé à la demande', async () => {
    api.getBookingDetail.mockResolvedValue({
      ...profile.recentBookings[0], bookingSource: 'widget', cancelledBy: 'system', cancellationReason: null,
      refusalReason: null, autoClosedAt: '2026-11-20T22:00:00Z', specialRequests: 'Chaise haute', specialOccasion: null,
      tablePreferences: null, tableLabel: 'T4', assignedTableCount: 1, actualArrivalTime: null, durationMinutes: 90,
      paymentMethod: 'stripe', paidAt: null, previouslyPaidAmount: null, serviceFeeAmount: null, refundAmount: 5,
      refundStatus: 'requires_action', requiresDeposit: false, depositAmount: null, depositStatus: 'none', depositAuthorizedAt: null,
      globalDiscount: null, couponCode: null, marketingDiscountAmount: null, isSplitBill: false,
      createdAt: '2026-11-18T10:00:00Z',
      orderItems: [{ id: 'o1', name: 'Plat du jour', quantity: 2, price: 18, originalPrice: null, discountType: null, discountValue: null, paymentStatus: 'unpaid', isPreOrdered: false }],
      guests: [{ name: 'Ami', status: 'paid', paymentStatus: 'paid', amountPaid: 12 }],
    });
    renderModal();
    fireEvent.click(await screen.findByRole('button', { name: /Chez Paul.*4 convives/ }));
    const dialog = await screen.findByRole('dialog');
    expect(api.getBookingDetail).toHaveBeenCalledWith('u1', 'b1');
    expect(await within(dialog).findByText('Widget')).toBeInTheDocument();
    expect(within(dialog).getByText('Chaise haute')).toBeInTheDocument();
    expect(within(dialog).getByText('2 × Plat du jour')).toBeInTheDocument();
    expect(within(dialog).getByText('Ami')).toBeInTheDocument();
    expect(within(dialog).getByText('Demande non confirmée avant la fin du service')).toBeInTheDocument();
    // Statut « refused » : « Refusée par », libellés français des statuts bruts.
    expect(within(dialog).getByText('Refusée par')).toBeInTheDocument();
    expect(within(dialog).getByText('TheResto (automatique)')).toBeInTheDocument();
    expect(within(dialog).getByText('Paiement en ligne')).toBeInTheDocument();
    expect(within(dialog).getByText('Coordonnées bancaires demandées au client')).toBeInTheDocument();
    expect(within(dialog).queryByText('requires_action')).not.toBeInTheDocument();
  });

  it('privatisation : détail au clic, conversation seulement sur « Afficher la conversation »', async () => {
    api.getPrivatizationDetail.mockResolvedValue({
      ...profile.privatizations[0], occasionType: 'birthday', specialRequests: null, isFullVenue: true,
      formulaPrice: 40, formula: { name: 'Cocktail', description: 'Pièces salées', type: 'menuFixe', pricePerPerson: 40 },
      quoteVersion: 2, quoteAccepted: true, quoteAcceptedAt: null, quoteSignedAt: '2026-11-10T10:00:00Z',
      quoteLines: [{ description: 'Cocktail', quantity: 30, unitPrice: 40, vatRate: 10 }],
      quotePdfUrl: 'https://x/storage/v1/object/public/chat-files/chat_attachments/c/devis.pdf', signedQuotePdfUrl: null,
      paymentType: 'deposit', depositAmount: 300, paidAmount: 300, refundedAmount: 0, remainingAmount: 900,
      balanceDueDate: null, cancelledAt: null, cancelledBy: null, createdAt: null, hasChat: true,
      quoteVersions: [], payments: [], refunds: [],
    });
    api.getPrivatizationConversation.mockResolvedValue({
      messages: [{ id: 'm1', sender: 'client', content: 'Bonjour', createdAt: null, attachmentUrl: null, attachmentName: null, attachmentType: null }],
      truncated: true,
    });
    api.getChatFileUrl.mockResolvedValue('https://signed');
    const tab = { opener: {}, location: { href: '' }, close: jest.fn() };
    jest.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);

    renderModal();
    fireEvent.click(await screen.findByRole('button', { name: /Le Rouennais/ }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Pièces salées')).toBeInTheDocument();
    expect(within(dialog).getByText('Anniversaire')).toBeInTheDocument();
    expect(api.getPrivatizationConversation).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Afficher la conversation' }));
    expect(await within(dialog).findByText('Bonjour')).toBeInTheDocument();
    expect(api.getPrivatizationConversation).toHaveBeenCalledWith('u1', 'p1');
    expect(within(dialog).getByText('Seuls les 500 derniers messages sont affichés.')).toBeInTheDocument();

    // PDF : lien signé demandé au clic, jamais l'URL enregistrée ouverte telle quelle.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Devis (PDF)' }));
    await waitFor(() => expect(tab.location.href).toBe('https://signed'));
    expect(api.getChatFileUrl).toHaveBeenCalledWith('u1', 'p1', 'https://x/storage/v1/object/public/chat-files/chat_attachments/c/devis.pdf');
    expect(window.open).not.toHaveBeenCalledWith(expect.stringContaining('chat-files'), expect.anything());
  });
});
