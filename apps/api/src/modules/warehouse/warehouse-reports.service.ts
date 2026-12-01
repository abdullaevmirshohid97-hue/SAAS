import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import { assertWarehouse, hasPerm, requirePerm, type Actor } from './warehouse-access';
import { hideCost } from './warehouse-catalog.service';
import { num, parseInput, WarehouseTenantDb } from './warehouse-db';
import { SALES_SIGN_SQL, WarehouseDocumentsService } from './warehouse-documents.service';
import { dateStr } from './warehouse-inputs';
import { PRODUCT_IMAGE_COLS, PRODUCT_IMAGE_JOIN, withImage } from './warehouse-media';
import {
  classifyAbc,
  classifyXyz,
  m2,
  q3,
  suggestReorder,
  tashkentToday,
} from './warehouse-posting';
import { WarehouseSettingsService, type Settings } from './warehouse-settings';

// =============================================================================
// Qoldiq, hisobotlar, bosh sahifa va AQLLI qatlam (buyurtma taklifi, ABC/XYZ,
// o'lik tovar, muddati yaqinlar, shubhali harakatlar, kunlik xulosa).
// Tushum/tannarx JURNALDAN (stock_ledger) — hujjat keyin bekor qilinsa ham eski
// davr raqami o'zgarmaydi (storno bugungi sanaga yoziladi).
// =============================================================================

const IN_SQL = `('opening','receipt','transfer_in','return_in','adjustment','adjustment_in','reversal_in')`;
const SIGN = `CASE WHEN l.movement_type IN ${IN_SQL} THEN 1 ELSE -1 END`;

const shiftDate = (d: string, days: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
};

@Injectable()
export class WarehouseReportsService {
  private readonly log = new Logger('WarehouseReports');

  constructor(
    private readonly db: WarehouseTenantDb,
    private readonly docs: WarehouseDocumentsService,
    private readonly settingsSvc: WarehouseSettingsService,
  ) {}

  private whScope(a: Actor, warehouseId?: string | null): string[] | null {
    if (warehouseId) {
      assertWarehouse(a, warehouseId);
      return [warehouseId];
    }
    return a.warehouseIds;
  }

  // ---------------------------------------------------------------------------
  // Qoldiq (Oracle: on-hand / availability)
  // ---------------------------------------------------------------------------
  async stock(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'stock.view');
    const f = z
      .object({
        warehouse_id: z.string().uuid().optional(),
        category_id: z.string().uuid().optional(),
        q: z.string().trim().max(100).optional(),
        filter: z.enum(['all', 'low', 'out', 'expiring', 'dead', 'reserved']).default('all'),
        as_of: dateStr.optional(),
        /** Joy (polka) — inventarizatsiya varag'i: shu polkadagi tovarlar. */
        location_id: z.string().uuid().optional(),
        limit: z.coerce.number().int().min(1).max(5000).default(1000),
      })
      .parse(query);
    const whs = this.whScope(a, f.warehouse_id);
    const { settings } = await this.settingsSvc.get(a.tenantId);
    const today = tashkentToday();
    if (f.as_of && f.as_of < today)
      return this.stockAsOf(a, f.as_of, whs, f.q, f.category_id, f.limit);
    const rows = await this.db.query(
      a.tenantId,
      `WITH sales AS (
         SELECT warehouse_id, product_id, sum(quantity) AS q FROM stock_ledger
          WHERE movement_type = 'sale' AND occurred_at > now() - interval '30 days' GROUP BY 1, 2
       ), exp AS (
         SELECT lo.warehouse_id, l.product_id, min(l.expiry_date) AS nearest_expiry,
                sum(lo.qty) FILTER (WHERE l.expiry_date < $6::date) AS expired_qty
           FROM stock_lot_onhand lo JOIN stock_lots l ON l.id = lo.lot_id
          WHERE lo.qty > 0 AND l.expiry_date IS NOT NULL GROUP BY 1, 2
       )
       SELECT o.warehouse_id, w.name AS warehouse_name, o.product_id, p.sku, p.barcode, p.name AS product_name,
              p.base_unit, p.category_id, c.name AS category_name, o.qty, o.reserved, o.qty - o.reserved AS available,
              o.avg_cost, round(o.qty * o.avg_cost, 2) AS stock_value, p.sale_price, p.min_qty, p.max_qty,
              o.last_in_at, o.last_out_at, round(COALESCE(s.q, 0) / 30.0, 3) AS daily_avg,
              CASE WHEN COALESCE(s.q, 0) > 0 THEN round((o.qty - o.reserved) / (s.q / 30.0), 1) END AS days_left,
              to_char(e.nearest_expiry, 'YYYY-MM-DD') AS nearest_expiry, COALESCE(e.expired_qty, 0) AS expired_qty,
              p.track_lots, p.marking_required, loc.id AS location_id, loc.code AS location_code,
              (SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'factor', u.factor, 'barcode', u.barcode,
                                                 'sale_price', u.sale_price) ORDER BY u.factor)
                 FROM product_units u WHERE u.product_id = p.id) AS units,
              ${PRODUCT_IMAGE_COLS}
         FROM stock_onhand o
         JOIN products p ON p.id = o.product_id
         JOIN warehouses w ON w.id = o.warehouse_id
         LEFT JOIN product_categories c ON c.id = p.category_id
         LEFT JOIN sales s ON s.warehouse_id = o.warehouse_id AND s.product_id = o.product_id
         LEFT JOIN exp e ON e.warehouse_id = o.warehouse_id AND e.product_id = o.product_id
         LEFT JOIN product_locations pl ON pl.warehouse_id = o.warehouse_id AND pl.product_id = o.product_id
         LEFT JOIN warehouse_locations loc ON loc.id = pl.location_id
         ${PRODUCT_IMAGE_JOIN}
        WHERE ($1::uuid[] IS NULL OR o.warehouse_id = ANY($1::uuid[]))
          AND ($9::uuid IS NULL OR pl.location_id = $9)
          AND ($2::text IS NULL OR p.name ILIKE '%' || $2 || '%' OR p.sku ILIKE $2 || '%' OR p.barcode = $2)
          AND ($3::uuid IS NULL OR p.category_id = $3)
          AND (CASE $4
                 WHEN 'low' THEN p.min_qty IS NOT NULL AND o.qty - o.reserved <= p.min_qty
                 WHEN 'out' THEN o.qty = 0 AND (p.min_qty IS NOT NULL OR o.last_out_at > now() - interval '60 days')
                 WHEN 'expiring' THEN e.nearest_expiry IS NOT NULL AND e.nearest_expiry <= $6::date + $7::int
                 WHEN 'dead' THEN o.qty > 0 AND COALESCE(o.last_out_at, o.last_in_at, o.updated_at) < now() - make_interval(days => $8::int)
                 WHEN 'reserved' THEN o.reserved > 0
                 ELSE o.qty <> 0 OR o.reserved <> 0 END)
        ORDER BY p.name, w.name
        LIMIT $5`,
      [
        whs,
        f.q || null,
        f.category_id ?? null,
        f.filter,
        f.limit,
        today,
        settings.expiry_warn_days,
        settings.dead_stock_days,
        f.location_id ?? null,
      ],
    );
    const totals = rows.reduce<{ qty: number; value: number; lines: number }>(
      (t, r) => ({
        qty: q3(t.qty + num(r.qty)),
        value: m2(t.value + num(r.stock_value)),
        lines: t.lines + 1,
      }),
      { qty: 0, value: 0, lines: 0 },
    );
    const show = hasPerm(a, 'stock.value');
    return {
      as_of: null,
      items: rows.map((r) => withImage(a.tenantId, hideCost(a, r))),
      totals: show ? totals : { ...totals, value: undefined },
    };
  }

  private async stockAsOf(
    a: Actor,
    asOf: string,
    whs: string[] | null,
    q: string | undefined,
    categoryId: string | undefined,
    limit: number,
  ) {
    const rows = await this.db.query(
      a.tenantId,
      `SELECT l.warehouse_id, w.name AS warehouse_name, l.product_id, p.sku, p.name AS product_name, p.base_unit,
              sum(${SIGN} * l.quantity) AS qty, round(sum(${SIGN} * l.quantity * l.unit_cost), 2) AS stock_value
         FROM stock_ledger l JOIN products p ON p.id = l.product_id JOIN warehouses w ON w.id = l.warehouse_id
        WHERE COALESCE(l.doc_date, (l.occurred_at AT TIME ZONE 'Asia/Tashkent')::date) <= $1
          AND ($2::uuid[] IS NULL OR l.warehouse_id = ANY($2::uuid[]))
          AND ($3::text IS NULL OR p.name ILIKE '%' || $3 || '%' OR p.sku ILIKE $3 || '%')
          AND ($4::uuid IS NULL OR p.category_id = $4)
        GROUP BY l.warehouse_id, w.name, l.product_id, p.sku, p.name, p.base_unit
       HAVING sum(${SIGN} * l.quantity) <> 0
        ORDER BY p.name, w.name LIMIT $5`,
      [asOf, whs, q || null, categoryId ?? null, limit],
    );
    const items = rows.map((r) => {
      const qty = num(r.qty);
      return hideCost(a, {
        ...r,
        avg_cost: qty ? m2(num(r.stock_value) / qty) : 0,
        reserved: 0,
        available: qty,
      });
    });
    const totals = rows.reduce<{ qty: number; value: number; lines: number }>(
      (t, r) => ({
        qty: q3(t.qty + num(r.qty)),
        value: m2(t.value + num(r.stock_value)),
        lines: t.lines + 1,
      }),
      { qty: 0, value: 0, lines: 0 },
    );
    return {
      as_of: asOf,
      items,
      totals: hasPerm(a, 'stock.value') ? totals : { ...totals, value: undefined },
    };
  }

  /** Tovar kartochkasi: har harakat + yugurib boruvchi qoldiq (Oracle: material transactions). */
  async stockCard(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'stock.view');
    const today = tashkentToday();
    const f = z
      .object({
        product_id: z.string().uuid(),
        warehouse_id: z.string().uuid().optional(),
        from: dateStr.default(shiftDate(today, -30)),
        to: dateStr.default(today),
      })
      .parse(query);
    const whs = this.whScope(a, f.warehouse_id);
    const DD = `COALESCE(l.doc_date, (l.occurred_at AT TIME ZONE 'Asia/Tashkent')::date)`;
    const opening = await this.db.query<{ q: string; v: string }>(
      a.tenantId,
      `SELECT COALESCE(sum(${SIGN} * l.quantity), 0) AS q, COALESCE(sum(${SIGN} * l.quantity * l.unit_cost), 0) AS v
         FROM stock_ledger l WHERE l.product_id = $1 AND ${DD} < $2
          AND ($3::uuid[] IS NULL OR l.warehouse_id = ANY($3::uuid[]))`,
      [f.product_id, f.from, whs],
    );
    const rows = await this.db.query(
      a.tenantId,
      `SELECT l.id, l.occurred_at, to_char(${DD}, 'YYYY-MM-DD') AS doc_date, l.movement_type, l.quantity,
              l.unit_cost, l.unit_price, ${SIGN} AS sign, w.name AS warehouse_name, d.id AS document_id,
              d.number AS document_number, d.doc_type, COALESCE(cu.name, su.name) AS party_name,
              lt.lot_no, to_char(lt.expiry_date, 'YYYY-MM-DD') AS expiry_date, u.full_name AS user_name
         FROM stock_ledger l JOIN warehouses w ON w.id = l.warehouse_id
         LEFT JOIN stock_documents d ON d.id = l.document_id
         LEFT JOIN customers cu ON cu.id = d.customer_id
         LEFT JOIN suppliers su ON su.id = d.supplier_id
         LEFT JOIN stock_lots lt ON lt.id = l.lot_id
         LEFT JOIN warehouse_users u ON u.user_id = l.created_by
        WHERE l.product_id = $1 AND ${DD} BETWEEN $2 AND $3
          AND ($4::uuid[] IS NULL OR l.warehouse_id = ANY($4::uuid[]))
        ORDER BY ${DD}, l.occurred_at, l.id
        LIMIT 5000`,
      [f.product_id, f.from, f.to, whs],
    );
    let run = num(opening[0]?.q);
    let inQ = 0;
    let outQ = 0;
    const items = rows.map((r) => {
      const qn = num(r.quantity) * num(r.sign);
      run = q3(run + qn);
      if (qn > 0) inQ = q3(inQ + qn);
      else outQ = q3(outQ - qn);
      return hideCost(a, { ...r, balance: run });
    });
    return {
      from: f.from,
      to: f.to,
      opening: num(opening[0]?.q),
      in: inQ,
      out: outQ,
      closing: run,
      items,
    };
  }

  // ---------------------------------------------------------------------------
  // Bosh sahifa
  // ---------------------------------------------------------------------------
  async dashboard(a: Actor) {
    requirePerm(a, 'dashboard.view');
    const today = tashkentToday();
    const monthStart = `${today.slice(0, 7)}-01`;
    const whs = a.warehouseIds;
    const { settings } = await this.settingsSvc.get(a.tenantId);
    return this.db.pool(a.tenantId, async (pool) => {
      const DD = `COALESCE(l.doc_date, (l.occurred_at AT TIME ZONE 'Asia/Tashkent')::date)`;
      const sales = await pool.query<{ d: string; revenue: string; cogs: string; docs: string }>(
        `SELECT to_char(${DD}, 'YYYY-MM-DD') AS d,
                sum((${SALES_SIGN_SQL}) * l.quantity * COALESCE(l.unit_price, 0)) AS revenue,
                sum((${SALES_SIGN_SQL}) * l.quantity * l.unit_cost) AS cogs,
                count(DISTINCT l.document_id) FILTER (WHERE l.movement_type = 'sale') AS docs
           FROM stock_ledger l
          WHERE ${DD} >= $1 AND l.movement_type IN ('sale', 'return_in', 'reversal_in', 'reversal_out')
            AND ($2::uuid[] IS NULL OR l.warehouse_id = ANY($2::uuid[]))
          GROUP BY 1 ORDER BY 1`,
        [shiftDate(today, -29) < monthStart ? shiftDate(today, -29) : monthStart, whs],
      );
      const byDay = new Map(sales.rows.map((r) => [r.d, r]));
      const series = Array.from({ length: 14 }, (_, i) => {
        const d = shiftDate(today, i - 13);
        const r = byDay.get(d);
        return {
          date: d,
          revenue: m2(num(r?.revenue)),
          profit: m2(num(r?.revenue) - num(r?.cogs)),
        };
      });
      const sum = (from: string) =>
        sales.rows
          .filter((r) => r.d >= from)
          .reduce(
            (t, r) => ({
              revenue: m2(t.revenue + num(r.revenue)),
              profit: m2(t.profit + num(r.revenue) - num(r.cogs)),
              count: t.count + num(r.docs),
            }),
            { revenue: 0, profit: 0, count: 0 },
          );
      const stock = await pool.query<{
        value: string;
        skus: string;
        low: string;
        reserved: string;
      }>(
        `SELECT round(COALESCE(sum(o.qty * o.avg_cost), 0), 2) AS value, count(*) FILTER (WHERE o.qty > 0) AS skus,
                count(*) FILTER (WHERE p.min_qty IS NOT NULL AND o.qty - o.reserved <= p.min_qty) AS low,
                count(*) FILTER (WHERE o.reserved > 0) AS reserved
           FROM stock_onhand o JOIN products p ON p.id = o.product_id
          WHERE ($1::uuid[] IS NULL OR o.warehouse_id = ANY($1::uuid[]))`,
        [whs],
      );
      const expiring = await pool.query<{ n: string; expired: string }>(
        `SELECT count(*) FILTER (WHERE l.expiry_date >= $1::date) AS n, count(*) FILTER (WHERE l.expiry_date < $1::date) AS expired
           FROM stock_lot_onhand lo JOIN stock_lots l ON l.id = lo.lot_id
          WHERE lo.qty > 0 AND l.expiry_date <= $1::date + $2::int
            AND ($3::uuid[] IS NULL OR lo.warehouse_id = ANY($3::uuid[]))`,
        [today, settings.expiry_warn_days, whs],
      );
      const debts = await pool.query<{ party_type: string; pos: string; neg: string; n: string }>(
        `SELECT party_type, COALESCE(sum(b) FILTER (WHERE b > 0), 0) AS pos, COALESCE(sum(b) FILTER (WHERE b < 0), 0) AS neg,
                count(*) FILTER (WHERE b > 0) AS n
           FROM (SELECT party_type, party_id, sum(amount) AS b FROM party_ledger GROUP BY 1, 2) t GROUP BY 1`,
      );
      const recv = debts.rows.find((r) => r.party_type === 'customer');
      const pay = debts.rows.find((r) => r.party_type === 'supplier');
      const top = await pool.query(
        `SELECT p.id, p.name, sum((${SALES_SIGN_SQL}) * l.quantity) AS qty,
                round(sum((${SALES_SIGN_SQL}) * l.quantity * COALESCE(l.unit_price, 0)), 2) AS revenue
           FROM stock_ledger l JOIN products p ON p.id = l.product_id
          WHERE ${DD} >= $1 AND l.movement_type IN ('sale', 'return_in', 'reversal_in', 'reversal_out')
            AND ($2::uuid[] IS NULL OR l.warehouse_id = ANY($2::uuid[]))
          GROUP BY p.id, p.name HAVING sum((${SALES_SIGN_SQL}) * l.quantity) > 0
          ORDER BY revenue DESC LIMIT 5`,
        [shiftDate(today, -6), whs],
      );
      const pending = await pool.query<{ drafts: string; transit: string; reserved: string }>(
        `SELECT count(*) FILTER (WHERE status = 'draft') AS drafts, count(*) FILTER (WHERE status = 'in_transit') AS transit,
                count(*) FILTER (WHERE status = 'reserved') AS reserved
           FROM stock_documents WHERE status IN ('draft', 'in_transit', 'reserved')
            AND ($1::uuid[] IS NULL OR warehouse_id = ANY($1::uuid[]) OR to_warehouse_id = ANY($1::uuid[]))`,
        [whs],
      );
      const shifts = await pool.query<{ n: string }>(
        `SELECT count(*) AS n FROM cash_shifts WHERE status = 'open'`,
      );
      const cash = hasPerm(a, 'cash.view')
        ? (
            await pool.query(
              `SELECT ca.id, ca.name, ca.kind, ca.currency,
                      COALESCE(sum(CASE WHEN p.direction = 'in' THEN p.amount_currency ELSE -p.amount_currency END), 0) AS balance
                 FROM cash_accounts ca LEFT JOIN payments p ON p.cash_account_id = ca.id
                WHERE ca.is_active GROUP BY ca.id ORDER BY ca.sort_order`,
            )
          ).rows
        : null;
      const profitOk = hasPerm(a, 'reports.profit');
      const strip = (x: { revenue: number; profit: number; count: number }) =>
        profitOk ? x : { ...x, profit: undefined };
      return {
        today: strip(sum(today)),
        month: strip(sum(monthStart)),
        series: profitOk ? series : series.map((s) => ({ ...s, profit: undefined })),
        stock: {
          value: hasPerm(a, 'stock.value') ? num(stock.rows[0]?.value) : undefined,
          skus: num(stock.rows[0]?.skus),
          low: num(stock.rows[0]?.low),
          reserved: num(stock.rows[0]?.reserved),
          expiring: num(expiring.rows[0]?.n),
          expired: num(expiring.rows[0]?.expired),
        },
        receivable: hasPerm(a, 'parties.view')
          ? { total: num(recv?.pos), count: num(recv?.n) }
          : null,
        payable: hasPerm(a, 'parties.view') ? { total: num(pay?.pos), count: num(pay?.n) } : null,
        top: top.rows,
        pending: {
          drafts: num(pending.rows[0]?.drafts),
          in_transit: num(pending.rows[0]?.transit),
          reserved: num(pending.rows[0]?.reserved),
          open_shifts: num(shifts.rows[0]?.n),
        },
        cash,
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Hisobotlar
  // ---------------------------------------------------------------------------
  async sales(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'reports.view');
    const today = tashkentToday();
    const f = z
      .object({
        from: dateStr.default(`${today.slice(0, 7)}-01`),
        to: dateStr.default(today),
        group: z
          .enum(['day', 'product', 'category', 'customer', 'user', 'warehouse', 'month'])
          .default('day'),
        warehouse_id: z.string().uuid().optional(),
      })
      .parse(query);
    const whs = this.whScope(a, f.warehouse_id);
    const DD = `COALESCE(l.doc_date, (l.occurred_at AT TIME ZONE 'Asia/Tashkent')::date)`;
    const G: Record<string, { key: string; label: string; join: string }> = {
      day: { key: `to_char(${DD}, 'YYYY-MM-DD')`, label: `to_char(${DD}, 'YYYY-MM-DD')`, join: '' },
      month: { key: `to_char(${DD}, 'YYYY-MM')`, label: `to_char(${DD}, 'YYYY-MM')`, join: '' },
      product: { key: 'p.id::text', label: "p.name || ' (' || p.sku || ')'", join: '' },
      category: {
        key: "COALESCE(c.id::text, '-')",
        label: "COALESCE(c.name, 'Kategoriyasiz')",
        join: '',
      },
      customer: {
        key: "COALESCE(cu.id::text, '-')",
        label: "COALESCE(cu.name, 'Chakana')",
        join: '',
      },
      user: {
        key: "COALESCE(l.created_by::text, '-')",
        label: "COALESCE(u.full_name, u.email, 'Nomaʼlum')",
        join: '',
      },
      warehouse: { key: 'w.id::text', label: 'w.name', join: '' },
    };
    const g = G[f.group]!;
    const rows = await this.db.query(
      a.tenantId,
      `SELECT ${g.key} AS key, ${g.label} AS label,
              sum((${SALES_SIGN_SQL}) * l.quantity) AS qty,
              round(sum((${SALES_SIGN_SQL}) * l.quantity * COALESCE(l.unit_price, 0)), 2) AS revenue,
              round(sum((${SALES_SIGN_SQL}) * l.quantity * l.unit_cost), 2) AS cogs,
              count(DISTINCT l.document_id) FILTER (WHERE l.movement_type = 'sale') AS docs,
              round(sum(l.quantity * COALESCE(l.unit_price, 0)) FILTER (WHERE l.movement_type = 'return_in'), 2) AS returns
         FROM stock_ledger l
         JOIN products p ON p.id = l.product_id
         JOIN warehouses w ON w.id = l.warehouse_id
         LEFT JOIN product_categories c ON c.id = p.category_id
         LEFT JOIN stock_documents d ON d.id = l.document_id
         LEFT JOIN customers cu ON cu.id = d.customer_id AND cu.code IS DISTINCT FROM 'WALKIN'
         LEFT JOIN warehouse_users u ON u.user_id = l.created_by
        WHERE l.movement_type IN ('sale', 'return_in', 'reversal_in', 'reversal_out')
          AND (${SALES_SIGN_SQL}) <> 0
          AND ${DD} BETWEEN $1 AND $2
          AND ($3::uuid[] IS NULL OR l.warehouse_id = ANY($3::uuid[]))
        GROUP BY 1, 2 ORDER BY ${f.group === 'day' || f.group === 'month' ? '1' : 'revenue DESC'}
        LIMIT 2000`,
      [f.from, f.to, whs],
    );
    const profitOk = hasPerm(a, 'reports.profit');
    const items = rows.map((r) => {
      const revenue = num(r.revenue);
      const cogs = num(r.cogs);
      const base = {
        key: r.key,
        label: r.label,
        qty: num(r.qty),
        revenue,
        docs: num(r.docs),
        returns: num(r.returns),
      };
      return profitOk
        ? {
            ...base,
            cogs,
            profit: m2(revenue - cogs),
            margin: revenue ? m2(((revenue - cogs) / revenue) * 100) : 0,
          }
        : base;
    });
    const totals = items.reduce<Record<string, number>>((t, i) => {
      for (const k of ['qty', 'revenue', 'docs', 'returns', 'cogs', 'profit'] as const) {
        const v = (i as Record<string, unknown>)[k];
        if (typeof v === 'number') t[k] = m2((t[k] ?? 0) + v);
      }
      return t;
    }, {});
    if (profitOk && totals.revenue)
      totals.margin = m2(((totals.revenue - (totals.cogs ?? 0)) / totals.revenue) * 100);
    return { from: f.from, to: f.to, group: f.group, items, totals };
  }

  /** Oborot vedomost: davr boshi / kirim / chiqim / davr oxiri (miqdor va summa). */
  async turnover(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'reports.view');
    const today = tashkentToday();
    const f = z
      .object({
        from: dateStr.default(`${today.slice(0, 7)}-01`),
        to: dateStr.default(today),
        warehouse_id: z.string().uuid().optional(),
        category_id: z.string().uuid().optional(),
      })
      .parse(query);
    const whs = this.whScope(a, f.warehouse_id);
    const DD = `COALESCE(l.doc_date, (l.occurred_at AT TIME ZONE 'Asia/Tashkent')::date)`;
    const rows = await this.db.query(
      a.tenantId,
      `SELECT p.id AS product_id, p.sku, p.name AS product_name, p.base_unit,
              COALESCE(sum(${SIGN} * l.quantity) FILTER (WHERE ${DD} < $1), 0) AS open_qty,
              round(COALESCE(sum(${SIGN} * l.quantity * l.unit_cost) FILTER (WHERE ${DD} < $1), 0), 2) AS open_value,
              COALESCE(sum(l.quantity) FILTER (WHERE ${DD} BETWEEN $1 AND $2 AND ${SIGN} > 0), 0) AS in_qty,
              round(COALESCE(sum(l.quantity * l.unit_cost) FILTER (WHERE ${DD} BETWEEN $1 AND $2 AND ${SIGN} > 0), 0), 2) AS in_value,
              COALESCE(sum(l.quantity) FILTER (WHERE ${DD} BETWEEN $1 AND $2 AND ${SIGN} < 0), 0) AS out_qty,
              round(COALESCE(sum(l.quantity * l.unit_cost) FILTER (WHERE ${DD} BETWEEN $1 AND $2 AND ${SIGN} < 0), 0), 2) AS out_value,
              COALESCE(sum(${SIGN} * l.quantity) FILTER (WHERE ${DD} <= $2), 0) AS close_qty,
              round(COALESCE(sum(${SIGN} * l.quantity * l.unit_cost) FILTER (WHERE ${DD} <= $2), 0), 2) AS close_value
         FROM stock_ledger l JOIN products p ON p.id = l.product_id
        WHERE ${DD} <= $2 AND ($3::uuid[] IS NULL OR l.warehouse_id = ANY($3::uuid[]))
          AND ($4::uuid IS NULL OR p.category_id = $4)
        GROUP BY p.id, p.sku, p.name, p.base_unit
       HAVING COALESCE(sum(${SIGN} * l.quantity) FILTER (WHERE ${DD} < $1), 0) <> 0
           OR count(*) FILTER (WHERE ${DD} BETWEEN $1 AND $2) > 0
        ORDER BY p.name LIMIT 5000`,
      [f.from, f.to, whs, f.category_id ?? null],
    );
    const items = rows.map((r) => hideCost(a, r));
    const keys = ['open_value', 'in_value', 'out_value', 'close_value'];
    const totals = hasPerm(a, 'stock.value')
      ? Object.fromEntries(keys.map((k) => [k, m2(rows.reduce((s, r) => s + num(r[k]), 0))]))
      : {};
    return { from: f.from, to: f.to, items, totals };
  }

  async cash(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'cash.view');
    const today = tashkentToday();
    const f = z
      .object({ from: dateStr.default(`${today.slice(0, 7)}-01`), to: dateStr.default(today) })
      .parse(query);
    const accounts = await this.db.query(
      a.tenantId,
      `SELECT ca.id, ca.name, ca.kind, ca.currency,
              COALESCE(sum(CASE WHEN p.direction = 'in' THEN p.amount_currency ELSE -p.amount_currency END)
                       FILTER (WHERE p.occurred_on < $1), 0) AS opening,
              COALESCE(sum(p.amount_currency) FILTER (WHERE p.direction = 'in' AND p.occurred_on BETWEEN $1 AND $2), 0) AS income,
              COALESCE(sum(p.amount_currency) FILTER (WHERE p.direction = 'out' AND p.occurred_on BETWEEN $1 AND $2), 0) AS expense,
              COALESCE(sum(CASE WHEN p.direction = 'in' THEN p.amount_currency ELSE -p.amount_currency END)
                       FILTER (WHERE p.occurred_on <= $2), 0) AS closing
         FROM cash_accounts ca LEFT JOIN payments p ON p.cash_account_id = ca.id
        GROUP BY ca.id ORDER BY ca.sort_order`,
      [f.from, f.to],
    );
    const byKind = await this.db.query(
      a.tenantId,
      `SELECT p.kind, p.direction, COALESCE(p.category, '') AS category, round(sum(p.amount), 2) AS amount, count(*)::int AS n
         FROM payments p WHERE p.occurred_on BETWEEN $1 AND $2 AND p.kind <> 'transfer'
        GROUP BY 1, 2, 3 ORDER BY amount DESC`,
      [f.from, f.to],
    );
    return { from: f.from, to: f.to, accounts, by_kind: byKind };
  }

  // ---------------------------------------------------------------------------
  // AQLLI qatlam
  // ---------------------------------------------------------------------------
  async reorder(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'stock.view');
    const f = z
      .object({
        warehouse_id: z.string().uuid().optional(),
        days: z.coerce.number().int().min(7).max(180).default(30),
      })
      .parse(query);
    const whs = this.whScope(a, f.warehouse_id);
    const { settings } = await this.settingsSvc.get(a.tenantId);
    const rows = await this.db.query<{
      warehouse_id: string;
      warehouse_name: string;
      product_id: string;
      sku: string;
      name: string;
      base_unit: string;
      available: string;
      sold: string;
      min_qty: string | null;
      max_qty: string | null;
      lead_time_days: number | null;
      last_cost: string;
      supplier_id: string | null;
      supplier_name: string | null;
    }>(
      a.tenantId,
      `SELECT w.id AS warehouse_id, w.name AS warehouse_name, p.id AS product_id, p.sku, p.name, p.base_unit,
              COALESCE(o.qty - o.reserved, 0) AS available,
              COALESCE((SELECT sum(l.quantity) FROM stock_ledger l WHERE l.product_id = p.id AND l.warehouse_id = w.id
                         AND l.movement_type = 'sale' AND l.occurred_at > now() - make_interval(days => $2::int)), 0) AS sold,
              p.min_qty, p.max_qty, p.lead_time_days, p.last_cost, p.default_supplier_id AS supplier_id, s.name AS supplier_name
         FROM products p CROSS JOIN warehouses w
         LEFT JOIN stock_onhand o ON o.product_id = p.id AND o.warehouse_id = w.id
         LEFT JOIN suppliers s ON s.id = p.default_supplier_id
        WHERE p.is_active AND w.is_active AND w.kind IN ('main', 'store')
          AND ($1::uuid[] IS NULL OR w.id = ANY($1::uuid[]))
          AND (o.product_id IS NOT NULL OR p.min_qty IS NOT NULL)`,
      [whs, f.days],
    );
    const items = rows
      .map((r) => {
        const avgDaily = num(r.sold) / f.days;
        const s = suggestReorder({
          available: num(r.available),
          avgDaily,
          leadDays: r.lead_time_days ?? settings.default_lead_days,
          safetyDays: settings.safety_days,
          min: r.min_qty === null ? null : num(r.min_qty),
          max: r.max_qty === null ? null : num(r.max_qty),
        });
        return {
          ...r,
          available: num(r.available),
          avg_daily: Math.round(avgDaily * 1000) / 1000,
          days_left: s.daysLeft === null ? null : Math.round(s.daysLeft * 10) / 10,
          rop: s.rop,
          suggest_qty: s.qty,
          est_cost: hasPerm(a, 'stock.value') ? m2(s.qty * num(r.last_cost)) : undefined,
          last_cost: hasPerm(a, 'stock.value') ? num(r.last_cost) : undefined,
          reorder: s.reorder,
        };
      })
      .filter((r) => r.reorder && r.suggest_qty > 0)
      .sort((x, y) => (x.days_left ?? 0) - (y.days_left ?? 0));
    return { days: f.days, items };
  }

  /** Taklifdan kirim QORALAMASI (yetkazib beruvchiga buyurtma sifatida). */
  async reorderDraft(a: Actor, body: unknown) {
    requirePerm(a, 'docs.receipt');
    const v = parseInput(
      z.object({
        warehouse_id: z.string().uuid(),
        supplier_id: z.string().uuid().optional().nullable(),
        items: z
          .array(z.object({ product_id: z.string().uuid(), quantity: z.number().positive() }))
          .min(1)
          .max(500),
      }),
      body,
    );
    assertWarehouse(a, v.warehouse_id);
    return this.db.tx(a.tenantId, async (c) => {
      const r = await this.docs.createInTx(
        c,
        a,
        {
          doc_type: 'receipt',
          warehouse_id: v.warehouse_id,
          supplier_id: v.supplier_id ?? null,
          currency: 'UZS',
          extra_cost: 0,
          post: false,
          receive_now: true,
          note: 'Robot: buyurtma taklifi asosida',
          lines: v.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
        },
        { meta: { source: 'reorder' } },
      );
      return { id: r.id, number: r.number };
    });
  }

  async abcXyz(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'reports.view');
    const f = z.object({ days: z.coerce.number().int().min(28).max(365).default(90) }).parse(query);
    const rows = await this.db.query<{
      product_id: string;
      name: string;
      sku: string;
      wk: string;
      revenue: string;
      qty: string;
    }>(
      a.tenantId,
      `SELECT p.id AS product_id, p.name, p.sku,
              floor(extract(epoch FROM (now() - l.occurred_at)) / 604800)::int AS wk,
              sum((${SALES_SIGN_SQL}) * l.quantity * COALESCE(l.unit_price, 0)) AS revenue,
              sum((${SALES_SIGN_SQL}) * l.quantity) AS qty
         FROM stock_ledger l JOIN products p ON p.id = l.product_id
        WHERE l.movement_type IN ('sale', 'return_in', 'reversal_in', 'reversal_out')
          AND l.occurred_at > now() - make_interval(days => $1::int)
          AND ($2::uuid[] IS NULL OR l.warehouse_id = ANY($2::uuid[]))
        GROUP BY 1, 2, 3, 4`,
      [f.days, a.warehouseIds],
    );
    const weeks = Math.ceil(f.days / 7);
    const agg = new Map<
      string,
      {
        product_id: string;
        name: string;
        sku: string;
        revenue: number;
        qty: number;
        series: number[];
      }
    >();
    for (const r of rows) {
      const x = agg.get(r.product_id) ?? {
        product_id: r.product_id,
        name: r.name,
        sku: r.sku,
        revenue: 0,
        qty: 0,
        series: Array(weeks).fill(0),
      };
      x.revenue += num(r.revenue);
      x.qty += num(r.qty);
      const w = Math.min(weeks - 1, Math.max(0, Number(r.wk)));
      x.series[w] = (x.series[w] ?? 0) + num(r.qty);
      agg.set(r.product_id, x);
    }
    const list = [...agg.values()];
    const abc = classifyAbc(list.map((x) => ({ id: x.product_id, value: x.revenue })));
    const total = list.reduce((s, x) => s + Math.max(0, x.revenue), 0);
    const items = list
      .map((x) => ({
        product_id: x.product_id,
        name: x.name,
        sku: x.sku,
        revenue: m2(x.revenue),
        qty: q3(x.qty),
        share: total ? m2((Math.max(0, x.revenue) / total) * 100) : 0,
        abc: abc.get(x.product_id) ?? 'C',
        xyz: classifyXyz(x.series),
      }))
      .sort((p, q) => q.revenue - p.revenue);
    const matrix: Record<string, number> = {};
    for (const i of items) matrix[`${i.abc}${i.xyz}`] = (matrix[`${i.abc}${i.xyz}`] ?? 0) + 1;
    return { days: f.days, items, matrix };
  }

  async expiring(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'stock.view');
    const { settings } = await this.settingsSvc.get(a.tenantId);
    const f = z
      .object({ days: z.coerce.number().int().min(0).max(730).default(settings.expiry_warn_days) })
      .parse(query);
    const today = tashkentToday();
    const rows = await this.db.query(
      a.tenantId,
      `SELECT lo.warehouse_id, w.name AS warehouse_name, p.id AS product_id, p.name AS product_name, p.sku,
              l.id AS lot_id, l.lot_no, to_char(l.expiry_date, 'YYYY-MM-DD') AS expiry_date, lo.qty,
              (l.expiry_date - $1::date) AS days_left, round(lo.qty * COALESCE(o.avg_cost, 0), 2) AS stock_value
         FROM stock_lot_onhand lo JOIN stock_lots l ON l.id = lo.lot_id JOIN products p ON p.id = l.product_id
         JOIN warehouses w ON w.id = lo.warehouse_id
         LEFT JOIN stock_onhand o ON o.warehouse_id = lo.warehouse_id AND o.product_id = l.product_id
        WHERE lo.qty > 0 AND l.expiry_date IS NOT NULL AND l.expiry_date <= $1::date + $2::int
          AND ($3::uuid[] IS NULL OR lo.warehouse_id = ANY($3::uuid[]))
        ORDER BY l.expiry_date LIMIT 2000`,
      [today, f.days, a.warehouseIds],
    );
    return { days: f.days, items: rows.map((r) => hideCost(a, r)) };
  }

  async deadStock(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'stock.view');
    const { settings } = await this.settingsSvc.get(a.tenantId);
    const f = z
      .object({ days: z.coerce.number().int().min(7).max(730).default(settings.dead_stock_days) })
      .parse(query);
    const rows = await this.db.query(
      a.tenantId,
      `SELECT o.warehouse_id, w.name AS warehouse_name, p.id AS product_id, p.name AS product_name, p.sku, o.qty,
              round(o.qty * o.avg_cost, 2) AS stock_value, o.last_in_at, o.last_out_at,
              extract(day FROM now() - COALESCE(o.last_out_at, o.last_in_at))::int AS idle_days
         FROM stock_onhand o JOIN products p ON p.id = o.product_id JOIN warehouses w ON w.id = o.warehouse_id
        WHERE o.qty > 0 AND COALESCE(o.last_out_at, o.last_in_at, o.updated_at) < now() - make_interval(days => $1::int)
          AND ($2::uuid[] IS NULL OR o.warehouse_id = ANY($2::uuid[]))
        ORDER BY stock_value DESC LIMIT 2000`,
      [f.days, a.warehouseIds],
    );
    return { days: f.days, items: rows.map((r) => hideCost(a, r)) };
  }

  /** Shubhali holatlar: tannarxdan past sotuv, keskin narx o'zgarishi, katta kamomad, ko'p storno. */
  async anomalies(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'reports.view');
    const f = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }).parse(query);
    const { settings } = await this.settingsSvc.get(a.tenantId);
    return this.db.pool(a.tenantId, async (pool) => {
      const belowCost = await pool.query(
        `SELECT d.id AS document_id, d.number, to_char(l.doc_date, 'YYYY-MM-DD') AS doc_date, p.name AS product_name,
                l.quantity, l.unit_price, l.unit_cost, round(l.quantity * (l.unit_cost - l.unit_price), 2) AS loss,
                u.full_name AS user_name
           FROM stock_ledger l JOIN products p ON p.id = l.product_id JOIN stock_documents d ON d.id = l.document_id
           LEFT JOIN warehouse_users u ON u.user_id = l.created_by
          WHERE l.movement_type = 'sale' AND l.unit_price IS NOT NULL AND l.unit_price < l.unit_cost
            AND l.occurred_at > now() - make_interval(days => $1::int) AND d.status = 'posted'
          ORDER BY loss DESC LIMIT 100`,
        [f.days],
      );
      const spikes = await pool.query(
        `WITH r AS (
           SELECT l.product_id, l.unit_cost, l.document_id, l.occurred_at,
                  lag(l.unit_cost) OVER (PARTITION BY l.product_id ORDER BY l.occurred_at) AS prev_cost
             FROM stock_ledger l WHERE l.movement_type = 'receipt' AND l.unit_cost > 0
         )
         SELECT p.name AS product_name, d.number, d.id AS document_id, r.prev_cost, r.unit_cost,
                round((r.unit_cost - r.prev_cost) / r.prev_cost * 100, 1) AS change_pct
           FROM r JOIN products p ON p.id = r.product_id JOIN stock_documents d ON d.id = r.document_id
          WHERE r.prev_cost > 0 AND abs(r.unit_cost - r.prev_cost) / r.prev_cost * 100 >= $2
            AND r.occurred_at > now() - make_interval(days => $1::int)
          ORDER BY abs(r.unit_cost - r.prev_cost) / r.prev_cost DESC LIMIT 100`,
        [f.days, settings.price_spike_pct],
      );
      const shrink = await pool.query(
        `SELECT d.id AS document_id, d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS doc_date, p.name AS product_name,
                l.quantity, round(l.quantity * l.unit_cost, 2) AS value, u.full_name AS user_name
           FROM stock_ledger l JOIN stock_documents d ON d.id = l.document_id JOIN products p ON p.id = l.product_id
           LEFT JOIN warehouse_users u ON u.user_id = l.created_by
          WHERE l.movement_type IN ('adjustment_out', 'issue') AND l.occurred_at > now() - make_interval(days => $1::int)
          ORDER BY value DESC LIMIT 50`,
        [f.days],
      );
      const cancels = await pool.query(
        `SELECT d.cancelled_by AS user_id, u.full_name AS user_name, count(*)::int AS n,
                round(sum(d.total_base), 2) AS total
           FROM stock_documents d LEFT JOIN warehouse_users u ON u.user_id = d.cancelled_by
          WHERE d.status = 'cancelled' AND d.cancelled_at > now() - make_interval(days => $1::int) AND d.posted_at IS NOT NULL
          GROUP BY 1, 2 ORDER BY n DESC LIMIT 20`,
        [f.days],
      );
      const night = await pool.query(
        `SELECT d.id AS document_id, d.number, d.doc_type, d.created_at, u.full_name AS user_name, d.total_base
           FROM stock_documents d LEFT JOIN warehouse_users u ON u.user_id = d.created_by
          WHERE d.created_at > now() - make_interval(days => $1::int)
            AND extract(hour FROM d.created_at AT TIME ZONE 'Asia/Tashkent') NOT BETWEEN 7 AND 22
          ORDER BY d.created_at DESC LIMIT 50`,
        [f.days],
      );
      const costOk = hasPerm(a, 'stock.value');
      return {
        days: f.days,
        below_cost: costOk ? belowCost.rows : [],
        price_spikes: costOk ? spikes.rows : [],
        shrinkage: costOk ? shrink.rows : shrink.rows.map((r) => ({ ...r, value: undefined })),
        cancellations: cancels.rows,
        after_hours: night.rows,
      };
    });
  }

  /** Kunlik xulosa (Robot va Telegram). */
  async digest(a: Actor) {
    requirePerm(a, 'dashboard.view');
    const d = await this.dashboard(a);
    const reorder = await this.reorder(a, {}).catch(() => ({ items: [] as unknown[] }));
    const { settings } = await this.settingsSvc.get(a.tenantId);
    return {
      ...d,
      reorder_count: reorder.items.length,
      text: digestText(a.tenantName, settings, d, reorder.items.length),
    };
  }

  async telegramSend(tenantId: string, settings: Settings, text: string): Promise<void> {
    if (!settings.telegram_bot_token || !settings.telegram_chat_id) {
      throw new BadRequestException({
        error: 'TELEGRAM_NOT_SET',
        message: 'Telegram bot tokeni va chat ID kiritilmagan',
      });
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10_000);
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${settings.telegram_bot_token}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: settings.telegram_chat_id,
            text,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
          }),
          signal: ctrl.signal,
        },
      );
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { description?: string } | null;
        throw new BadRequestException({
          error: 'TELEGRAM_FAILED',
          message: `Telegram: ${j?.description ?? res.status}`,
        });
      }
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      this.log.warn(`Tenant ${tenantId}: telegram yuborilmadi`);
      throw new BadRequestException({
        error: 'TELEGRAM_FAILED',
        message: 'Telegram serveriga ulanib bo‘lmadi',
      });
    } finally {
      clearTimeout(t);
    }
  }

  async telegramTest(a: Actor) {
    requirePerm(a, 'settings.manage');
    const { settings } = await this.settingsSvc.get(a.tenantId);
    const d = await this.digest(a);
    await this.telegramSend(a.tenantId, settings, d.text);
    return { ok: true };
  }
}

const fmt = (n: number | undefined) =>
  n === undefined ? '—' : Math.round(n).toLocaleString('ru-RU').replace(/,/g, ' ');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function digestText(
  tenantName: string,
  settings: Settings,
  d: Awaited<ReturnType<WarehouseReportsService['dashboard']>>,
  reorderCount: number,
): string {
  const lines = [
    `<b>📦 ${esc(settings.company_name || tenantName)} — kunlik xulosa</b>`,
    `🗓 ${tashkentToday()}`,
    '',
    `💰 Bugungi sotuv: <b>${fmt(d.today.revenue)}</b> so‘m (${d.today.count} ta chek)`,
  ];
  if (d.today.profit !== undefined)
    lines.push(`📈 Yalpi foyda: <b>${fmt(d.today.profit)}</b> so‘m`);
  lines.push(`📅 Oy boshidan: ${fmt(d.month.revenue)} so‘m`);
  if (d.stock.value !== undefined) lines.push(`🏬 Ombor qiymati: ${fmt(d.stock.value)} so‘m`);
  if (d.receivable)
    lines.push(`🧾 Debitorlar: ${fmt(d.receivable.total)} so‘m (${d.receivable.count} ta)`);
  if (d.payable) lines.push(`🚚 Yetkazib beruvchilarga qarz: ${fmt(d.payable.total)} so‘m`);
  const warn: string[] = [];
  if (d.stock.low) warn.push(`⚠️ Kam qolgan: ${d.stock.low} ta mahsulot`);
  if (reorderCount) warn.push(`🛒 Buyurtma taklifi: ${reorderCount} ta`);
  if (d.stock.expiring) warn.push(`⏳ Muddati yaqin partiya: ${d.stock.expiring} ta`);
  if (d.stock.expired) warn.push(`⛔ Muddati o‘tgan partiya: ${d.stock.expired} ta`);
  if (d.pending.in_transit) warn.push(`🚛 Yo‘ldagi ko‘chirish: ${d.pending.in_transit} ta`);
  if (warn.length) lines.push('', ...warn);
  if (d.top.length) {
    lines.push('', '<b>Top mahsulotlar (7 kun):</b>');
    for (const t of d.top.slice(0, 3) as Array<{ name: string; revenue: string }>) {
      lines.push(`• ${esc(t.name)} — ${fmt(num(t.revenue))}`);
    }
  }
  return lines.join('\n');
}
