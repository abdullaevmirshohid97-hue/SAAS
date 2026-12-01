// =============================================================================
// INTEGRATSION sinov — Sklad 2.0 (hujjatlar, qoldiq, tannarx, POS, qarz, storno,
// partiya/FEFO, band qilish, davr qulfi, hisobotlar) HAQIQIY PostgreSQL'da.
//   SKLAD_IT_PG_URL=postgresql://postgres@127.0.0.1:55432/postgres \
//   WAREHOUSE_DATABASE_SSLMODE=disable ./node_modules/.bin/vitest run src/modules/warehouse/
// =============================================================================
import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Actor } from './warehouse-access';
import { WarehouseCatalogService } from './warehouse-catalog.service';
import { WarehouseTenantDb } from './warehouse-db';
import { WarehouseDocumentsService } from './warehouse-documents.service';
import { migrateTenantDatabase } from './warehouse-migrate';
import { WarehouseMoneyService } from './warehouse-money.service';
import { applyMovement, tashkentToday } from './warehouse-posting';
import { PERMISSION_KEYS, SYSTEM_ROLE_BY_CODE, type Permission } from './warehouse-rbac';
import { WarehouseReportsService } from './warehouse-reports.service';
import { WAREHOUSE_MIGRATIONS } from './warehouse-schema';
import { WarehouseSettingsService } from './warehouse-settings';
import { warehouseDatabaseNames } from './warehouse-utils';
import { WarehouseService } from './warehouse.service';
import { fakeSupabase } from './testing/fake-supabase';
import { gtinCheckDigit } from '@clary/utils';

const EAN = '478000000001' + String(gtinCheckDigit('478000000001'));

const PG_URL = process.env.SKLAD_IT_PG_URL;
const num = (v: unknown) => Number(v ?? 0);

function actorFor(
  tenantId: string,
  userId: string,
  perms: readonly Permission[],
  extra: Partial<Actor> = {},
): Actor {
  return {
    tenantId,
    tenantName: 'Test',
    userId,
    controlRole: 'warehouse_manager',
    roleId: null,
    roleCode: 'custom',
    roleName: 'Test',
    perms: new Set(perms),
    maxDiscountPct: 100,
    isOwner: false,
    warehouseIds: null,
    fullName: 'Test',
    device: null,
    ...extra,
  };
}

describe.skipIf(!PG_URL)('Sklad 2.0 — haqiqiy PostgreSQL', () => {
  const fake = fakeSupabase();
  const svc = new WarehouseService(fake.service as never);
  const db = new WarehouseTenantDb(svc);
  const settings = new WarehouseSettingsService(db);
  const docs = new WarehouseDocumentsService(db, settings);
  const catalog = new WarehouseCatalogService(db, docs);
  const money = new WarehouseMoneyService(db, docs, settings);
  const reports = new WarehouseReportsService(db, docs, settings);
  const t1 = randomUUID();
  const legacy = randomUUID();
  const ownerId = randomUUID();
  const cashierId = randomUUID();
  let A: Actor;
  let cashier: Actor;
  const ssl = false as const;

  const adminQuery = async (sql: string, params: unknown[] = [], database?: string) => {
    const url = new URL(PG_URL!);
    if (database) url.pathname = `/${database}`;
    const c = new Client({ connectionString: url.toString(), ssl });
    await c.connect();
    try {
      return await c.query(sql, params);
    } finally {
      await c.end();
    }
  };
  const q = (sql: string, params: unknown[] = []) => db.query(t1, sql, params);

  beforeAll(async () => {
    process.env.WAREHOUSE_DATABASE_ADMIN_URL = PG_URL;
    process.env.WAREHOUSE_DATABASE_SSLMODE = 'disable';
    fake.tables.warehouse_tenants!.push({
      id: t1,
      name: 'v2',
      slug: 'v2',
      status: 'PROVISIONING',
      owner_user_id: ownerId,
      plan_code: 'starter',
    });
    fake.tables.warehouse_tenant_databases!.push({ tenant_id: t1, status: 'PROVISIONING' });
    await svc.provisionTenant(t1);
    A = actorFor(t1, ownerId, PERMISSION_KEYS, { isOwner: true, controlRole: 'warehouse_owner' });
    cashier = actorFor(t1, cashierId, SYSTEM_ROLE_BY_CODE.get('cashier')!.permissions, {
      maxDiscountPct: 5,
    });
  });

  afterAll(async () => {
    await svc.closePools();
    for (const id of [t1, legacy]) {
      const n = warehouseDatabaseNames(id);
      await adminQuery(`DROP DATABASE IF EXISTS "${n.databaseName}" WITH (FORCE)`).catch(() => {});
      await adminQuery(`DROP ROLE IF EXISTS "${n.databaseRole}"`).catch(() => {});
    }
  });

  // ---------------------------------------------------------------------------
  it('ESKI (1.1.0) baza 2.0.0 ga ko‘chadi: hujjatlar, qoldiq, tannarx saqlanadi', async () => {
    // Prod'dagidek: baza va jadvallar egasi — kompaniya roli (superuser EMAS).
    const n = warehouseDatabaseNames(legacy);
    await adminQuery(`CREATE ROLE "${n.databaseRole}" LOGIN PASSWORD 'legacy-test'`);
    await adminQuery(`CREATE DATABASE "${n.databaseName}"`);
    await adminQuery(`REVOKE CONNECT, TEMPORARY ON DATABASE "${n.databaseName}" FROM PUBLIC`);
    await adminQuery(
      `GRANT CONNECT, TEMPORARY ON DATABASE "${n.databaseName}" TO "${n.databaseRole}"`,
    );
    await adminQuery('REVOKE CREATE ON SCHEMA public FROM PUBLIC', [], n.databaseName);
    await adminQuery(
      `GRANT USAGE, CREATE ON SCHEMA public TO "${n.databaseRole}"`,
      [],
      n.databaseName,
    );
    const url = new URL(PG_URL!);
    url.pathname = `/${n.databaseName}`;
    url.username = n.databaseRole;
    url.password = 'legacy-test';
    const c = new Client({ connectionString: url.toString(), ssl });
    await c.connect();
    try {
      for (const s of WAREHOUSE_MIGRATIONS[0]!.statements) await c.query(s);
      await c.query(
        `INSERT INTO warehouse_meta (tenant_id, schema_version) VALUES ($1, '1.1.0');
         INSERT INTO warehouse_schema_migrations (version) VALUES ('1.0.0'), ('1.1.0')`.replace(
          '$1',
          `'${legacy}'`,
        ),
      );
      const w1 = (
        await c.query(`INSERT INTO warehouses (code, name) VALUES ('A', 'A') RETURNING id`)
      ).rows[0].id;
      const w2 = (
        await c.query(`INSERT INTO warehouses (code, name) VALUES ('B', 'B') RETURNING id`)
      ).rows[0].id;
      const p = (await c.query(`INSERT INTO products (sku, name) VALUES ('X', 'Un') RETURNING id`))
        .rows[0].id;
      const walkin = (await c.query(`SELECT id FROM customers WHERE code = 'WALKIN'`)).rows[0].id;
      // Eski kod har hujjatni BITTA tranzaksiyada yozardi (occurred_at = now() bir xil).
      const tx = async (sqls: Array<[string, unknown[]]>) => {
        await c.query('BEGIN');
        for (const [s, pr] of sqls) await c.query(s, pr);
        await c.query('COMMIT');
      };
      const L = `INSERT INTO stock_ledger (warehouse_id, product_id, movement_type, quantity, unit_cost, reference_type, reference_id, note) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`;
      await tx([[L, [w1, p, 'receipt', 10, 300, null, null, 'kirim']]]);
      await tx([[L, [w1, p, 'issue', 4, 0, null, null, 'chiqim']]]);
      await tx([
        [L, [w1, p, 'transfer_out', 2, 0, null, null, null]],
        [L, [w2, p, 'transfer_in', 2, 0, null, null, null]],
      ]);
      const so = (
        await c.query(
          `INSERT INTO sales_orders (order_number, customer_id, warehouse_id, status, total_amount) VALUES ('S-1', $1, $2, 'completed', 1050) RETURNING id`,
          [walkin, w1],
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO sales_order_items (sales_order_id, product_id, quantity, unit_price) VALUES ($1, $2, 3, 350)`,
        [so, p],
      );
      await tx([[L, [w1, p, 'sale', 3, 0, 'sales_order', so, 'Sotuv S-1']]]);

      expect(await migrateTenantDatabase(c)).toEqual(['2.0.0', '2.1.0', '2.2.0']);
      const docsR = await c.query(
        `SELECT doc_type, number, status, total FROM stock_documents ORDER BY number`,
      );
      expect(docsR.rows.map((r) => r.doc_type)).toEqual(['receipt', 'issue', 'transfer', 'sale']);
      expect(docsR.rows.every((r) => r.status === 'posted' && r.number.startsWith('ESKI-'))).toBe(
        true,
      );
      expect(num(docsR.rows[3].total)).toBe(1050);
      const orphan = await c.query(
        `SELECT count(*)::int AS n FROM stock_ledger WHERE document_id IS NULL OR line_id IS NULL`,
      );
      expect(orphan.rows[0].n).toBe(0);
      const oh = await c.query(`SELECT warehouse_id, qty, avg_cost FROM stock_onhand ORDER BY qty`);
      expect(oh.rows.map((r) => num(r.qty))).toEqual([1, 2]);
      expect(num(oh.rows.find((r) => r.warehouse_id === w1).avg_cost)).toBe(300);
      // Ikkinchi marta — hech narsa qo'llanmaydi.
      expect(await migrateTenantDatabase(c)).toEqual([]);
      await expect(c.query('DELETE FROM stock_ledger')).rejects.toThrow(/o'zgarmas/);
    } finally {
      await c.end();
    }
  });

  // ---------------------------------------------------------------------------
  let w1 = '';
  let w2 = '';
  let p1 = '';
  let pLot = '';
  let sup = '';
  let cust = '';
  let cash = '';
  let card = '';

  it('katalog: ombor, mahsulot (avto-SKU), qadoq shtrix-kodi, dublikat — 409', async () => {
    w1 = (await catalog.createWarehouse(A, { code: 'main', name: 'Asosiy' })).id;
    w2 = (await catalog.createWarehouse(A, { code: 'do1', name: 'Do‘kon', kind: 'store' })).id;
    const prod = await catalog.createProduct(A, {
      name: 'Shakar 1kg',
      barcode: EAN,
      sale_price: 250,
      purchase_price: 100,
      units: [{ name: 'qop', factor: 50, barcode: '24780000000016' }],
    });
    p1 = prod.id;
    expect(prod.sku).toMatch(/^P\d{6}$/);
    await expect(
      catalog.createProduct(A, { name: 'Boshqa', barcode: '24780000000016' }),
    ).rejects.toMatchObject({
      response: { error: 'DUPLICATE_BARCODE' },
    });
    const look = await catalog.lookup(A, '24780000000016');
    expect(look.product.id).toBe(p1);
    expect(look.unit?.factor).toBe(50);
    const ean = await catalog.lookup(A, '0' + EAN); // GTIN-14 → EAN-13
    expect(ean.product.id).toBe(p1);
    pLot = (await catalog.createProduct(A, { name: 'Sut 1L', sale_price: 15000, track_lots: true }))
      .id;
    sup = (await money.saveParty(A, 'supplier', null, { name: 'Ulgurji MChJ' })).id as string;
    cust = (await money.saveParty(A, 'customer', null, { name: 'Do‘kon Ali', credit_limit: 0 }))
      .id as string;
    const accs = await money.listAccounts(A);
    cash = accs.find((x) => x.code === 'CASH')!.id as string;
    card = accs.find((x) => x.code === 'CARD')!.id as string;
  });

  it('kirim: o‘rtacha tannarx (trigger = sof funksiya), qarz, narx sakrashi ogohlantirishi, dublikat faktura', async () => {
    const r1 = await docs.create(A, {
      doc_type: 'receipt',
      warehouse_id: w1,
      supplier_id: sup,
      external_ref: 'F-1',
      lines: [{ product_id: p1, quantity: 10, price: 100 }],
      post: true,
    });
    expect(r1.status).toBe('posted');
    await expect(
      docs.create(A, {
        doc_type: 'receipt',
        warehouse_id: w1,
        supplier_id: sup,
        external_ref: 'f-1',
        lines: [{ product_id: p1, quantity: 1, price: 1 }],
      }),
    ).rejects.toMatchObject({ response: { error: 'DUPLICATE_INVOICE' } });
    const r2 = await docs.create(A, {
      doc_type: 'receipt',
      warehouse_id: w1,
      supplier_id: sup,
      external_ref: 'F-2',
      extra_cost: 100, // transport — tannarxga taqsimlanadi
      lines: [{ product_id: p1, quantity: 10, price: 190 }],
      post: true,
    });
    expect(r2.warnings.some((w: string) => /tannarx/.test(w))).toBe(true);
    const oh = await q(
      `SELECT qty, avg_cost FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`,
      [w1, p1],
    );
    let s = { qty: 0, avg: 0 };
    s = applyMovement(s, 'receipt', 10, 100);
    s = applyMovement(s, 'receipt', 10, 200);
    expect(num(oh[0]!.qty)).toBe(s.qty);
    expect(num(oh[0]!.avg_cost)).toBe(s.avg);
    expect(s.avg).toBe(150);
    const st = await money.statement(A, 'supplier', sup, {});
    expect(st.closing).toBe(1000 + 1900); // transport yetkazib beruvchi qarziga qo'shilmaydi
  });

  it('POS: smena shart; sotuv, qaytim, COGS muzlatiladi; takroriy bosish — bitta sotuv', async () => {
    const body = {
      idempotency_key: 'pos-test-0001',
      warehouse_id: w1,
      lines: [{ product_id: p1, quantity: 3, price: 250 }],
      payments: [{ cash_account_id: cash, amount: 1000 }],
      tendered: 1000,
    };
    await expect(money.checkout(A, body)).rejects.toMatchObject({
      response: { error: 'SHIFT_REQUIRED' },
    });
    await money.openShift(A, { opening_cash: 5000 });
    const r = await money.checkout(A, body);
    expect(r.total).toBe('750.00');
    expect(r.meta.change).toBe(250);
    expect(r.payments.map((p: { amount: string }) => num(p.amount))).toEqual([750]);
    const again = await money.checkout(A, body);
    expect(again.number).toBe(r.number);
    expect(again.replay).toBe(true);
    const led = await q(`SELECT unit_cost, unit_price FROM stock_ledger WHERE document_id = $1`, [
      r.id,
    ]);
    expect(num(led[0]!.unit_cost)).toBe(150);
    expect(num(led[0]!.unit_price)).toBe(250);
    const oh = await q(`SELECT qty FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`, [
      w1,
      p1,
    ]);
    expect(num(oh[0]!.qty)).toBe(17);
  });

  it('RBAC: kassir — tannarxdan past, limitdan ortiq chegirma, qarzga — rad', async () => {
    await money.openShift(cashier, {});
    const base = { warehouse_id: w1, payments: [{ cash_account_id: cash, amount: 100 }] };
    await expect(
      money.checkout(cashier, {
        ...base,
        idempotency_key: 'c-below-1',
        lines: [{ product_id: p1, quantity: 1, price: 100 }],
      }),
    ).rejects.toMatchObject({ response: { error: 'PERMISSION_DENIED' } }); // narx o'zgartirish ruxsati yo'q
    await expect(
      money.checkout(cashier, {
        ...base,
        idempotency_key: 'c-disc-0001',
        lines: [{ product_id: p1, quantity: 1, price: 250, discount: 50 }],
        payments: [{ cash_account_id: cash, amount: 200 }],
      }),
    ).rejects.toMatchObject({ response: { error: 'DISCOUNT_LIMIT' } });
    await expect(
      money.checkout(cashier, {
        idempotency_key: 'c-debt-0001',
        warehouse_id: w1,
        customer_id: cust,
        lines: [{ product_id: p1, quantity: 1, price: 250 }],
        payments: [],
      }),
    ).rejects.toMatchObject({ response: { error: 'PERMISSION_DENIED' } });
    await expect(
      docs.create(cashier, {
        doc_type: 'receipt',
        warehouse_id: w1,
        lines: [{ product_id: p1, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ response: { error: 'PERMISSION_DENIED' } });
  });

  it('qarzga sotuv (chakana — rad), to‘lov, kredit limiti', async () => {
    await expect(
      money.checkout(A, {
        idempotency_key: 'debt-walkin-1',
        warehouse_id: w1,
        lines: [{ product_id: p1, quantity: 1, price: 250 }],
        payments: [{ cash_account_id: cash, amount: 100 }],
      }),
    ).rejects.toMatchObject({ response: { error: 'DEBT_WALKIN' } });
    const r = await money.checkout(A, {
      idempotency_key: 'debt-ali-0001',
      warehouse_id: w1,
      customer_id: cust,
      lines: [{ product_id: p1, quantity: 2, price: 250 }],
      payments: [{ cash_account_id: card, amount: 200 }],
    });
    expect(r.customer_balance).toBe(300);
    await money.createPayment(A, {
      kind: 'customer_payment',
      cash_account_id: cash,
      amount: 100,
      party_id: cust,
    });
    const st = await money.statement(A, 'customer', cust, {});
    expect(st.closing).toBe(200);
    await money.saveParty(A, 'customer', cust, { credit_limit: 300 });
    await expect(
      money.checkout(A, {
        idempotency_key: 'debt-ali-0002',
        warehouse_id: w1,
        customer_id: cust,
        lines: [{ product_id: p1, quantity: 1, price: 250 }],
        payments: [{ cash_account_id: cash, amount: 100 }],
      }),
    ).rejects.toMatchObject({ response: { error: 'CREDIT_LIMIT' } });
  });

  let saleId = '';
  let returnId = '';
  it('vozvrat: asl COGS bilan qaytadi; chakanaga to‘liq pul; ortiqcha qaytarish — rad', async () => {
    const s = await money.checkout(A, {
      idempotency_key: 'ret-src-0001',
      warehouse_id: w1,
      lines: [{ product_id: p1, quantity: 2, price: 250 }],
      payments: [{ cash_account_id: cash, amount: 500 }],
    });
    saleId = s.id;
    const found = await money.findSale(A, `SKLAD:${s.number}`);
    const line = found.lines[0];
    expect(line.returnable_qty).toBe(2);
    await expect(
      money.returnSale(A, {
        idempotency_key: 'ret-0001-bad',
        source_document_id: s.id,
        lines: [{ source_line_id: line.id, quantity: 1 }],
        refunds: [{ cash_account_id: cash, amount: 100 }],
        reason: 'brak',
      }),
    ).rejects.toMatchObject({ response: { error: 'REFUND_REQUIRED' } });
    const r = await money.returnSale(A, {
      idempotency_key: 'ret-0001',
      source_document_id: s.id,
      lines: [{ source_line_id: line.id, quantity: 1 }],
      refunds: [{ cash_account_id: cash, amount: 250 }],
      reason: 'brak',
    });
    returnId = r.id;
    const led = await q(
      `SELECT movement_type, unit_cost FROM stock_ledger WHERE document_id = $1`,
      [r.id],
    );
    expect(led[0]!.movement_type).toBe('return_in');
    expect(num(led[0]!.unit_cost)).toBe(150);
    await expect(
      money.returnSale(A, {
        idempotency_key: 'ret-0002',
        source_document_id: s.id,
        lines: [{ source_line_id: line.id, quantity: 2 }],
        refunds: [{ cash_account_id: cash, amount: 500 }],
        reason: 'xato',
      }),
    ).rejects.toMatchObject({ response: { error: 'RETURN_TOO_MUCH' } });
  });

  it('storno: vozvratli sotuv — avval vozvrat; keyin qoldiq va kassa tiklanadi', async () => {
    const qty = async () =>
      num(
        (
          await q(`SELECT qty FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`, [
            w1,
            p1,
          ])
        )[0]!.qty,
      );
    const cashBal = async () =>
      num(
        (
          await q(
            `SELECT COALESCE(sum(CASE WHEN direction = 'in' THEN amount ELSE -amount END), 0) AS b FROM payments WHERE cash_account_id = $1`,
            [cash],
          )
        )[0]!.b,
      );
    const q0 = await qty();
    const c0 = await cashBal();
    await expect(docs.cancel(A, saleId, 'xato')).rejects.toMatchObject({
      response: { error: 'HAS_RETURNS' },
    });
    await docs.cancel(A, returnId, 'xato vozvrat');
    expect(await qty()).toBe(q0 - 1);
    expect(await cashBal()).toBe(c0 + 250);
    await docs.cancel(A, saleId, 'xato sotuv');
    expect(await qty()).toBe(q0 - 1 + 2);
    expect(await cashBal()).toBe(c0 + 250 - 500);
    // Hisobot siljimaydi: asl sotuv va storno alohida qatorlar.
    const rev = await reports.sales(A, { group: 'day' });
    expect(rev.items.length).toBeGreaterThan(0);
  });

  it('kirimni bekor qilish: tovar sotilgan bo‘lsa rad etiladi', async () => {
    const r = await docs.create(A, {
      doc_type: 'receipt',
      warehouse_id: w2,
      lines: [{ product_id: p1, quantity: 5, price: 150 }],
      post: true,
    });
    await docs.create(A, {
      doc_type: 'issue',
      warehouse_id: w2,
      reason: 'Brak',
      lines: [{ product_id: p1, quantity: 3 }],
      post: true,
    });
    await expect(docs.cancel(A, r.id, 'xato')).rejects.toMatchObject({
      response: { error: 'INSUFFICIENT_STOCK' },
    });
  });

  it('ko‘chirish: yo‘lda → qabul; tannarx o‘tadi; qarama-qarshi parallel ko‘chirish qotmaydi', async () => {
    const t = await docs.create(A, {
      doc_type: 'transfer',
      warehouse_id: w1,
      to_warehouse_id: w2,
      lines: [{ product_id: p1, quantity: 2 }],
      post: true,
      receive_now: false,
    });
    expect(t.status).toBe('in_transit');
    const before = num(
      (
        await q(`SELECT qty FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`, [
          w2,
          p1,
        ])
      )[0]!.qty,
    );
    await docs.receive(A, t.id);
    const after = await q(
      `SELECT qty, avg_cost FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`,
      [w2, p1],
    );
    expect(num(after[0]!.qty)).toBe(before + 2);
    await Promise.all([
      docs.create(A, {
        doc_type: 'transfer',
        warehouse_id: w1,
        to_warehouse_id: w2,
        lines: [{ product_id: p1, quantity: 1 }],
        post: true,
      }),
      docs.create(A, {
        doc_type: 'transfer',
        warehouse_id: w2,
        to_warehouse_id: w1,
        lines: [{ product_id: p1, quantity: 1 }],
        post: true,
      }),
    ]);
  });

  it('parallel chiqim: ikkalasi birga qoldiqdan oshsa — bittasi rad, qoldiq manfiy bo‘lmaydi', async () => {
    const have = num(
      (
        await q(`SELECT qty FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`, [
          w1,
          p1,
        ])
      )[0]!.qty,
    );
    const n = Math.ceil(have / 2) + 1;
    const res = await Promise.allSettled([
      docs.create(A, {
        doc_type: 'issue',
        warehouse_id: w1,
        lines: [{ product_id: p1, quantity: n }],
        post: true,
      }),
      docs.create(A, {
        doc_type: 'issue',
        warehouse_id: w1,
        lines: [{ product_id: p1, quantity: n }],
        post: true,
      }),
    ]);
    expect(res.filter((r) => r.status === 'fulfilled').length).toBe(1);
    const left = num(
      (
        await q(`SELECT qty FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`, [
          w1,
          p1,
        ])
      )[0]!.qty,
    );
    expect(left).toBe(have - n);
  });

  it('inventarizatsiya: farq tuzatiladi, system_qty yoziladi', async () => {
    const have = num(
      (
        await q(`SELECT qty FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`, [
          w1,
          p1,
        ])
      )[0]!.qty,
    );
    const r = await docs.create(A, {
      doc_type: 'count',
      warehouse_id: w1,
      lines: [{ product_id: p1, quantity: have + 3 }],
      post: true,
    });
    const doc = await docs.get(A, r.id);
    expect(num(doc.lines[0].system_qty)).toBe(have);
    const left = num(
      (
        await q(`SELECT qty FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`, [
          w1,
          p1,
        ])
      )[0]!.qty,
    );
    expect(left).toBe(have + 3);
  });

  it('partiya/FEFO: muddati yaqini birinchi; muddati o‘tgan sotilmaydi', async () => {
    const today = tashkentToday();
    const y = Number(today.slice(0, 4));
    await docs.create(A, {
      doc_type: 'receipt',
      warehouse_id: w1,
      lines: [
        {
          product_id: pLot,
          quantity: 5,
          price: 10000,
          lot_no: 'L-LATE',
          expiry_date: `${y + 2}-01-01`,
        },
        {
          product_id: pLot,
          quantity: 5,
          price: 10000,
          lot_no: 'L-SOON',
          expiry_date: `${y + 1}-01-01`,
        },
        { product_id: pLot, quantity: 4, price: 10000, lot_no: 'L-OLD', expiry_date: '2020-01-01' },
      ],
      post: true,
    });
    const s = await money.checkout(A, {
      idempotency_key: 'fefo-0001',
      warehouse_id: w1,
      lines: [{ product_id: pLot, quantity: 7, price: 15000 }],
      payments: [{ cash_account_id: cash, amount: 105000 }],
    });
    const led = await q(
      `SELECT l.quantity, lt.lot_no FROM stock_ledger l JOIN stock_lots lt ON lt.id = l.lot_id WHERE l.document_id = $1 ORDER BY lt.expiry_date`,
      [s.id],
    );
    expect(led.map((r) => [r.lot_no, num(r.quantity)])).toEqual([
      ['L-SOON', 5],
      ['L-LATE', 2],
    ]);
    await expect(
      money.checkout(A, {
        idempotency_key: 'fefo-0002',
        warehouse_id: w1,
        lines: [{ product_id: pLot, quantity: 5, price: 15000 }],
        payments: [{ cash_account_id: cash, amount: 75000 }],
      }),
    ).rejects.toMatchObject({ response: { error: 'EXPIRED_STOCK' } });
    const exp = await reports.expiring(A, { days: '30' });
    expect(exp.items.some((r) => r.lot_no === 'L-OLD')).toBe(true);
  });

  it('ulgurji buyurtma: band qilish mavjud qoldiqni kamaytiradi; jo‘natishda bo‘shaydi', async () => {
    const avail = async () =>
      num(
        (
          await q(
            `SELECT qty - reserved AS a FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`,
            [w1, p1],
          )
        )[0]!.a,
      );
    const a0 = await avail();
    const o = await docs.create(A, {
      doc_type: 'sale',
      warehouse_id: w1,
      customer_id: cust,
      price_type: 'wholesale',
      lines: [{ product_id: p1, quantity: 2, price: 200 }],
    });
    await docs.reserve(A, o.id);
    expect(await avail()).toBe(a0 - 2);
    await expect(
      docs.create(A, {
        doc_type: 'issue',
        warehouse_id: w1,
        lines: [{ product_id: p1, quantity: a0 - 1 }],
        post: true,
      }),
    ).rejects.toMatchObject({ response: { error: 'INSUFFICIENT_STOCK' } });
    await docs.post(A, o.id);
    expect(await avail()).toBe(a0 - 2);
    const r = await q(
      `SELECT reserved FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`,
      [w1, p1],
    );
    expect(num(r[0]!.reserved)).toBe(0);
  });

  it('jurnal ↔ qoldiq jadvali har doim mos (reconcile)', async () => {
    const bad = await q(
      `SELECT o.warehouse_id, o.product_id, o.qty, COALESCE(l.s, 0) AS s FROM stock_onhand o
         LEFT JOIN (SELECT warehouse_id, product_id,
                           sum(CASE WHEN movement_type IN ('opening','receipt','transfer_in','return_in','adjustment','adjustment_in','reversal_in')
                                    THEN quantity ELSE -quantity END) AS s
                      FROM stock_ledger GROUP BY 1, 2) l ON l.warehouse_id = o.warehouse_id AND l.product_id = o.product_id
        WHERE o.qty <> COALESCE(l.s, 0)`,
    );
    expect(bad).toEqual([]);
    const lots = await q(
      `SELECT lo.lot_id FROM stock_lot_onhand lo
         LEFT JOIN (SELECT warehouse_id, lot_id, sum(CASE WHEN movement_type IN ('opening','receipt','transfer_in','return_in','adjustment','adjustment_in','reversal_in')
                                    THEN quantity ELSE -quantity END) AS s FROM stock_ledger WHERE lot_id IS NOT NULL GROUP BY 1, 2) l
           ON l.warehouse_id = lo.warehouse_id AND l.lot_id = lo.lot_id
        WHERE lo.qty <> COALESCE(l.s, 0)`,
    );
    expect(lots).toEqual([]);
  });

  it('hisobotlar: bosh sahifa, sotuv/foyda, oborot (oxiri = qoldiq), sanadagi qoldiq', async () => {
    const d = await reports.dashboard(A);
    expect(d.today.revenue).toBeGreaterThan(0);
    const s = await reports.sales(A, { group: 'product' });
    const sugar = s.items.find((i) => i.key === p1) as
      | { revenue: number; profit?: number }
      | undefined;
    expect(sugar && sugar.profit !== undefined).toBe(true);
    const t = await reports.turnover(A, { warehouse_id: w1 });
    const row = t.items.find((i) => i.product_id === p1)!;
    const oh = await q(`SELECT qty FROM stock_onhand WHERE warehouse_id = $1 AND product_id = $2`, [
      w1,
      p1,
    ]);
    expect(num(row.close_qty)).toBe(num(oh[0]!.qty));
    const yesterday = new Date(Date.now() - 86_400_000 + 5 * 3_600_000).toISOString().slice(0, 10);
    const asOf = await reports.stock(A, { as_of: yesterday });
    expect(asOf.items.length).toBe(0);
    const card = await reports.stockCard(A, { product_id: p1, warehouse_id: w1 });
    expect(card.closing).toBe(num(oh[0]!.qty));
    const reorder = await reports.reorder(A, {});
    expect(Array.isArray(reorder.items)).toBe(true);
    const abc = await reports.abcXyz(A, {});
    expect(abc.items.find((i) => i.product_id === p1)?.abc).toBeDefined();
  });

  it('smena yopish: kutilgan naqd = boshlang‘ich + naqd kirim − chiqim', async () => {
    const cur = await money.currentShift(A);
    expect(cur).not.toBeNull();
    const closed = await money.closeShift(A, cur!.id as string, {
      closing_cash: cur!.expected_cash,
    });
    expect(closed.diff).toBe(0);
    expect(closed.totals.sales_count).toBeGreaterThan(0);
  });

  it('davr yopish: yopilgan sanaga hujjat o‘tmaydi', async () => {
    const yesterday = new Date(Date.now() - 86_400_000 + 5 * 3_600_000).toISOString().slice(0, 10);
    await q(`UPDATE company_settings SET closed_through = $1`, [yesterday]);
    settings.invalidate(t1);
    await expect(
      docs.create(A, {
        doc_type: 'receipt',
        warehouse_id: w1,
        doc_date: yesterday,
        lines: [{ product_id: p1, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ response: { error: 'PERIOD_CLOSED' } });
    await q(`UPDATE company_settings SET closed_through = NULL`);
    settings.invalidate(t1);
  });

  it('Excel import: oldindan ko‘rish xatolarni ko‘rsatadi; qo‘llashda boshlang‘ich qoldiq hujjati', async () => {
    const rows = [
      {
        name: 'Guruch',
        sku: 'G-1',
        unit: 'kg',
        purchase_price: '9 000',
        sale_price: '12000',
        quantity: 100,
        category: 'Don',
      },
      { name: '', sku: 'G-2' },
      { name: 'Un', unit: 'qandaydir' },
    ];
    const dry = await catalog.importProducts(A, { rows, dry_run: true, opening_warehouse_id: w2 });
    expect(dry.created).toBe(1);
    expect(dry.errors).toBe(2);
    const real = await catalog.importProducts(A, {
      rows: [rows[0]],
      dry_run: false,
      opening_warehouse_id: w2,
    });
    expect(real.created).toBe(1);
    expect(real.opening_document).toMatch(/^BQ-/);
    const g = await q(
      `SELECT o.qty, o.avg_cost FROM stock_onhand o JOIN products p ON p.id = o.product_id WHERE p.sku = 'G-1'`,
    );
    expect(num(g[0]!.qty)).toBe(100);
    expect(num(g[0]!.avg_cost)).toBe(9000);
  });
});
