import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';

import { barcodeLookupKeys } from '@clary/utils';

import { assertWarehouse, hasPerm, requirePerm, type Actor } from './warehouse-access';
import { auditEvent, nextSequence, num, parseInput, WarehouseTenantDb } from './warehouse-db';
import {
  DocumentInput,
  DocumentListQuery,
  type DocLine,
  type DocType,
  type DocumentInputT,
} from './warehouse-inputs';
import {
  allocateFefo,
  c4,
  discountPct,
  distributeExtraCost,
  docTotals,
  DOC_PREFIX,
  formatDocNumber,
  lineAmount,
  m2,
  movementSign,
  q3,
  receiptUnitCost,
  tashkentToday,
} from './warehouse-posting';
import { listMedia, PRODUCT_IMAGE_COLS, PRODUCT_IMAGE_JOIN, withImage } from './warehouse-media';
import { markingKey, type MarkingCode } from './warehouse-utils';
import { DOC_PERMISSION } from './warehouse-rbac';
import { WarehouseSettingsService, type Settings } from './warehouse-settings';

// =============================================================================
// Hujjatlar va O'TKAZISH dvigateli (Oracle: material transactions).
// =============================================================================
// Hujjat holati: draft → (reserved | in_transit) → posted → cancelled.
//   • O'tkazish = bitta tranzaksiya: qoldiq qatorlari (ombor×mahsulot) tartib
//     bilan FOR UPDATE qulflanadi → mavjudlik tekshiruvi → jurnal (stock_ledger)
//     → trigger qoldiq + o'rtacha tannarxni yangilaydi → kontragent hisobi.
//   • Bekor qilish (storno) — o'chirish EMAS: har jurnal qatoriga teskari qator
//     BUGUNGI sana bilan (yopilgan davr hisobotlari o'zgarmaydi).
// =============================================================================

type Doc = {
  id: string;
  doc_type: DocType;
  number: string;
  status: string;
  doc_date: string;
  warehouse_id: string;
  to_warehouse_id: string | null;
  supplier_id: string | null;
  customer_id: string | null;
  source_document_id: string | null;
  currency: string;
  rate: string;
  extra_cost: string;
  total: string;
  total_base: string;
  price_type: string | null;
  external_ref: string | null;
  shift_id: string | null;
  created_by: string | null;
};

type LineRow = {
  id: string;
  line_no: number;
  product_id: string;
  quantity: string;
  price: string;
  discount: string;
  amount: string;
  lot_id: string | null;
  lot_no: string | null;
  expiry_date: string | null;
  source_line_id: string | null;
  unit_label: string | null;
  location_id: string | null;
  marking_codes: string[] | null;
};

type Product = {
  id: string;
  name: string;
  sku: string;
  track_lots: boolean;
  last_cost: string;
  purchase_price: string;
  sale_price: string;
  wholesale_price: string | null;
  is_active: boolean;
  barcode: string | null;
  marking_required: boolean;
  unit_barcodes: string[] | null;
};

type Onhand = { qty: number; reserved: number; avg: number };
type LedgerRow = {
  warehouse_id: string;
  product_id: string;
  movement_type: string;
  quantity: number;
  unit_cost: number;
  unit_price: number | null;
  lot_id: string | null;
  line_id: string | null;
  doc_date: string;
  reference_type: string | null;
  reference_id: string | null;
};

export type PostOptions = {
  receiveNow?: boolean;
  /** POS: tannarxdan past/chegirma tekshiruvi allaqachon qilingan. */
  skipPriceChecks?: boolean;
  /** POS/vozvrat: ruxsat chaqiruvchi tomonidan (pos.sell / pos.return) tekshirilgan. */
  permChecked?: boolean;
};

const key = (w: string, p: string) => `${w}:${p}`;

/** Sotuv ta'siri ishorasi (tushum/tannarx hisobotlari uchun) — SQL dagi bilan bir xil. */
export const SALES_SIGN_SQL = `CASE
  WHEN l.movement_type = 'sale' THEN 1
  WHEN l.movement_type = 'return_in' THEN -1
  WHEN l.movement_type = 'reversal_in' AND l.reference_type = 'sale' THEN -1
  WHEN l.movement_type = 'reversal_out' AND l.reference_type = 'return_in' THEN 1
  ELSE 0 END`;

@Injectable()
export class WarehouseDocumentsService {
  constructor(
    private readonly db: WarehouseTenantDb,
    private readonly settingsSvc: WarehouseSettingsService,
  ) {}

  // ---------------------------------------------------------------------------
  // O'qish
  // ---------------------------------------------------------------------------
  async list(a: Actor, query: unknown) {
    const f = parseInput(DocumentListQuery, query);
    requirePerm(a, 'docs.view');
    const where: string[] = [];
    const p: unknown[] = [];
    /** Parametr qo'shadi va uning $N belgisini qaytaradi. */
    const $ = (v: unknown) => {
      p.push(v);
      return `$${p.length}`;
    };
    if (f.type) where.push(`d.doc_type = ${$(f.type)}`);
    if (f.types)
      where.push(`d.doc_type = ANY(${$(f.types.split(',').map((s) => s.trim()))}::text[])`);
    if (f.status) where.push(`d.status = ${$(f.status)}`);
    if (f.from) where.push(`d.doc_date >= ${$(f.from)}::date`);
    if (f.to) where.push(`d.doc_date <= ${$(f.to)}::date`);
    if (f.warehouse_id) {
      const w = $(f.warehouse_id);
      where.push(`(d.warehouse_id = ${w} OR d.to_warehouse_id = ${w})`);
    }
    if (f.customer_id) where.push(`d.customer_id = ${$(f.customer_id)}`);
    if (f.supplier_id) where.push(`d.supplier_id = ${$(f.supplier_id)}`);
    if (f.shift_id) where.push(`d.shift_id = ${$(f.shift_id)}`);
    if (f.created_by) where.push(`d.created_by = ${$(f.created_by)}`);
    if (f.product_id) {
      where.push(
        `EXISTS (SELECT 1 FROM stock_document_lines x WHERE x.document_id = d.id AND x.product_id = ${$(f.product_id)})`,
      );
    }
    if (f.q) {
      const q = $(f.q);
      where.push(
        `(d.number ILIKE '%' || ${q} || '%' OR d.external_ref ILIKE '%' || ${q} || '%' OR d.note ILIKE '%' || ${q} || '%')`,
      );
    }
    if (a.warehouseIds) {
      const w = $(a.warehouseIds);
      where.push(`(d.warehouse_id = ANY(${w}::uuid[]) OR d.to_warehouse_id = ANY(${w}::uuid[]))`);
    }
    // Kassir faqat o'z sotuvlarini ko'radi (sales.view_all bo'lmasa).
    if (!hasPerm(a, 'sales.view_all')) {
      where.push(`(d.doc_type NOT IN ('sale', 'return_in') OR d.created_by = ${$(a.userId)})`);
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    p.push(f.limit, f.offset);
    const rows = await this.db.query(
      a.tenantId,
      `SELECT d.id, d.doc_type, d.number, d.status, to_char(d.doc_date, 'YYYY-MM-DD') AS doc_date,
              d.warehouse_id, w.name AS warehouse_name, d.to_warehouse_id, tw.name AS to_warehouse_name,
              d.customer_id, cu.name AS customer_name, d.supplier_id, su.name AS supplier_name,
              d.currency, d.total, d.total_base, d.paid_base, d.cost_total, d.reason, d.external_ref,
              d.note, d.created_by, d.created_at, d.posted_at, d.cancelled_at, d.source_document_id,
              (SELECT count(*)::int FROM stock_document_lines x WHERE x.document_id = d.id) AS line_count,
              count(*) OVER()::int AS total_count
         FROM stock_documents d
         JOIN warehouses w ON w.id = d.warehouse_id
         LEFT JOIN warehouses tw ON tw.id = d.to_warehouse_id
         LEFT JOIN customers cu ON cu.id = d.customer_id
         LEFT JOIN suppliers su ON su.id = d.supplier_id
         ${w}
        ORDER BY d.created_at DESC
        LIMIT $${p.length - 1} OFFSET $${p.length}`,
      p,
    );
    return { items: rows, total: (rows[0]?.total_count as number | undefined) ?? 0 };
  }

  async get(a: Actor, id: string) {
    requirePerm(a, 'docs.view');
    return this.db.pool(a.tenantId, async (pool) => {
      const d = await pool.query(
        `SELECT d.*, to_char(d.doc_date, 'YYYY-MM-DD') AS doc_date,
                w.name AS warehouse_name, tw.name AS to_warehouse_name,
                cu.name AS customer_name, cu.phone AS customer_phone, cu.code AS customer_code,
                su.name AS supplier_name, su.phone AS supplier_phone,
                src.number AS source_number, dv.name AS device_name, sh.number AS shift_number
           FROM stock_documents d
           JOIN warehouses w ON w.id = d.warehouse_id
           LEFT JOIN warehouses tw ON tw.id = d.to_warehouse_id
           LEFT JOIN customers cu ON cu.id = d.customer_id
           LEFT JOIN suppliers su ON su.id = d.supplier_id
           LEFT JOIN stock_documents src ON src.id = d.source_document_id
           LEFT JOIN devices dv ON dv.id = d.device_id
           LEFT JOIN cash_shifts sh ON sh.id = d.shift_id
          WHERE d.id = $1`,
        [id],
      );
      const doc = d.rows[0];
      if (!doc) throw new NotFoundException('Hujjat topilmadi');
      if (
        a.warehouseIds &&
        !a.warehouseIds.includes(doc.warehouse_id) &&
        !a.warehouseIds.includes(doc.to_warehouse_id)
      ) {
        throw new ForbiddenException({
          error: 'WAREHOUSE_DENIED',
          message: 'Bu omborda ishlash huquqingiz yo‘q',
        });
      }
      if (
        ['sale', 'return_in'].includes(doc.doc_type) &&
        !hasPerm(a, 'sales.view_all') &&
        doc.created_by !== a.userId
      ) {
        throw new ForbiddenException({
          error: 'PERMISSION_DENIED',
          message: 'Bu sotuvni ko‘rish huquqi yo‘q',
        });
      }
      const lines = await pool.query(
        `SELECT li.*, to_char(li.expiry_date, 'YYYY-MM-DD') AS expiry_date,
                p.name AS product_name, p.sku, p.barcode, p.base_unit, p.mxik_code, p.package_code, p.vat_rate, p.sale_price,
                lt.lot_no AS lot_lot_no, to_char(lt.expiry_date, 'YYYY-MM-DD') AS lot_expiry,
                loc.code AS location_code,
                COALESCE((SELECT sum(r.quantity) FROM stock_document_lines r JOIN stock_documents rd ON rd.id = r.document_id
                           WHERE r.source_line_id = li.id AND rd.doc_type = 'return_in' AND rd.status = 'posted'), 0) AS returned_qty,
                COALESCE((SELECT sum(l.quantity * l.unit_cost) FROM stock_ledger l
                           WHERE l.line_id = li.id AND l.movement_type IN ('sale', 'issue', 'return_out', 'transfer_out', 'adjustment_out')), 0) AS cost_value,
                ${PRODUCT_IMAGE_COLS}
           FROM stock_document_lines li
           JOIN products p ON p.id = li.product_id
           LEFT JOIN stock_lots lt ON lt.id = li.lot_id
           LEFT JOIN warehouse_locations loc ON loc.id = li.location_id
           ${PRODUCT_IMAGE_JOIN}
          WHERE li.document_id = $1
          ORDER BY li.line_no`,
        [id],
      );
      const attachments = await listMedia(pool, a.tenantId, 'document', id);
      const payments = await pool.query(
        `SELECT pm.id, pm.number, pm.direction, pm.kind, pm.amount, pm.amount_currency, pm.currency,
                pm.reverses_id, pm.created_at, ca.name AS account_name, ca.kind AS account_kind
           FROM payments pm JOIN cash_accounts ca ON ca.id = pm.cash_account_id
          WHERE pm.document_id = $1 ORDER BY pm.created_at`,
        [id],
      );
      const related = await pool.query(
        `SELECT id, number, doc_type, status, total_base, created_at FROM stock_documents
          WHERE source_document_id = $1 ORDER BY created_at`,
        [id],
      );
      return {
        ...doc,
        lines: lines.rows.map((l) => withImage(a.tenantId, l)),
        payments: payments.rows,
        related: related.rows,
        attachments,
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Yaratish / tahrir / o'chirish (qoralama)
  // ---------------------------------------------------------------------------
  async create(a: Actor, body: unknown) {
    const input = parseInput(DocumentInput, body);
    this.checkPerms(a, input);
    return this.db.tx(a.tenantId, async (c) => {
      // Oflayn navbat / tarmoq qayta urinishi: shu kalit bilan hujjat bo'lsa — o'sha qaytadi.
      if (input.idempotency_key) {
        const dup = await c.query<{ id: string; created_by: string | null }>(
          `SELECT id, number, status, doc_type, total, total_base, cost_total, created_by
             FROM stock_documents WHERE idempotency_key = $1`,
          [input.idempotency_key],
        );
        if (dup.rows[0]) {
          const { created_by, ...prev } = dup.rows[0];
          if (created_by !== a.userId) {
            throw new ConflictException({
              error: 'IDEMPOTENCY_KEY_USED',
              message: 'Bu kalit boshqa hujjatda ishlatilgan',
            });
          }
          return { ...prev, warnings: [] as string[], replay: true };
        }
      }
      const { id, warnings } = await this.createInTx(c, a, input, {
        idempotencyKey: input.idempotency_key ?? null,
      });
      let result: { warnings: string[] } = { warnings };
      if (input.post) {
        const r = await this.postInTx(c, a, id, { receiveNow: input.receive_now });
        result = { warnings: [...warnings, ...r.warnings] };
      }
      const doc = await c.query(
        `SELECT id, number, status, doc_type, total, total_base, cost_total FROM stock_documents WHERE id = $1`,
        [id],
      );
      return { ...doc.rows[0], warnings: result.warnings };
    });
  }

  private checkPerms(a: Actor, input: DocumentInputT) {
    const perm = DOC_PERMISSION[input.doc_type];
    if (perm) requirePerm(a, perm);
    assertWarehouse(a, input.warehouse_id, input.to_warehouse_id);
  }

  /** Qator narxi (berilmasa — standart: sotuvda narx turi, kirimda oxirgi tannarx) va summasi. */
  private priceLines(input: DocumentInputT, products: Map<string, Product>) {
    return input.lines.map((l) => {
      const p = products.get(l.product_id);
      if (!p)
        throw new BadRequestException({
          error: 'PRODUCT_NOT_FOUND',
          message: 'Mahsulot topilmadi',
        });
      const price =
        l.price ??
        (input.doc_type === 'sale'
          ? num(
              input.price_type === 'wholesale' ? (p.wholesale_price ?? p.sale_price) : p.sale_price,
            )
          : ['receipt', 'opening', 'return_out'].includes(input.doc_type)
            ? num(p.last_cost) || num(p.purchase_price)
            : 0);
      const discount = m2(l.discount ?? 0);
      if (discount > m2(l.quantity * price) + 0.004) {
        throw new BadRequestException({
          error: 'BAD_DISCOUNT',
          message: `${p.name}: chegirma summadan katta`,
        });
      }
      return {
        ...l,
        price,
        discount,
        amount: input.doc_type === 'count' ? 0 : lineAmount(l.quantity, price, discount),
      };
    });
  }

  /** Hujjat sarlavhasi + qatorlar (tranzaksiya ichida). POS ham shuni ishlatadi. */
  async createInTx(
    c: PoolClient,
    a: Actor,
    input: DocumentInputT,
    extra: {
      deviceId?: string | null;
      shiftId?: string | null;
      idempotencyKey?: string | null;
      meta?: Record<string, unknown>;
    },
  ): Promise<{ id: string; number: string; warnings: string[] }> {
    const { settings, closedThrough } = await this.settingsSvc.getInTx(c);
    const today = tashkentToday();
    const docDate = input.doc_date ?? today;
    if (docDate > today)
      throw new BadRequestException({
        error: 'FUTURE_DATE',
        message: 'Kelajak sana bilan hujjat bo‘lmaydi',
      });
    if (closedThrough && docDate <= closedThrough) {
      throw new BadRequestException({
        error: 'PERIOD_CLOSED',
        message: `${closedThrough} gacha davr yopilgan — hujjat sanasi undan keyin bo‘lsin`,
      });
    }
    const warnings: string[] = [];
    const wh = await c.query<{ id: string; is_active: boolean }>(
      'SELECT id, is_active FROM warehouses WHERE id = ANY($1::uuid[])',
      [[input.warehouse_id, input.to_warehouse_id].filter(Boolean)],
    );
    const whIds = new Set(wh.rows.filter((r) => r.is_active).map((r) => r.id));
    if (
      !whIds.has(input.warehouse_id) ||
      (input.to_warehouse_id && !whIds.has(input.to_warehouse_id))
    ) {
      throw new BadRequestException({
        error: 'WAREHOUSE_NOT_FOUND',
        message: 'Ombor topilmadi yoki faol emas',
      });
    }
    let customerId = input.customer_id ?? null;
    if (['sale', 'return_in'].includes(input.doc_type) && !customerId) {
      const w = await c.query<{ id: string }>("SELECT id FROM customers WHERE code = 'WALKIN'");
      customerId = w.rows[0]?.id ?? null;
    }
    if (customerId) {
      const cu = await c.query('SELECT 1 FROM customers WHERE id = $1', [customerId]);
      if (!cu.rowCount)
        throw new BadRequestException({
          error: 'CUSTOMER_NOT_FOUND',
          message: 'Xaridor topilmadi',
        });
    }
    if (input.supplier_id) {
      const su = await c.query('SELECT 1 FROM suppliers WHERE id = $1', [input.supplier_id]);
      if (!su.rowCount)
        throw new BadRequestException({
          error: 'SUPPLIER_NOT_FOUND',
          message: 'Yetkazib beruvchi topilmadi',
        });
    }
    // Aqlli: bir yetkazib beruvchining bir fakturasi ikki marta kiritilmasin.
    if (
      input.doc_type === 'receipt' &&
      input.supplier_id &&
      input.external_ref &&
      !input.confirm_duplicate
    ) {
      const dup = await c.query<{ number: string }>(
        `SELECT number FROM stock_documents WHERE doc_type = 'receipt' AND supplier_id = $1
            AND lower(external_ref) = lower($2) AND status <> 'cancelled' LIMIT 1`,
        [input.supplier_id, input.external_ref],
      );
      if (dup.rows[0]) {
        throw new ConflictException({
          error: 'DUPLICATE_INVOICE',
          message: `Bu faktura (${input.external_ref}) allaqachon kiritilgan: ${dup.rows[0].number}. Baribir saqlash uchun tasdiqlang.`,
        });
      }
    }
    const products = await this.loadProducts(
      c,
      input.lines.map((l) => l.product_id),
    );
    for (const l of input.lines) {
      const p = products.get(l.product_id);
      if (!p)
        throw new BadRequestException({
          error: 'PRODUCT_NOT_FOUND',
          message: 'Mahsulot topilmadi',
        });
      if (!p.is_active && ['sale', 'receipt'].includes(input.doc_type)) {
        warnings.push(`${p.name}: mahsulot arxivda`);
      }
    }
    await this.checkLineExtras(c, input, products);
    const rate = input.currency === 'UZS' ? 1 : (input.rate ?? settings.usd_rate);
    const lines = this.priceLines(input, products);
    const totals =
      input.doc_type === 'count' ? { subtotal: 0, discount_total: 0, total: 0 } : docTotals(lines);
    const year = Number(docDate.slice(0, 4));
    const number = formatDocNumber(
      DOC_PREFIX[input.doc_type]!,
      year,
      await nextSequence(c, input.doc_type, year),
    );
    const ins = await c.query<{ id: string }>(
      `INSERT INTO stock_documents (doc_type, number, status, doc_date, warehouse_id, to_warehouse_id,
         supplier_id, customer_id, source_document_id, reason, external_ref, currency, rate, price_type,
         extra_cost, subtotal, discount_total, total, total_base, note, meta, device_id, shift_id,
         idempotency_key, created_by)
       VALUES ($1, $2, 'draft', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
               $20, $21, $22, $23, $24)
       RETURNING id`,
      [
        input.doc_type,
        number,
        docDate,
        input.warehouse_id,
        input.doc_type === 'transfer' ? input.to_warehouse_id : null,
        input.supplier_id ?? null,
        customerId,
        input.source_document_id ?? null,
        input.reason ?? null,
        input.external_ref ?? null,
        input.currency,
        rate,
        input.price_type ?? null,
        m2(input.extra_cost ?? 0),
        totals.subtotal,
        totals.discount_total,
        totals.total,
        m2(totals.total * rate),
        input.note ?? null,
        JSON.stringify(extra.meta ?? {}),
        extra.deviceId ?? null,
        extra.shiftId ?? null,
        extra.idempotencyKey ?? null,
        a.userId,
      ],
    );
    const id = ins.rows[0]!.id;
    await this.insertLines(c, id, lines);
    await auditEvent(c, a.userId, `document.created`, 'stock_documents', id, {
      number,
      doc_type: input.doc_type,
      total: totals.total,
    });
    return { id, number, warnings };
  }

  private async insertLines(
    c: PoolClient,
    docId: string,
    lines: Array<DocLine & { price: number; discount: number; amount: number }>,
  ) {
    await c.query(
      `INSERT INTO stock_document_lines (document_id, line_no, product_id, quantity, unit_label, unit_factor,
          price, discount, amount, lot_id, lot_no, expiry_date, source_line_id, note, location_id, marking_codes)
       SELECT $1, t.n, t.product_id, t.quantity, t.unit_label, t.unit_factor, t.price, t.discount, t.amount,
              t.lot_id, t.lot_no, t.expiry_date, t.source_line_id, t.note, t.location_id,
              CASE WHEN t.mc IS NULL THEN NULL
                   ELSE ARRAY(SELECT jsonb_array_elements_text(t.mc::jsonb)) END
         FROM unnest($2::int[], $3::uuid[], $4::numeric[], $5::text[], $6::numeric[], $7::numeric[],
                     $8::numeric[], $9::numeric[], $10::uuid[], $11::text[], $12::date[], $13::uuid[], $14::text[],
                     $15::uuid[], $16::text[])
              AS t(n, product_id, quantity, unit_label, unit_factor, price, discount, amount, lot_id, lot_no,
                   expiry_date, source_line_id, note, location_id, mc)`,
      [
        docId,
        lines.map((_, i) => i + 1),
        lines.map((l) => l.product_id),
        lines.map((l) => q3(l.quantity)),
        lines.map((l) => l.unit_label ?? null),
        lines.map((l) => l.unit_factor ?? 1),
        lines.map((l) => c4(l.price)),
        lines.map((l) => l.discount),
        lines.map((l) => l.amount),
        lines.map((l) => l.lot_id ?? null),
        lines.map((l) => l.lot_no?.trim() || null),
        lines.map((l) => l.expiry_date ?? null),
        lines.map((l) => l.source_line_id ?? null),
        lines.map((l) => l.note ?? null),
        lines.map((l) => l.location_id ?? null),
        lines.map((l) => (l.marking_codes?.length ? JSON.stringify(l.marking_codes) : null)),
      ],
    );
  }

  /**
   * Qator qo'shimchalari: joy (polka) hujjat omboriga tegishli bo'lsin; markirovka
   * kodlari — o'qiladigan, hujjat ichida takrorlanmagan, miqdordan ko'p emas va
   * shu mahsulotning GTIN'i (yoki qadoq shtrix-kodi) bilan mos.
   */
  private async checkLineExtras(
    c: PoolClient,
    input: DocumentInputT,
    products: Map<string, Product>,
  ) {
    const locIds = [...new Set(input.lines.map((l) => l.location_id).filter(Boolean))] as string[];
    if (locIds.length) {
      const r = await c.query<{ id: string }>(
        'SELECT id FROM warehouse_locations WHERE id = ANY($1::uuid[]) AND warehouse_id = $2',
        [locIds, input.warehouse_id],
      );
      if (r.rowCount !== locIds.length)
        throw new BadRequestException({
          error: 'LOCATION_MISMATCH',
          message: 'Tanlangan joy (polka) bu omborga tegishli emas',
        });
    }
    const seen = new Set<string>();
    for (const [i, l] of input.lines.entries()) {
      const codes = l.marking_codes ?? [];
      if (!codes.length) continue;
      const p = products.get(l.product_id)!;
      if (codes.length > l.quantity + 1e-9)
        throw new BadRequestException({
          error: 'MARKING_TOO_MANY',
          message: `${p.name}: markirovka kodlari (${codes.length}) miqdordan (${l.quantity}) ko‘p`,
        });
      const own = new Set(
        [p.barcode, ...(p.unit_barcodes ?? [])]
          .filter(Boolean)
          .flatMap((b) => barcodeLookupKeys(String(b))),
      );
      for (const raw of codes) {
        const mk = markingKey(raw);
        if (!mk)
          throw new BadRequestException({
            error: 'MARKING_INVALID',
            message: `${p.name}: markirovka kodi o‘qilmadi (${raw.slice(0, 24)}…)`,
            details: { line: i + 1 },
          });
        if (seen.has(mk.code))
          throw new BadRequestException({
            error: 'MARKING_DUPLICATE',
            message: `${p.name}: bitta kod ikki marta skanerlangan (seriya ${mk.serial ?? mk.code.slice(-8)})`,
          });
        seen.add(mk.code);
        if (mk.gtin && own.size && !own.has(mk.gtin) && !own.has(mk.gtin.replace(/^0/, '')))
          throw new BadRequestException({
            error: 'MARKING_WRONG_PRODUCT',
            message: `Kod boshqa mahsulotniki: ${p.name} ga to‘g‘ri kelmaydi (GTIN ${mk.gtin})`,
          });
      }
    }
  }

  /** Kirim/inventarizatsiya/qabul: mahsulot shu omborda qaysi joyda turgani yangilanadi. */
  private async applyPlacement(c: PoolClient, a: Actor, docId: string, warehouseId: string) {
    await c.query(
      `INSERT INTO product_locations (warehouse_id, product_id, location_id, updated_by)
       SELECT DISTINCT ON (l.product_id) $2::uuid, l.product_id, l.location_id, $3::uuid
         FROM stock_document_lines l
        WHERE l.document_id = $1 AND l.location_id IS NOT NULL
        ORDER BY l.product_id, l.line_no DESC
       ON CONFLICT (warehouse_id, product_id) DO UPDATE
         SET location_id = EXCLUDED.location_id, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [docId, warehouseId, a.userId],
    );
  }

  /**
   * Markirovka ro'yxati: kirim — kodlar omborga (takror bo'lsa rad), sotuv/chiqim —
   * yopiladi (allaqachon sotilgani rad), ko'chirish — ombori almashadi, vozvrat —
   * qayta omborga. Ro'yxatda yo'q kod sotilsa — iz qolishi uchun sotildi bo'lib yoziladi.
   */
  private async applyMarking(
    c: PoolClient,
    doc: Doc,
    lines: LineRow[],
    products: Map<string, Product>,
    receivedTo: string | null,
  ) {
    const withCodes = lines.filter((l) => l.marking_codes?.length);
    if (!withCodes.length) return;
    const parse = (l: LineRow) =>
      (l.marking_codes ?? []).map((raw) => markingKey(raw)).filter(Boolean) as MarkingCode[];
    if (doc.doc_type === 'receipt' || doc.doc_type === 'opening' || doc.doc_type === 'return_in') {
      for (const l of withCodes) {
        const list = parse(l);
        const r = await c.query<{ code: string }>(
          `INSERT INTO marking_codes (code, raw, product_id, gtin, serial, lot_no, expiry_date, status,
                                      warehouse_id, receipt_line_id)
           SELECT t.code, t.raw, $1, t.gtin, t.serial, t.lot, t.exp, 'in_stock', $2, $3
             FROM unnest($4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::date[])
                  AS t(code, raw, gtin, serial, lot, exp)
           ON CONFLICT (code) DO UPDATE
             SET status = 'in_stock', warehouse_id = EXCLUDED.warehouse_id, out_line_id = NULL,
                 receipt_line_id = CASE WHEN $10 THEN marking_codes.receipt_line_id ELSE EXCLUDED.receipt_line_id END,
                 updated_at = now()
            WHERE marking_codes.status <> 'in_stock'
           RETURNING code`,
          [
            l.product_id,
            doc.warehouse_id,
            l.id,
            list.map((x) => x.code),
            list.map((x) => x.raw),
            list.map((x) => x.gtin),
            list.map((x) => x.serial),
            list.map((x) => x.lot_no ?? l.lot_no),
            list.map((x) => x.expiry ?? l.expiry_date),
            doc.doc_type === 'return_in',
          ],
        );
        if ((r.rowCount ?? 0) < list.length) {
          const ok = new Set(r.rows.map((x) => x.code));
          const dup = list.filter((x) => !ok.has(x.code));
          throw new ConflictException({
            error: 'MARKING_IN_STOCK',
            message: `${products.get(l.product_id)?.name ?? ''}: ${dup.length} ta kod allaqachon omborda (seriya ${dup[0]!.serial ?? dup[0]!.code.slice(-8)})`,
          });
        }
      }
      return;
    }
    if (doc.doc_type === 'transfer') {
      if (!receivedTo) return;
      for (const l of withCodes) {
        await c.query(
          `UPDATE marking_codes SET warehouse_id = $2, updated_at = now()
            WHERE code = ANY($1::text[]) AND status = 'in_stock'`,
          [parse(l).map((x) => x.code), receivedTo],
        );
      }
      return;
    }
    if (!['sale', 'issue', 'return_out'].includes(doc.doc_type)) return;
    const status = doc.doc_type === 'sale' ? 'sold' : 'written_off';
    for (const l of withCodes) {
      const list = parse(l);
      const sold = await c.query<{ code: string }>(
        `SELECT code FROM marking_codes WHERE code = ANY($1::text[]) AND status <> 'in_stock'`,
        [list.map((x) => x.code)],
      );
      if (sold.rowCount) {
        throw new ConflictException({
          error: 'MARKING_ALREADY_OUT',
          message: `${products.get(l.product_id)?.name ?? ''}: kod allaqachon sotilgan/chiqarilgan — boshqa donani skanerlang`,
        });
      }
      await c.query(
        `INSERT INTO marking_codes (code, raw, product_id, gtin, serial, lot_no, expiry_date, status, warehouse_id,
                                    out_line_id)
         SELECT t.code, t.raw, $1, t.gtin, t.serial, t.lot, t.exp, $2, $3, $4
           FROM unnest($5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::date[])
                AS t(code, raw, gtin, serial, lot, exp)
         ON CONFLICT (code) DO UPDATE SET status = EXCLUDED.status, out_line_id = EXCLUDED.out_line_id,
                                          updated_at = now()`,
        [
          l.product_id,
          status,
          doc.warehouse_id,
          l.id,
          list.map((x) => x.code),
          list.map((x) => x.raw),
          list.map((x) => x.gtin),
          list.map((x) => x.serial),
          list.map((x) => x.lot_no),
          list.map((x) => x.expiry),
        ],
      );
    }
  }

  /** Storno: markirovka holati hujjatdan oldingiga qaytadi. */
  private async revertMarking(c: PoolClient, doc: Doc) {
    const lines = await this.loadLines(c, doc.id);
    const codes = lines.flatMap((l) =>
      (l.marking_codes ?? []).map((raw) => markingKey(raw)?.code).filter(Boolean),
    ) as string[];
    if (!codes.length) return;
    if (doc.doc_type === 'receipt' || doc.doc_type === 'opening') {
      await c.query(
        `DELETE FROM marking_codes WHERE status = 'in_stock'
            AND receipt_line_id IN (SELECT id FROM stock_document_lines WHERE document_id = $1)`,
        [doc.id],
      );
    } else if (['sale', 'issue', 'return_out'].includes(doc.doc_type)) {
      await c.query(
        `UPDATE marking_codes SET status = 'in_stock', out_line_id = NULL, updated_at = now()
          WHERE out_line_id IN (SELECT id FROM stock_document_lines WHERE document_id = $1)`,
        [doc.id],
      );
    } else if (doc.doc_type === 'transfer') {
      await c.query(
        `UPDATE marking_codes SET warehouse_id = $2, updated_at = now()
          WHERE status = 'in_stock' AND code = ANY($1::text[])`,
        [codes, doc.warehouse_id],
      );
    } else if (doc.doc_type === 'return_in') {
      await c.query(
        `UPDATE marking_codes SET status = 'sold', updated_at = now()
          WHERE status = 'in_stock' AND code = ANY($1::text[])`,
        [codes],
      );
    }
  }

  async update(a: Actor, id: string, body: unknown) {
    const input = parseInput(DocumentInput, body);
    this.checkPerms(a, input);
    return this.db.tx(a.tenantId, async (c) => {
      const doc = await this.lockDoc(c, a, id);
      if (doc.status !== 'draft')
        throw new ConflictException({
          error: 'DOCUMENT_LOCKED',
          message: 'Faqat qoralama tahrirlanadi',
        });
      if (doc.doc_type !== input.doc_type)
        throw new BadRequestException('Hujjat turini o‘zgartirib bo‘lmaydi');
      const { settings, closedThrough } = await this.settingsSvc.getInTx(c);
      if (input.doc_date && closedThrough && input.doc_date <= closedThrough) {
        throw new BadRequestException({
          error: 'PERIOD_CLOSED',
          message: `${closedThrough} gacha davr yopilgan`,
        });
      }
      if (input.doc_date && input.doc_date > tashkentToday()) {
        throw new BadRequestException({
          error: 'FUTURE_DATE',
          message: 'Kelajak sana bilan hujjat bo‘lmaydi',
        });
      }
      const products = await this.loadProducts(
        c,
        input.lines.map((l) => l.product_id),
      );
      await this.checkLineExtras(c, input, products);
      const rate = input.currency === 'UZS' ? 1 : (input.rate ?? settings.usd_rate);
      const lines = this.priceLines(input, products);
      const totals =
        input.doc_type === 'count'
          ? { subtotal: 0, discount_total: 0, total: 0 }
          : docTotals(lines);
      await c.query('DELETE FROM stock_document_lines WHERE document_id = $1', [id]);
      await this.insertLines(c, id, lines);
      await c.query(
        `UPDATE stock_documents SET warehouse_id = $2, to_warehouse_id = $3, supplier_id = $4,
            customer_id = COALESCE($5, customer_id), reason = $6, external_ref = $7, currency = $8, rate = $9,
            price_type = $10, extra_cost = $11, subtotal = $12, discount_total = $13, total = $14,
            total_base = $15, note = $16, doc_date = COALESCE($17::date, doc_date), updated_at = now()
          WHERE id = $1`,
        [
          id,
          input.warehouse_id,
          input.doc_type === 'transfer' ? input.to_warehouse_id : null,
          input.supplier_id ?? null,
          input.customer_id ?? null,
          input.reason ?? null,
          input.external_ref ?? null,
          input.currency,
          rate,
          input.price_type ?? null,
          m2(input.extra_cost ?? 0),
          totals.subtotal,
          totals.discount_total,
          totals.total,
          m2(totals.total * rate),
          input.note ?? null,
          input.doc_date ?? null,
        ],
      );
      await auditEvent(c, a.userId, 'document.updated', 'stock_documents', id, {
        lines: lines.length,
      });
      if (input.post) {
        const r = await this.postInTx(c, a, id, { receiveNow: input.receive_now });
        return { id, number: doc.number, status: r.status, warnings: r.warnings };
      }
      return { id, number: doc.number, status: 'draft', warnings: [] as string[] };
    });
  }

  async remove(a: Actor, id: string) {
    return this.db.tx(a.tenantId, async (c) => {
      const doc = await this.lockDoc(c, a, id);
      const perm = DOC_PERMISSION[doc.doc_type];
      if (perm) requirePerm(a, perm);
      if (doc.status !== 'draft')
        throw new ConflictException({
          error: 'DOCUMENT_LOCKED',
          message: 'Faqat qoralama o‘chiriladi',
        });
      await c.query('DELETE FROM stock_documents WHERE id = $1', [id]);
      await auditEvent(c, a.userId, 'document.deleted', 'stock_documents', id, {
        number: doc.number,
      });
      return { ok: true };
    });
  }

  // ---------------------------------------------------------------------------
  // O'tkazish
  // ---------------------------------------------------------------------------
  async post(a: Actor, id: string, opts: { receiveNow?: boolean } = {}) {
    return this.db.tx(a.tenantId, async (c) => {
      const r = await this.postInTx(c, a, id, opts);
      return { id, ...r };
    });
  }

  private async lockDoc(c: PoolClient, a: Actor, id: string): Promise<Doc> {
    const r = await c.query<Doc>(
      `SELECT id, doc_type, number, status, to_char(doc_date, 'YYYY-MM-DD') AS doc_date, warehouse_id,
              to_warehouse_id, supplier_id, customer_id, source_document_id, currency, rate, extra_cost, total,
              total_base, price_type, external_ref, shift_id, created_by
         FROM stock_documents WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const doc = r.rows[0];
    if (!doc) throw new NotFoundException('Hujjat topilmadi');
    assertWarehouse(a, doc.warehouse_id, doc.to_warehouse_id);
    return doc;
  }

  private async loadProducts(c: PoolClient, ids: string[]): Promise<Map<string, Product>> {
    const r = await c.query<Product>(
      `SELECT p.id, p.name, p.sku, p.track_lots, p.last_cost, p.purchase_price, p.sale_price, p.wholesale_price,
              p.is_active, p.barcode, p.marking_required,
              (SELECT array_agg(u.barcode) FROM product_units u WHERE u.product_id = p.id AND u.barcode IS NOT NULL)
                AS unit_barcodes
         FROM products p WHERE p.id = ANY($1::uuid[])`,
      [[...new Set(ids)]],
    );
    return new Map(r.rows.map((p) => [p.id, p]));
  }

  private async loadLines(c: PoolClient, docId: string): Promise<LineRow[]> {
    const r = await c.query<LineRow>(
      `SELECT id, line_no, product_id, quantity, price, discount, amount, lot_id, lot_no,
              to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date, source_line_id, unit_label,
              location_id, marking_codes
         FROM stock_document_lines WHERE document_id = $1 ORDER BY line_no`,
      [docId],
    );
    return r.rows;
  }

  /** Ombor×mahsulot qoldiq qatorlarini TARTIB bilan qulflaydi (deadlock bo'lmasin). */
  private async lockOnhand(
    c: PoolClient,
    pairs: Array<[string, string]>,
  ): Promise<Map<string, Onhand>> {
    const uniq = [...new Set(pairs.map(([w, p]) => key(w, p)))].sort();
    const ws = uniq.map((k) => k.split(':')[0]!);
    const ps = uniq.map((k) => k.split(':')[1]!);
    await c.query(
      `INSERT INTO stock_onhand (warehouse_id, product_id)
       SELECT w, p FROM unnest($1::uuid[], $2::uuid[]) AS t(w, p) ORDER BY w, p
       ON CONFLICT DO NOTHING`,
      [ws, ps],
    );
    const r = await c.query<{
      warehouse_id: string;
      product_id: string;
      qty: string;
      reserved: string;
      avg_cost: string;
    }>(
      `SELECT o.warehouse_id, o.product_id, o.qty, o.reserved, o.avg_cost
         FROM stock_onhand o JOIN unnest($1::uuid[], $2::uuid[]) AS t(w, p)
           ON o.warehouse_id = t.w AND o.product_id = t.p
        ORDER BY o.warehouse_id, o.product_id
        FOR UPDATE OF o`,
      [ws, ps],
    );
    return new Map(
      r.rows.map((x) => [
        key(x.warehouse_id, x.product_id),
        { qty: num(x.qty), reserved: num(x.reserved), avg: num(x.avg_cost) },
      ]),
    );
  }

  private async lotStock(c: PoolClient, warehouseId: string, productId: string) {
    const r = await c.query<{ lot_id: string; qty: string; expiry_date: string | null }>(
      `SELECT lo.lot_id, lo.qty, to_char(l.expiry_date, 'YYYY-MM-DD') AS expiry_date
         FROM stock_lot_onhand lo JOIN stock_lots l ON l.id = lo.lot_id
        WHERE lo.warehouse_id = $1 AND l.product_id = $2 AND lo.qty > 0
        FOR UPDATE OF lo`,
      [warehouseId, productId],
    );
    return r.rows.map((x) => ({ lot_id: x.lot_id, qty: num(x.qty), expiry_date: x.expiry_date }));
  }

  private async findOrCreateLot(
    c: PoolClient,
    productId: string,
    lotNo: string,
    expiry: string | null,
  ) {
    const ins = await c.query<{ id: string }>(
      `INSERT INTO stock_lots (product_id, lot_no, expiry_date) VALUES ($1, $2, $3)
       ON CONFLICT (product_id, lot_no, COALESCE(expiry_date, DATE '9999-12-31')) DO NOTHING RETURNING id`,
      [productId, lotNo, expiry],
    );
    if (ins.rows[0]) return ins.rows[0].id;
    const r = await c.query<{ id: string }>(
      `SELECT id FROM stock_lots WHERE product_id = $1 AND lot_no = $2
          AND COALESCE(expiry_date, DATE '9999-12-31') = COALESCE($3::date, DATE '9999-12-31')`,
      [productId, lotNo, expiry],
    );
    return r.rows[0]!.id;
  }

  /**
   * Chiqim taqsimoti: partiyali mahsulotda FEFO (yoki tanlangan partiya), keyin
   * partiyasiz qoldiq (eski/partiyasiz kirimlar). Qaytadi: [{lot_id|null, qty}].
   */
  private async allocateOut(
    c: PoolClient,
    warehouseId: string,
    product: Product,
    need: number,
    onhandQty: number,
    lotId: string | null,
    allowExpired: boolean,
    today: string,
  ): Promise<Array<{ lot_id: string | null; qty: number }>> {
    if (!product.track_lots && !lotId) return [{ lot_id: null, qty: need }];
    const lots = await this.lotStock(c, warehouseId, product.id);
    const lotted = lots.reduce((s, l) => s + l.qty, 0);
    const unlotted = q3(Math.max(0, onhandQty - lotted));
    if (lotId) {
      const l = lots.find((x) => x.lot_id === lotId);
      if (!l || l.qty + 1e-9 < need) {
        throw new BadRequestException({
          error: 'INSUFFICIENT_STOCK',
          message: `${product.name}: tanlangan partiyada yetarli qoldiq yo‘q (bor ${l?.qty ?? 0})`,
        });
      }
      return [{ lot_id: lotId, qty: need }];
    }
    const r = allocateFefo(lots, need, { today, allowExpired });
    const out: Array<{ lot_id: string | null; qty: number }> = r.alloc.map((x) => ({ ...x }));
    let short = r.short;
    if (short > 1e-9 && unlotted > 1e-9) {
      const take = Math.min(short, unlotted);
      out.push({ lot_id: null, qty: q3(take) });
      short = q3(short - take);
    }
    if (short > 1e-9) {
      throw new BadRequestException({
        error: r.expiredSkipped > 0 ? 'EXPIRED_STOCK' : 'INSUFFICIENT_STOCK',
        message:
          r.expiredSkipped > 0
            ? `${product.name}: yaroqli qoldiq yetmaydi (${r.expiredSkipped} muddati o‘tgan — sotilmaydi)`
            : `${product.name}: qoldiq yetmaydi`,
      });
    }
    return out;
  }

  async postInTx(
    c: PoolClient,
    a: Actor,
    id: string,
    opts: PostOptions = {},
  ): Promise<{ status: string; number: string; warnings: string[]; cost_total: number }> {
    const doc = await this.lockDoc(c, a, id);
    const perm = DOC_PERMISSION[doc.doc_type];
    if (perm && !opts.permChecked) requirePerm(a, perm);
    if (!['draft', 'reserved'].includes(doc.status)) {
      throw new ConflictException({
        error: 'BAD_STATUS',
        message: `Hujjat holati: ${doc.status} — o‘tkazib bo‘lmaydi`,
      });
    }
    const { settings, closedThrough } = await this.settingsSvc.getInTx(c);
    if (closedThrough && doc.doc_date <= closedThrough) {
      throw new BadRequestException({
        error: 'PERIOD_CLOSED',
        message: `${closedThrough} gacha davr yopilgan`,
      });
    }
    const today = tashkentToday();
    const lines = await this.loadLines(c, id);
    if (!lines.length) throw new BadRequestException('Hujjatda qator yo‘q');
    const products = await this.loadProducts(
      c,
      lines.map((l) => l.product_id),
    );
    const rate = num(doc.rate) || 1;
    const warnings: string[] = [];
    const rows: LedgerRow[] = [];
    const base = { doc_date: doc.doc_date, reference_type: null, reference_id: null };

    // Qulflanadigan qoldiq qatorlari — darhol qabul qilinadigan ko'chirishda ikkala ombor
    // BIRGA (tartib bilan): qarama-qarshi ko'chirishlar bir-birini kutib qolmasin.
    const pairs: Array<[string, string]> = lines.map((l) => [doc.warehouse_id, l.product_id]);
    if (doc.doc_type === 'transfer' && opts.receiveNow !== false && doc.to_warehouse_id) {
      for (const l of lines) pairs.push([doc.to_warehouse_id, l.product_id]);
    }
    const onhand = await this.lockOnhand(c, pairs);
    const oh = (w: string, p: string) => onhand.get(key(w, p)) ?? { qty: 0, reserved: 0, avg: 0 };

    // Band qilingan (ulgurji) buyurtma — o'z bandligi bo'shatiladi.
    if (doc.doc_type === 'sale' && doc.status === 'reserved') {
      await this.changeReserved(c, doc.warehouse_id, lines, -1);
      for (const l of lines) {
        const s = oh(doc.warehouse_id, l.product_id);
        s.reserved = Math.max(0, q3(s.reserved - num(l.quantity)));
      }
    }

    const outbound = ['issue', 'return_out', 'sale', 'transfer'].includes(doc.doc_type);
    if (outbound) {
      // Mavjudlik: (qoldiq − band) ≥ kerak, mahsulot bo'yicha jamlab.
      const need = new Map<string, number>();
      for (const l of lines)
        need.set(l.product_id, q3((need.get(l.product_id) ?? 0) + num(l.quantity)));
      const short: string[] = [];
      for (const [pid, n] of need) {
        const s = oh(doc.warehouse_id, pid);
        const avail = q3(s.qty - s.reserved);
        if (n > avail + 1e-9)
          short.push(`${products.get(pid)?.name ?? pid}: kerak ${n}, mavjud ${Math.max(0, avail)}`);
      }
      if (short.length) {
        throw new BadRequestException({
          error: 'INSUFFICIENT_STOCK',
          message: `Qoldiq yetmaydi — ${short.join('; ')}`,
          details: short,
        });
      }
      const type =
        doc.doc_type === 'transfer'
          ? 'transfer_out'
          : doc.doc_type === 'sale'
            ? 'sale'
            : doc.doc_type;
      const allowExpired = doc.doc_type !== 'sale' || settings.allow_expired_sale;
      for (const l of lines) {
        const p = products.get(l.product_id)!;
        const s = oh(doc.warehouse_id, l.product_id);
        const q = num(l.quantity);
        const parts = await this.allocateOut(
          c,
          doc.warehouse_id,
          p,
          q,
          s.qty,
          l.lot_id,
          allowExpired,
          today,
        );
        const netUnit = doc.doc_type === 'sale' && q > 0 ? c4((num(l.amount) * rate) / q) : null;
        if (doc.doc_type === 'sale' && !opts.skipPriceChecks) {
          this.checkSalePrice(a, p, s.avg, q, num(l.price), num(l.discount), rate);
        }
        for (const part of parts) {
          rows.push({
            ...base,
            warehouse_id: doc.warehouse_id,
            product_id: l.product_id,
            movement_type: type,
            quantity: part.qty,
            unit_cost: s.avg,
            unit_price: netUnit,
            lot_id: part.lot_id,
            line_id: l.id,
          });
        }
        s.qty = q3(s.qty - q);
      }
    } else if (doc.doc_type === 'receipt' || doc.doc_type === 'opening') {
      const extraShares = distributeExtraCost(
        lines.map((l) => num(l.amount)),
        doc.doc_type === 'receipt' ? num(doc.extra_cost) : 0,
      );
      for (const [i, l] of lines.entries()) {
        const p = products.get(l.product_id)!;
        const q = num(l.quantity);
        const unit = receiptUnitCost(q, num(l.price), num(l.discount), rate, extraShares[i] ?? 0);
        const lastCost = num(p.last_cost);
        if (lastCost > 0 && unit > lastCost * (1 + settings.price_spike_pct / 100)) {
          warnings.push(
            `${p.name}: tannarx ${Math.round(((unit - lastCost) / lastCost) * 100)}% oshdi (${lastCost} → ${unit})`,
          );
        }
        const lotId =
          p.track_lots || l.lot_no || l.expiry_date
            ? await this.findOrCreateLot(c, p.id, (l.lot_no ?? '').trim(), l.expiry_date)
            : null;
        if (p.track_lots && !l.expiry_date)
          warnings.push(`${p.name}: yaroqlilik muddati kiritilmagan`);
        if (lotId && lotId !== l.lot_id) {
          await c.query('UPDATE stock_document_lines SET lot_id = $2 WHERE id = $1', [l.id, lotId]);
        }
        rows.push({
          ...base,
          warehouse_id: doc.warehouse_id,
          product_id: l.product_id,
          movement_type: doc.doc_type,
          quantity: q,
          unit_cost: unit,
          unit_price: null,
          lot_id: lotId,
          line_id: l.id,
        });
        await c.query('UPDATE products SET last_cost = $2, updated_at = now() WHERE id = $1', [
          p.id,
          unit,
        ]);
      }
    } else if (doc.doc_type === 'count') {
      for (const l of lines) {
        const p = products.get(l.product_id)!;
        const s = oh(doc.warehouse_id, l.product_id);
        let systemQty = s.qty;
        if (l.lot_id) {
          const lots = await this.lotStock(c, doc.warehouse_id, l.product_id);
          systemQty = lots.find((x) => x.lot_id === l.lot_id)?.qty ?? 0;
        }
        await c.query('UPDATE stock_document_lines SET system_qty = $2 WHERE id = $1', [
          l.id,
          systemQty,
        ]);
        const diff = q3(num(l.quantity) - systemQty);
        if (Math.abs(diff) < 1e-9) continue;
        if (diff > 0) {
          const cost = s.avg > 0 ? s.avg : num(p.last_cost);
          rows.push({
            ...base,
            warehouse_id: doc.warehouse_id,
            product_id: l.product_id,
            movement_type: 'adjustment_in',
            quantity: diff,
            unit_cost: cost,
            unit_price: null,
            lot_id: l.lot_id,
            line_id: l.id,
          });
          s.qty = q3(s.qty + diff);
        } else {
          const parts = await this.allocateOut(
            c,
            doc.warehouse_id,
            p,
            -diff,
            s.qty,
            l.lot_id,
            true,
            today,
          );
          for (const part of parts) {
            rows.push({
              ...base,
              warehouse_id: doc.warehouse_id,
              product_id: l.product_id,
              movement_type: 'adjustment_out',
              quantity: part.qty,
              unit_cost: s.avg,
              unit_price: null,
              lot_id: part.lot_id,
              line_id: l.id,
            });
          }
          s.qty = q3(s.qty + diff);
        }
      }
    } else if (doc.doc_type === 'return_in') {
      await this.planReturnIn(c, doc, lines, rate, rows);
    }

    await this.insertLedger(c, a, doc.id, rows);

    // Ko'chirish: darhol qabul (standart) yoki "yo'lda".
    let status = 'posted';
    if (doc.doc_type === 'transfer') {
      if (opts.receiveNow === false) status = 'in_transit';
      else await this.receiveRows(c, a, doc, today);
    }
    // Joy (polka): kirim/inventarizatsiyada mahsulot qayerda turgani yoziladi.
    if (['receipt', 'opening', 'count'].includes(doc.doc_type)) {
      await this.applyPlacement(c, a, doc.id, doc.warehouse_id);
    }
    // Markirovka: kirimda kodlar omborga, sotuv/chiqimda yopiladi.
    await this.applyMarking(
      c,
      doc,
      lines,
      products,
      doc.doc_type === 'transfer' && status === 'posted' ? doc.to_warehouse_id : null,
    );
    if (doc.doc_type === 'receipt') {
      for (const l of lines) {
        const p = products.get(l.product_id);
        const n = l.marking_codes?.length ?? 0;
        if (p?.marking_required && n < num(l.quantity))
          warnings.push(`${p.name}: markirovka ${n}/${num(l.quantity)} ta skanerlangan`);
      }
    }

    const costTotal = m2(
      rows.reduce(
        (s, r) => s + (movementSign(r.movement_type) < 0 ? r.quantity * r.unit_cost : 0),
        0,
      ),
    );
    const inValue = m2(
      rows.reduce(
        (s, r) => s + (movementSign(r.movement_type) > 0 ? r.quantity * r.unit_cost : 0),
        0,
      ),
    );
    await this.partyEntries(c, a, doc, rate);
    await c.query(
      `UPDATE stock_documents SET status = $2, posted_at = now(), posted_by = $3, cost_total = $4,
              received_at = CASE WHEN $2 = 'posted' AND doc_type = 'transfer' THEN now() END,
              received_by = CASE WHEN $2 = 'posted' AND doc_type = 'transfer' THEN $3::uuid END,
              updated_at = now()
        WHERE id = $1`,
      [
        id,
        status,
        a.userId,
        ['receipt', 'opening', 'return_in'].includes(doc.doc_type) ? inValue : costTotal,
      ],
    );
    await auditEvent(c, a.userId, 'document.posted', 'stock_documents', id, {
      number: doc.number,
      rows: rows.length,
      status,
    });
    return { status, number: doc.number, warnings, cost_total: costTotal };
  }

  private checkSalePrice(
    a: Actor,
    p: Product,
    avgCost: number,
    qty: number,
    price: number,
    discount: number,
    rate: number,
  ) {
    const pct = discountPct(qty, price, discount);
    if (discount > 0) requirePerm(a, 'pos.discount');
    if (pct > a.maxDiscountPct + 1e-6) {
      throw new ForbiddenException({
        error: 'DISCOUNT_LIMIT',
        message: `${p.name}: chegirma ${pct.toFixed(1)}% — sizning limitingiz ${a.maxDiscountPct}%`,
      });
    }
    const netUnitBase = qty > 0 ? (lineAmount(qty, price, discount) * rate) / qty : 0;
    if (avgCost > 0 && netUnitBase + 1e-6 < avgCost && !hasPerm(a, 'pos.below_cost')) {
      throw new ForbiddenException({
        error: 'BELOW_COST',
        message: `${p.name}: narx tannarxdan past (${Math.round(netUnitBase)} < ${Math.round(avgCost)}) — menejer ruxsati kerak`,
      });
    }
  }

  /** Vozvrat: asl sotuv qatorining tannarxida (COGS) qaytadi, partiyasi bilan. */
  private async planReturnIn(
    c: PoolClient,
    doc: Doc,
    lines: LineRow[],
    rate: number,
    rows: LedgerRow[],
  ) {
    if (!doc.source_document_id) throw new BadRequestException('Asl sotuv ko‘rsatilmagan');
    const src = await c.query<{
      id: string;
      status: string;
      doc_type: string;
      warehouse_id: string;
    }>(`SELECT id, status, doc_type, warehouse_id FROM stock_documents WHERE id = $1 FOR UPDATE`, [
      doc.source_document_id,
    ]);
    const s = src.rows[0];
    if (!s || s.doc_type !== 'sale' || s.status !== 'posted') {
      throw new BadRequestException({
        error: 'BAD_SOURCE',
        message: 'Asl sotuv topilmadi yoki o‘tkazilmagan',
      });
    }
    for (const l of lines) {
      if (!l.source_line_id)
        throw new BadRequestException('Vozvrat qatori asl qatorga bog‘lanmagan');
      const sl = await c.query<{ quantity: string; product_id: string; document_id: string }>(
        'SELECT quantity, product_id, document_id FROM stock_document_lines WHERE id = $1',
        [l.source_line_id],
      );
      const orig = sl.rows[0];
      if (!orig || orig.document_id !== s.id || orig.product_id !== l.product_id) {
        throw new BadRequestException({
          error: 'BAD_SOURCE',
          message: 'Vozvrat qatori asl sotuvga mos emas',
        });
      }
      const already = await c.query<{ q: string }>(
        `SELECT COALESCE(sum(r.quantity), 0) AS q FROM stock_document_lines r
           JOIN stock_documents rd ON rd.id = r.document_id
          WHERE r.source_line_id = $1 AND rd.doc_type = 'return_in' AND rd.status = 'posted'`,
        [l.source_line_id],
      );
      const left = q3(num(orig.quantity) - num(already.rows[0]?.q));
      if (num(l.quantity) > left + 1e-9) {
        throw new BadRequestException({
          error: 'RETURN_TOO_MUCH',
          message: `Qaytarish mumkin: ${Math.max(0, left)}`,
        });
      }
      const led = await c.query<{ quantity: string; unit_cost: string; lot_id: string | null }>(
        `SELECT quantity, unit_cost, lot_id FROM stock_ledger WHERE line_id = $1 AND movement_type = 'sale' ORDER BY created_at`,
        [l.source_line_id],
      );
      const qSold = led.rows.reduce((t, r) => t + num(r.quantity), 0);
      const cogs =
        qSold > 0
          ? c4(led.rows.reduce((t, r) => t + num(r.quantity) * num(r.unit_cost), 0) / qSold)
          : 0;
      const q = num(l.quantity);
      rows.push({
        warehouse_id: doc.warehouse_id,
        product_id: l.product_id,
        movement_type: 'return_in',
        quantity: q,
        unit_cost: cogs,
        unit_price: q > 0 ? c4((num(l.amount) * rate) / q) : 0,
        lot_id: led.rows.find((r) => r.lot_id)?.lot_id ?? null,
        line_id: l.id,
        doc_date: doc.doc_date,
        reference_type: null,
        reference_id: null,
      });
    }
  }

  private async insertLedger(c: PoolClient, a: Actor, docId: string, rows: LedgerRow[]) {
    if (!rows.length) return;
    await c.query(
      `INSERT INTO stock_ledger (warehouse_id, product_id, movement_type, quantity, unit_cost, unit_price,
          lot_id, document_id, line_id, doc_date, reference_type, reference_id, created_by)
       SELECT t.w, t.p, t.mt, t.q, t.uc, t.up, t.lot, $1, t.line, t.dd, t.rt, t.rid, $2
         FROM unnest($3::uuid[], $4::uuid[], $5::text[], $6::numeric[], $7::numeric[], $8::numeric[],
                     $9::uuid[], $10::uuid[], $11::date[], $12::text[], $13::uuid[])
              WITH ORDINALITY AS t(w, p, mt, q, uc, up, lot, line, dd, rt, rid, ord)
        ORDER BY t.ord`,
      [
        docId,
        a.userId,
        rows.map((r) => r.warehouse_id),
        rows.map((r) => r.product_id),
        rows.map((r) => r.movement_type),
        rows.map((r) => q3(r.quantity)),
        rows.map((r) => c4(r.unit_cost)),
        rows.map((r) => (r.unit_price === null ? null : c4(r.unit_price))),
        rows.map((r) => r.lot_id),
        rows.map((r) => r.line_id),
        rows.map((r) => r.doc_date),
        rows.map((r) => r.reference_type),
        rows.map((r) => r.reference_id),
      ],
    );
  }

  /** Kontragent hisobi: kirim → yetkazib beruvchiga qarz, sotuv → xaridor qarzi. */
  private async partyEntries(c: PoolClient, a: Actor, doc: Doc, rate: number) {
    const tot = await c.query<{ total: string }>(
      'SELECT total FROM stock_documents WHERE id = $1',
      [doc.id],
    );
    const totalBase = m2(num(tot.rows[0]?.total) * rate);
    if (totalBase <= 0) return;
    let party: { type: 'customer' | 'supplier'; id: string; amount: number; entry: string } | null =
      null;
    if (doc.doc_type === 'receipt' && doc.supplier_id) {
      party = { type: 'supplier', id: doc.supplier_id, amount: totalBase, entry: 'receipt' };
    } else if (doc.doc_type === 'return_out' && doc.supplier_id) {
      party = { type: 'supplier', id: doc.supplier_id, amount: -totalBase, entry: 'return_out' };
    } else if ((doc.doc_type === 'sale' || doc.doc_type === 'return_in') && doc.customer_id) {
      const walkin = await c.query("SELECT 1 FROM customers WHERE id = $1 AND code = 'WALKIN'", [
        doc.customer_id,
      ]);
      if (!walkin.rowCount) {
        party = {
          type: 'customer',
          id: doc.customer_id,
          amount: doc.doc_type === 'sale' ? totalBase : -totalBase,
          entry: doc.doc_type,
        };
      }
    }
    if (!party) return;
    await c.query(
      `INSERT INTO party_ledger (party_type, party_id, entry_type, amount, document_id, occurred_on, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [party.type, party.id, party.entry, party.amount, doc.id, doc.doc_date, doc.number, a.userId],
    );
  }

  private async changeReserved(c: PoolClient, warehouseId: string, lines: LineRow[], sign: 1 | -1) {
    const agg = new Map<string, number>();
    for (const l of lines)
      agg.set(l.product_id, q3((agg.get(l.product_id) ?? 0) + num(l.quantity)));
    for (const [pid, q] of agg) {
      await c.query(
        `UPDATE stock_onhand SET reserved = GREATEST(0, reserved + $3), updated_at = now()
          WHERE warehouse_id = $1 AND product_id = $2`,
        [warehouseId, pid, sign * q],
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Ko'chirishni qabul qilish ("yo'lda" → o'tkazilgan)
  // ---------------------------------------------------------------------------
  async receive(a: Actor, id: string) {
    requirePerm(a, 'docs.transfer');
    return this.db.tx(a.tenantId, async (c) => {
      const doc = await this.lockDoc(c, a, id);
      if (doc.doc_type !== 'transfer' || doc.status !== 'in_transit') {
        throw new ConflictException({
          error: 'BAD_STATUS',
          message: 'Faqat yo‘ldagi ko‘chirish qabul qilinadi',
        });
      }
      await this.receiveRows(c, a, doc, tashkentToday());
      await c.query(
        `UPDATE stock_documents SET status = 'posted', received_at = now(), received_by = $2, updated_at = now() WHERE id = $1`,
        [id, a.userId],
      );
      await auditEvent(c, a.userId, 'document.received', 'stock_documents', id, {
        number: doc.number,
      });
      return { id, status: 'posted' };
    });
  }

  private async receiveRows(c: PoolClient, a: Actor, doc: Doc, today: string) {
    const out = await c.query<{
      product_id: string;
      quantity: string;
      unit_cost: string;
      lot_id: string | null;
      line_id: string;
    }>(
      `SELECT product_id, quantity, unit_cost, lot_id, line_id FROM stock_ledger
        WHERE document_id = $1 AND movement_type = 'transfer_out' ORDER BY created_at, id`,
      [doc.id],
    );
    await this.lockOnhand(
      c,
      out.rows.map((r) => [doc.to_warehouse_id!, r.product_id]),
    );
    await this.insertLedger(
      c,
      a,
      doc.id,
      out.rows.map((r) => ({
        warehouse_id: doc.to_warehouse_id!,
        product_id: r.product_id,
        movement_type: 'transfer_in',
        quantity: num(r.quantity),
        unit_cost: num(r.unit_cost),
        unit_price: null,
        lot_id: r.lot_id,
        line_id: r.line_id,
        doc_date: doc.status === 'in_transit' ? today : doc.doc_date,
        reference_type: null,
        reference_id: null,
      })),
    );
  }

  // ---------------------------------------------------------------------------
  // Band qilish (ulgurji buyurtma)
  // ---------------------------------------------------------------------------
  async reserve(a: Actor, id: string) {
    requirePerm(a, 'sales.orders');
    return this.db.tx(a.tenantId, async (c) => {
      const doc = await this.lockDoc(c, a, id);
      if (doc.doc_type !== 'sale' || doc.status !== 'draft') {
        throw new ConflictException({
          error: 'BAD_STATUS',
          message: 'Faqat qoralama sotuv band qilinadi',
        });
      }
      const lines = await this.loadLines(c, id);
      const products = await this.loadProducts(
        c,
        lines.map((l) => l.product_id),
      );
      const onhand = await this.lockOnhand(
        c,
        lines.map((l) => [doc.warehouse_id, l.product_id]),
      );
      const need = new Map<string, number>();
      for (const l of lines)
        need.set(l.product_id, q3((need.get(l.product_id) ?? 0) + num(l.quantity)));
      const short: string[] = [];
      for (const [pid, n] of need) {
        const s = onhand.get(key(doc.warehouse_id, pid)) ?? { qty: 0, reserved: 0, avg: 0 };
        const avail = q3(s.qty - s.reserved);
        if (n > avail + 1e-9)
          short.push(`${products.get(pid)?.name ?? pid}: kerak ${n}, mavjud ${Math.max(0, avail)}`);
      }
      if (short.length) {
        throw new BadRequestException({
          error: 'INSUFFICIENT_STOCK',
          message: `Band qilib bo‘lmaydi — ${short.join('; ')}`,
        });
      }
      await this.changeReserved(c, doc.warehouse_id, lines, 1);
      await c.query(
        `UPDATE stock_documents SET status = 'reserved', updated_at = now() WHERE id = $1`,
        [id],
      );
      await auditEvent(c, a.userId, 'document.reserved', 'stock_documents', id, {
        number: doc.number,
      });
      return { id, status: 'reserved' };
    });
  }

  async unreserve(a: Actor, id: string) {
    requirePerm(a, 'sales.orders');
    return this.db.tx(a.tenantId, async (c) => {
      const doc = await this.lockDoc(c, a, id);
      if (doc.status !== 'reserved')
        throw new ConflictException({ error: 'BAD_STATUS', message: 'Hujjat band qilinmagan' });
      const lines = await this.loadLines(c, id);
      await this.lockOnhand(
        c,
        lines.map((l) => [doc.warehouse_id, l.product_id]),
      );
      await this.changeReserved(c, doc.warehouse_id, lines, -1);
      await c.query(
        `UPDATE stock_documents SET status = 'draft', updated_at = now() WHERE id = $1`,
        [id],
      );
      await auditEvent(c, a.userId, 'document.unreserved', 'stock_documents', id, {
        number: doc.number,
      });
      return { id, status: 'draft' };
    });
  }

  // ---------------------------------------------------------------------------
  // Bekor qilish (storno)
  // ---------------------------------------------------------------------------
  async cancel(a: Actor, id: string, reason: string) {
    return this.db.tx(a.tenantId, (c) => this.cancelInTx(c, a, id, reason));
  }

  async cancelInTx(c: PoolClient, a: Actor, id: string, reason: string) {
    const doc = await this.lockDoc(c, a, id);
    // Qoralama/band — hujjat turi ruxsati yetarli; o'tkazilganini storno — faqat docs.cancel.
    if (doc.status === 'draft' || doc.status === 'reserved') {
      const perm = DOC_PERMISSION[doc.doc_type];
      if (perm) requirePerm(a, perm);
    } else {
      requirePerm(a, 'docs.cancel');
    }
    if (doc.status === 'cancelled')
      throw new ConflictException({
        error: 'BAD_STATUS',
        message: 'Hujjat allaqachon bekor qilingan',
      });
    const today = tashkentToday();

    if (doc.status === 'reserved') {
      const lines = await this.loadLines(c, id);
      await this.lockOnhand(
        c,
        lines.map((l) => [doc.warehouse_id, l.product_id]),
      );
      await this.changeReserved(c, doc.warehouse_id, lines, -1);
    }

    if (doc.status === 'posted' || doc.status === 'in_transit') {
      if (doc.doc_type === 'sale') {
        const ret = await c.query(
          `SELECT number FROM stock_documents WHERE source_document_id = $1 AND doc_type = 'return_in' AND status = 'posted'`,
          [id],
        );
        if (ret.rowCount) {
          throw new ConflictException({
            error: 'HAS_RETURNS',
            message: `Avval vozvratlarni bekor qiling: ${ret.rows.map((r) => r.number).join(', ')}`,
          });
        }
      }
      const led = await c.query<{
        id: string;
        warehouse_id: string;
        product_id: string;
        movement_type: string;
        quantity: string;
        unit_cost: string;
        unit_price: string | null;
        lot_id: string | null;
        line_id: string | null;
      }>(
        `SELECT id, warehouse_id, product_id, movement_type, quantity, unit_cost, unit_price, lot_id, line_id
           FROM stock_ledger WHERE document_id = $1 AND movement_type NOT IN ('reversal_in', 'reversal_out')
          ORDER BY created_at, id`,
        [id],
      );
      await this.lockOnhand(
        c,
        led.rows.map((r) => [r.warehouse_id, r.product_id]),
      );
      // Kirimni qaytarishda: tovar allaqachon sotilgan/ko'chirilgan bo'lsa — rad (aniq xabar).
      const needOut = new Map<string, number>();
      for (const r of led.rows) {
        if (movementSign(r.movement_type) > 0) {
          const k = key(r.warehouse_id, r.product_id);
          needOut.set(k, q3((needOut.get(k) ?? 0) + num(r.quantity)));
        }
      }
      if (needOut.size) {
        const cur = await c.query<{
          warehouse_id: string;
          product_id: string;
          qty: string;
          name: string;
        }>(
          `SELECT o.warehouse_id, o.product_id, o.qty, p.name FROM stock_onhand o JOIN products p ON p.id = o.product_id
            WHERE (o.warehouse_id::text || ':' || o.product_id::text) = ANY($1::text[])`,
          [[...needOut.keys()]],
        );
        const bad = cur.rows
          .filter((r) => num(r.qty) + 1e-9 < (needOut.get(key(r.warehouse_id, r.product_id)) ?? 0))
          .map((r) => `${r.name}: hozir ${num(r.qty)}`);
        if (bad.length) {
          throw new BadRequestException({
            error: 'INSUFFICIENT_STOCK',
            message: `Bekor qilib bo‘lmaydi — tovar allaqachon chiqib ketgan (${bad.join('; ')})`,
          });
        }
      }
      await this.insertLedger(
        c,
        a,
        id,
        led.rows.map((r) => ({
          warehouse_id: r.warehouse_id,
          product_id: r.product_id,
          movement_type: movementSign(r.movement_type) > 0 ? 'reversal_out' : 'reversal_in',
          quantity: num(r.quantity),
          unit_cost: num(r.unit_cost),
          unit_price: r.unit_price === null ? null : num(r.unit_price),
          lot_id: r.lot_id,
          line_id: r.line_id,
          doc_date: today,
          reference_type: r.movement_type,
          reference_id: r.id,
        })),
      );
      // Kontragent hisobi — teskari yozuv (bugungi sana).
      await c.query(
        `INSERT INTO party_ledger (party_type, party_id, entry_type, amount, document_id, occurred_on, note, created_by)
         SELECT party_type, party_id, 'reversal', -amount, document_id, $2, $3, $4
           FROM party_ledger WHERE document_id = $1 AND payment_id IS NULL AND entry_type <> 'reversal'`,
        [id, today, `Storno ${doc.number}`, a.userId],
      );
      // Hujjatga bog'langan to'lovlar ham teskari yozuv bilan (pul qaytdi).
      const pays = await c.query<{ id: string }>(
        `SELECT p.id FROM payments p WHERE p.document_id = $1 AND p.reverses_id IS NULL AND p.status = 'posted'`,
        [id],
      );
      for (const p of pays.rows) await reversePaymentInTx(c, a, p.id, `Storno ${doc.number}`, null);
      await this.revertMarking(c, doc);
    }

    await c.query(
      `UPDATE stock_documents SET status = 'cancelled', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3,
              updated_at = now() WHERE id = $1`,
      [id, a.userId, reason],
    );
    await auditEvent(c, a.userId, 'document.cancelled', 'stock_documents', id, {
      number: doc.number,
      reason,
    });
    return { id, status: 'cancelled' };
  }
}

/**
 * To'lovni bekor qilish — teskari yo'nalishdagi YANGI yozuv (asl yozuv qoladi,
 * holati 'cancelled' belgisi bilan). Kassa qoldig'i = barcha yozuvlar yig'indisi.
 */
export async function reversePaymentInTx(
  c: PoolClient,
  a: Actor,
  paymentId: string,
  reason: string,
  shiftId: string | null,
): Promise<string> {
  const r = await c.query<{
    id: string;
    number: string;
    direction: string;
    kind: string;
    status: string;
    cash_account_id: string;
    amount: string;
    currency: string;
    rate: string;
    amount_currency: string;
    party_type: string | null;
    party_id: string | null;
    document_id: string | null;
    reverses_id: string | null;
    category: string | null;
  }>('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [paymentId]);
  const p = r.rows[0];
  if (!p) throw new NotFoundException('To‘lov topilmadi');
  if (p.reverses_id)
    throw new ConflictException({
      error: 'BAD_STATUS',
      message: 'Storno yozuvini bekor qilib bo‘lmaydi',
    });
  if (p.status === 'cancelled')
    throw new ConflictException({
      error: 'BAD_STATUS',
      message: 'To‘lov allaqachon bekor qilingan',
    });
  const today = tashkentToday();
  const year = Number(today.slice(0, 4));
  const number = formatDocNumber(DOC_PREFIX.payment!, year, await nextSequence(c, 'payment', year));
  const ins = await c.query<{ id: string }>(
    `INSERT INTO payments (number, direction, kind, status, cash_account_id, amount, currency, rate, amount_currency,
        party_type, party_id, document_id, reverses_id, category, note, occurred_on, shift_id, created_by)
     VALUES ($1, $2, $3, 'posted', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
    [
      number,
      p.direction === 'in' ? 'out' : 'in',
      p.kind,
      p.cash_account_id,
      p.amount,
      p.currency,
      p.rate,
      p.amount_currency,
      p.party_type,
      p.party_id,
      p.document_id,
      p.id,
      p.category,
      `Storno ${p.number}: ${reason}`,
      today,
      shiftId,
      a.userId,
    ],
  );
  await c.query(
    `UPDATE payments SET status = 'cancelled', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 WHERE id = $1`,
    [p.id, a.userId, reason],
  );
  if (p.party_type && p.party_id) {
    await c.query(
      `INSERT INTO party_ledger (party_type, party_id, entry_type, amount, payment_id, document_id, occurred_on, note, created_by)
       SELECT party_type, party_id, 'reversal', -amount, $2, document_id, $3, $4, $5
         FROM party_ledger WHERE payment_id = $1 AND entry_type <> 'reversal'`,
      [p.id, ins.rows[0]!.id, today, `Storno ${p.number}`, a.userId],
    );
  }
  if (p.document_id) {
    const sign = p.direction === 'in' ? -1 : 1;
    await c.query(
      `UPDATE stock_documents SET paid_base = GREATEST(0, paid_base + $2), updated_at = now() WHERE id = $1`,
      [p.document_id, sign * num(p.amount)],
    );
  }
  await auditEvent(c, a.userId, 'payment.reversed', 'payments', p.id, { number: p.number, reason });
  return ins.rows[0]!.id;
}
