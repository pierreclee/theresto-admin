/**
 * @jest-environment node
 *
 * Fiche client de l'admin : statistiques exactes, réservations et privatisations du seul
 * compte, conversation et fichiers chat-files de la privatisation, journal avant lecture.
 */
const insert = jest.fn();
const createSignedUrl = jest.fn();
const storageFrom = jest.fn(() => ({ createSignedUrl }));
type Calls = unknown[][];
const tables: Record<string, unknown> = {};
const queries: { table: string; calls: Calls }[] = [];
function chain(table: string, calls: Calls = []): unknown {
  return new Proxy({}, {
    get: (_t, prop) => (prop === 'then'
      ? (resolve: (v: unknown) => unknown) => {
        queries.push({ table, calls });
        const r = tables[table];
        return Promise.resolve(typeof r === 'function' ? r(calls) : r).then(resolve);
      }
      : (...args: unknown[]) => chain(table, [...calls, [prop, ...args]])),
  });
}
const from = jest.fn((table: string) => (table === 'platform_logs' ? { insert } : chain(table)));
jest.mock('@/lib/supabase/server', () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: 'admin-1', email: 'admin@theresto.fr' }),
  createClient: jest.fn(),
  getAdminClient: jest.fn(async () => ({ from, storage: { from: storageFrom } })),
}));

import {
  getChatFileUrlAction, getCrmProfileAction, getPrivatizationConversationAction,
  getUserBookingDetailAction, getUserPrivatizationDetailAction,
} from '@/lib/actions/users';
import { arrivalRate, bookingStatusLabel, chatFileBelongsTo, chatFilePath, toCrmBooking } from '@/lib/utils/userCrm';

const CHAT = '11111111-2222-4333-8444-555555555555';
const OTHER_CHAT = '99999999-2222-4333-8444-555555555555';
const fileUrl = (path: string) => `https://x.supabase.co/storage/v1/object/public/chat-files/${path}`;
const eqOf = (calls: Calls, col: string) => calls.find(([m, c]) => m === 'eq' && c === col)?.[2];
const has = (calls: Calls, m: string) => calls.some(([x]) => x === m);

// Ordre des opérations : lectures et journal, pour vérifier que le journal précède la réponse.
let order: string[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  queries.length = 0;
  order = [];
  insert.mockImplementation(async () => { order.push('log'); return { error: null }; });
  createSignedUrl.mockImplementation(async () => { order.push('sign'); return { data: { signedUrl: 'https://signed' }, error: null }; });
  Object.assign(tables, {
    users: { data: { id: 'u1', email: 'client@exemple.fr', name: 'Client', roles: ['customer'] }, error: null },
    user_favorites: { data: [], error: null },
    reviews: { data: [], error: null },
    chats: { data: [{ id: CHAT }], error: null },
    privatization_quote_versions: { data: [], error: null },
    privatization_payments: { data: [], error: null },
    privatization_refunds: { data: [], error: null },
    event_formulas: { data: null, error: null },
    privatizations: (calls: Calls) => (has(calls, 'maybeSingle')
      ? { data: eqOf(calls, 'organizer_user_id') === 'u1' && eqOf(calls, 'id') === 'p1'
        ? { id: 'p1', organizer_user_id: 'u1', restaurant_id: 'r1', chat_id: CHAT, status: 'confirmed', total_price: 1200 }
        : null, error: null }
      : { data: [], error: null }),
    messages: { data: [], error: null },
    bookings: { data: [], error: null, count: 0 },
  });
});

describe('fiche : statistiques et dernières réservations', () => {
  it('comptes exacts par statut, taux d arrivée et dépensé ; réservations converties en camelCase', async () => {
    const counts: Record<string, number> = { completed: 6, noShow: 2, cancelled: 3, refused: 1 };
    tables.bookings = (calls: Calls) => {
      const sel = calls.find(([m]) => m === 'select');
      if ((sel?.[2] as { head?: boolean } | undefined)?.head) {
        if (has(calls, 'in')) return { count: 4, error: null };
        const st = eqOf(calls, 'status') as string | undefined;
        return { count: st ? counts[st] : 16, error: null };
      }
      if (eqOf(calls, 'payment_status') === 'paid') {
        return { data: [{ id: 'a', paid_amount: '40.50', refund_amount: null }, { id: 'b', paid_amount: 30, refund_amount: 10 }], error: null };
      }
      return {
        data: [{
          id: 'b1', restaurant_id: 'r1', restaurants: { name: 'Chez Paul' }, booking_date: '2026-11-20',
          booking_time: '19:30:00', number_of_guests: 4, reservation_type: 'tableReservation', status: 'refused',
          auto_close_reason: 'pending_expired', total_amount: '52.00', paid_amount: null, payment_status: null,
        }],
        error: null,
      };
    };
    const r = await getCrmProfileAction('u1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.stats).toEqual({
      totalBookings: 16, completedBookings: 6, noShowBookings: 2, cancelledBookings: 3, refusedBookings: 1,
      upcomingBookings: 4, arrivalRate: 75, totalSpent: 60.5,
    });
    expect(r.data.recentBookings).toEqual([{
      id: 'b1', restaurantId: 'r1', restaurantName: 'Chez Paul', bookingDate: '2026-11-20', bookingTime: '19:30',
      numberOfGuests: 4, reservationType: 'tableReservation', status: 'refused', autoCloseReason: 'pending_expired',
      totalAmount: 52, paidAmount: null, paymentStatus: null,
    }]);
    // Comptes en head: true (aucune ligne lue), toujours limités au compte.
    const heads = queries.filter((q) => q.table === 'bookings'
      && (q.calls.find(([m]) => m === 'select')?.[2] as { head?: boolean } | undefined)?.head);
    expect(heads).toHaveLength(6);
    for (const q of heads) expect(eqOf(q.calls, 'user_id')).toBe('u1');
    const list = queries.find((q) => q.table === 'bookings' && has(q.calls, 'limit'))!;
    expect(list.calls).toContainEqual(['order', 'booking_date', { ascending: false }]);
    expect(list.calls).toContainEqual(['order', 'booking_time', { ascending: false }]);
    expect(list.calls).toContainEqual(['limit', 10]);
  });

  it('compte illisible : null (« — »), jamais 0', async () => {
    tables.bookings = { data: null, error: { message: 'timeout' }, count: null };
    const r = await getCrmProfileAction('u1');
    expect(r.ok && r.data.stats).toEqual({
      totalBookings: null, completedBookings: null, noShowBookings: null, cancelledBookings: null,
      refusedBookings: null, upcomingBookings: null, arrivalRate: null, totalSpent: null,
    });
    expect(r.ok ? r.data.recentBookings : 'refus').toBeNull();
  });

  it('listes illisibles : null, jamais une liste vide', async () => {
    tables.reviews = { data: null, error: { message: 'boom' } };
    tables.privatizations = { data: null, error: { message: 'boom' } };
    const r = await getCrmProfileAction('u1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.reviews).toBeNull();
    expect(r.data.privatizations).toBeNull();
    expect(r.data.recentBookings).toEqual([]);
  });

  it('taux d arrivée : honorées / (honorées + no-show), null sans réservation terminée', () => {
    expect(arrivalRate(0, 0)).toBeNull();
    expect(arrivalRate(3, 0)).toBe(100);
    expect(arrivalRate(1, 2)).toBe(33);
    expect(arrivalRate(null, 2)).toBeNull();
  });

  it('libellés : tous les statuts, auto-clôture lue', () => {
    expect(bookingStatusLabel('refused', 'pending_expired')).toBe('Non confirmée');
    expect(bookingStatusLabel('refused', 'proposal_unanswered')).toBe('Non confirmée');
    expect(bookingStatusLabel('completed', 'service_ended')).toBe('Réputée honorée');
    for (const s of ['pending', 'confirmed', 'cancelled', 'refused', 'completed', 'incomplete', 'changeRequested', 'collectingOrders', 'noShow']) {
      expect(bookingStatusLabel(s, null)).not.toBe(s);
    }
    expect(toCrmBooking({ id: 'x', booking_time: null }).bookingTime).toBeNull();
  });
});

describe('détail d une réservation', () => {
  const row = {
    id: 'b1', user_id: 'u1', restaurant_id: 'r1', restaurants: [{ name: 'Chez Paul' }], status: 'cancelled',
    number_of_guests: 3, cancelled_by: 'restaurant', cancellation_reason: 'Fermeture exceptionnelle',
    global_discount: { type: 'percentage', value: 10, reason: 'Geste' }, coupon_code: 'BIENVENUE',
    guests: [{ name: 'Ami', email: 'ami@exemple.fr', status: 'paid', amountPaid: 12, paymentStatus: 'paid' },
      { name: 'Autre', email: 'autre@exemple.fr', status: 'invited', amountPaid: 0 }],
    booking_guests: [{ name: 'Ami', email: 'AMI@exemple.fr', status: 'paid', payment_status: 'paid', amount_paid: '12.00' }],
    order_items: [
      { id: 'o2', name: 'Dessert', quantity: 1, price: 8, created_at: '2026-11-20T19:00:00Z' },
      { id: 'o1', name: 'Plat', quantity: 2, price: '18.5', original_price: 20, discount_type: 'fixed', discount_value: 1.5, payment_status: 'paid', is_pre_ordered: true, created_at: '2026-11-20T18:00:00Z' },
    ],
    booking_table_assignments: [{ table_id: 't1' }],
  };

  it('vérifie que la réservation est au compte, journalise avant de renvoyer, convertit', async () => {
    tables.bookings = (calls: Calls) => ({
      data: eqOf(calls, 'user_id') === 'u1' && eqOf(calls, 'id') === 'b1' ? row : null, error: null,
    });
    const r = await getUserBookingDetailAction('u1', 'b1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      restaurantName: 'Chez Paul', numberOfGuests: 3, cancelledBy: 'restaurant',
      cancellationReason: 'Fermeture exceptionnelle', globalDiscount: { type: 'percentage', value: 10 },
      couponCode: 'BIENVENUE', assignedTableCount: 1,
    });
    expect(r.data.orderItems.map((o) => o.id)).toEqual(['o1', 'o2']);
    expect(r.data.orderItems[0]).toMatchObject({ price: 18.5, originalPrice: 20, isPreOrdered: true, paymentStatus: 'paid' });
    // Invités : dédoublonnés par adresse, sans jamais renvoyer l'adresse.
    expect(r.data.guests).toEqual([
      { name: 'Ami', status: 'paid', paymentStatus: 'paid', amountPaid: 12 },
      { name: 'Autre', status: 'invited', paymentStatus: null, amountPaid: 0 },
    ]);
    expect(JSON.stringify(r.data)).not.toMatch(/@exemple\.fr|Geste/);
    const [log] = insert.mock.calls.map(([x]) => x);
    expect(log).toMatchObject({ action: 'view_user_booking', target_type: 'booking', target_id: 'b1', details: { userId: 'u1' } });
    expect(JSON.stringify(log)).not.toMatch(/Fermeture|Ami/);
  });

  it('réservation d un autre compte : refusée, rien de journalisé', async () => {
    tables.bookings = (calls: Calls) => ({ data: eqOf(calls, 'user_id') === 'u2' ? row : null, error: null });
    await expect(getUserBookingDetailAction('u2', 'b1')).resolves.toMatchObject({ ok: false });
    await expect(getUserBookingDetailAction('u1', 'b1')).resolves.toEqual({ ok: false, error: 'Réservation introuvable pour ce compte' });
    expect(insert).not.toHaveBeenCalled();
  });
});

describe('privatisations', () => {
  it('détail : versions sans IP ni piste d audit, solde calculé, conversation non lue', async () => {
    tables.privatization_quote_versions = {
      data: [{ id: 'v1', version: 1, status: 'signed', total_price: '1200', signer_ip: '203.0.113.9', signature_audit: { ua: 'x' } }],
      error: null,
    };
    tables.privatization_payments = {
      data: [
        { id: 'pay1', kind: 'deposit', method: 'card', status: 'succeeded', amount: 300, amount_received: 300 },
        { id: 'pay2', kind: 'balance', method: 'bank_transfer', status: 'pending', amount: 900, amount_received: 0 },
      ],
      error: null,
    };
    const r = await getUserPrivatizationDetailAction('u1', 'p1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ paidAmount: 300, remainingAmount: 900, hasChat: true, totalPrice: 1200 });
    expect(JSON.stringify(r.data)).not.toMatch(/203\.0\.113\.9|signature_audit|signerIp/);
    const versionsQuery = queries.find((q) => q.table === 'privatization_quote_versions')!;
    expect(String(versionsQuery.calls.find(([m]) => m === 'select')?.[1])).not.toMatch(/signer_ip|signature_audit/);
    const privQuery = queries.find((q) => q.table === 'privatizations')!;
    expect(String(privQuery.calls.find(([m]) => m === 'select')?.[1])).not.toMatch(/signer_ip|signature_audit/);
    expect(queries.some((q) => q.table === 'messages')).toBe(false);
    expect(insert.mock.calls[0][0]).toMatchObject({ action: 'view_user_privatization', target_id: 'p1' });
  });

  it('paiements ou remboursements illisibles : montants null, jamais 0', async () => {
    tables.privatization_payments = { data: null, error: { message: 'boom' } };
    tables.privatization_refunds = { data: null, error: { message: 'boom' } };
    const r = await getUserPrivatizationDetailAction('u1', 'p1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ paidAmount: null, refundedAmount: null, remainingAmount: null, payments: null, refunds: null });
  });

  it('privatisation d un autre organisateur : refusée sans journal', async () => {
    await expect(getUserPrivatizationDetailAction('u2', 'p1')).resolves.toMatchObject({ ok: false });
    await expect(getPrivatizationConversationAction('u2', 'p1')).resolves.toMatchObject({ ok: false });
    expect(insert).not.toHaveBeenCalled();
  });

  it('conversation : messages effacés pour tous exclus, expéditeur client ou restaurant, journal sans contenu', async () => {
    // Renvoyés du plus récent au plus ancien par la base, remis dans l'ordre chronologique.
    tables.messages = {
      data: [
        { id: 'm3', sender_id: 'u1', content: '', deleted_for_all: true },
        { id: 'm2', sender_id: 'staff-9', content: 'Voici le devis', attachment_url: fileUrl(`chat_attachments/${CHAT}/a/devis.pdf`), deleted_for_all: false },
        { id: 'm1', sender_id: 'u1', content: 'Bonjour', created_at: '2026-11-01T10:00:00Z', deleted_for_all: false },
      ],
      error: null,
    };
    const r = await getPrivatizationConversationAction('u1', 'p1');
    expect(r.ok && r.data.messages.map((m) => [m.id, m.sender])).toEqual([['m1', 'client'], ['m2', 'restaurant']]);
    expect(r.ok && r.data.truncated).toBe(false);
    const q = queries.find((x) => x.table === 'messages')!;
    expect(q.calls).toContainEqual(['order', 'created_at', { ascending: false }]);
    expect(q.calls).toContainEqual(['limit', 500]);
    expect(q.calls).toContainEqual(['eq', 'deleted_for_all', false]);
    expect(q.calls).toContainEqual(['in', 'chat_id', [CHAT]]);
    const [log] = insert.mock.calls.map(([x]) => x);
    expect(log).toMatchObject({ action: 'view_privatization_chat', target_type: 'privatization', target_id: 'p1' });
    expect(JSON.stringify(log)).not.toMatch(/Bonjour|devis/);
  });

  it('500 messages : limite signalée (truncated)', async () => {
    tables.messages = {
      data: Array.from({ length: 500 }, (_, i) => ({ id: `m${i}`, sender_id: 'u1', content: 'x', deleted_for_all: false })),
      error: null,
    };
    const r = await getPrivatizationConversationAction('u1', 'p1');
    expect(r.ok && r.data.truncated).toBe(true);
    expect(r.ok && r.data.messages[0].id).toBe('m499');
  });

  it('journal de la conversation en échec : aucun message renvoyé', async () => {
    tables.messages = { data: [{ id: 'm1', sender_id: 'u1', content: 'Bonjour' }], error: null };
    insert.mockResolvedValue({ error: { code: '42501' } });
    await expect(getPrivatizationConversationAction('u1', 'p1')).resolves.toMatchObject({ ok: false, code: 'audit-log-failed' });
  });
});

describe('garde-fou des colonnes', () => {
  it('aucune lecture de la fiche ne demande coordonnées, identifiants Stripe ni trace de signature', async () => {
    await getCrmProfileAction('u1');
    await getUserBookingDetailAction('u1', 'b1');
    await getUserPrivatizationDetailAction('u1', 'p1');
    await getPrivatizationConversationAction('u1', 'p1');
    await getChatFileUrlAction('u1', 'p1', fileUrl(`chat_attachments/${CHAT}/a.pdf`));
    const selects = queries
      .filter((q) => q.table !== 'users')
      .map((q) => String(q.calls.find(([m]) => m === 'select')?.[1] ?? ''));
    expect(selects.length).toBeGreaterThan(10);
    for (const cols of selects) {
      expect(cols).not.toMatch(/customer_phone|customer_email|stripe_|organizer_email|organizer_phone|signer_ip|signature_audit/);
      expect(cols).not.toBe('*');
    }
  });
});

describe('fichiers chat-files', () => {
  it('lien signé de 5 minutes, après le journal, pour un fichier de la conversation liée', async () => {
    tables.chats = { data: [{ id: OTHER_CHAT }], error: null }; // chats.privatization_id en plus de chat_id
    const r = await getChatFileUrlAction('u1', 'p1', fileUrl(`chat_attachments/${OTHER_CHAT}/x/avenant.pdf`));
    expect(r).toEqual({ ok: true, url: 'https://signed' });
    expect(storageFrom).toHaveBeenCalledWith('chat-files');
    expect(createSignedUrl).toHaveBeenCalledWith(`chat_attachments/${OTHER_CHAT}/x/avenant.pdf`, 300);
    expect(order).toEqual(['log', 'sign']);
    expect(insert.mock.calls[0][0]).toMatchObject({
      action: 'view_chat_file', target_type: 'privatization', target_id: 'p1', details: { userId: 'u1', chatId: OTHER_CHAT },
    });
  });

  it.each([
    ['autre conversation', fileUrl('chat_attachments/aaaaaaaa-2222-4333-8444-555555555555/x/a.pdf')],
    ['devis d un repas de groupe', fileUrl('events/aaaaaaaa-2222-4333-8444-555555555555/quotes/a.pdf')],
    ['autre bucket', `https://x.supabase.co/storage/v1/object/public/restaurant-images/chat_attachments/${CHAT}/a.pdf`],
    ['remontée de dossier', fileUrl(`chat_attachments/${CHAT}/../../events/x.pdf`)],
    ['slash encodé', fileUrl(`chat_attachments/${CHAT}%2F..%2Fx/a.pdf`)],
    ['chemin absolu', `/chat_attachments/${CHAT}/a.pdf`],
  ])('refusé : %s (ni journal ni lien)', async (_name, url) => {
    const r = await getChatFileUrlAction('u1', 'p1', url);
    expect(r.ok).toBe(false);
    expect(insert).not.toHaveBeenCalled();
    expect(createSignedUrl).not.toHaveBeenCalled();
  });

  it('privatizations.chat_id seul ne suffit pas : conversation d une autre privatisation refusée', async () => {
    tables.chats = (calls: Calls) => (has(calls, 'maybeSingle')
      ? { data: { id: CHAT, privatization_id: 'p-autre', user_id: 'u-autre' }, error: null }
      : { data: [], error: null });
    const r = await getChatFileUrlAction('u1', 'p1', fileUrl(`chat_attachments/${CHAT}/a.pdf`));
    expect(r.ok).toBe(false);
    expect(createSignedUrl).not.toHaveBeenCalled();
    await expect(getPrivatizationConversationAction('u1', 'p1')).resolves.toEqual({ ok: true, data: { messages: [], truncated: false } });
    expect(queries.some((q) => q.table === 'messages')).toBe(false);
  });

  it('privatizations.chat_id accepté si la conversation est celle de l organisateur', async () => {
    tables.chats = (calls: Calls) => (has(calls, 'maybeSingle')
      ? { data: { id: CHAT, privatization_id: null, user_id: 'u1' }, error: null }
      : { data: [], error: null });
    await expect(getChatFileUrlAction('u1', 'p1', fileUrl(`chat_attachments/${CHAT}/a.pdf`)))
      .resolves.toEqual({ ok: true, url: 'https://signed' });
  });

  it('conversations illisibles : refus, ni journal ni lien', async () => {
    tables.chats = { data: null, error: { message: 'boom' } };
    await expect(getChatFileUrlAction('u1', 'p1', fileUrl(`chat_attachments/${CHAT}/a.pdf`))).resolves.toMatchObject({ ok: false });
    await expect(getPrivatizationConversationAction('u1', 'p1')).resolves.toMatchObject({ ok: false, error: 'Conversation illisible' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('privatisation d un autre compte : refusé', async () => {
    const r = await getChatFileUrlAction('u2', 'p1', fileUrl(`chat_attachments/${CHAT}/a.pdf`));
    expect(r.ok).toBe(false);
    expect(createSignedUrl).not.toHaveBeenCalled();
  });

  it('journal en échec : refus, aucun lien signé', async () => {
    insert.mockResolvedValue({ error: { code: '42501' } });
    const r = await getChatFileUrlAction('u1', 'p1', fileUrl(`chat_attachments/${CHAT}/a.pdf`));
    expect(r).toMatchObject({ ok: false, code: 'audit-log-failed' });
    expect(createSignedUrl).not.toHaveBeenCalled();
  });

  it('chemin : URL publique, signée ou chemin brut', () => {
    expect(chatFilePath(`https://x/storage/v1/object/sign/chat-files/chat_attachments/${CHAT}/a.pdf?token=t`))
      .toBe(`chat_attachments/${CHAT}/a.pdf`);
    expect(chatFilePath(`chat_attachments/${CHAT}/a.pdf`)).toBe(`chat_attachments/${CHAT}/a.pdf`);
    expect(chatFilePath('https://x/storage/v1/object/other/chat-files/a.pdf')).toBeNull();
    expect(chatFileBelongsTo(`chat_attachments/${CHAT.toUpperCase()}/a.pdf`, [CHAT])).toBe(CHAT);
    expect(chatFileBelongsTo(`events/${CHAT}/a.pdf`, [CHAT])).toBeNull();
  });
});
