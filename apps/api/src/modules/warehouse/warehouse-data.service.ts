import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';

import {
  insufficientLines,
  ledgerRowsFor,
  movementSign,
  ProductSchema,
  ProductUpdateSchema,
  SaleSchema,
  saleNumber,
  WarehouseSchema,
  type MovementInput,
} from './warehouse-ops';
import { WAREHOUSE_INITIAL_SCHEMA, WAREHOUSE_SCHEMA_VERSION } from './warehouse-schema';
import { WarehouseService } from './warehouse.service';

// =============================================================================
// CLARY Sklad — kompaniya bazasidagi ish (C3 MVP): mahsulot, ombor, kirim/
// chiqim/ko'chirish, qoldiq, chakana sotuv. Har so'rov FAQAT o'sha kompaniya
// bazasiga (alohida PostgreSQL baza + alohida rol) boradi.
// =============================================================================

const pgCode = (e: unknown) => (e as { code?: string })?.code;

@Injectable()
export class WarehouseDataService {
  /** Shu jarayonda sxemasi tekshirilgan kompaniyalar. */
  private readonly upgraded = new Set<string>();

  constructor(private readonly warehouse: WarehouseService) {}

  /** Kompaniya bazasi + (kerak bo'lsa) sxemani joriy versiyaga ko'tarish. */
  private async pool<T>(tenantId: string, work: (pool: Pool) => Promise<T>): Promise<T> {
    return this.warehouse.withTenantPool(tenantId, async (pool) => {
      if (!this.upgraded.has(tenantId)) {
        const r = await pool.query<{ schema_version: string }>(
          'SELECT schema_version FROM warehouse_meta LIMIT 1',
        );
        if (r.rows[0]?.schema_version !== WAREHOUSE_SCHEMA_VERSION) {
          // Sxema bayonotlari idempotent — eski versiyadagi bazani yangilaydi.
          for (const st of WAREHOUSE_INITIAL_SCHEMA) await pool.query(st);
          await pool.query('UPDATE warehouse_meta SET schema_version = $1', [
            WAREHOUSE_SCHEMA_VERSION,
          ]);
          await pool.query(
            'INSERT INTO warehouse_schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING',
            [WAREHOUSE_SCHEMA_VERSION],
          );
        }
        this.upgraded.add(tenantId);
      }
      return work(pool);
    });
  }

  private async tx<T>(tenantId: string, work: (c: PoolClient) => Promise<T>): Promise<T> {
    return this.pool(tenantId, async (pool) => {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const out = await work(c);
        await c.query('COMMIT');
        return out;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    });
  }

  private async audit(
    c: PoolClient,
    actor: string,
    action: string,
    entity: string,
    entityId: string | null,
    after: unknown,
  ) {
    await c.query(
      `INSERT INTO warehouse_audit_events (actor_user_id, action, entity_type, entity_id, after_data)
       VALUES ($1, $2, $3, $4, $5)`,
      [actor, action, entity, entityId, JSON.stringify(after ?? null)],
    );
  }

  // --- Mahsulotlar -------------------------------------------------------------
  listProducts(tenantId: string, q?: string) {
    return this.pool(tenantId, async (pool) => {
      const term = (q ?? '').trim();
      const r = await pool.query(
        `SELECT p.id, p.sku, p.barcode, p.name, p.base_unit, p.purchase_price, p.sale_price,
                p.is_active, COALESCE(SUM(b.quantity), 0) AS stock
           FROM products p
           LEFT JOIN stock_balances b ON b.product_id = p.id
          WHERE ($1 = '' OR p.name ILIKE '%' || $1 || '%' OR p.sku ILIKE $1 || '%' OR p.barcode = $1)
          GROUP BY p.id
          ORDER BY p.name
          LIMIT 500`,
        [term],
      );
      return r.rows;
    });
  }

  async createProduct(tenantId: string, actor: string, body: unknown) {
    const p = ProductSchema.parse(body);
    try {
      return await this.tx(tenantId, async (c) => {
        const r = await c.query(
          `INSERT INTO products (sku, barcode, name, base_unit, purchase_price, sale_price, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [
            p.sku,
            p.barcode || null,
            p.name,
            p.base_unit,
            p.purchase_price,
            p.sale_price,
            p.is_active,
          ],
        );
        await this.audit(c, actor, 'product.created', 'products', r.rows[0].id, r.rows[0]);
        return r.rows[0];
      });
    } catch (e) {
      if (pgCode(e) === '23505')
        throw new ConflictException('Bu SKU yoki shtrix-kod allaqachon bor');
      throw e;
    }
  }

  async updateProduct(tenantId: string, actor: string, id: string, body: unknown) {
    // Faqat yuborilgan maydonlar (default qiymatlar bilan to'ldirilmaydi).
    const p = ProductUpdateSchema.parse(body);
    const keys = Object.keys(p) as Array<keyof typeof p>;
    if (keys.length === 0) throw new BadRequestException("O'zgartirish yo'q");
    const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
    try {
      return await this.tx(tenantId, async (c) => {
        const r = await c.query(
          `UPDATE products SET ${sets}, updated_at = now() WHERE id = $1 RETURNING *`,
          [id, ...keys.map((k) => (k === 'barcode' ? p[k] || null : p[k]))],
        );
        if (!r.rows[0]) throw new NotFoundException('Mahsulot topilmadi');
        await this.audit(c, actor, 'product.updated', 'products', id, p);
        return r.rows[0];
      });
    } catch (e) {
      if (pgCode(e) === '23505')
        throw new ConflictException('Bu SKU yoki shtrix-kod allaqachon bor');
      throw e;
    }
  }

  // --- Omborlar ----------------------------------------------------------------
  listWarehouses(tenantId: string) {
    return this.pool(tenantId, async (pool) => {
      const r = await pool.query(
        'SELECT id, code, name, address, is_active FROM warehouses ORDER BY name',
      );
      return r.rows;
    });
  }

  async createWarehouse(tenantId: string, actor: string, body: unknown) {
    const w = WarehouseSchema.parse(body);
    try {
      return await this.tx(tenantId, async (c) => {
        const r = await c.query(
          'INSERT INTO warehouses (code, name, address) VALUES ($1, $2, $3) RETURNING *',
          [w.code, w.name, w.address || null],
        );
        await this.audit(c, actor, 'warehouse.created', 'warehouses', r.rows[0].id, r.rows[0]);
        return r.rows[0];
      });
    } catch (e) {
      if (pgCode(e) === '23505') throw new ConflictException('Bu kodli ombor allaqachon bor');
      throw e;
    }
  }

  // --- Qoldiq va harakatlar -----------------------------------------------------
  balances(tenantId: string, warehouseId?: string) {
    return this.pool(tenantId, async (pool) => {
      const r = await pool.query(
        `SELECT b.warehouse_id, w.name AS warehouse_name, b.product_id, p.sku, p.name AS product_name,
                p.base_unit, b.quantity, b.last_movement_at
           FROM stock_balances b
           JOIN products p ON p.id = b.product_id
           JOIN warehouses w ON w.id = b.warehouse_id
          WHERE ($1::uuid IS NULL OR b.warehouse_id = $1::uuid) AND b.quantity <> 0
          ORDER BY w.name, p.name
          LIMIT 2000`,
        [warehouseId ?? null],
      );
      return r.rows;
    });
  }

  movements(tenantId: string, limit = 200) {
    return this.pool(tenantId, async (pool) => {
      const r = await pool.query(
        `SELECT l.id, l.occurred_at, l.movement_type, l.quantity, l.unit_cost, l.note,
                l.reference_type, l.reference_id, w.name AS warehouse_name, p.sku, p.name AS product_name
           FROM stock_ledger l
           JOIN warehouses w ON w.id = l.warehouse_id
           JOIN products p ON p.id = l.product_id
          ORDER BY l.occurred_at DESC
          LIMIT $1`,
        [Math.min(Math.max(limit, 1), 1000)],
      );
      return r.rows;
    });
  }

  /**
   * Bir hujjatda bir nechta qator — hammasi bitta tranzaksiyada. Chiqimda
   * qoldiq yetmasa hujjat butunlay rad etiladi (manfiy qoldiq taqiqlangan);
   * parallel chiqimlar bir-birini "yeb" qo'ymasligi uchun ombor×mahsulot
   * bo'yicha advisory lock.
   */
  async createMovement(
    tenantId: string,
    actor: string,
    m: MovementInput,
    ref?: { type: string; id: string },
  ) {
    return this.tx(tenantId, (c) => this.writeMovement(c, actor, m, ref));
  }

  private async writeMovement(
    c: PoolClient,
    actor: string,
    m: MovementInput,
    ref?: { type: string; id: string },
    overrideType?: string,
  ) {
    const rows = ledgerRowsFor(m).map((r) =>
      overrideType && r.movement_type === m.kind ? { ...r, movement_type: overrideType } : r,
    );
    const keys = [...new Set(rows.map((r) => `${r.warehouse_id}:${r.product_id}`))].sort();
    for (const k of keys) await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [k]);

    const have = new Map<string, number>();
    const outKeys = rows.filter((r) => movementSign(r.movement_type) < 0);
    if (outKeys.length) {
      const r = await c.query<{ warehouse_id: string; product_id: string; quantity: string }>(
        `SELECT warehouse_id, product_id, quantity FROM stock_balances
          WHERE (warehouse_id::text || ':' || product_id::text) = ANY($1)`,
        [outKeys.map((x) => `${x.warehouse_id}:${x.product_id}`)],
      );
      for (const row of r.rows)
        have.set(`${row.warehouse_id}:${row.product_id}`, Number(row.quantity));
    }
    const bad = insufficientLines(rows, have);
    if (bad.length) {
      throw new BadRequestException({
        error: 'INSUFFICIENT_STOCK',
        message: `Qoldiq yetmaydi: ${bad.map((b) => `kerak ${b.need}, bor ${b.have}`).join('; ')}`,
        lines: bad,
      });
    }
    for (const r of rows) {
      await c.query(
        `INSERT INTO stock_ledger (warehouse_id, product_id, movement_type, quantity, unit_cost,
                                   reference_type, reference_id, note, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          r.warehouse_id,
          r.product_id,
          r.movement_type,
          r.quantity,
          r.unit_cost,
          ref?.type ?? null,
          ref?.id ?? null,
          m.note ?? null,
          actor,
        ],
      );
    }
    await this.audit(c, actor, `stock.${m.kind}`, 'stock_ledger', ref?.id ?? null, m);
    return { ok: true, rows: rows.length };
  }

  // --- Chakana / ulgurji sotuv (MVP) --------------------------------------------
  async createSale(tenantId: string, actor: string, body: unknown) {
    const s = SaleSchema.parse(body);
    return this.tx(tenantId, async (c) => {
      let customerId = s.customer_id ?? null;
      if (!customerId) {
        const w = await c.query<{ id: string }>("SELECT id FROM customers WHERE code = 'WALKIN'");
        customerId = w.rows[0]?.id ?? null;
        if (!customerId) throw new BadRequestException('Chakana xaridor topilmadi');
      }
      const total = s.lines.reduce((a, l) => a + l.quantity * l.unit_price, 0);
      const so = await c.query<{ id: string; order_number: string }>(
        `INSERT INTO sales_orders (order_number, customer_id, warehouse_id, status, total_amount, created_by)
         VALUES ($1, $2, $3, 'completed', $4, $5) RETURNING id, order_number`,
        [saleNumber(), customerId, s.warehouse_id, Math.round(total * 100) / 100, actor],
      );
      const id = so.rows[0]!.id;
      for (const l of s.lines) {
        await c.query(
          'INSERT INTO sales_order_items (sales_order_id, product_id, quantity, unit_price) VALUES ($1, $2, $3, $4)',
          [id, l.product_id, l.quantity, l.unit_price],
        );
      }
      await this.writeMovement(
        c,
        actor,
        {
          kind: 'issue',
          warehouse_id: s.warehouse_id,
          lines: s.lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity })),
          note: `Sotuv ${so.rows[0]!.order_number}`,
        },
        { type: 'sales_order', id },
        'sale',
      );
      return { id, order_number: so.rows[0]!.order_number, total };
    });
  }
}

export const ListQuery = z.object({ q: z.string().max(100).optional() });
