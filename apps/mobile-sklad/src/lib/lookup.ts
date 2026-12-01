import { parseScan } from '@clary/utils';

import { ApiError, http, isNetworkError } from './api';
import { lookupLocal } from './catalog';
import type { Lookup, Product } from './types';

export type Found = {
  product: Product;
  unit: { name: string; factor: number; sale_price?: number | null } | null;
  scan: Lookup['scan'] | null;
  lot: Lookup['lot'];
  offline: boolean;
  /**
   * Markirovka (DataMatrix) — har dona uchun noyob kod. `raw` serverga xuddi
   * skanerdan kelgandek yuboriladi; `status` — ro'yxatdagi holati ('new' —
   * hali kiritilmagan, 'in_stock' — allaqachon omborda, 'sold' — sotilgan).
   */
  marking?: { raw: string; serial: string | null; status: string } | null;
};

/** Skanerdan kelgan satr DataMatrix markirovka kodimi (GTIN + seriya)? */
export function markingOf(code: string): { serial: string; gtin: string | null } | null {
  const p = parseScan(code);
  return p.kind === 'gs1' && p.serial ? { serial: p.serial, gtin: p.gtin ?? null } : null;
}

/** Kod → mahsulot: onlayn — server (GS1, qadoq, partiya, markirovka), oflayn — telefondagi katalog. */
export async function lookupCode(code: string, warehouseId?: string | null): Promise<Found | null> {
  try {
    const r = await http.get<Lookup>('/products/lookup', {
      code,
      warehouse_id: warehouseId ?? undefined,
    });
    return {
      product: r.product,
      unit: r.unit,
      scan: r.scan,
      lot: r.lot,
      offline: false,
      marking: r.marking
        ? { raw: code, serial: r.scan.serial ?? null, status: r.marking.status }
        : null,
    };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    if (isNetworkError(e)) {
      const l = lookupLocal(code);
      if (!l) return null;
      // Oflayn: GS1 kodni telefonda o'qiymiz — partiya/muddat va markirovka yo'qolmasin.
      const p = parseScan(code);
      const mk = markingOf(code);
      return {
        product: l.product,
        unit: l.unit,
        scan:
          p.kind === 'gs1'
            ? {
                kind: p.kind,
                expiry: p.expiry ?? null,
                batch: p.batch ?? null,
                serial: p.serial ?? null,
                gtin: p.gtin ?? null,
              }
            : null,
        lot: null,
        offline: true,
        marking: mk ? { raw: code, serial: mk.serial, status: 'unknown' } : null,
      };
    }
    throw e;
  }
}

// --- Ekranlar orasida bir martalik uzatish (skaner → kirim, yangi mahsulot → kirim) ---
let pending: Found[] = [];
export function handoff(f: Found) {
  pending.push(f);
}
export function takeHandoff(): Found[] {
  const x = pending;
  pending = [];
  return x;
}

type CodeListener = (code: string) => void;
let codeListener: CodeListener | null = null;
/** Modal skaner natijasini chaqirgan ekranga qaytarish. */
export function listenScan(fn: CodeListener | null) {
  codeListener = fn;
}
export function emitScan(code: string): boolean {
  if (!codeListener) return false;
  codeListener(code);
  return true;
}
