// Photos de la carte réduites avant la lecture ; PDF et formats refusés passés tels quels.
const compress = jest.fn();
jest.mock('@/lib/listings/compressImage', () => {
  const actual = jest.requireActual('@/lib/listings/compressImage');
  return { ...actual, compressImage: (...a: unknown[]) => compress(...a) };
});

import { prepareMenuFiles, MENU_MAX_IMAGE_BYTES, menuFilesProblem } from '@/lib/listings/listingMenuImport';

beforeEach(() => compress.mockReset());

it('réduit une photo, garde un PDF et laisse un format refusé à menuFilesProblem', async () => {
  const small = new File(['x'], 'carte.webp', { type: 'image/webp' });
  compress.mockResolvedValue({ ok: true, file: small, compressed: true });
  const photo = new File(['jpeg'], 'carte.jpg', { type: 'image/jpeg' });
  const pdf = new File(['%PDF-1.7'], 'carte.pdf', { type: 'application/pdf' });
  const gif = new File(['GIF89a'], 'a.gif', { type: 'image/gif' });
  const r = await prepareMenuFiles([photo, pdf, gif]);
  expect(compress).toHaveBeenCalledTimes(1);
  expect(compress).toHaveBeenCalledWith(photo, 'menu');
  expect(r.files).toEqual([small, pdf, gif]);
  expect(r.errors).toEqual([]);
});

it('photo illisible : écartée avec son message', async () => {
  compress.mockResolvedValue({ ok: false, error: 'Format non pris en charge' });
  const r = await prepareMenuFiles([new File(['?'], 'IMG_1.heic.jpg', { type: 'image/jpeg' })]);
  expect(r.files).toEqual([]);
  expect(r.errors).toEqual(['IMG_1.heic.jpg : Format non pris en charge']);
});

it('photo de plus de 3,5 Mo refusée avant l’envoi (limite base64 d’Anthropic)', () => {
  expect(MENU_MAX_IMAGE_BYTES).toBe(3.5 * 1024 * 1024);
  expect(menuFilesProblem([{ name: 'a.jpg', type: 'image/jpeg', size: 4 * 1024 * 1024 }])).toMatch(/3,5 Mo/);
});
