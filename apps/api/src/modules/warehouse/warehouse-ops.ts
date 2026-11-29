// =============================================================================
// CLARY Sklad — sof qoidalar (rollar, harakat turlari, tekshiruvlar). Test qilinadi.
// =============================================================================
import { z } from 'zod';

export const WAREHOUSE_ROLES = [
  'warehouse_viewer',
  'warehouse_operator',
  'warehouse_manager',
  'warehouse_admin',
  'warehouse_owner',
] as const;
export type WarehouseRole = (typeof WAREHOUSE_ROLES)[number];

/** Rol darajasi: ko'ruvchi < operator < menejer < admin < ega. */
export function roleRank(role: string): number {
  const i = WAREHOUSE_ROLES.indexOf(role as WarehouseRole);
  return i < 0 ? -1 : i;
}

export function hasWarehouseRole(role: string, min: WarehouseRole): boolean {
  return roleRank(role) >= roleRank(min);
}

/** Kirim (+) yoki chiqim (−) — stock_balances view bilan AYNAN bir xil. */
const INBOUND = new Set([
  'opening',
  'receipt',
  'transfer_in',
  'return_in',
  'adjustment',
  'adjustment_in',
]);
export function movementSign(type: string): 1 | -1 {
  return INBOUND.has(type) ? 1 : -1;
}

export const MOVEMENT_KINDS = [
  'receipt',
  'issue',
  'transfer',
  'adjustment_in',
  'adjustment_out',
] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export const MovementSchema = z
  .object({
    kind: z.enum(MOVEMENT_KINDS),
    warehouse_id: z.string().uuid(),
    to_warehouse_id: z.string().uuid().optional(),
    note: z.string().trim().max(500).optional(),
    lines: z
      .array(
        z.object({
          product_id: z.string().uuid(),
          quantity: z.number().positive().max(1e9),
          unit_cost: z.number().min(0).max(1e12).optional(),
        }),
      )
      .min(1)
      .max(500),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'transfer') {
      if (!v.to_warehouse_id) {
        ctx.addIssue({ code: 'custom', message: "Ko'chirish uchun qabul qiluvchi ombor kerak" });
      } else if (v.to_warehouse_id === v.warehouse_id) {
        ctx.addIssue({ code: 'custom', message: 'Bir omborning o‘ziga ko‘chirib bo‘lmaydi' });
      }
    }
    const ids = v.lines.map((l) => l.product_id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', message: 'Bir mahsulot bir hujjatda ikki marta' });
    }
  });
export type MovementInput = z.infer<typeof MovementSchema>;

/** Hujjat turi → ledger yozuvlari (ko'chirish = chiqim + kirim). */
export function ledgerRowsFor(
  m: MovementInput,
): Array<{
  warehouse_id: string;
  product_id: string;
  movement_type: string;
  quantity: number;
  unit_cost: number;
}> {
  const rows: Array<{
    warehouse_id: string;
    product_id: string;
    movement_type: string;
    quantity: number;
    unit_cost: number;
  }> = [];
  for (const l of m.lines) {
    const base = { product_id: l.product_id, quantity: l.quantity, unit_cost: l.unit_cost ?? 0 };
    if (m.kind === 'transfer') {
      rows.push({ ...base, warehouse_id: m.warehouse_id, movement_type: 'transfer_out' });
      rows.push({ ...base, warehouse_id: m.to_warehouse_id!, movement_type: 'transfer_in' });
    } else {
      rows.push({ ...base, warehouse_id: m.warehouse_id, movement_type: m.kind });
    }
  }
  return rows;
}

/** Chiqim qoldiqdan oshmasin (manfiy qoldiq taqiqlangan). */
export function insufficientLines(
  rows: Array<{
    warehouse_id: string;
    product_id: string;
    movement_type: string;
    quantity: number;
  }>,
  available: Map<string, number>,
): Array<{ product_id: string; warehouse_id: string; need: number; have: number }> {
  const need = new Map<string, number>();
  for (const r of rows) {
    if (movementSign(r.movement_type) > 0) continue;
    const k = `${r.warehouse_id}:${r.product_id}`;
    need.set(k, (need.get(k) ?? 0) + r.quantity);
  }
  const bad: Array<{ product_id: string; warehouse_id: string; need: number; have: number }> = [];
  for (const [k, n] of need) {
    const have = available.get(k) ?? 0;
    if (n > have + 1e-9) {
      const [warehouse_id, product_id] = k.split(':') as [string, string];
      bad.push({ product_id, warehouse_id, need: n, have });
    }
  }
  return bad;
}

export const ProductSchema = z.object({
  sku: z.string().trim().min(1).max(64),
  barcode: z.string().trim().max(64).optional().nullable(),
  name: z.string().trim().min(1).max(200),
  base_unit: z.enum(['pcs', 'kg', 'g', 'l', 'm', 'box', 'pack']).default('pcs'),
  purchase_price: z.number().min(0).max(1e12).default(0),
  sale_price: z.number().min(0).max(1e12).default(0),
  is_active: z.boolean().default(true),
});

/** Tahrir — faqat yuborilgan maydonlar (defaultsiz, aks holda PATCH narxni 0 qilardi). */
export const ProductUpdateSchema = z
  .object({
    sku: z.string().trim().min(1).max(64),
    barcode: z.string().trim().max(64).nullable(),
    name: z.string().trim().min(1).max(200),
    base_unit: z.enum(['pcs', 'kg', 'g', 'l', 'm', 'box', 'pack']),
    purchase_price: z.number().min(0).max(1e12),
    sale_price: z.number().min(0).max(1e12),
    is_active: z.boolean(),
  })
  .partial()
  .strict();

export const WarehouseSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(120),
  address: z.string().trim().max(300).optional().nullable(),
});

export const SaleSchema = z.object({
  warehouse_id: z.string().uuid(),
  customer_id: z.string().uuid().optional(),
  lines: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        quantity: z.number().positive().max(1e9),
        unit_price: z.number().min(0).max(1e12),
      }),
    )
    .min(1)
    .max(500),
});

/** Sotuv hujjati raqami: S-YYMMDD-XXXX (vaqt + tasodif — UNIQUE). */
export function saleNumber(now = new Date(), rand = Math.random()): string {
  const y = String(now.getUTCFullYear()).slice(2);
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const r = Math.floor(rand * 36 ** 5)
    .toString(36)
    .toUpperCase()
    .padStart(5, '0');
  return `S-${y}${m}${d}-${r}`;
}
