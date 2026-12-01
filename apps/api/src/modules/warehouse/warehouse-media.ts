import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';

import { hasPerm, requirePerm, type Actor } from './warehouse-access';
import { auditEvent, parseInput, WarehouseTenantDb } from './warehouse-db';
import { MediaUploadInput } from './warehouse-inputs';
import { DOC_PERMISSION } from './warehouse-rbac';

// =============================================================================
// CLARY Sklad — suratlar (mahsulot surati, hujjat ilovasi: nakladnoy va h.k.)
// =============================================================================
// • Fayl diskda, KONTENT-ADRESLANGAN: SKLAD_MEDIA_DIR/<tenant>/<aa>/<sha256>.<ext>.
//   Bir xil surat bir marta saqlanadi; mazmun o'zgarmaydi → qurilmalar sha256
//   bo'yicha abadiy keshlaydi (telefon xotirasi + server — ikkalasida ham).
// • Bazada faqat metama'lumot (media jadvali), kompaniya bazasida — izolyatsiya.
// • Berish: imzolangan havola /api/v1/warehouse-media/<tenant>/<sha>.<ext>?e=&s=
//   (HMAC, 1–2 kun; kun davomida bir xil → brauzer keshi ishlaydi). <img> va
//   mobil yuklab olish sarlavhasiz ishlaydi, a'zolik so'rovi har rasmga ketmaydi.
// • Kichraytirish MIJOZDA (mobil: expo-image-manipulator, web: canvas) — serverda
//   native kutubxona (sharp) yo'q: Clinic API bilan umumiy paketga tegilmaydi.
// =============================================================================

export type ImageExt = 'jpg' | 'png' | 'webp';
/** Fayl turlari: suratlar + PDF (yetkazib beruvchi shartnomasi). */
export type MediaExt = ImageExt | 'pdf';
export const MEDIA_MIME: Record<MediaExt, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};
const isExt = (v: unknown): v is MediaExt =>
  v === 'jpg' || v === 'png' || v === 'webp' || v === 'pdf';
const isImageExt = (v: unknown): v is ImageExt => v === 'jpg' || v === 'png' || v === 'webp';
export type MediaOwner = 'product' | 'document' | 'supplier';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA_RE = /^[0-9a-f]{64}$/;
export const MEDIA_FILE_RE = /^([0-9a-f]{64})\.(jpg|png|webp|pdf)$/;

// JSON tana chegarasi 5 MB (sklad-main.ts): 3 MB surat (base64 ≈4 MB) + kichik nusxa sig'adi.
export const MAX_MAIN_BYTES = 3 * 1024 * 1024;
export const MAX_THUMB_BYTES = 400 * 1024;
export const MAX_PRODUCT_IMAGES = 8;
export const MAX_DOC_ATTACHMENTS = 12;
export const MAX_SUPPLIER_FILES = 20;
/** PDF (JSON tana 5 MB: base64 ≈ 4/3 hajm). */
export const MAX_PDF_BYTES = 3.5 * 1024 * 1024;
const MAX_SIDE = 12_000;

// --- Fayl turi va o'lchami (magic bytes) ----------------------------------------------
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function jpegSize(buf: Buffer): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    let marker = buf[i + 1]!;
    while (marker === 0xff && i + 2 < buf.length) {
      i++;
      marker = buf[i + 1]!;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null;
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) return null;
    // SOF0..SOF15 (DHT C4, JPG C8, DAC CC — emas)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

function webpSize(buf: Buffer): { width: number; height: number } | null {
  const chunk = buf.toString('latin1', 12, 16);
  if (chunk === 'VP8 ' && buf.length >= 30) {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    if (buf[20] !== 0x2f) return null;
    const b = buf.readUInt32LE(21);
    return { width: (b & 0x3fff) + 1, height: ((b >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X' && buf.length >= 30) {
    return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
  }
  return null;
}

/** Fayl mazmunidan (kengaytmaga ishonilmaydi) tur va o'lcham. Surat bo'lmasa — null. */
export function imageInfo(
  buf: Buffer,
): { ext: ImageExt; width: number | null; height: number | null } | null {
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    const s = jpegSize(buf);
    return { ext: 'jpg', width: s?.width ?? null, height: s?.height ?? null };
  }
  if (
    buf.length >= 24 &&
    buf.subarray(0, 8).equals(PNG_SIG) &&
    buf.toString('latin1', 12, 16) === 'IHDR'
  ) {
    return { ext: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (
    buf.length >= 16 &&
    buf.toString('latin1', 0, 4) === 'RIFF' &&
    buf.toString('latin1', 8, 12) === 'WEBP'
  ) {
    const s = webpSize(buf);
    return { ext: 'webp', width: s?.width ?? null, height: s?.height ?? null };
  }
  return null;
}

export type DecodedImage = {
  buf: Buffer;
  ext: MediaExt;
  width: number | null;
  height: number | null;
};

const bad = (message: string, error = 'BAD_IMAGE') => new BadRequestException({ error, message });

/** base64 (yoki data: URL) → tekshirilgan surat. */
export function decodeImage(raw: string, maxBytes: number, label: string): DecodedImage {
  const comma = raw.startsWith('data:') ? raw.indexOf(',') : -1;
  const buf = Buffer.from(comma >= 0 ? raw.slice(comma + 1) : raw, 'base64');
  if (buf.length < 32) throw bad(`${label}: fayl bo‘sh yoki buzuq`);
  if (buf.length > maxBytes) {
    const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
    throw bad(
      `${label} juda katta (${mb(buf.length)} MB) — ko‘pi bilan ${mb(maxBytes)} MB`,
      'IMAGE_TOO_LARGE',
    );
  }
  const info = imageInfo(buf);
  if (!info) throw bad(`${label}: faqat JPEG, PNG yoki WebP surat yuklash mumkin`);
  return checkSide(buf, info, label);
}

/** Surat yoki PDF (shartnoma): PDF mazmuni "%PDF-" bilan boshlanadi. */
export function decodeImageOrPdf(raw: string, label: string): DecodedImage {
  const comma = raw.startsWith('data:') ? raw.indexOf(',') : -1;
  const buf = Buffer.from(comma >= 0 ? raw.slice(comma + 1) : raw, 'base64');
  if (buf.length >= 5 && buf.toString('latin1', 0, 5) === '%PDF-') {
    if (buf.length > MAX_PDF_BYTES)
      throw bad(
        `${label} juda katta (${(buf.length / 1024 / 1024).toFixed(1)} MB) — PDF ko‘pi bilan 3.5 MB`,
        'IMAGE_TOO_LARGE',
      );
    return { buf, ext: 'pdf', width: null, height: null };
  }
  return decodeImage(raw, MAX_MAIN_BYTES, label);
}

function checkSide(
  buf: Buffer,
  info: { ext: ImageExt; width: number | null; height: number | null },
  label: string,
): DecodedImage {
  if ((info.width ?? 0) > MAX_SIDE || (info.height ?? 0) > MAX_SIDE) {
    throw bad(`${label}: o‘lcham juda katta (${info.width}×${info.height})`);
  }
  return { buf, ...info };
}

// --- Disk ----------------------------------------------------------------------------
export function mediaRoot(): string {
  return path.resolve(process.env.SKLAD_MEDIA_DIR || '/var/lib/clary-sklad/media');
}

/** Faqat tekshirilgan qismlardan yo'l (path traversal imkonsiz). */
export function blobPath(tenantId: string, sha: string, ext: MediaExt): string {
  if (!UUID_RE.test(tenantId) || !SHA_RE.test(sha) || !isExt(ext)) {
    throw new BadRequestException({ error: 'BAD_MEDIA_PATH', message: 'Noto‘g‘ri surat manzili' });
  }
  return path.join(mediaRoot(), tenantId.toLowerCase(), sha.slice(0, 2), `${sha}.${ext}`);
}

/** Saqlaydi (bor bo'lsa — qayta yozmaydi), sha256 qaytaradi. Atomik: vaqtinchalik fayl → rename. */
export async function putBlob(tenantId: string, buf: Buffer, ext: MediaExt): Promise<string> {
  const sha = createHash('sha256').update(buf).digest('hex');
  const file = blobPath(tenantId, sha, ext);
  try {
    const st = await fs.stat(file);
    if (st.size === buf.length) return sha;
  } catch {
    /* yo'q — yozamiz */
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmp, buf, { flag: 'wx', mode: 0o644 });
  try {
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.unlink(tmp).catch(() => undefined);
    throw e;
  }
  return sha;
}

// --- Imzolangan havolalar ---------------------------------------------------------------
const WINDOW_S = 86_400;
let fallbackSecret: Buffer | null = null;

function mediaKey(): Buffer {
  const raw =
    process.env.SKLAD_MEDIA_SECRET ||
    process.env.SUPABASE_JWT_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (raw) return createHash('sha256').update(`clary-sklad-media|${raw}`).digest();
  // Faqat lokal/dev: jarayon qayta ishga tushsa havolalar yangilanadi.
  fallbackSecret ??= randomBytes(32);
  return fallbackSecret;
}

function signature(tenantId: string, file: string, e: number): string {
  return createHmac('sha256', mediaKey())
    .update(`${tenantId.toLowerCase()}/${file}/${e}`)
    .digest('base64url');
}

/** Nisbiy havola (web: shu domen; mobil: API manzili oldiga qo'shiladi). */
export function signMediaUrl(
  tenantId: string,
  sha: string,
  ext: MediaExt,
  nowMs = Date.now(),
): string {
  const e = (Math.floor(nowMs / 1000 / WINDOW_S) + 2) * WINDOW_S;
  const file = `${sha}.${ext}`;
  return `/api/v1/warehouse-media/${tenantId.toLowerCase()}/${file}?e=${e}&s=${signature(tenantId, file, e)}`;
}

export function verifyMediaSignature(
  tenantId: string,
  file: string,
  e: unknown,
  s: unknown,
  nowMs = Date.now(),
): boolean {
  if (typeof e !== 'string' || typeof s !== 'string' || !/^\d{9,11}$/.test(e)) return false;
  const exp = Number(e);
  const nowS = nowMs / 1000;
  if (exp <= nowS || exp > nowS + 3 * WINDOW_S) return false;
  const want = Buffer.from(signature(tenantId, file, exp));
  const got = Buffer.from(s);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function mediaMaxAge(e: string, nowMs = Date.now()): number {
  return Math.max(0, Math.floor(Number(e) - nowMs / 1000));
}

// --- Javob ko'rinishi --------------------------------------------------------------------
export type MediaRef = { sha: string; thumb_sha: string; url: string; thumb_url: string };

/** `products p` bilan birga: asosiy surat. */
export const PRODUCT_IMAGE_JOIN =
  'LEFT JOIN media pm ON pm.id = p.image_id AND pm.deleted_at IS NULL';
export const PRODUCT_IMAGE_COLS =
  'pm.sha256 AS image_sha, pm.ext AS image_ext, pm.thumb_sha256 AS image_thumb_sha, pm.thumb_ext AS image_thumb_ext';

type ImageCols = 'image_sha' | 'image_ext' | 'image_thumb_sha' | 'image_thumb_ext';

/** SQL'dagi image_* ustunlari → `image: {sha, thumb_sha, url, thumb_url} | null`. */
export function withImage<T extends Record<string, unknown>>(
  tenantId: string,
  row: T,
): Omit<T, ImageCols> & { image: MediaRef | null } {
  const { image_sha, image_ext, image_thumb_sha, image_thumb_ext, ...rest } = row as Record<
    string,
    unknown
  >;
  const ok =
    typeof image_sha === 'string' &&
    SHA_RE.test(image_sha) &&
    isImageExt(image_ext) &&
    typeof image_thumb_sha === 'string' &&
    SHA_RE.test(image_thumb_sha) &&
    isImageExt(image_thumb_ext);
  return {
    ...(rest as Omit<T, ImageCols>),
    image: ok
      ? {
          sha: image_sha,
          thumb_sha: image_thumb_sha,
          url: signMediaUrl(tenantId, image_sha, image_ext),
          thumb_url: signMediaUrl(tenantId, image_thumb_sha, image_thumb_ext),
        }
      : null,
  };
}

type MediaDbRow = {
  id: string;
  sha256: string;
  ext: MediaExt;
  bytes: number;
  width: number | null;
  height: number | null;
  thumb_sha256: string;
  thumb_ext: MediaExt;
  thumb_bytes: number;
  sort: number;
  note: string | null;
  file_name: string | null;
  created_by: string | null;
  created_at: string;
};

export function mediaView(tenantId: string, m: MediaDbRow, primaryId: string | null = null) {
  return {
    id: m.id,
    sha: m.sha256,
    thumb_sha: m.thumb_sha256,
    url: signMediaUrl(tenantId, m.sha256, m.ext),
    thumb_url: signMediaUrl(tenantId, m.thumb_sha256, m.thumb_ext),
    ext: m.ext,
    file_name: m.file_name,
    width: m.width,
    height: m.height,
    bytes: m.bytes,
    note: m.note,
    sort: m.sort,
    is_primary: primaryId !== null && m.id === primaryId,
    created_by: m.created_by,
    created_at: m.created_at,
  };
}
export type MediaView = ReturnType<typeof mediaView>;

/** Egasining (mahsulot/hujjat) faol suratlari. */
export async function listMedia(
  q: Pool | PoolClient,
  tenantId: string,
  ownerType: MediaOwner,
  ownerId: string,
  primaryId: string | null = null,
): Promise<MediaView[]> {
  const r = await q.query<MediaDbRow>(
    `SELECT id, sha256, ext, bytes, width, height, thumb_sha256, thumb_ext, thumb_bytes, sort, note,
            file_name, created_by, created_at
       FROM media WHERE owner_type = $1 AND owner_id = $2 AND deleted_at IS NULL
      ORDER BY sort, created_at`,
    [ownerType, ownerId],
  );
  return r.rows.map((m) => mediaView(tenantId, m, primaryId));
}

// --- Servis ------------------------------------------------------------------------------
type Stored = {
  main: DecodedImage;
  thumb: DecodedImage;
  sha: string;
  thumbSha: string;
  note: string | null;
  primary: boolean;
  fileName: string | null;
};

type DocHead = {
  doc_type: string;
  warehouse_id: string;
  to_warehouse_id: string | null;
};

@Injectable()
export class WarehouseMediaService {
  constructor(private readonly db: WarehouseTenantDb) {}

  /** Tekshiradi va diskka yozadi (tranzaksiyadan OLDIN — uzoq I/O qulf ushlamasin). */
  private async store(a: Actor, body: unknown, allowPdf = false): Promise<Stored> {
    const x = parseInput(MediaUploadInput, body);
    const main = allowPdf
      ? decodeImageOrPdf(x.data, 'Fayl')
      : decodeImage(x.data, MAX_MAIN_BYTES, 'Surat');
    const thumb =
      x.thumb && main.ext !== 'pdf' ? decodeImage(x.thumb, MAX_THUMB_BYTES, 'Kichik nusxa') : main;
    const sha = await putBlob(a.tenantId, main.buf, main.ext);
    const thumbSha = thumb === main ? sha : await putBlob(a.tenantId, thumb.buf, thumb.ext);
    return {
      main,
      thumb,
      sha,
      thumbSha,
      note: x.note ?? null,
      primary: x.primary === true,
      fileName: x.file_name ?? null,
    };
  }

  /** Egasi qulflangan bo'lishi shart (FOR UPDATE) — son cheklovi va takror tekshiruvi aniq. */
  private async attach(
    c: PoolClient,
    a: Actor,
    ownerType: MediaOwner,
    ownerId: string,
    s: Stored,
    max: number,
  ): Promise<{ id: string; duplicate: boolean }> {
    const ex = await c.query<{ id: string }>(
      `SELECT id FROM media WHERE owner_type = $1 AND owner_id = $2 AND sha256 = $3 AND deleted_at IS NULL`,
      [ownerType, ownerId, s.sha],
    );
    if (ex.rows[0]) return { id: ex.rows[0].id, duplicate: true };
    const cnt = await c.query<{ n: number; s: number }>(
      `SELECT count(*)::int AS n, COALESCE(max(sort), 0)::int AS s
         FROM media WHERE owner_type = $1 AND owner_id = $2 AND deleted_at IS NULL`,
      [ownerType, ownerId],
    );
    if (cnt.rows[0]!.n >= max) {
      throw bad(`Ko‘pi bilan ${max} ta surat — avval keraksizini o‘chiring`, 'TOO_MANY_IMAGES');
    }
    const ins = await c.query<{ id: string }>(
      `INSERT INTO media (owner_type, owner_id, sha256, ext, bytes, width, height, thumb_sha256, thumb_ext,
                          thumb_bytes, sort, note, device_id, created_by, file_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING id`,
      [
        ownerType,
        ownerId,
        s.sha,
        s.main.ext,
        s.main.buf.length,
        s.main.width,
        s.main.height,
        s.thumbSha,
        s.thumb.ext,
        s.thumb.buf.length,
        cnt.rows[0]!.s + 1,
        s.note,
        a.device?.id ?? null,
        a.userId,
        s.fileName,
      ],
    );
    return { id: ins.rows[0]!.id, duplicate: false };
  }

  // --- Mahsulot suratlari ------------------------------------------------------------
  async listProductImages(a: Actor, productId: string) {
    requirePerm(a, 'products.view');
    return this.db.pool(a.tenantId, async (pool) => {
      const p = await pool.query<{ image_id: string | null }>(
        'SELECT image_id FROM products WHERE id = $1',
        [productId],
      );
      if (!p.rows[0]) throw new NotFoundException('Mahsulot topilmadi');
      return listMedia(pool, a.tenantId, 'product', productId, p.rows[0].image_id);
    });
  }

  async addProductImage(a: Actor, productId: string, body: unknown) {
    requirePerm(a, 'products.photo');
    const exists = await this.db.query(a.tenantId, 'SELECT 1 FROM products WHERE id = $1', [
      productId,
    ]);
    if (!exists.length) throw new NotFoundException('Mahsulot topilmadi');
    const s = await this.store(a, body);
    return this.db.tx(a.tenantId, async (c) => {
      const p = await c.query<{ image_id: string | null }>(
        'SELECT image_id FROM products WHERE id = $1 FOR UPDATE',
        [productId],
      );
      if (!p.rows[0]) throw new NotFoundException('Mahsulot topilmadi');
      const { id, duplicate } = await this.attach(
        c,
        a,
        'product',
        productId,
        s,
        MAX_PRODUCT_IMAGES,
      );
      let primaryId = p.rows[0].image_id;
      if (!primaryId || (s.primary && primaryId !== id)) {
        await c.query('UPDATE products SET image_id = $2, updated_at = now() WHERE id = $1', [
          productId,
          id,
        ]);
        primaryId = id;
      }
      if (!duplicate) {
        await auditEvent(c, a.userId, 'product.image_added', 'products', productId, {
          media_id: id,
          sha256: s.sha,
          bytes: s.main.buf.length,
        });
      }
      const images = await listMedia(c, a.tenantId, 'product', productId, primaryId);
      return { media: images.find((m) => m.id === id) ?? null, images, duplicate };
    });
  }

  async setPrimaryImage(a: Actor, productId: string, mediaId: string) {
    requirePerm(a, 'products.photo');
    return this.db.tx(a.tenantId, async (c) => {
      const p = await c.query('SELECT 1 FROM products WHERE id = $1 FOR UPDATE', [productId]);
      if (!p.rowCount) throw new NotFoundException('Mahsulot topilmadi');
      const m = await c.query(
        `SELECT 1 FROM media WHERE id = $1 AND owner_type = 'product' AND owner_id = $2 AND deleted_at IS NULL`,
        [mediaId, productId],
      );
      if (!m.rowCount) throw new NotFoundException('Surat topilmadi');
      await c.query('UPDATE products SET image_id = $2, updated_at = now() WHERE id = $1', [
        productId,
        mediaId,
      ]);
      await auditEvent(c, a.userId, 'product.image_primary', 'products', productId, {
        media_id: mediaId,
      });
      return { images: await listMedia(c, a.tenantId, 'product', productId, mediaId) };
    });
  }

  async removeProductImage(a: Actor, productId: string, mediaId: string) {
    requirePerm(a, 'products.photo');
    return this.db.tx(a.tenantId, async (c) => {
      const p = await c.query<{ image_id: string | null }>(
        'SELECT image_id FROM products WHERE id = $1 FOR UPDATE',
        [productId],
      );
      if (!p.rows[0]) throw new NotFoundException('Mahsulot topilmadi');
      const m = await c.query<{ created_by: string | null; sha256: string }>(
        `SELECT created_by, sha256 FROM media
          WHERE id = $1 AND owner_type = 'product' AND owner_id = $2 AND deleted_at IS NULL`,
        [mediaId, productId],
      );
      if (!m.rows[0]) throw new NotFoundException('Surat topilmadi');
      if (!hasPerm(a, 'products.manage') && m.rows[0].created_by !== a.userId) {
        throw new ForbiddenException({
          error: 'PERMISSION_DENIED',
          message: 'Boshqa xodim qo‘ygan suratni faqat katalog boshqaruvchisi o‘chiradi',
        });
      }
      await c.query('UPDATE media SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [
        mediaId,
        a.userId,
      ]);
      let primaryId = p.rows[0].image_id;
      if (primaryId === mediaId) {
        const next = await c.query<{ id: string }>(
          `SELECT id FROM media WHERE owner_type = 'product' AND owner_id = $1 AND deleted_at IS NULL
            ORDER BY sort, created_at LIMIT 1`,
          [productId],
        );
        primaryId = next.rows[0]?.id ?? null;
        await c.query('UPDATE products SET image_id = $2, updated_at = now() WHERE id = $1', [
          productId,
          primaryId,
        ]);
      }
      await auditEvent(c, a.userId, 'product.image_removed', 'products', productId, {
        media_id: mediaId,
        sha256: m.rows[0].sha256,
      });
      return { images: await listMedia(c, a.tenantId, 'product', productId, primaryId) };
    });
  }

  // --- Hujjat ilovalari (nakladnoy, dalolatnoma, shikastlangan tovar surati) ----------
  private checkDocAccess(a: Actor, d: DocHead) {
    requirePerm(a, 'docs.view');
    if (
      a.warehouseIds &&
      !a.warehouseIds.includes(d.warehouse_id) &&
      !(d.to_warehouse_id && a.warehouseIds.includes(d.to_warehouse_id))
    ) {
      throw new ForbiddenException({
        error: 'WAREHOUSE_DENIED',
        message: 'Bu omborda ishlash huquqingiz yo‘q',
      });
    }
    const perm = DOC_PERMISSION[d.doc_type];
    if (perm) requirePerm(a, perm);
  }

  private async docHead(c: Pool | PoolClient, docId: string, lock: boolean): Promise<DocHead> {
    const r = await c.query<DocHead>(
      `SELECT doc_type, warehouse_id, to_warehouse_id FROM stock_documents WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
      [docId],
    );
    if (!r.rows[0]) throw new NotFoundException('Hujjat topilmadi');
    return r.rows[0];
  }

  async addDocumentAttachment(a: Actor, docId: string, body: unknown) {
    // Ruxsat diskka yozishdan OLDIN tekshiriladi.
    await this.db.pool(a.tenantId, async (pool) =>
      this.checkDocAccess(a, await this.docHead(pool, docId, false)),
    );
    const s = await this.store(a, body);
    return this.db.tx(a.tenantId, async (c) => {
      this.checkDocAccess(a, await this.docHead(c, docId, true));
      const { id, duplicate } = await this.attach(c, a, 'document', docId, s, MAX_DOC_ATTACHMENTS);
      if (!duplicate) {
        await auditEvent(c, a.userId, 'document.attachment_added', 'stock_documents', docId, {
          media_id: id,
          sha256: s.sha,
        });
      }
      const attachments = await listMedia(c, a.tenantId, 'document', docId);
      return { media: attachments.find((m) => m.id === id) ?? null, attachments, duplicate };
    });
  }

  async removeDocumentAttachment(a: Actor, docId: string, mediaId: string) {
    return this.db.tx(a.tenantId, async (c) => {
      this.checkDocAccess(a, await this.docHead(c, docId, true));
      const m = await c.query<{ created_by: string | null; sha256: string }>(
        `SELECT created_by, sha256 FROM media
          WHERE id = $1 AND owner_type = 'document' AND owner_id = $2 AND deleted_at IS NULL`,
        [mediaId, docId],
      );
      if (!m.rows[0]) throw new NotFoundException('Ilova topilmadi');
      if (m.rows[0].created_by !== a.userId && !a.isOwner && !hasPerm(a, 'docs.cancel')) {
        throw new ForbiddenException({
          error: 'PERMISSION_DENIED',
          message: 'Boshqa xodim qo‘ygan ilovani o‘chirish uchun ruxsat yo‘q',
        });
      }
      await c.query('UPDATE media SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [
        mediaId,
        a.userId,
      ]);
      await auditEvent(c, a.userId, 'document.attachment_removed', 'stock_documents', docId, {
        media_id: mediaId,
        sha256: m.rows[0].sha256,
      });
      return { attachments: await listMedia(c, a.tenantId, 'document', docId) };
    });
  }

  // --- Yetkazib beruvchi hujjatlari (shartnoma nusxasi: rasm yoki PDF) -----------------
  async listSupplierFiles(a: Actor, supplierId: string) {
    requirePerm(a, 'parties.view');
    return this.db.pool(a.tenantId, (pool) => listMedia(pool, a.tenantId, 'supplier', supplierId));
  }

  async addSupplierFile(a: Actor, supplierId: string, body: unknown) {
    requirePerm(a, 'parties.manage');
    const exists = await this.db.query(a.tenantId, 'SELECT 1 FROM suppliers WHERE id = $1', [
      supplierId,
    ]);
    if (!exists.length) throw new NotFoundException('Yetkazib beruvchi topilmadi');
    const s = await this.store(a, body, true);
    return this.db.tx(a.tenantId, async (c) => {
      const p = await c.query('SELECT 1 FROM suppliers WHERE id = $1 FOR UPDATE', [supplierId]);
      if (!p.rowCount) throw new NotFoundException('Yetkazib beruvchi topilmadi');
      const { id, duplicate } = await this.attach(
        c,
        a,
        'supplier',
        supplierId,
        s,
        MAX_SUPPLIER_FILES,
      );
      if (!duplicate) {
        await auditEvent(c, a.userId, 'supplier.file_added', 'suppliers', supplierId, {
          media_id: id,
          sha256: s.sha,
          ext: s.main.ext,
        });
      }
      const files = await listMedia(c, a.tenantId, 'supplier', supplierId);
      return { media: files.find((m) => m.id === id) ?? null, files, duplicate };
    });
  }

  async removeSupplierFile(a: Actor, supplierId: string, mediaId: string) {
    requirePerm(a, 'parties.manage');
    return this.db.tx(a.tenantId, async (c) => {
      const m = await c.query<{ sha256: string }>(
        `SELECT sha256 FROM media
          WHERE id = $1 AND owner_type = 'supplier' AND owner_id = $2 AND deleted_at IS NULL`,
        [mediaId, supplierId],
      );
      if (!m.rows[0]) throw new NotFoundException('Fayl topilmadi');
      await c.query('UPDATE media SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [
        mediaId,
        a.userId,
      ]);
      await auditEvent(c, a.userId, 'supplier.file_removed', 'suppliers', supplierId, {
        media_id: mediaId,
        sha256: m.rows[0].sha256,
      });
      return { files: await listMedia(c, a.tenantId, 'supplier', supplierId) };
    });
  }
}
