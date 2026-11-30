import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  blobPath,
  decodeImage,
  imageInfo,
  mediaMaxAge,
  putBlob,
  signMediaUrl,
  verifyMediaSignature,
  withImage,
} from './warehouse-media';
import { tinyJpeg, tinyPng, tinyWebpVp8x } from './testing/images';

const T1 = '7d1b0c3e-0000-4000-8000-00000000d3e0';
const T2 = '7d1b0c3e-0000-4000-8000-00000000d3e1';
const SHA = 'a'.repeat(64);

describe('imageInfo — tur mazmundan, kengaytmadan emas', () => {
  it('JPEG/PNG/WebP o‘lchami bilan', () => {
    expect(imageInfo(tinyJpeg(640, 480))).toEqual({ ext: 'jpg', width: 640, height: 480 });
    expect(imageInfo(tinyPng(1280, 720))).toEqual({ ext: 'png', width: 1280, height: 720 });
    expect(imageInfo(tinyWebpVp8x(800, 600))).toEqual({ ext: 'webp', width: 800, height: 600 });
  });
  it('surat bo‘lmagan fayl — null', () => {
    expect(imageInfo(Buffer.from('%PDF-1.7 hello world, not an image at all'))).toBeNull();
    expect(imageInfo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
  });
});

describe('decodeImage', () => {
  it('base64 va data: URL', () => {
    const b64 = tinyJpeg().toString('base64');
    expect(decodeImage(b64, 1e6, 'Surat').ext).toBe('jpg');
    expect(decodeImage(`data:image/jpeg;base64,${b64}`, 1e6, 'Surat').width).toBe(3);
  });
  it('katta, bo‘sh va noto‘g‘ri tur rad etiladi', () => {
    expect(() => decodeImage(tinyJpeg().toString('base64'), 10, 'Surat')).toThrow(/juda katta/);
    expect(() => decodeImage('AAAA', 1e6, 'Surat')).toThrow(/bo‘sh/);
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64)]).toString('base64');
    expect(() => decodeImage(exe, 1e6, 'Surat')).toThrow(/JPEG, PNG yoki WebP/);
  });
});

describe('imzolangan havola', () => {
  const now = Date.UTC(2026, 10, 30, 10, 0, 0);
  const parse = (url: string) => {
    const u = new URL(url, 'https://sklad.clary.uz');
    const [, , , , tenant, file] = u.pathname.split('/');
    return {
      tenant: tenant!,
      file: file!,
      e: u.searchParams.get('e')!,
      s: u.searchParams.get('s')!,
    };
  };

  it('to‘g‘ri imzo o‘tadi; kun davomida havola bir xil (kesh)', () => {
    const a = signMediaUrl(T1, SHA, 'jpg', now);
    expect(signMediaUrl(T1, SHA, 'jpg', now + 3 * 3600_000)).toBe(a);
    const p = parse(a);
    expect(p.file).toBe(`${SHA}.jpg`);
    expect(verifyMediaSignature(p.tenant, p.file, p.e, p.s, now)).toBe(true);
    expect(mediaMaxAge(p.e, now)).toBeGreaterThan(86_400);
  });

  it('boshqa kompaniya, boshqa fayl, buzilgan imzo, muddati o‘tgan — rad', () => {
    const p = parse(signMediaUrl(T1, SHA, 'jpg', now));
    expect(verifyMediaSignature(T2, p.file, p.e, p.s, now)).toBe(false);
    expect(verifyMediaSignature(p.tenant, `${'b'.repeat(64)}.jpg`, p.e, p.s, now)).toBe(false);
    expect(verifyMediaSignature(p.tenant, p.file, p.e, `${p.s.slice(0, -2)}xx`, now)).toBe(false);
    expect(verifyMediaSignature(p.tenant, p.file, String(Number(p.e) + 1), p.s, now)).toBe(false);
    expect(verifyMediaSignature(p.tenant, p.file, p.e, p.s, now + 3 * 86_400_000)).toBe(false);
    expect(verifyMediaSignature(p.tenant, p.file, undefined, p.s, now)).toBe(false);
  });
});

describe('disk', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'sklad-media-'));
    process.env.SKLAD_MEDIA_DIR = dir;
  });
  afterAll(() => {
    delete process.env.SKLAD_MEDIA_DIR;
    rmSync(dir, { recursive: true, force: true });
  });

  it('yo‘l faqat tekshirilgan qismlardan (traversal yo‘q)', () => {
    expect(blobPath(T1, SHA, 'jpg')).toBe(path.join(dir, T1, 'aa', `${SHA}.jpg`));
    expect(() => blobPath('../../etc', SHA, 'jpg')).toThrow();
    expect(() => blobPath(T1, '../passwd', 'jpg')).toThrow();
    expect(() => blobPath(T1, SHA, 'exe' as never)).toThrow();
  });

  it('kontent-adreslangan: bir xil fayl — bir sha, bir nusxa', async () => {
    const buf = tinyJpeg(10, 10);
    const s1 = await putBlob(T1, buf, 'jpg');
    const s2 = await putBlob(T1, buf, 'jpg');
    expect(s1).toBe(s2);
    expect(readFileSync(blobPath(T1, s1, 'jpg')).equals(buf)).toBe(true);
    expect(await putBlob(T1, tinyJpeg(10, 11), 'jpg')).not.toBe(s1);
  });
});

describe('withImage', () => {
  it('image_* ustunlari → image obyekti; surat yo‘q bo‘lsa null', () => {
    const r = withImage(T1, {
      id: 'x',
      name: 'Choy',
      image_sha: SHA,
      image_ext: 'jpg',
      image_thumb_sha: 'b'.repeat(64),
      image_thumb_ext: 'webp',
    });
    expect(r).not.toHaveProperty('image_sha');
    expect(r.image?.sha).toBe(SHA);
    expect(r.image?.thumb_url).toContain(`/${'b'.repeat(64)}.webp?e=`);
    expect(withImage(T1, { id: 'y', image_sha: null }).image).toBeNull();
  });
});
