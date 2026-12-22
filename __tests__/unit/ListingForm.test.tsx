import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ListingForm } from '@/components/listings/ListingForm';
import type { Listing } from '@/lib/types/listings';

jest.mock('@/lib/listings/uploadListingFile', () => ({
  uploadListingFile: jest.fn(),
  LISTING_FILE_BUCKETS: { photo: 'restaurant-images', menu: 'listing-menus' },
}));
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    storage: { from: (b: string) => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://x.supabase.co/${b}/${p}` } }) }) },
  }),
}));

const RID = '11111111-2222-4333-8444-555555555555';
const suggestion = { label: '12 Rue du Gros Horloge 76000 Rouen', latitude: 49.4413, longitude: 1.0893, district: null };

function listing(over: Partial<Listing> = {}): Listing {
  return {
    id: RID, name: 'Le Petit Bouchon', slug: 'le-petit-bouchon', address: '12 Rue du Gros Horloge 76000 Rouen',
    latitude: 49.44, longitude: 1.09, phone_number: '+33235000001', email: null, website_url: null,
    instagram_url: null, facebook_url: null, social_media: { tiktok: 'https://www.tiktok.com/@bouchon' },
    google_maps_url: null, menu_url: null, menu_file_path: `${RID}/aaaaaaaa-2222-4333-8444-555555555555.pdf`,
    main_photo_url: null, photo_urls: [], cuisine_types: ['française', 'italienne:pizza'], establishment_type: 'bar',
    district: 'Vieux-Marché', opening_hours: { monday: { isOpen: true, intervals: [{ start: '12:00', end: '14:00' }] } },
    external_ratings: [{ source: 'google', rating: 4.5, count: 120, url: 'https://maps.app.goo.gl/x', captured_at: '2026-01-10' }],
    listing_ref: 'ROUEN-001', listing_source: 'csv', approval_status: 'listed', listed_at: null, delisted_at: null,
    has_theresto_menu: false,
    ...over,
  };
}

it('refuse l\'envoi sans téléphone valide et affiche l\'erreur', () => {
  const onSubmit = jest.fn();
  render(<ListingForm onSubmit={onSubmit} searchAddress={async () => []} />);
  fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Le Petit Bouchon' } });
  fireEvent.change(screen.getByLabelText('Téléphone'), { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.getByText(/Téléphone invalide|Adresse obligatoire/)).toBeInTheDocument();
});

it('adresse tapée sans suggestion choisie : position introuvable, rien n’est envoyé', async () => {
  const onSubmit = jest.fn();
  render(<ListingForm onSubmit={onSubmit} searchAddress={async () => []} />);
  fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Le Petit Bouchon' } });
  fireEvent.change(screen.getByLabelText('Adresse'), { target: { value: '12 rue du Gros-Horloge' } });
  fireEvent.change(screen.getByLabelText('Téléphone'), { target: { value: '02 35 00 00 01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent(/Position introuvable/);
  expect(await screen.findByText('Aucune adresse trouvée.')).toBeInTheDocument();
});

it('suggestion choisie : adresse, position et cuisines envoyées', async () => {
  const onSubmit = jest.fn();
  const searchAddress = jest.fn(async () => [suggestion]);
  render(<ListingForm onSubmit={onSubmit} searchAddress={searchAddress} />);
  fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Le Petit Bouchon' } });
  fireEvent.change(screen.getByLabelText('Adresse'), { target: { value: '12 rue du Gros' } });
  fireEvent.click(await screen.findByRole('button', { name: suggestion.label }));
  expect(searchAddress).toHaveBeenCalledWith('12 rue du Gros');
  expect(screen.getByText(/Position : 49.44130, 1.08930/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Téléphone'), { target: { value: '02 35 00 00 01' } });
  fireEvent.click(screen.getByLabelText('Japonaise'));
  fireEvent.click(screen.getByLabelText('Latino-américaine'));
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  expect(onSubmit.mock.calls[0][0]).toMatchObject({
    name: 'Le Petit Bouchon', address: suggestion.label, latitude: 49.4413, longitude: 1.0893,
    phone: '02 35 00 00 01', cuisines: ['japonaise', 'latino_américaine'], establishmentType: 'restaurant', ratings: [],
  });
  // Création : horaires non renseignés non envoyés (défaut de la base), pas d'id.
  expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('openingHours');
  expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('id');
});

it('téléphone facultatif : sans astérisque, aide affichée, fiche envoyée sans téléphone', async () => {
  const onSubmit = jest.fn();
  render(<ListingForm onSubmit={onSubmit} searchAddress={async () => [suggestion]} />);
  const phone = screen.getByLabelText('Téléphone');
  expect(phone).toHaveAccessibleDescription("Laisser vide si le restaurant n'a pas de téléphone.");
  expect(screen.queryByText(/Téléphone\s*\*/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Nom'), { target: { value: 'Le Petit Bouchon' } });
  fireEvent.change(screen.getByLabelText('Adresse'), { target: { value: '12 rue du Gros' } });
  fireEvent.click(await screen.findByRole('button', { name: suggestion.label }));
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  expect(onSubmit.mock.calls[0][0]).toMatchObject({ name: 'Le Petit Bouchon', phone: '' });
});

it('fiche existante sans téléphone : champ vide, enregistrée sans téléphone', async () => {
  const onSubmit = jest.fn();
  render(<ListingForm initial={listing({ phone_number: null })} restaurantId={RID} onSubmit={onSubmit} searchAddress={async () => []} />);
  expect(screen.getByLabelText('Téléphone')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  expect(onSubmit.mock.calls[0][0]).toMatchObject({ phone: '' });
});

it('erreur de l’enregistrement affichée sous le bouton', async () => {
  const onSubmit = jest.fn().mockRejectedValue(new Error('Référence ou adresse de fiche déjà utilisée.'));
  render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={onSubmit} searchAddress={async () => []} />);
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Référence ou adresse de fiche déjà utilisée.');
});

it('fiche préremplie : valeurs lues, id, horaires et notes renvoyés', async () => {
  const onSubmit = jest.fn();
  render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={onSubmit} searchAddress={async () => []} />);
  expect(screen.getByLabelText('Nom')).toHaveValue('Le Petit Bouchon');
  expect(screen.getByLabelText('Type')).toHaveValue('bar');
  expect(screen.getByLabelText('TikTok')).toHaveValue('https://www.tiktok.com/@bouchon');
  expect(screen.getByText('italienne:pizza')).toBeInTheDocument();
  expect(screen.getByText('ROUEN-001')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Carte PDF/ })).toHaveAttribute('href', expect.stringContaining('listing-menus/'));
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  const input = onSubmit.mock.calls[0][0];
  expect(input).toMatchObject({
    id: RID, phone: '+33235000001', district: 'Vieux-Marché', cuisines: ['française', 'italienne:pizza'],
    ratings: [{ source: 'google', rating: 4.5, count: 120, url: 'https://maps.app.goo.gl/x', capturedAt: '2026-01-10' }],
  });
  expect(input.openingHours).toEqual({ monday: { isOpen: true, intervals: [{ start: '12:00', end: '14:00' }] } });
});

it('horaires retirés d’une fiche qui en avait : envoyés à null (effacés)', async () => {
  const onSubmit = jest.fn();
  render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={onSubmit} searchAddress={async () => []} />);
  fireEvent.click(screen.getByLabelText('Horaires renseignés'));
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  expect(onSubmit.mock.calls[0][0].openingHours).toBeNull();
});

it('« Relevé aujourd’hui » met la date du jour ; une note par source', () => {
  render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={jest.fn()} searchAddress={async () => []} />);
  fireEvent.click(screen.getByRole('button', { name: 'Relevé aujourd’hui' }));
  expect(screen.getByLabelText('Date du relevé Google')).toHaveValue(new Date().toISOString().slice(0, 10));
  expect(screen.queryByRole('button', { name: 'Note Google' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Note TheFork' }));
  expect(screen.getByLabelText('Note TheFork')).toBeInTheDocument();
});

// Réduction des images testée à part (compressImage.test.ts) : fichier rendu tel quel ici.
const passThrough = async (file: File) => ({ ok: true as const, file, compressed: false });

it('création : photos et carte déposées seulement après le premier enregistrement', () => {
  render(<ListingForm onSubmit={jest.fn()} searchAddress={async () => []} />);
  expect(screen.getAllByText('Enregistrez d’abord la fiche pour ajouter un fichier.').length).toBeGreaterThanOrEqual(2);
  expect(screen.queryByText('Choisir un fichier')).not.toBeInTheDocument();
});

it('dépôt d’une photo : URL publique rendue au formulaire', async () => {
  const upload = jest.fn().mockResolvedValue({
    ok: true, data: { kind: 'photo', path: `restaurants/${RID}/listing/p.jpg`, publicUrl: 'https://x.supabase.co/p.jpg' },
  });
  const onSubmit = jest.fn();
  render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={onSubmit} searchAddress={async () => []} upload={upload} prepare={passThrough} />);
  const file = new File(['x'], 'p.jpg', { type: 'image/jpeg' });
  fireEvent.change(screen.getByLabelText('Photo principale'), { target: { files: [file] } });
  expect(await screen.findByAltText('Photo principale')).toHaveAttribute('src', 'https://x.supabase.co/p.jpg');
  expect(upload).toHaveBeenCalledWith(RID, 'photo', file);
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  expect(onSubmit.mock.calls[0][0].mainPhotoUrl).toBe('https://x.supabase.co/p.jpg');
});

it('photo réduite avant l’envoi : « Préparation de la photo… », fichier réduit déposé', async () => {
  let finish: (v: { ok: true; file: File; compressed: boolean }) => void = () => {};
  const prepare = jest.fn(() => new Promise<{ ok: true; file: File; compressed: boolean }>((resolve) => { finish = resolve; }));
  const upload = jest.fn().mockResolvedValue({
    ok: true, data: { kind: 'photo', path: `restaurants/${RID}/listing/p.webp`, publicUrl: 'https://x.supabase.co/p.webp' },
  });
  render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={jest.fn()} searchAddress={async () => []} upload={upload} prepare={prepare} />);
  const original = new File(['x'], 'IMG_1.JPG', { type: 'image/jpeg' });
  fireEvent.change(screen.getByLabelText('Photo principale'), { target: { files: [original] } });
  expect(await screen.findByText('Préparation de la photo…')).toBeInTheDocument();
  expect(prepare).toHaveBeenCalledWith(original, 'photo');
  expect(upload).not.toHaveBeenCalled();
  const reduced = new File(['y'], 'IMG_1.webp', { type: 'image/webp' });
  finish({ ok: true, file: reduced, compressed: true });
  expect(await screen.findByAltText('Photo principale')).toHaveAttribute('src', 'https://x.supabase.co/p.webp');
  expect(upload).toHaveBeenCalledWith(RID, 'photo', reduced);
});

it('image illisible (HEIC) : message, rien d’envoyé', async () => {
  const upload = jest.fn();
  const prepare = jest.fn().mockResolvedValue({ ok: false, error: 'Format d’image non pris en charge : enregistrez la photo en JPEG ou PNG.' });
  render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={jest.fn()} searchAddress={async () => []} upload={upload} prepare={prepare} />);
  fireEvent.change(screen.getByLabelText('Photo principale'), { target: { files: [new File(['x'], 'IMG.HEIC', { type: 'image/heic' })] } });
  expect(await screen.findByText(/Format d’image non pris en charge/)).toBeInTheDocument();
  expect(upload).not.toHaveBeenCalled();
});

it('dépôt refusé : message du serveur affiché', async () => {
  const upload = jest.fn().mockResolvedValue({ ok: false, code: 'invalid-argument', error: 'Format refusé (JPEG, PNG ou WebP, 5 Mo).' });
  render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={jest.fn()} searchAddress={async () => []} upload={upload} prepare={passThrough} />);
  fireEvent.change(screen.getByLabelText('Photo principale'), { target: { files: [new File(['x'], 'p.gif', { type: 'image/gif' })] } });
  expect(await screen.findByText('Format refusé (JPEG, PNG ou WebP, 5 Mo).')).toBeInTheDocument();
});

it('lecture seule : champs désactivés, ni bouton Enregistrer ni Retirer', () => {
  render(<ListingForm initial={listing({ approval_status: 'delisted' })} restaurantId={RID} readOnly onSubmit={jest.fn()} searchAddress={async () => []} />);
  expect(screen.getByLabelText('Nom')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument();
  const carte = screen.getByText('Fichier de la carte').parentElement as HTMLElement;
  expect(within(carte).queryByRole('button', { name: /Retirer/ })).not.toBeInTheDocument();
});

describe('correctifs de relecture', () => {
  const photo = 'https://x.supabase.co/restaurant-images/restaurants/a.jpg';
  const photo2 = 'https://x.supabase.co/restaurant-images/restaurants/b.jpg';
  const withFiles = () => listing({ main_photo_url: photo, photo_urls: [photo2, photo2] });
  const box = (label: string) => within(screen.getByText(label).parentElement as HTMLElement);

  it('enregistrement sans modification : fichiers, photos et horaires partiels renvoyés tels quels', async () => {
    const onSubmit = jest.fn();
    const l = withFiles();
    render(<ListingForm initial={l} restaurantId={RID} onSubmit={onSubmit} searchAddress={async () => []} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const input = onSubmit.mock.calls[0][0];
    expect(input.menuFilePath).toBe(l.menu_file_path);
    expect(input.mainPhotoUrl).toBe(photo);
    expect(input.photoUrls).toEqual([photo2, photo2]);
    // Fiche du CSV : seul le lundi est renseigné, aucun jour « fermé » ajouté.
    expect(input.openingHours).toEqual({ monday: { isOpen: true, intervals: [{ start: '12:00', end: '14:00' }] } });
  });

  it('« Retirer » la carte et les photos : null (ou liste réduite) envoyé', async () => {
    const onSubmit = jest.fn();
    render(<ListingForm initial={withFiles()} restaurantId={RID} onSubmit={onSubmit} searchAddress={async () => []} />);
    fireEvent.click(box('Fichier de la carte').getByRole('button', { name: /Retirer/ }));
    fireEvent.click(box('Photo principale').getByRole('button', { name: /Retirer/ }));
    fireEvent.click(box('Photo 2').getByRole('button', { name: /Retirer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const input = onSubmit.mock.calls[0][0];
    expect(input.menuFilePath).toBeNull();
    expect(input.mainPhotoUrl).toBeNull();
    expect(input.photoUrls).toEqual([photo2]);
  });

  it('photo déposée sans adresse publique : erreur, rien d’enregistré', async () => {
    const upload = jest.fn().mockResolvedValue({ ok: true, data: { kind: 'photo', path: 'p', publicUrl: null } });
    render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={jest.fn()} searchAddress={async () => []} upload={upload} prepare={passThrough} />);
    fireEvent.change(screen.getByLabelText('Photo principale'), { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByText(/Adresse de la photo introuvable/)).toBeInTheDocument();
    expect(screen.queryByAltText('Photo principale')).not.toBeInTheDocument();
  });

  it('quartier remplacé au changement d’arrondissement, gardé s’il est saisi à la main', async () => {
    const paris = (n: string) => ({ label: `1 rue ${n} 750${n} Paris`, latitude: 48.86, longitude: 2.35, district: `Paris ${n}e Arrondissement` });
    const search = jest.fn()
      .mockResolvedValueOnce([paris('11')])
      .mockResolvedValueOnce([paris('12')])
      .mockResolvedValueOnce([paris('13')]);
    render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={jest.fn()} searchAddress={search} />);
    fireEvent.change(screen.getByLabelText('Adresse'), { target: { value: '1 rue 11' } });
    fireEvent.click(await screen.findByRole('button', { name: paris('11').label }));
    expect(screen.getByLabelText('Quartier')).toHaveValue('Paris 11e Arrondissement');
    fireEvent.change(screen.getByLabelText('Adresse'), { target: { value: '1 rue 12' } });
    fireEvent.click(await screen.findByRole('button', { name: paris('12').label }));
    expect(screen.getByLabelText('Quartier')).toHaveValue('Paris 12e Arrondissement');
    fireEvent.change(screen.getByLabelText('Quartier'), { target: { value: 'Bastille' } });
    fireEvent.change(screen.getByLabelText('Adresse'), { target: { value: '1 rue 13' } });
    fireEvent.click(await screen.findByRole('button', { name: paris('13').label }));
    expect(screen.getByLabelText('Quartier')).toHaveValue('Bastille');
  });

  it('cuisine hors liste déjà enregistrée : bouton pour la retirer', async () => {
    const onSubmit = jest.fn();
    render(<ListingForm initial={listing()} restaurantId={RID} onSubmit={onSubmit} searchAddress={async () => []} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retirer la cuisine italienne:pizza' }));
    expect(screen.queryByText('italienne:pizza')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].cuisines).toEqual(['française']);
  });
});
