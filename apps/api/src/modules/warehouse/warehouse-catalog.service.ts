import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';

import { barcodeLookupKeys, internalEan13, parseScan } from '@clary/utils';

import { assertWarehouse, hasPerm, requirePerm, type Actor } from './warehouse-access';
import { auditEvent, nextSequence, num, parseInput, WarehouseTenantDb } from './warehouse-db';
import { WarehouseDocumentsService } from './warehouse-documents.service';
import {
  CategoryInput,
  LocationBulkInput,
  LocationInput,
  LocationPatch,
  ProductImportInput,
  ProductLocationInput,
  ProductInput,
  ProductPatch,
  UNITS,
  WarehouseInput,
  WarehousePatch,
} from './warehouse-inputs';
import { listMedia, PRODUCT_IMAGE_COLS, PRODUCT_IMAGE_JOIN, withImage } from './warehouse-media';
import { nameSimilarity, normalizeName } from './warehouse-posting';
import { markingKey, warehouseCodeFromName } from './warehouse-utils';

// =============================================================================
// Katalog (Oracle: Item Master) va omborlar.
// =============================================================================

const COST_FIELDS = [
  'purchase_price',
  'last_cost',
  'avg_cost',
  'stock_value',
  'markup_pct',
] as const;

/** Tannarx ko'rish huquqi bo'lmasa — tannarx maydonlari olib tashlanadi. */
export function hideCost<T extends Record<string, unknown>>(a: Actor, row: T): T {
  if (hasPerm(a, 'stock.value')) return row;
  const out = { ...row };
  for (const f of COST_FIELDS) delete (out as Record<string, unknown>)[f];
  return out;
}

const UNIT_ALIASES: Record<string, (typeof UNITS)[number]> = {
  dona: 'pcs',
  shtuk: 'pcs',
  sht: 'pcs',
  шт: 'pcs',
  pcs: 'pcs',
  kg: 'kg',
  кг: 'kg',
  g: 'g',
  gr: 'g',
  г: 'g',
  l: 'l',
  litr: 'l',
  л: 'l',
  ml: 'ml',
  m: 'm',
  metr: 'm',
  м: 'm',
  m2: 'm2',
  quti: 'box',
  box: 'box',
  коробка: 'box',
  pachka: 'pack',
  pack: 'pack',
  пачка: 'pack',
  set: 'set',
  komplekt: 'set',
};

export function parseUnit(v: unknown): (typeof UNITS)[number] | null {
  if (v === null || v === undefined || String(v).trim() === '') return 'pcs';
  return UNIT_ALIASES[String(v).trim().toLowerCase().replace(/\.$/, '')] ?? null;
}

export function parseNum(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/\s/g, '').replace(/'/g, '').replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const cleanCode = (v: unknown) => {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\s+/g, '').toUpperCase();
};

@Injectable()
export class WarehouseCatalogService {
  constructor(
    private readonly db: WarehouseTenantDb,
    private readonly docs: WarehouseDocumentsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Mahsulotlar
  // ---------------------------------------------------------------------------
  async listProducts(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'products.view');
    const f = z
      .object({
        q: z.string().trim().max(100).optional(),
        category_id: z.string().uuid().optional(),
        active: z.enum(['1', '0', 'all']).default('1'),
        warehouse_id: z.string().uuid().optional(),
        filter: z.enum(['low', 'zero', 'in_stock']).optional(),
        limit: z.coerce.number().int().min(1).max(1000).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(query);
    if (f.warehouse_id) assertWarehouse(a, f.warehouse_id);
    const p: unknown[] = [];
    const $ = (v: unknown) => {
      p.push(v);
      return `$${p.length}`;
    };
    const where: string[] = [];
    if (f.active !== 'all') where.push(`p.is_active = ${$(f.active === '1')}`);
    if (f.category_id) where.push(`p.category_id = ${$(f.category_id)}`);
    if (f.q) {
      const keys = barcodeLookupKeys(f.q);
      const q = $(f.q);
      const k = $(keys);
      where.push(`(p.name ILIKE '%' || ${q} || '%' OR p.sku ILIKE ${q} || '%' OR p.barcode = ANY(${k}::text[])
        OR p.brand ILIKE ${q} || '%'
        OR EXISTS (SELECT 1 FROM product_units u WHERE u.product_id = p.id AND u.barcode = ANY(${k}::text[])))`);
    }
    const whs = f.warehouse_id ? [f.warehouse_id] : a.warehouseIds;
    const whFilter = whs ? `AND o.warehouse_id = ANY(${$(whs)}::uuid[])` : '';
    const having =
      f.filter === 'low'
        ? 'WHERE p.min_qty IS NOT NULL AND COALESCE(s.qty, 0) - COALESCE(s.reserved, 0) <= p.min_qty'
        : f.filter === 'zero'
          ? 'WHERE COALESCE(s.qty, 0) = 0'
          : f.filter === 'in_stock'
            ? 'WHERE COALESCE(s.qty, 0) > 0'
            : '';
    const lim = $(f.limit);
    const off = $(f.offset);
    const rows = await this.db.query(
      a.tenantId,
      `WITH base AS (
         SELECT p.* FROM products p ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ), s AS (
         SELECT o.product_id, sum(o.qty) AS qty, sum(o.reserved) AS reserved, sum(o.qty * o.avg_cost) AS value
           FROM stock_onhand o WHERE o.product_id IN (SELECT id FROM base) ${whFilter}
          GROUP BY o.product_id
       )
       SELECT p.id, p.sku, p.barcode, p.name, p.brand, p.base_unit, p.category_id, c.name AS category_name,
              p.purchase_price, p.last_cost, p.sale_price, p.wholesale_price, p.markup_pct, p.vat_rate,
              p.mxik_code, p.min_qty, p.max_qty, p.track_lots, p.marking_required, p.is_active,
              COALESCE(s.qty, 0) AS stock, COALESCE(s.reserved, 0) AS reserved,
              COALESCE(s.qty, 0) - COALESCE(s.reserved, 0) AS available,
              CASE WHEN COALESCE(s.qty, 0) > 0 THEN round(s.value / s.qty, 2) ELSE p.last_cost END AS avg_cost,
              round(COALESCE(s.value, 0), 2) AS stock_value,
              (SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'factor', u.factor, 'barcode', u.barcode,
                                                 'sale_price', u.sale_price) ORDER BY u.factor)
                 FROM product_units u WHERE u.product_id = p.id) AS units,
              ${
                f.warehouse_id
                  ? `(SELECT jsonb_build_object('id', l.id, 'code', l.code) FROM product_locations pl
                   JOIN warehouse_locations l ON l.id = pl.location_id
                  WHERE pl.product_id = p.id AND pl.warehouse_id = ${$(f.warehouse_id)}) AS location,`
                  : ''
              }
              ${PRODUCT_IMAGE_COLS},
              count(*) OVER()::int AS total_count
         FROM base p
         LEFT JOIN s ON s.product_id = p.id
         LEFT JOIN product_categories c ON c.id = p.category_id
         ${PRODUCT_IMAGE_JOIN}
         ${having}
        ORDER BY p.name
        LIMIT ${lim} OFFSET ${off}`,
      p,
    );
    return {
      items: rows.map((r) => withImage(a.tenantId, hideCost(a, r))),
      total: (rows[0]?.total_count as number | undefined) ?? 0,
    };
  }

  async getProduct(a: Actor, id: string) {
    requirePerm(a, 'products.view');
    return this.db.pool(a.tenantId, async (pool) => {
      const r = await pool.query(
        `SELECT p.*, c.name AS category_name, s.name AS default_supplier_name, ${PRODUCT_IMAGE_COLS}
           FROM products p LEFT JOIN product_categories c ON c.id = p.category_id
           LEFT JOIN suppliers s ON s.id = p.default_supplier_id
           ${PRODUCT_IMAGE_JOIN}
          WHERE p.id = $1`,
        [id],
      );
      if (!r.rows[0]) throw new NotFoundException('Mahsulot topilmadi');
      const images = await listMedia(pool, a.tenantId, 'product', id, r.rows[0].image_id ?? null);
      const units = await pool.query(
        'SELECT id, name, factor, barcode, sale_price FROM product_units WHERE product_id = $1 ORDER BY factor',
        [id],
      );
      const locations = await pool.query(
        `SELECT pl.warehouse_id, w.name AS warehouse_name, l.id AS location_id, l.code AS location_code
           FROM product_locations pl JOIN warehouse_locations l ON l.id = pl.location_id
           JOIN warehouses w ON w.id = pl.warehouse_id
          WHERE pl.product_id = $1 AND ($2::uuid[] IS NULL OR pl.warehouse_id = ANY($2::uuid[]))
          ORDER BY w.name`,
        [id, a.warehouseIds],
      );
      const marking = await pool.query<{ in_stock: string; sold: string }>(
        `SELECT count(*) FILTER (WHERE status = 'in_stock') AS in_stock,
                count(*) FILTER (WHERE status = 'sold') AS sold
           FROM marking_codes WHERE product_id = $1`,
        [id],
      );
      const stock = await pool.query(
        `SELECT o.warehouse_id, w.name AS warehouse_name, o.qty, o.reserved, o.qty - o.reserved AS available,
                o.avg_cost, round(o.qty * o.avg_cost, 2) AS stock_value, o.last_in_at, o.last_out_at
           FROM stock_onhand o JOIN warehouses w ON w.id = o.warehouse_id
          WHERE o.product_id = $1 AND (o.qty <> 0 OR o.reserved <> 0)
            AND ($2::uuid[] IS NULL OR o.warehouse_id = ANY($2::uuid[]))
          ORDER BY w.name`,
        [id, a.warehouseIds],
      );
      const lots = await pool.query(
        `SELECT lo.warehouse_id, w.name AS warehouse_name, l.id AS lot_id, l.lot_no,
                to_char(l.expiry_date, 'YYYY-MM-DD') AS expiry_date, lo.qty
           FROM stock_lot_onhand lo JOIN stock_lots l ON l.id = lo.lot_id JOIN warehouses w ON w.id = lo.warehouse_id
          WHERE l.product_id = $1 AND lo.qty > 0 AND ($2::uuid[] IS NULL OR lo.warehouse_id = ANY($2::uuid[]))
          ORDER BY l.expiry_date NULLS LAST`,
        [id, a.warehouseIds],
      );
      const receipts = await pool.query(
        `SELECT d.id, d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS doc_date, s.name AS supplier_name,
                l.quantity, l.unit_cost
           FROM stock_ledger l JOIN stock_documents d ON d.id = l.document_id
           LEFT JOIN suppliers s ON s.id = d.supplier_id
          WHERE l.product_id = $1 AND l.movement_type = 'receipt'
          ORDER BY l.occurred_at DESC LIMIT 10`,
        [id],
      );
      const sales30 = await pool.query<{ q: string }>(
        `SELECT COALESCE(sum(quantity), 0) AS q FROM stock_ledger
          WHERE product_id = $1 AND movement_type = 'sale' AND occurred_at > now() - interval '30 days'`,
        [id],
      );
      return withImage(
        a.tenantId,
        hideCost(a, {
          ...r.rows[0],
          units: units.rows,
          locations: locations.rows,
          marking: {
            in_stock: num(marking.rows[0]?.in_stock),
            sold: num(marking.rows[0]?.sold),
          },
          stock: stock.rows.map((x) => hideCost(a, x)),
          lots: lots.rows,
          receipts: hasPerm(a, 'stock.value') ? receipts.rows : [],
          sold_30d: num(sales30.rows[0]?.q),
          images,
        }),
      );
    });
  }

  /**
   * Skaner/qo'lda kiritilgan kod → mahsulot (+ qadoq birligi). EAN-13/GTIN-14,
   * GS1 DataMatrix (muddat, partiya), qadoq shtrix-kodi va SKU qo'llab-quvvatlanadi.
   */
  async lookup(a: Actor, code: string, warehouseId?: string) {
    requirePerm(a, 'products.view');
    const raw = (code ?? '').trim();
    if (!raw) throw new BadRequestException('Kod bo‘sh');
    const parsed = parseScan(raw);
    const keys = barcodeLookupKeys(raw);
    const wh = warehouseId ?? null;
    if (wh) assertWarehouse(a, wh);
    const rows = await this.db.query<Record<string, unknown> & { unit_id: string | null }>(
      a.tenantId,
      `WITH hit AS (
         SELECT p.id AS product_id, NULL::uuid AS unit_id, NULL::text AS unit_name, 1::numeric AS factor, 1 AS pri
           FROM products p WHERE p.barcode = ANY($1::text[])
         UNION ALL
         SELECT u.product_id, u.id, u.name, u.factor, 2 FROM product_units u WHERE u.barcode = ANY($1::text[])
         UNION ALL
         SELECT p.id, NULL, NULL, 1, 3 FROM products p WHERE upper(p.sku) = upper($2)
       )
       SELECT p.id, p.sku, p.barcode, p.name, p.base_unit, p.sale_price, p.wholesale_price, p.track_lots,
              p.marking_required, p.is_active, p.vat_rate, p.last_cost, h.unit_id, h.unit_name, h.factor,
              (SELECT u.sale_price FROM product_units u WHERE u.id = h.unit_id) AS unit_sale_price,
              (SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'factor', u.factor, 'barcode', u.barcode,
                                                 'sale_price', u.sale_price) ORDER BY u.factor)
                 FROM product_units u WHERE u.product_id = p.id) AS units,
              (SELECT jsonb_build_object('id', l.id, 'code', l.code) FROM product_locations pl
                 JOIN warehouse_locations l ON l.id = pl.location_id
                WHERE pl.product_id = p.id AND pl.warehouse_id = $3) AS location,
              COALESCE((SELECT sum(o.qty - o.reserved) FROM stock_onhand o WHERE o.product_id = p.id
                         AND ($3::uuid IS NULL OR o.warehouse_id = $3)), 0) AS available,
              (SELECT o.avg_cost FROM stock_onhand o WHERE o.product_id = p.id AND o.warehouse_id = $3) AS avg_cost,
              ${PRODUCT_IMAGE_COLS}
         FROM hit h JOIN products p ON p.id = h.product_id
         ${PRODUCT_IMAGE_JOIN}
        ORDER BY h.pri, p.is_active DESC
        LIMIT 5`,
      [keys, parsed.code || raw, wh],
    );
    if (!rows[0]) {
      throw new NotFoundException({ error: 'BARCODE_NOT_FOUND', message: `Kod topilmadi: ${raw}` });
    }
    let lot: { lot_id: string; lot_no: string; expiry_date: string | null } | null = null;
    if (parsed.batch || parsed.expiry) {
      const l = await this.db.query<{ id: string; lot_no: string; expiry_date: string | null }>(
        a.tenantId,
        `SELECT id, lot_no, to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date FROM stock_lots
          WHERE product_id = $1 AND ($2::text IS NULL OR lot_no = $2) AND ($3::date IS NULL OR expiry_date = $3)
          LIMIT 1`,
        [rows[0].id, parsed.batch ?? null, parsed.expiry ?? null],
      );
      if (l[0]) lot = { lot_id: l[0].id, lot_no: l[0].lot_no, expiry_date: l[0].expiry_date };
    }
    // Markirovka kodi (DataMatrix: GTIN + seriya) — omborda bormi, sotilganmi.
    const mk = markingKey(raw);
    let marking: { code: string; status: string; warehouse_id: string | null } | null = null;
    if (mk) {
      const m = await this.db.query<{ code: string; status: string; warehouse_id: string | null }>(
        a.tenantId,
        'SELECT code, status, warehouse_id FROM marking_codes WHERE code = $1',
        [mk.code],
      );
      marking = m[0] ?? { code: mk.code, status: 'new', warehouse_id: null };
    }
    return {
      product: withImage(a.tenantId, hideCost(a, rows[0])),
      unit: rows[0].unit_id
        ? {
            id: rows[0].unit_id,
            name: rows[0].unit_name,
            factor: num(rows[0].factor),
            sale_price: rows[0].unit_sale_price == null ? null : num(rows[0].unit_sale_price),
          }
        : null,
      scan: {
        kind: parsed.kind,
        expiry: parsed.expiry ?? null,
        batch: parsed.batch ?? null,
        serial: parsed.serial ?? null,
        gtin: parsed.gtin ?? null,
      },
      lot,
      marking,
      matches: rows.length,
    };
  }

  async similar(a: Actor, name: string) {
    requirePerm(a, 'products.view');
    const norm = normalizeName(name);
    const tokens = norm
      .split(' ')
      .filter((t) => t.length >= 3)
      .sort((x, y) => y.length - x.length);
    if (!tokens.length) return [];
    const rows = await this.db.query<{ id: string; name: string; sku: string }>(
      a.tenantId,
      `SELECT p.id, p.name, p.sku, ${PRODUCT_IMAGE_COLS}
         FROM products p ${PRODUCT_IMAGE_JOIN}
        WHERE p.name ILIKE ANY($1::text[]) LIMIT 300`,
      [tokens.slice(0, 3).map((t) => `%${t}%`)],
    );
    // O'xshash (takror bo'lishi mumkin) mahsulotlar suratlari bilan — ko'z bilan solishtirish oson.
    return rows
      .map((r) => ({ ...r, score: Math.round(nameSimilarity(name, r.name) * 100) / 100 }))
      .filter((r) => r.score >= 0.55)
      .sort((x, y) => y.score - x.score)
      .slice(0, 5)
      .map((r) => withImage(a.tenantId, r));
  }

  private async assertBarcodesFree(c: PoolClient, codes: string[], exceptProduct: string | null) {
    const list = codes.filter(Boolean);
    if (!list.length) return;
    if (new Set(list).size !== list.length) {
      throw new ConflictException({
        error: 'DUPLICATE_BARCODE',
        message: 'Shtrix-kod takrorlangan',
      });
    }
    for (const b of list)
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`barcode:${b}`]);
    const r = await c.query<{ name: string; code: string }>(
      `SELECT p.name, p.barcode AS code FROM products p WHERE p.barcode = ANY($1::text[]) AND ($2::uuid IS NULL OR p.id <> $2)
       UNION ALL
       SELECT p.name, u.barcode FROM product_units u JOIN products p ON p.id = u.product_id
        WHERE u.barcode = ANY($1::text[]) AND ($2::uuid IS NULL OR u.product_id <> $2)`,
      [list, exceptProduct],
    );
    if (r.rows[0]) {
      throw new ConflictException({
        error: 'DUPLICATE_BARCODE',
        message: `Shtrix-kod ${r.rows[0].code} allaqachon "${r.rows[0].name}" da`,
      });
    }
  }

  private async nextSku(c: PoolClient): Promise<string> {
    for (let i = 0; i < 50; i++) {
      const n = await nextSequence(c, 'sku', 0);
      const sku = `P${String(n).padStart(6, '0')}`;
      const ex = await c.query('SELECT 1 FROM products WHERE upper(sku) = $1', [sku]);
      if (!ex.rowCount) return sku;
    }
    throw new ConflictException('SKU yaratilmadi');
  }

  async createProduct(a: Actor, body: unknown) {
    requirePerm(a, 'products.manage');
    const p = parseInput(ProductInput, body);
    return this.db.tx(a.tenantId, async (c) => {
      const row = await this.createProductInTx(c, a, p);
      return row;
    });
  }

  private async createProductInTx(c: PoolClient, a: Actor, p: z.infer<typeof ProductInput>) {
    const barcode = p.barcode ? cleanCode(p.barcode) : null;
    const units = (p.units ?? []).map((u) => ({
      ...u,
      barcode: u.barcode ? cleanCode(u.barcode) : null,
    }));
    await this.assertBarcodesFree(c, [barcode ?? '', ...units.map((u) => u.barcode ?? '')], null);
    const sku = p.sku?.trim() || (await this.nextSku(c));
    const salePrice =
      p.sale_price > 0 || p.markup_pct == null
        ? p.sale_price
        : Math.round(p.purchase_price * (1 + p.markup_pct / 100));
    try {
      const r = await c.query(
        `INSERT INTO products (sku, barcode, name, description, category_id, brand, base_unit, purchase_price,
            sale_price, wholesale_price, markup_pct, vat_rate, mxik_code, package_code, min_qty, max_qty,
            lead_time_days, track_lots, default_supplier_id, is_active, note, last_cost, marking_required)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, 0, $22)
         RETURNING *`,
        [
          sku,
          barcode,
          p.name,
          p.description ?? null,
          p.category_id ?? null,
          p.brand ?? null,
          p.base_unit,
          p.purchase_price,
          salePrice,
          p.wholesale_price ?? null,
          p.markup_pct ?? null,
          p.vat_rate ?? null,
          p.mxik_code || null,
          p.package_code ?? null,
          p.min_qty ?? null,
          p.max_qty ?? null,
          p.lead_time_days ?? null,
          p.track_lots,
          p.default_supplier_id ?? null,
          p.is_active,
          p.note ?? null,
          p.marking_required,
        ],
      );
      const id = r.rows[0].id as string;
      for (const u of units) {
        await c.query(
          'INSERT INTO product_units (product_id, name, factor, barcode, sale_price) VALUES ($1, $2, $3, $4, $5)',
          [id, u.name, u.factor, u.barcode, u.sale_price ?? null],
        );
      }
      await auditEvent(c, a.userId, 'product.created', 'products', id, { sku, name: p.name });
      return r.rows[0];
    } catch (e) {
      if ((e as { code?: string }).code === '23505') {
        throw new ConflictException({
          error: 'DUPLICATE',
          message: 'Bu SKU yoki shtrix-kod allaqachon bor',
        });
      }
      throw e;
    }
  }

  async updateProduct(a: Actor, id: string, body: unknown) {
    requirePerm(a, 'products.manage');
    const p = parseInput(ProductPatch, body) as Partial<z.infer<typeof ProductInput>>;
    const { units, ...fields } = p;
    const keys = Object.keys(fields) as Array<keyof typeof fields>;
    if (!keys.length && units === undefined) throw new BadRequestException("O'zgartirish yo'q");
    return this.db.tx(a.tenantId, async (c) => {
      const before = await c.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [id]);
      if (!before.rows[0]) throw new NotFoundException('Mahsulot topilmadi');
      if ('barcode' in fields) fields.barcode = fields.barcode ? cleanCode(fields.barcode) : null;
      if ('mxik_code' in fields) fields.mxik_code = fields.mxik_code || null;
      const unitRows = units?.map((u) => ({
        ...u,
        barcode: u.barcode ? cleanCode(u.barcode) : null,
      }));
      await this.assertBarcodesFree(
        c,
        [
          ('barcode' in fields ? fields.barcode : before.rows[0].barcode) ?? '',
          ...(unitRows ?? []).map((u) => u.barcode ?? ''),
        ],
        id,
      );
      if (keys.length) {
        const sets = keys.map((k, i) => `${String(k)} = $${i + 2}`).join(', ');
        try {
          await c.query(`UPDATE products SET ${sets}, updated_at = now() WHERE id = $1`, [
            id,
            ...keys.map((k) => fields[k] ?? null),
          ]);
        } catch (e) {
          if ((e as { code?: string }).code === '23505') {
            throw new ConflictException({
              error: 'DUPLICATE',
              message: 'Bu SKU yoki shtrix-kod allaqachon bor',
            });
          }
          throw e;
        }
      }
      if (unitRows) {
        await c.query('DELETE FROM product_units WHERE product_id = $1', [id]);
        for (const u of unitRows) {
          await c.query(
            'INSERT INTO product_units (product_id, name, factor, barcode, sale_price) VALUES ($1, $2, $3, $4, $5)',
            [id, u.name, u.factor, u.barcode, u.sale_price ?? null],
          );
        }
      }
      await auditEvent(c, a.userId, 'product.updated', 'products', id, p, before.rows[0]);
      const r = await c.query('SELECT * FROM products WHERE id = $1', [id]);
      return r.rows[0];
    });
  }

  /** Ichki EAN-13 ("2..." — do'kon ichi prefiksi) — shtrix-kodi yo'q mahsulotga. */
  async generateBarcode(a: Actor, id: string) {
    requirePerm(a, 'products.manage');
    return this.db.tx(a.tenantId, async (c) => {
      const r = await c.query<{ barcode: string | null }>(
        'SELECT barcode FROM products WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!r.rows[0]) throw new NotFoundException('Mahsulot topilmadi');
      if (r.rows[0].barcode)
        throw new ConflictException({ error: 'HAS_BARCODE', message: 'Mahsulotda shtrix-kod bor' });
      for (let i = 0; i < 50; i++) {
        const code = internalEan13(await nextSequence(c, 'ean', 0));
        const used = await c.query(
          'SELECT 1 FROM products WHERE barcode = $1 UNION ALL SELECT 1 FROM product_units WHERE barcode = $1',
          [code],
        );
        if (used.rowCount) continue;
        await c.query('UPDATE products SET barcode = $2, updated_at = now() WHERE id = $1', [
          id,
          code,
        ]);
        await auditEvent(c, a.userId, 'product.barcode_generated', 'products', id, {
          barcode: code,
        });
        return { barcode: code };
      }
      throw new ConflictException('Shtrix-kod yaratilmadi');
    });
  }

  // ---------------------------------------------------------------------------
  // Excel import (oldindan ko'rish → qo'llash)
  // ---------------------------------------------------------------------------
  async importProducts(a: Actor, body: unknown) {
    requirePerm(a, 'products.import');
    const input = parseInput(ProductImportInput, body);
    if (input.opening_warehouse_id) {
      requirePerm(a, 'docs.opening');
      assertWarehouse(a, input.opening_warehouse_id);
    }
    return this.db.tx(a.tenantId, async (c) => {
      const existing = await c.query<{ id: string; sku: string; barcode: string | null }>(
        'SELECT id, sku, barcode FROM products',
      );
      const bySku = new Map(existing.rows.map((r) => [r.sku.toUpperCase(), r.id]));
      const byBarcode = new Map(
        existing.rows.filter((r) => r.barcode).map((r) => [r.barcode!, r.id]),
      );
      const cats = await c.query<{ id: string; name: string }>(
        'SELECT id, name FROM product_categories',
      );
      const catByName = new Map(cats.rows.map((r) => [r.name.trim().toLowerCase(), r.id]));
      const seenSku = new Set<string>();
      const seenBarcode = new Set<string>();
      const report: Array<{
        row: number;
        action: 'create' | 'update' | 'error';
        name: string;
        message?: string;
      }> = [];
      const opening: Array<{ product_id: string; quantity: number; price: number }> = [];
      let created = 0;
      let updated = 0;
      for (const [i, raw] of input.rows.entries()) {
        const row = i + 2; // Excel'da 1-qator — sarlavha
        const name = String(raw.name ?? '').trim();
        const sku = cleanCode(raw.sku);
        const barcode = cleanCode(raw.barcode) || null;
        const unit = parseUnit(raw.unit);
        const purchase = parseNum(raw.purchase_price) ?? 0;
        const sale = parseNum(raw.sale_price) ?? 0;
        const wholesale = parseNum(raw.wholesale_price);
        const minQty = parseNum(raw.min_qty);
        const vat = parseNum(raw.vat_rate);
        const qty = parseNum(raw.quantity);
        const mxik = cleanCode(raw.mxik_code);
        const err = (message: string) => report.push({ row, action: 'error', name, message });
        if (!name) {
          err('Nomi bo‘sh');
          continue;
        }
        if (!unit) {
          err(`Birlik noma'lum: ${raw.unit}`);
          continue;
        }
        if (purchase < 0 || sale < 0) {
          err('Narx manfiy');
          continue;
        }
        if (mxik && !/^\d{1,17}$/.test(mxik)) {
          err('MXIK — faqat raqam (17 tagacha)');
          continue;
        }
        if (sku && seenSku.has(sku)) {
          err(`SKU faylda takrorlangan: ${sku}`);
          continue;
        }
        if (barcode && seenBarcode.has(barcode)) {
          err(`Shtrix-kod faylda takrorlangan: ${barcode}`);
          continue;
        }
        if (sku) seenSku.add(sku);
        if (barcode) seenBarcode.add(barcode);
        const targetId = (sku && bySku.get(sku)) || (barcode && byBarcode.get(barcode)) || null;
        if (barcode && byBarcode.get(barcode) && byBarcode.get(barcode) !== targetId) {
          err(`Shtrix-kod boshqa mahsulotda: ${barcode}`);
          continue;
        }
        let categoryId: string | null = null;
        const catName = String(raw.category ?? '').trim();
        if (catName) {
          categoryId = catByName.get(catName.toLowerCase()) ?? null;
          if (!categoryId && !input.dry_run) {
            const cr = await c.query<{ id: string }>(
              'INSERT INTO product_categories (name) VALUES ($1) RETURNING id',
              [catName],
            );
            categoryId = cr.rows[0]!.id;
            catByName.set(catName.toLowerCase(), categoryId);
          }
        }
        report.push({ row, action: targetId ? 'update' : 'create', name });
        if (input.dry_run) continue;
        let productId = targetId;
        if (targetId) {
          await c.query(
            `UPDATE products SET name = $2, barcode = COALESCE($3, barcode), base_unit = $4,
                purchase_price = CASE WHEN $5 > 0 THEN $5 ELSE purchase_price END,
                sale_price = CASE WHEN $6 > 0 THEN $6 ELSE sale_price END,
                wholesale_price = COALESCE($7, wholesale_price), min_qty = COALESCE($8, min_qty),
                category_id = COALESCE($9, category_id), brand = COALESCE($10, brand),
                mxik_code = COALESCE($11, mxik_code), vat_rate = COALESCE($12, vat_rate), updated_at = now()
              WHERE id = $1`,
            [
              targetId,
              name,
              barcode,
              unit,
              purchase,
              sale,
              wholesale,
              minQty,
              categoryId,
              String(raw.brand ?? '').trim() || null,
              mxik || null,
              vat,
            ],
          );
          updated++;
        } else {
          const row2 = await this.createProductInTx(c, a, {
            sku: sku || undefined,
            barcode,
            name,
            base_unit: unit,
            purchase_price: purchase,
            sale_price: sale,
            wholesale_price: wholesale,
            min_qty: minQty,
            category_id: categoryId,
            brand: String(raw.brand ?? '').trim() || null,
            mxik_code: mxik || null,
            vat_rate: vat,
            track_lots: false,
            marking_required: false,
            is_active: true,
          });
          productId = row2.id as string;
          bySku.set(String(row2.sku).toUpperCase(), productId);
          if (barcode) byBarcode.set(barcode, productId);
          created++;
        }
        if (qty && qty > 0 && input.opening_warehouse_id && productId) {
          opening.push({ product_id: productId, quantity: qty, price: purchase });
        }
      }
      const errors = report.filter((r) => r.action === 'error').length;
      let openingDoc: string | null = null;
      if (!input.dry_run && opening.length && input.opening_warehouse_id) {
        const { id, number } = await this.docs.createInTx(
          c,
          a,
          {
            doc_type: 'opening',
            warehouse_id: input.opening_warehouse_id,
            currency: 'UZS',
            extra_cost: 0,
            lines: opening,
            post: true,
            receive_now: true,
            note: 'Excel import — boshlang‘ich qoldiq',
          },
          {},
        );
        await this.docs.postInTx(c, a, id, {});
        openingDoc = number;
      }
      if (!input.dry_run) {
        await auditEvent(c, a.userId, 'product.imported', 'products', null, {
          created,
          updated,
          errors,
        });
      }
      return {
        dry_run: input.dry_run,
        created: input.dry_run ? report.filter((r) => r.action === 'create').length : created,
        updated: input.dry_run ? report.filter((r) => r.action === 'update').length : updated,
        errors,
        opening_document: openingDoc,
        report: report.slice(0, 2000),
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Kategoriyalar
  // ---------------------------------------------------------------------------
  async listCategories(a: Actor) {
    requirePerm(a, 'products.view');
    return this.db.query(
      a.tenantId,
      `SELECT c.id, c.parent_id, c.name, c.code, c.sort_order, c.is_active,
              (SELECT count(*)::int FROM products p WHERE p.category_id = c.id) AS product_count
         FROM product_categories c ORDER BY c.sort_order, c.name`,
    );
  }

  async saveCategory(a: Actor, id: string | null, body: unknown) {
    requirePerm(a, 'products.manage');
    const v = parseInput(CategoryInput, body);
    return this.db.tx(a.tenantId, async (c) => {
      if (id && v.parent_id) {
        // Halqa bo'lmasin: yangi ota-ona — o'zi yoki avlodi emas.
        const loop = await c.query(
          `WITH RECURSIVE t AS (SELECT id FROM product_categories WHERE id = $1
             UNION ALL SELECT pc.id FROM product_categories pc JOIN t ON pc.parent_id = t.id)
           SELECT 1 FROM t WHERE id = $2`,
          [id, v.parent_id],
        );
        if (loop.rowCount) throw new BadRequestException('Kategoriya o‘zining ichiga joylashmaydi');
      }
      try {
        const r = id
          ? await c.query(
              `UPDATE product_categories SET name = $2, parent_id = $3, code = $4,
                  sort_order = COALESCE($5, sort_order), is_active = COALESCE($6, is_active)
                WHERE id = $1 RETURNING *`,
              [
                id,
                v.name,
                v.parent_id ?? null,
                v.code ?? null,
                v.sort_order ?? null,
                v.is_active ?? null,
              ],
            )
          : await c.query(
              `INSERT INTO product_categories (name, parent_id, code, sort_order) VALUES ($1, $2, $3, $4) RETURNING *`,
              [v.name, v.parent_id ?? null, v.code ?? null, v.sort_order ?? 0],
            );
        if (!r.rows[0]) throw new NotFoundException('Kategoriya topilmadi');
        await auditEvent(
          c,
          a.userId,
          id ? 'category.updated' : 'category.created',
          'product_categories',
          r.rows[0].id,
          v,
        );
        return r.rows[0];
      } catch (e) {
        if ((e as { code?: string }).code === '23505')
          throw new ConflictException('Bu kod allaqachon bor');
        throw e;
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Omborlar
  // ---------------------------------------------------------------------------
  async listWarehouses(a: Actor) {
    const rows = await this.db.query(
      a.tenantId,
      `SELECT w.id, w.code, w.name, w.address, w.kind, w.is_active, w.note, w.responsible_user_id,
              u.full_name AS responsible_name,
              COALESCE(s.sku_count, 0) AS sku_count, COALESCE(s.qty, 0) AS qty, COALESCE(s.value, 0) AS stock_value,
              s.last_movement_at,
              (SELECT count(*)::int FROM warehouse_locations l WHERE l.warehouse_id = w.id AND l.is_active)
                AS location_count
         FROM warehouses w
         LEFT JOIN warehouse_users u ON u.user_id = w.responsible_user_id
         LEFT JOIN (SELECT warehouse_id, count(*) FILTER (WHERE qty > 0)::int AS sku_count, sum(qty) AS qty,
                           round(sum(qty * avg_cost), 2) AS value, max(GREATEST(last_in_at, last_out_at)) AS last_movement_at
                      FROM stock_onhand GROUP BY warehouse_id) s ON s.warehouse_id = w.id
        WHERE ($1::uuid[] IS NULL OR w.id = ANY($1::uuid[]))
        ORDER BY w.is_active DESC, w.name`,
      [a.warehouseIds],
    );
    return rows.map((r) => (hasPerm(a, 'stock.value') ? r : { ...r, stock_value: undefined }));
  }

  async createWarehouse(a: Actor, body: unknown) {
    requirePerm(a, 'warehouses.manage');
    const w = parseInput(WarehouseInput, body);
    return this.db.tx(a.tenantId, async (c) => {
      // Kod berilmasa — nomdan (ASOSIY-OMBOR); band bo'lsa -2, -3 …
      let code = w.code?.trim().toUpperCase() || '';
      if (!code) {
        const baseCode = warehouseCodeFromName(w.name);
        const taken = await c.query<{ code: string }>(
          "SELECT code FROM warehouses WHERE code = $1 OR code LIKE $1 || '-%'",
          [baseCode],
        );
        const used = new Set(taken.rows.map((x) => x.code));
        code = baseCode;
        for (let i = 2; used.has(code); i++) code = `${baseCode}-${i}`;
      }
      try {
        const r = await c.query(
          `INSERT INTO warehouses (code, name, address, kind, responsible_user_id, note, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [
            code,
            w.name,
            w.address ?? null,
            w.kind,
            w.responsible_user_id ?? null,
            w.note ?? null,
            w.is_active,
          ],
        );
        await auditEvent(c, a.userId, 'warehouse.created', 'warehouses', r.rows[0].id, r.rows[0]);
        return r.rows[0];
      } catch (e) {
        if ((e as { code?: string }).code === '23505')
          throw new ConflictException('Bu kodli ombor allaqachon bor');
        throw e;
      }
    });
  }

  async updateWarehouse(a: Actor, id: string, body: unknown) {
    requirePerm(a, 'warehouses.manage');
    const w = parseInput(WarehousePatch, body);
    const keys = Object.keys(w) as Array<keyof typeof w>;
    if (!keys.length) throw new BadRequestException("O'zgartirish yo'q");
    return this.db.tx(a.tenantId, async (c) => {
      if (w.is_active === false) {
        const s = await c.query<{ q: string }>(
          'SELECT COALESCE(sum(qty), 0) AS q FROM stock_onhand WHERE warehouse_id = $1',
          [id],
        );
        if (num(s.rows[0]?.q) > 0) {
          throw new ConflictException({
            error: 'WAREHOUSE_NOT_EMPTY',
            message: 'Omborda qoldiq bor — avval ko‘chiring yoki hisobdan chiqaring',
          });
        }
      }
      if (w.code) w.code = w.code.toUpperCase();
      const sets = keys.map((k, i) => `${String(k)} = $${i + 2}`).join(', ');
      try {
        const r = await c.query(
          `UPDATE warehouses SET ${sets}, updated_at = now() WHERE id = $1 RETURNING *`,
          [id, ...keys.map((k) => w[k] ?? null)],
        );
        if (!r.rows[0]) throw new NotFoundException('Ombor topilmadi');
        await auditEvent(c, a.userId, 'warehouse.updated', 'warehouses', id, w);
        return r.rows[0];
      } catch (e) {
        if ((e as { code?: string }).code === '23505')
          throw new ConflictException('Bu kodli ombor allaqachon bor');
        throw e;
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Joylar (polka / yacheyka) va mahsulot joylashuvi
  // ---------------------------------------------------------------------------
  async listLocations(a: Actor, warehouseId: string) {
    assertWarehouse(a, warehouseId);
    return this.db.query(
      a.tenantId,
      `SELECT l.id, l.warehouse_id, l.code, l.name, l.sort_order, l.is_active,
              (SELECT count(*)::int FROM product_locations pl WHERE pl.location_id = l.id) AS product_count
         FROM warehouse_locations l
        WHERE l.warehouse_id = $1
        ORDER BY l.is_active DESC, l.sort_order, length(l.code), l.code`,
      [warehouseId],
    );
  }

  /** Bitta joy ({code}) yoki bir yo'la ko'p ({codes: [A1…A12]}); bor kodlar o'tkazib yuboriladi. */
  async createLocations(a: Actor, warehouseId: string, body: unknown) {
    // Omborchi ham kirim paytida yangi polka ochadi ("A7 ga qo'ydim") — admin kutilmaydi.
    if (!hasPerm(a, 'docs.receipt')) requirePerm(a, 'warehouses.manage');
    assertWarehouse(a, warehouseId);
    const many =
      body && typeof body === 'object' && Array.isArray((body as { codes?: unknown }).codes)
        ? parseInput(LocationBulkInput, body).codes.map((code) => ({ code, name: null }))
        : [parseInput(LocationInput, body)].map((l) => ({ code: l.code, name: l.name ?? null }));
    return this.db.tx(a.tenantId, async (c) => {
      const wh = await c.query('SELECT 1 FROM warehouses WHERE id = $1', [warehouseId]);
      if (!wh.rowCount) throw new NotFoundException('Ombor topilmadi');
      const max = await c.query<{ m: number | null }>(
        'SELECT max(sort_order) AS m FROM warehouse_locations WHERE warehouse_id = $1',
        [warehouseId],
      );
      let sort = Number(max.rows[0]?.m ?? 0);
      const created: unknown[] = [];
      for (const l of many) {
        const code = l.code.trim().toUpperCase();
        const r = await c.query(
          `INSERT INTO warehouse_locations (warehouse_id, code, name, sort_order)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (warehouse_id, lower(code)) DO NOTHING RETURNING *`,
          [warehouseId, code, l.name, (sort += 10)],
        );
        if (r.rows[0]) created.push(r.rows[0]);
      }
      await auditEvent(c, a.userId, 'location.created', 'warehouses', warehouseId, {
        count: created.length,
      });
      return { created: created.length, items: created };
    });
  }

  async updateLocation(a: Actor, id: string, body: unknown) {
    requirePerm(a, 'warehouses.manage');
    const l = parseInput(LocationPatch, body);
    const keys = Object.keys(l) as Array<keyof typeof l>;
    if (!keys.length) throw new BadRequestException("O'zgartirish yo'q");
    if (l.code) l.code = l.code.trim().toUpperCase();
    return this.db.tx(a.tenantId, async (c) => {
      const cur = await c.query<{ warehouse_id: string }>(
        'SELECT warehouse_id FROM warehouse_locations WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!cur.rows[0]) throw new NotFoundException('Joy topilmadi');
      assertWarehouse(a, cur.rows[0].warehouse_id);
      const sets = keys.map((k, i) => `${String(k)} = $${i + 2}`).join(', ');
      try {
        const r = await c.query(
          `UPDATE warehouse_locations SET ${sets}, updated_at = now() WHERE id = $1 RETURNING *`,
          [id, ...keys.map((k) => l[k] ?? null)],
        );
        return r.rows[0];
      } catch (e) {
        if ((e as { code?: string }).code === '23505')
          throw new ConflictException('Bu omborda shu kodli joy allaqachon bor');
        throw e;
      }
    });
  }

  /** Mahsulotni omborning joyiga qo'yish (null — joydan olib tashlash). */
  async setProductLocation(a: Actor, productId: string, body: unknown) {
    const { warehouse_id, location_id } = parseInput(ProductLocationInput, body);
    if (!hasPerm(a, 'products.manage') && !hasPerm(a, 'docs.receipt'))
      requirePerm(a, 'products.manage');
    assertWarehouse(a, warehouse_id);
    return this.db.tx(a.tenantId, async (c) => {
      if (!location_id) {
        await c.query('DELETE FROM product_locations WHERE warehouse_id = $1 AND product_id = $2', [
          warehouse_id,
          productId,
        ]);
        return { ok: true, location: null };
      }
      const l = await c.query<{ id: string; code: string }>(
        'SELECT id, code FROM warehouse_locations WHERE id = $1 AND warehouse_id = $2',
        [location_id, warehouse_id],
      );
      if (!l.rows[0])
        throw new BadRequestException({
          error: 'LOCATION_MISMATCH',
          message: 'Bu joy tanlangan omborga tegishli emas',
        });
      await c.query(
        `INSERT INTO product_locations (warehouse_id, product_id, location_id, updated_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (warehouse_id, product_id) DO UPDATE
           SET location_id = EXCLUDED.location_id, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [warehouse_id, productId, location_id, a.userId],
      );
      return { ok: true, location: l.rows[0] };
    });
  }
}
