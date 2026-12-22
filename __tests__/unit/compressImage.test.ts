/**
 * Réduction des photos de fiche avant l'envoi (compressImage) : dimensions, format (WebP, repli
 * JPEG sur fond blanc), choix original / réduit, PDF intact, erreur de décodage. jsdom n'a ni
 * createImageBitmap ni canvas : décodeur et canvas simulés.
 */
import {
  compressImage, DECODE_ERROR_MESSAGE, keepOriginal, outputFileName, prepareListingFile, SOURCE_TOO_LARGE_MESSAGE,
  targetDimensions, webpHasMetadata,
} from '@/lib/listings/compressImage';

type Ctx = { fillStyle: string; fillRect: jest.Mock; drawImage: jest.Mock; imageSmoothingEnabled: boolean; imageSmoothingQuality: string };
const canvases: { width: number; height: number; ctx: Ctx; types: string[] }[] = [];

/** OffscreenCanvas simulé : `webp` faux = navigateur qui rend du PNG à la place du WebP. */
function installCanvas({ webp = true, bytes = 1000 }: { webp?: boolean; bytes?: number } = {}) {
  class FakeOffscreenCanvas {
    ctx: Ctx = { fillStyle: '', fillRect: jest.fn(), drawImage: jest.fn(), imageSmoothingEnabled: false, imageSmoothingQuality: 'low' };
    types: string[] = [];
    constructor(public width: number, public height: number) { canvases.push(this); }
    getContext() { return this.ctx; }
    async convertToBlob({ type }: { type: string }) {
      this.types.push(type);
      const out = type === 'image/webp' && !webp ? 'image/png' : type;
      return new Blob([new Uint8Array(bytes)], { type: out });
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { value: FakeOffscreenCanvas, configurable: true, writable: true });
}

function installBitmap(width: number, height: number) {
  const bitmap = { width, height, close: jest.fn() };
  const fn = jest.fn(async () => bitmap);
  Object.defineProperty(globalThis, 'createImageBitmap', { value: fn, configurable: true, writable: true });
  return { fn, bitmap };
}

function remove(name: string) {
  delete (globalThis as Record<string, unknown>)[name];
}

const JPEG = [0xff, 0xd8, 0xff, 0xe1];
const jpeg = (size = 2_000_000, name = 'IMG_1234.JPG') => {
  const b = new Uint8Array(size); b.set(JPEG);
  return new File([b], name, { type: 'image/jpeg' });
};

/** WebP minimal (RIFF, un bloc VP8, éventuellement un bloc EXIF). */
function webpBytes(withExif = false): Uint8Array {
  const chunk = (fourcc: string, len: number) => {
    const c = new Uint8Array(8 + len + (len % 2));
    c.set([...fourcc].map((ch) => ch.charCodeAt(0)));
    new DataView(c.buffer).setUint32(4, len, true);
    return c;
  };
  const parts = [chunk('VP8 ', 10), ...(withExif ? [chunk('EXIF', 5)] : [])];
  const body = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(12 + body);
  out.set([...'RIFF'].map((c) => c.charCodeAt(0)));
  new DataView(out.buffer).setUint32(4, 4 + body, true);
  out.set([...'WEBP'].map((c) => c.charCodeAt(0)), 8);
  let o = 12;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

afterEach(() => {
  canvases.length = 0;
  remove('OffscreenCanvas');
  remove('createImageBitmap');
});

describe('targetDimensions', () => {
  it('paysage, portrait : côté le plus long à 1 600 px, proportions gardées', () => {
    expect(targetDimensions(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(targetDimensions(3024, 4032, 1600)).toEqual({ width: 1200, height: 1600 });
  });
  it('déjà petite : jamais agrandie', () => {
    expect(targetDimensions(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(targetDimensions(1600, 900, 1600)).toEqual({ width: 1600, height: 900 });
  });
  it('carte : 2 400 px', () => {
    expect(targetDimensions(3000, 4500, 2400)).toEqual({ width: 1600, height: 2400 });
  });
});

it('outputFileName : extension du format réel', () => {
  expect(outputFileName('IMG_1234.HEIC', 'webp')).toBe('IMG_1234.webp');
  expect(outputFileName('photo.terrasse.png', 'jpg')).toBe('photo.terrasse.jpg');
  expect(outputFileName('.png', 'webp')).toBe('photo.webp');
});

it('webpHasMetadata : bloc EXIF repéré, WebP sans métadonnées, autre format', () => {
  expect(webpHasMetadata(webpBytes(false))).toBe(false);
  expect(webpHasMetadata(webpBytes(true))).toBe(true);
  expect(webpHasMetadata(new Uint8Array(JPEG))).toBe(true);
});

describe('keepOriginal', () => {
  const base = { format: 'webp' as const, hasMetadata: false, width: 1200, height: 800, maxSide: 1600, originalBytes: 100_000, compressedBytes: 150_000 };
  it('petit WebP sans métadonnées, plus léger que le réduit : gardé', () => {
    expect(keepOriginal(base)).toBe(true);
  });
  it.each([
    ['plus lourd que le réduit', { originalBytes: 200_000 }],
    ['avec métadonnées', { hasMetadata: true }],
    ['trop grand', { width: 2000 }],
    ['JPEG (EXIF, GPS possibles)', { format: 'jpg' as const }],
  ])('%s : réduit', (_label, patch) => {
    expect(keepOriginal({ ...base, ...patch })).toBe(false);
  });
});

describe('compressImage', () => {
  it('JPEG d’appareil : orientation EXIF demandée, 1 600 px, WebP 0,82, nom en .webp', async () => {
    installCanvas({ bytes: 300_000 });
    const { fn, bitmap } = installBitmap(4032, 3024);
    const file = jpeg();
    const r = await compressImage(file, 'photo');
    expect(fn).toHaveBeenCalledWith(file, { imageOrientation: 'from-image' });
    expect(canvases[0]).toMatchObject({ width: 1600, height: 1200, types: ['image/webp'] });
    expect(canvases[0].ctx.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1600, 1200);
    expect(canvases[0].ctx.fillRect).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ok: true, compressed: true });
    if (!r.ok) throw new Error();
    expect(r.file.name).toBe('IMG_1234.webp');
    expect(r.file.type).toBe('image/webp');
    expect(r.file.size).toBe(300_000);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it('carte en image : 2 400 px', async () => {
    installCanvas();
    installBitmap(3000, 6000);
    await compressImage(jpeg(), 'menu');
    expect(canvases[0]).toMatchObject({ width: 1200, height: 2400 });
  });

  it('navigateur sans encodeur WebP : JPEG 0,82 sur fond blanc, nom en .jpg', async () => {
    installCanvas({ webp: false });
    installBitmap(1000, 800);
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0])], 'logo.png', { type: 'image/png' });
    const r = await compressImage(png, 'photo');
    expect(canvases).toHaveLength(2);
    expect(canvases[1].types).toEqual(['image/jpeg']);
    expect(canvases[1].ctx.fillStyle).toBe('#ffffff');
    expect(canvases[1].ctx.fillRect).toHaveBeenCalledWith(0, 0, 1000, 800);
    if (!r.ok) throw new Error(r.error);
    expect(r.file).toMatchObject({ name: 'logo.jpg', type: 'image/jpeg' });
  });

  it('petit WebP sans métadonnées, plus léger que le réduit : original gardé', async () => {
    installCanvas({ bytes: 5000 });
    installBitmap(800, 600);
    const file = new File([webpBytes(false)], 'deja.webp', { type: 'image/webp' });
    const r = await compressImage(file, 'photo');
    expect(r).toEqual({ ok: true, file, compressed: false });
  });

  it('petit WebP avec EXIF : réduit quand même (métadonnées retirées)', async () => {
    installCanvas({ bytes: 5000 });
    installBitmap(800, 600);
    const r = await compressImage(new File([webpBytes(true)], 'gps.webp', { type: 'image/webp' }), 'photo');
    expect(r).toMatchObject({ ok: true, compressed: true });
  });

  it('JPEG déjà petit mais réduit plus lourd : réduit quand même', async () => {
    installCanvas({ bytes: 60_000 });
    installBitmap(800, 600);
    const r = await compressImage(jpeg(50_000), 'photo');
    expect(r).toMatchObject({ ok: true, compressed: true });
  });

  it('décodage impossible (HEIC, fichier corrompu) : message, rien d’envoyé', async () => {
    installCanvas();
    Object.defineProperty(globalThis, 'createImageBitmap', {
      value: jest.fn(async () => { throw new DOMException('bad', 'InvalidStateError'); }), configurable: true, writable: true,
    });
    const heic = new File([new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])], 'IMG.HEIC', { type: 'image/heic' });
    expect(await compressImage(heic, 'photo')).toEqual({ ok: false, error: DECODE_ERROR_MESSAGE });
    expect(canvases).toHaveLength(0);
  });

  it('repli sur <img> et <canvas> sans createImageBitmap ni OffscreenCanvas', async () => {
    const created: string[] = [];
    const urlApi = URL as unknown as Record<string, unknown>;
    urlApi.createObjectURL = jest.fn(() => { created.push('blob:1'); return 'blob:1'; });
    urlApi.revokeObjectURL = jest.fn();
    const RealImage = globalThis.Image;
    class FakeImage {
      onload: (() => void) | null = null; onerror: (() => void) | null = null;
      naturalWidth = 3200; naturalHeight = 1600;
      set src(_v: string) { setTimeout(() => this.onload?.(), 0); }
    }
    Object.defineProperty(globalThis, 'Image', { value: FakeImage, configurable: true, writable: true });
    const drawImage = jest.fn();
    const getContext = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      { fillRect: jest.fn(), drawImage } as unknown as CanvasRenderingContext2D,
    );
    const toBlob = jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb, type) {
      cb(new Blob([new Uint8Array(10)], { type }));
    });
    try {
      const r = await compressImage(jpeg(), 'photo');
      expect(drawImage).toHaveBeenCalledWith(expect.any(FakeImage), 0, 0, 1600, 800);
      expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/webp', 0.82);
      expect(r).toMatchObject({ ok: true, compressed: true });
      expect(urlApi.revokeObjectURL).toHaveBeenCalledWith('blob:1');
    } finally {
      getContext.mockRestore();
      toBlob.mockRestore();
      Object.defineProperty(globalThis, 'Image', { value: RealImage, configurable: true, writable: true });
      delete urlApi.createObjectURL;
      delete urlApi.revokeObjectURL;
    }
  });

  it('original de plus de 30 Mo : refusé avant tout décodage', async () => {
    const { fn } = installBitmap(100, 100);
    const big = new File([new Uint8Array(1)], 'big.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: 31 * 1024 * 1024 });
    expect(await compressImage(big, 'photo')).toEqual({ ok: false, error: SOURCE_TOO_LARGE_MESSAGE });
    expect(fn).not.toHaveBeenCalled();
  });

  it('original de 12 Mo accepté : la limite de 5 Mo vaut pour le fichier réduit', async () => {
    installCanvas({ bytes: 400_000 });
    installBitmap(6000, 4000);
    const r = await compressImage(jpeg(12 * 1024 * 1024), 'photo');
    expect(r).toMatchObject({ ok: true, compressed: true });
  });

  it('réduit encore au-dessus de 5 Mo : refusé', async () => {
    installCanvas({ bytes: 6 * 1024 * 1024 });
    installBitmap(1600, 1200);
    expect(await compressImage(jpeg(), 'photo')).toEqual({ ok: false, error: expect.stringContaining('5 Mo') });
  });
});

describe('prepareListingFile', () => {
  it('carte PDF : intacte, sans décodage', async () => {
    const { fn } = installBitmap(100, 100);
    const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'carte.pdf', { type: 'application/pdf' });
    expect(await prepareListingFile(pdf, 'menu')).toEqual({ ok: true, file: pdf, compressed: false });
    expect(fn).not.toHaveBeenCalled();
  });

  it('PDF annoncé sans type : reconnu à ses octets', async () => {
    installBitmap(100, 100);
    const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'carte', { type: '' });
    expect(await prepareListingFile(pdf, 'menu')).toMatchObject({ ok: true, compressed: false });
  });

  it('carte en image et photo : réduites', async () => {
    installCanvas();
    installBitmap(3000, 3000);
    expect(await prepareListingFile(jpeg(), 'menu')).toMatchObject({ ok: true, compressed: true });
    expect(await prepareListingFile(jpeg(), 'photo')).toMatchObject({ ok: true, compressed: true });
  });
});
