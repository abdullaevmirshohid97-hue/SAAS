import { parseScan } from '@clary/utils';

export const WAREHOUSE_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
const RESERVED_WAREHOUSE_SLUGS = new Set([
  'admin',
  'api',
  'app',
  'auth',
  'cdn',
  'static',
  'status',
  'support',
  'www',
]);

export function warehouseHostname(slug: string, baseDomain = 'sklad.clary.uz'): string {
  const normalizedSlug = slug.trim().toLowerCase();
  const normalizedDomain = baseDomain.trim().toLowerCase();

  if (
    !WAREHOUSE_SLUG_PATTERN.test(normalizedSlug) ||
    RESERVED_WAREHOUSE_SLUGS.has(normalizedSlug)
  ) {
    throw new Error('Warehouse slug must contain lowercase letters, numbers, or internal hyphens.');
  }
  if (
    normalizedDomain.length > 253 ||
    !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(normalizedDomain)
  ) {
    throw new Error('WAREHOUSE_BASE_DOMAIN must be a valid DNS hostname.');
  }

  return `${normalizedSlug}.${normalizedDomain}`;
}

export function warehouseDatabaseNames(tenantId: string): {
  databaseName: string;
  databaseRole: string;
} {
  const compactId = tenantId.replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(compactId)) {
    throw new Error('Invalid warehouse tenant UUID.');
  }
  const suffix = compactId;
  return {
    databaseName: `clary_wh_${suffix}`,
    databaseRole: `clary_role_${suffix}`,
  };
}

export function quotePostgresIdentifier(value: string): string {
  if (!value || value.includes('\0')) throw new Error('Invalid PostgreSQL identifier.');
  return `"${value.replace(/"/g, '""')}"`;
}

/** Nechanchi urinishdan keyin FAILED (Super Admin "Qayta urinish" bosguncha). */
export const WAREHOUSE_MAX_ATTEMPTS = 5;

/**
 * Keyingi urinishgacha kutish (ms): 15 s, 30 s, 1 min, 2 min, … ko'pi bilan 15 min.
 * `attempt` — hozir tugagan urinish raqami (1 dan).
 */
export function provisioningBackoffMs(attempt: number): number {
  const n = Math.max(1, Math.floor(attempt));
  return Math.min(15_000 * 2 ** (n - 1), 15 * 60_000);
}

/** Urinish xato bilan tugadi — keyingi holat. */
export function provisioningFailureState(attempt: number): 'PENDING' | 'FAILED' {
  return attempt >= WAREHOUSE_MAX_ATTEMPTS ? 'FAILED' : 'PENDING';
}

/**
 * Xato matnidan ulanish satri va parollarni olib tashlaydi — server logiga
 * yozish uchun (bazaga/Super Admin'ga baribir faqat umumiy xabar boradi).
 */
export function redactInfraError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[redacted]')
    .replace(/(password\s*[=:]\s*)\S+/gi, '$1[redacted]')
    .replace(/PASSWORD\s+'[^']*'/gi, "PASSWORD '[redacted]'")
    .slice(0, 500);
}

/**
 * So'rov asosiy Sklad domeniga keldimi (sklad.clary.uz yoki lokal ishlab chiqish).
 * Faqat shu holatda kompaniya X-Sklad-Tenant sarlavhasidan olinadi.
 */
export function isWarehouseBaseHost(
  host: string,
  baseDomain: string = process.env.WAREHOUSE_BASE_DOMAIN ?? 'sklad.clary.uz',
): boolean {
  const h = (host ?? '').toLowerCase().split(':')[0] ?? '';
  return h === baseDomain.toLowerCase() || h === 'localhost' || h === '127.0.0.1';
}

/** RegExp uchun matnni xavfsiz qiladi (nuqta va boshqa maxsus belgilar). */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Sklad API CORS: admin.clary.uz (Super Admin), asosiy domen va kompaniya
 * subdomenlari (`<slug>.sklad.clary.uz`). Nuqtalar ESCAPE qilinadi — aks holda
 * `a-skladxclary.uz` kabi o'xshash begona domen ham o'tib ketardi.
 */
export function skladCorsOrigin(
  baseDomain: string,
  extraOrigins: string = process.env.SKLAD_CORS_ORIGINS ?? '',
  production: boolean = process.env.NODE_ENV === 'production',
) {
  const tenant = new RegExp(
    `^https://[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?\\.${escapeRegExp(baseDomain)}$`,
  );
  const fixed = new Set([
    'https://admin.clary.uz',
    `https://${baseDomain}`,
    ...extraOrigins
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ]);
  return (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
    // Origin yo'q (curl, server→server) — CORS emas, ruxsat (auth baribir shart).
    if (!origin) return cb(null, true);
    if (fixed.has(origin) || tenant.test(origin)) return cb(null, true);
    if (!production && /^http:\/\/localhost:\d+$/.test(origin)) return cb(null, true);
    return cb(null, false);
  };
}

// -----------------------------------------------------------------------------
// Sklad 2.2: markirovka kodi, ombor kodi, polka diapazoni
// -----------------------------------------------------------------------------

export type MarkingCode = {
  /** Ro'yxat kaliti: GS1 bo'lsa "01<GTIN-14>21<seriya>", aks holda satrning o'zi. */
  code: string;
  raw: string;
  gtin: string | null;
  serial: string | null;
  lot_no: string | null;
  expiry: string | null;
};

/**
 * Skanerdan kelgan satr markirovka kodimi (har dona uchun noyob kod)? GS1
 * DataMatrix (GTIN + seriya) — kalit GTIN va seriyadan (kripto qismi har
 * o'qishda bir xil, lekin skaner GS belgisini turlicha yuborishi mumkin).
 * Oddiy EAN/GTIN shtrix-kod — markirovka EMAS (null).
 */
export function markingKey(input: string): MarkingCode | null {
  // eslint-disable-next-line no-control-regex
  const raw = String(input ?? '')
    .replace(/[\r\n\t]/g, '')
    .trim();
  if (raw.length < 8) return null;
  const p = parseScan(raw);
  if (p.kind === 'gs1' && p.gtin && p.serial) {
    return {
      code: `01${p.gtin}21${p.serial}`,
      raw,
      gtin: p.gtin,
      serial: p.serial,
      lot_no: p.batch ?? null,
      expiry: p.expiry ?? null,
    };
  }
  if (p.kind === 'gs1' || p.kind === 'gtin' || p.kind === 'clary-sale' || p.kind === 'url') {
    return null;
  }
  // Boshqa tizim kodi (masalan, QR) — satrning o'zi noyob deb olinadi.
  if (!/[A-Za-z]/.test(raw) || raw.length < 16) return null;
  return { code: raw, raw, gtin: null, serial: null, lot_no: null, expiry: null };
}

const LATIN: Record<string, string> = {
  а: 'A',
  б: 'B',
  в: 'V',
  г: 'G',
  ғ: 'G',
  д: 'D',
  е: 'E',
  ё: 'YO',
  ж: 'J',
  з: 'Z',
  и: 'I',
  й: 'Y',
  к: 'K',
  қ: 'Q',
  л: 'L',
  м: 'M',
  н: 'N',
  о: 'O',
  п: 'P',
  р: 'R',
  с: 'S',
  т: 'T',
  у: 'U',
  ў: 'O',
  ф: 'F',
  х: 'X',
  ҳ: 'H',
  ц: 'S',
  ч: 'CH',
  ш: 'SH',
  щ: 'SH',
  ъ: '',
  ы: 'I',
  ь: '',
  э: 'E',
  ю: 'YU',
  я: 'YA',
};

/** Ombor nomidan kod: "Asosiy ombor" → "ASOSIY-OMBOR", "Do'kon №2" → "DOKON-2". */
export function warehouseCodeFromName(name: string): string {
  const s = [...String(name ?? '').toLowerCase()]
    .map((ch) => LATIN[ch] ?? ch)
    .join('')
    .toUpperCase()
    .replace(/['‘’ʻʼ`]/g, '')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');
  return s || 'OMBOR';
}

/**
 * Polka diapazoni: "A1-A12" → A1…A12, "B01-B05" → B01…B05 (nol bilan),
 * "C" (diapazonsiz) → ["C"]. Ko'pi bilan 500 ta.
 */
export function expandLocationRange(input: string): string[] {
  const s = String(input ?? '')
    .trim()
    .toUpperCase();
  const m = /^([A-ZЀ-ӿ]*[-./]?)(\d+)\s*[-–—]\s*\1?(\d+)$/.exec(s);
  if (!m) return s ? [s] : [];
  const prefix = m[1] ?? '';
  const from = Number(m[2]);
  const to = Number(m[3]);
  if (!(to >= from) || to - from > 499) return [];
  const width = m[2]!.length > 1 && m[2]!.startsWith('0') ? m[2]!.length : 0;
  const out: string[] = [];
  for (let n = from; n <= to; n++)
    out.push(`${prefix}${width ? String(n).padStart(width, '0') : n}`);
  return out;
}
