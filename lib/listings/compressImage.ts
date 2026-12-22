// Réduction d'une photo (ou d'une carte en image) de fiche dans le navigateur, avant le dépôt
// (uploadListingFile) : orientation EXIF appliquée, côté le plus long ramené à 1 600 px (carte :
// 2 400 px, elle doit rester lisible), jamais agrandie, réencodée en WebP 0,82 (JPEG 0,82 sur
// fond blanc si le navigateur n'encode pas le WebP). Le canvas ne garde aucune métadonnée (EXIF,
// GPS, XMP). Un PDF passe tel quel. Les limites du serveur (photo 5 Mo, carte 10 Mo,
// createListingUploadAction) s'appliquent au fichier rendu ; l'original peut peser 30 Mo.
import type { ListingFileKind } from '@/lib/types/listings';

export const MAX_SIDE: Record<ListingFileKind, number> = { photo: 1600, menu: 2400 };
export const ENCODE_QUALITY = 0.82;
/** Original accepté avant réduction. */
export const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
/** Limites du serveur (FILE_RULES de lib/actions/listings.ts), appliquées au fichier rendu. */
export const MAX_UPLOAD_BYTES: Record<ListingFileKind, number> = { photo: 5 * 1024 * 1024, menu: 10 * 1024 * 1024 };

export const DECODE_ERROR_MESSAGE = 'Format d’image non pris en charge : enregistrez la photo en JPEG ou PNG.';
export const SOURCE_TOO_LARGE_MESSAGE = 'Image trop lourde : 30 Mo au plus avant réduction.';
export const ENCODE_ERROR_MESSAGE = 'Préparation de la photo impossible. Réessayez.';
const PDF_TOO_LARGE_MESSAGE = 'Carte trop lourde : 10 Mo au plus pour un PDF.';
const RESULT_TOO_LARGE: Record<ListingFileKind, string> = {
  photo: 'Photo encore trop lourde après réduction (5 Mo au plus).',
  menu: 'Carte encore trop lourde après réduction (10 Mo au plus).',
};

export type PreparedFile =
  | { ok: true; file: File; compressed: boolean }
  | { ok: false; error: string };

/** Dimensions de sortie : côté le plus long ramené à `maxSide`, proportions gardées, jamais agrandies. */
export function targetDimensions(width: number, height: number, maxSide: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const k = maxSide / longest;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Nom du fichier rendu, avec l'extension du format réel (`.webp` ou `.jpg`). */
export function outputFileName(name: string, format: 'webp' | 'jpg'): string {
  const base = name.replace(/\.[^./\\]*$/, '').trim() || 'photo';
  return `${base}.${format}`;
}

/** Format lu dans les premiers octets (mêmes signatures que sniffFormat côté serveur). */
export function sniffImageFormat(b: Uint8Array): 'pdf' | 'jpg' | 'png' | 'webp' | null {
  const at = (i: number, bytes: number[]) => bytes.every((v, k) => b[i + k] === v);
  if (at(0, [0x25, 0x50, 0x44, 0x46])) return 'pdf';
  if (at(0, [0xff, 0xd8, 0xff])) return 'jpg';
  if (at(0, [0x89, 0x50, 0x4e, 0x47])) return 'png';
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'webp';
  return null;
}

/**
 * Vrai si un WebP porte des métadonnées (blocs RIFF `EXIF` ou `XMP `), ou s'il est illisible
 * (dans le doute : métadonnées supposées, l'image sera réencodée).
 */
export function webpHasMetadata(b: Uint8Array): boolean {
  if (sniffImageFormat(b) !== 'webp') return true;
  let offset = 12;
  while (offset + 8 <= b.length) {
    const fourcc = String.fromCharCode(b[offset], b[offset + 1], b[offset + 2], b[offset + 3]);
    if (fourcc === 'EXIF' || fourcc === 'XMP ') return true;
    const size = (b[offset + 4] | (b[offset + 5] << 8) | (b[offset + 6] << 16) | (b[offset + 7] << 24)) >>> 0;
    offset += 8 + size + (size % 2);
  }
  return offset !== b.length;
}

/**
 * Choix entre l'original et le fichier réencodé. L'original n'est gardé que s'il est déjà sans
 * risque : WebP sans métadonnées, dans les dimensions, et pas plus lourd que le réencodé. Sinon
 * toujours le réencodé, même un peu plus lourd (il retire l'EXIF et le GPS d'un JPEG d'appareil).
 */
export function keepOriginal(o: {
  format: ReturnType<typeof sniffImageFormat>; hasMetadata: boolean; width: number; height: number;
  maxSide: number; originalBytes: number; compressedBytes: number;
}): boolean {
  return o.format === 'webp' && !o.hasMetadata && Math.max(o.width, o.height) <= o.maxSide
    && o.originalBytes <= o.compressedBytes;
}

/** Octets d'un Blob (arrayBuffer, sinon FileReader). */
export async function readBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('Lecture impossible'));
    reader.readAsArrayBuffer(blob);
  });
}

interface Decoded { source: CanvasImageSource; width: number; height: number; release: () => void }

/** Décodage par <img> (orientation EXIF appliquée par défaut par les navigateurs actuels). */
function decodeWithImage(file: Blob): Promise<Decoded> {
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.reject(new Error('décodage indisponible'));
  }
  const url = URL.createObjectURL(file);
  return new Promise<Decoded>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        URL.revokeObjectURL(url);
        reject(new Error('image vide'));
        return;
      }
      resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image illisible'));
    };
    img.src = url;
  });
}

async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      if (bmp.width && bmp.height) {
        return { source: bmp, width: bmp.width, height: bmp.height, release: () => bmp.close?.() };
      }
    } catch {
      // Option non prise en charge ou image illisible : essai par <img>.
    }
  }
  return decodeWithImage(file);
}

/** Dimensions d'une image (orientation appliquée), ou null si elle ne se décode pas. */
export async function readImageDimensions(file: Blob): Promise<{ width: number; height: number } | null> {
  try {
    const d = await decode(file);
    d.release();
    return { width: d.width, height: d.height };
  } catch {
    return null;
  }
}

/** Dessin sur un canvas (OffscreenCanvas si disponible) puis encodage ; null si le navigateur refuse. */
async function encode(
  d: Decoded, width: number, height: number, type: 'image/webp' | 'image/jpeg', background?: string,
): Promise<Blob | null> {
  const offscreen = typeof OffscreenCanvas !== 'undefined';
  const canvas: OffscreenCanvas | HTMLCanvasElement = offscreen
    ? new OffscreenCanvas(width, height)
    : Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return null;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(d.source, 0, 0, width, height);
  if (offscreen) {
    try {
      return await (canvas as OffscreenCanvas).convertToBlob({ type, quality: ENCODE_QUALITY });
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => (canvas as HTMLCanvasElement).toBlob((b) => resolve(b), type, ENCODE_QUALITY));
}

/**
 * Réduit et réencode une image (photo, carte en image). Échec du décodage (HEIC, fichier
 * corrompu) : DECODE_ERROR_MESSAGE, rien à envoyer.
 */
export async function compressImage(file: File, kind: ListingFileKind): Promise<PreparedFile> {
  if (file.size > MAX_SOURCE_BYTES) return { ok: false, error: SOURCE_TOO_LARGE_MESSAGE };
  if (file.size === 0) return { ok: false, error: DECODE_ERROR_MESSAGE };
  let decoded: Decoded;
  try {
    decoded = await decode(file);
  } catch {
    return { ok: false, error: DECODE_ERROR_MESSAGE };
  }
  try {
    const maxSide = MAX_SIDE[kind];
    const { width, height } = targetDimensions(decoded.width, decoded.height, maxSide);
    let blob = await encode(decoded, width, height, 'image/webp');
    let format: 'webp' | 'jpg' = 'webp';
    if (!blob || blob.type !== 'image/webp') {
      // Navigateur sans encodeur WebP (il rend du PNG) : JPEG, transparence sur fond blanc.
      blob = await encode(decoded, width, height, 'image/jpeg', '#ffffff');
      format = 'jpg';
      if (!blob || blob.type !== 'image/jpeg') return { ok: false, error: ENCODE_ERROR_MESSAGE };
    }
    const head = await readBytes(file.slice(0, 64 * 1024));
    const original = sniffImageFormat(head);
    const hasMetadata = original === 'webp' ? webpHasMetadata(await readBytes(file)) : true;
    if (keepOriginal({
      format: original, hasMetadata, width: decoded.width, height: decoded.height, maxSide,
      originalBytes: file.size, compressedBytes: blob.size,
    })) {
      return file.size <= MAX_UPLOAD_BYTES[kind]
        ? { ok: true, file, compressed: false }
        : { ok: false, error: RESULT_TOO_LARGE[kind] };
    }
    if (blob.size > MAX_UPLOAD_BYTES[kind]) return { ok: false, error: RESULT_TOO_LARGE[kind] };
    const type = format === 'webp' ? 'image/webp' : 'image/jpeg';
    return { ok: true, file: new File([blob], outputFileName(file.name, format), { type }), compressed: true };
  } finally {
    decoded.release();
  }
}

/**
 * Fichier prêt pour uploadListingFile : un PDF (carte) passe tel quel, toute autre image est
 * réduite par compressImage.
 */
export async function prepareListingFile(file: File, kind: ListingFileKind): Promise<PreparedFile> {
  if (kind === 'menu') {
    const isPdf = file.type === 'application/pdf' || sniffImageFormat(await readBytes(file.slice(0, 8))) === 'pdf';
    if (isPdf) {
      return file.size <= MAX_UPLOAD_BYTES.menu ? { ok: true, file, compressed: false } : { ok: false, error: PDF_TOO_LARGE_MESSAGE };
    }
  }
  return compressImage(file, kind);
}
