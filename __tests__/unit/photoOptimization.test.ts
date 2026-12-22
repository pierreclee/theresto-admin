/**
 * Recompression des photos des fiches : sélection (fiches en ligne, notre bucket seulement,
 * plus de 500 Ko ou de 1 600 px), remplacement au même rang, résumé, et traitement une photo à
 * la fois (erreurs par photo, fiche modifiée entre-temps, code TOTP redemandé).
 */
import {
  formatSummary, isOwnListingPhoto, listingPhotoRefs, needsOptimization, replacePhotoAtSlot, summarizeOutcomes,
  type ListingPhotoRef, type PhotoOutcome,
} from '@/lib/listings/photoOptimization';
import { findPhotosToOptimize, optimizeListingPhotos, type PhotoCandidate } from '@/lib/listings/runPhotoOptimization';
import type { Listing } from '@/lib/types/listings';

const SB = 'https://abc.supabase.co';
const A = '11111111-2222-4333-8444-555555555555';
const B = '99999999-2222-4333-8444-555555555555';
const url = (id: string, name: string) => `${SB}/storage/v1/object/public/restaurant-images/restaurants/${id}/listing/${name}`;

const listing = (patch: Partial<Listing>): Listing => ({
  id: A, name: 'Chez A', approval_status: 'listed', main_photo_url: null, photo_urls: null, ...patch,
} as Listing);

describe('sélection des photos', () => {
  it('notre bucket et le dossier de la fiche seulement', () => {
    expect(isOwnListingPhoto(url(A, 'p.jpg'), SB, A)).toBe(true);
    expect(isOwnListingPhoto(url(A, 'p.jpg'), `${SB}/`, A)).toBe(true);
    expect(isOwnListingPhoto(url(B, 'p.jpg'), SB, A)).toBe(false);
    expect(isOwnListingPhoto('https://images.example.com/p.jpg', SB, A)).toBe(false);
    expect(isOwnListingPhoto(url(A, 'p.jpg').replace('abc', 'autre'), SB, A)).toBe(false);
    expect(isOwnListingPhoto(`${url(A, 'p.jpg')}?v=2`, SB, A)).toBe(false);
    expect(isOwnListingPhoto(url(A, '../x.jpg'), SB, A)).toBe(false);
  });

  it('fiches en ligne seulement : photo principale et rangs de photo_urls ; URL externe ignorée', () => {
    const refs = listingPhotoRefs([
      listing({ main_photo_url: url(A, 'm.jpg'), photo_urls: ['https://externe.fr/x.jpg', url(A, 'e.jpg')] }),
      listing({ id: B, name: 'Retirée', approval_status: 'delisted', main_photo_url: url(B, 'm.jpg') }),
      listing({ id: B, name: 'Partenaire', approval_status: 'approved', main_photo_url: url(B, 'm.jpg') }),
    ], SB);
    expect(refs).toEqual([
      { restaurantId: A, restaurantName: 'Chez A', slot: 'main', index: 0, url: url(A, 'm.jpg') },
      { restaurantId: A, restaurantName: 'Chez A', slot: 'extra', index: 1, url: url(A, 'e.jpg') },
    ]);
  });

  it('plus de 500 Ko, ou plus grande que 1 600 px', () => {
    expect(needsOptimization({ bytes: 600 * 1024 })).toBe(true);
    expect(needsOptimization({ bytes: 500 * 1024 })).toBe(false);
    expect(needsOptimization({ bytes: 300 * 1024, width: 2000, height: 1000 })).toBe(true);
    expect(needsOptimization({ bytes: 300 * 1024, width: 1600, height: 1200 })).toBe(false);
  });

  it('findPhotosToOptimize : candidates et photos illisibles', async () => {
    const refs: ListingPhotoRef[] = ['a', 'b', 'c', 'd'].map((n, index) => ({
      restaurantId: A, restaurantName: 'Chez A', slot: 'extra', index, url: url(A, `${n}.jpg`),
    }));
    const probe = jest.fn(async (u: string) => {
      if (u.endsWith('a.jpg')) return { bytes: 2_000_000 };
      if (u.endsWith('b.jpg')) return { bytes: 100_000, width: 800, height: 600 };
      if (u.endsWith('c.jpg')) return null;
      throw new Error('réseau');
    });
    const progress = jest.fn();
    const r = await findPhotosToOptimize(refs, probe, progress);
    expect(r.candidates).toEqual([{ ...refs[0], bytes: 2_000_000 }]);
    expect(r.unreadable).toBe(2);
    expect(progress).toHaveBeenLastCalledWith(4, 4);
  });
});

describe('replacePhotoAtSlot', () => {
  const cur = { mainPhotoUrl: 'm', photoUrls: ['a', 'b', 'c'] };
  it('photo principale', () => {
    expect(replacePhotoAtSlot(cur, 'main', 0, 'm', 'M')).toEqual({ mainPhotoUrl: 'M' });
  });
  it('même rang, autres photos à leur place', () => {
    expect(replacePhotoAtSlot(cur, 'extra', 1, 'b', 'B')).toEqual({ photoUrls: ['a', 'B', 'c'] });
  });
  it('photo déplacée, retirée ou remplacée entre-temps : null', () => {
    expect(replacePhotoAtSlot(cur, 'extra', 0, 'b', 'B')).toBeNull();
    expect(replacePhotoAtSlot(cur, 'extra', 5, 'b', 'B')).toBeNull();
    expect(replacePhotoAtSlot(cur, 'main', 0, 'x', 'M')).toBeNull();
    expect(replacePhotoAtSlot({ mainPhotoUrl: null, photoUrls: null }, 'extra', 0, 'a', 'A')).toBeNull();
  });
});

describe('résumé', () => {
  const ref = { restaurantId: A, restaurantName: 'Chez A', slot: 'main' as const, index: 0, url: 'u' };
  it('« 40 photos optimisées, 118 Mo → 9 Mo »', () => {
    const MB = 1024 * 1024;
    const outcomes: PhotoOutcome[] = Array.from({ length: 40 }, (_, i) => ({
      status: 'optimized', ref, beforeBytes: i < 20 ? 3 * MB : 2.9 * MB, afterBytes: 0.225 * MB,
    }));
    const s = summarizeOutcomes(outcomes);
    expect(s).toMatchObject({ optimized: 40, skipped: 0, failed: 0 });
    expect(formatSummary(s)).toBe('40 photos optimisées, 118 Mo → 9 Mo');
  });
  it('sautées et en échec ajoutées', () => {
    const s = summarizeOutcomes([
      { status: 'optimized', ref, beforeBytes: 1024 * 1024, afterBytes: 100 * 1024 },
      { status: 'skipped', ref, reason: 'x' },
      { status: 'failed', ref, error: 'y' },
      { status: 'failed', ref, error: 'z' },
    ]);
    expect(formatSummary(s)).toBe('1 photo optimisée, 1 Mo → 0,1 Mo · 1 sautée · 2 en échec');
  });
});

describe('optimizeListingPhotos', () => {
  const cand = (index: number, name = `p${index}.jpg`): PhotoCandidate => ({
    restaurantId: A, restaurantName: 'Chez A', slot: 'extra', index, url: url(A, name), bytes: 2_000_000,
  });
  const small = new File([new Uint8Array(200)], 'p.webp', { type: 'image/webp' });
  const deps = () => ({
    fetchImage: jest.fn(async () => new Blob([new Uint8Array(2000)], { type: 'image/jpeg' })),
    compress: jest.fn(async () => ({ ok: true as const, file: small, compressed: true })),
    upload: jest.fn(async () => ({ ok: true as const, data: { kind: 'photo' as const, path: `restaurants/${A}/listing/n.webp`, publicUrl: 'n' } })),
    replace: jest.fn(async () => ({ ok: true as const, data: { publicUrl: 'n' } })),
    requestNewCode: jest.fn(async () => true),
  });

  it('une photo à la fois : téléchargée, réduite, déposée, remplacée au même rang', async () => {
    const d = deps();
    const progress = jest.fn();
    const out = await optimizeListingPhotos([cand(0), cand(2)], d, progress);
    expect(out.map((o) => o.status)).toEqual(['optimized', 'optimized']);
    expect(d.upload).toHaveBeenCalledWith(A, 'photo', small);
    expect(d.replace).toHaveBeenLastCalledWith({
      restaurantId: A, slot: 'extra', index: 2, oldUrl: url(A, 'p2.jpg'), newPath: `restaurants/${A}/listing/n.webp`,
    });
    expect(progress).toHaveBeenLastCalledWith(2, 2, expect.objectContaining({ status: 'optimized' }));
    expect(summarizeOutcomes(out)).toMatchObject({ beforeBytes: 4000, afterBytes: 400 });
  });

  it('erreurs par photo listées sans arrêter les autres ; fiche modifiée : sautée', async () => {
    const d = deps();
    d.fetchImage.mockRejectedValueOnce(new Error('réseau'));
    d.compress.mockResolvedValueOnce({ ok: false, error: 'Format d’image non pris en charge : enregistrez la photo en JPEG ou PNG.' } as never);
    d.replace.mockResolvedValueOnce({ ok: false, code: 'conflict', error: 'Fiche modifiée entre-temps : photo sautée.' } as never);
    const out = await optimizeListingPhotos([cand(0), cand(1), cand(2), cand(3)], d);
    expect(out.map((o) => o.status)).toEqual(['failed', 'failed', 'skipped', 'optimized']);
    expect(out[0]).toMatchObject({ error: 'Téléchargement de la photo impossible.' });
    expect(out[2]).toMatchObject({ reason: 'Fiche modifiée entre-temps : photo sautée.' });
  });

  it('déjà optimisée (original gardé) : sautée, rien de déposé', async () => {
    const d = deps();
    d.compress.mockResolvedValueOnce({ ok: true, file: small, compressed: false } as never);
    const out = await optimizeListingPhotos([cand(0)], d);
    expect(out[0]).toMatchObject({ status: 'skipped', reason: 'Déjà optimisée.' });
    expect(d.upload).not.toHaveBeenCalled();
    expect(d.replace).not.toHaveBeenCalled();
  });

  it('code TOTP expiré : redemandé, puis la même photo reprise sans nouveau dépôt', async () => {
    const d = deps();
    d.replace.mockResolvedValueOnce({ ok: false, code: 'mfa-required', error: 'expiré' } as never);
    const out = await optimizeListingPhotos([cand(0)], d);
    expect(d.requestNewCode).toHaveBeenCalledTimes(1);
    expect(d.upload).toHaveBeenCalledTimes(1);
    expect(d.replace).toHaveBeenCalledTimes(2);
    expect(out[0].status).toBe('optimized');
  });

  it('nouveau code refusé : photos restantes sautées', async () => {
    const d = deps();
    d.replace.mockResolvedValueOnce({ ok: false, code: 'mfa-required', error: 'expiré' } as never);
    d.requestNewCode.mockResolvedValueOnce(false);
    const out = await optimizeListingPhotos([cand(0), cand(1)], d);
    expect(out.map((o) => o.status)).toEqual(['skipped', 'skipped']);
    expect(d.replace).toHaveBeenCalledTimes(1);
    expect(d.fetchImage).toHaveBeenCalledTimes(1);
  });

  it('même photo citée deux fois : réduite et déposée une fois, poids comptés une fois', async () => {
    const d = deps();
    const out = await optimizeListingPhotos([cand(0, 'x.jpg'), cand(1, 'x.jpg')], d);
    expect(out.map((o) => o.status)).toEqual(['optimized', 'optimized']);
    expect(d.upload).toHaveBeenCalledTimes(1);
    expect(d.replace).toHaveBeenCalledTimes(2);
    expect(summarizeOutcomes(out)).toMatchObject({ beforeBytes: 2000, afterBytes: 200 });
  });
});
