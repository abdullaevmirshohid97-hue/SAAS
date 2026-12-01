// =============================================================================
// INTEGRATSION sinov — Sklad 2.2.0 (standart ombor, polkalar, qadoq narxi,
// markirovka, yetkazib beruvchi anketasi va shartnoma fayllari) HAQIQIY PostgreSQL'da.
//   SKLAD_IT_PG_URL=postgresql://postgres@127.0.0.1:55432/postgres \
//   ./node_modules/.bin/vitest run src/modules/warehouse/warehouse-v22.it.spec.ts
// =============================================================================
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { gtinCheckDigit } from '@clary/utils';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Actor } from './warehouse-access';
import { WarehouseCatalogService } from './warehouse-catalog.service';
import { WarehouseTenantDb } from './warehouse-db';
import { WarehouseDocumentsService } from './warehouse-documents.service';
import { WarehouseMediaService } from './warehouse-media';
import { WarehouseMoneyService } from './warehouse-money.service';
import { PERMISSION_KEYS, SYSTEM_ROLE_BY_CODE, type Permission } from './warehouse-rbac';
import { WarehouseReportsService } from './warehouse-reports.service';
import { WarehouseSettingsService } from './warehouse-settings';
import { warehouseDatabaseNames } from './warehouse-utils';
import { WarehouseService } from './warehouse.service';
import { fakeSupabase } from './testing/fake-supabase';

const PG_URL = process.env.SKLAD_IT_PG_URL;
const num = (v: unknown) => Number(v ?? 0);

const BODY = '478008747003';
const EAN = BODY + String(gtinCheckDigit(BODY)); // dona (bola)
const BOX_BODY = '178008747003';
const BOX = BOX_BODY + String(gtinCheckDigit(BOX_BODY)); // quti (ena)
const GTIN14 = `0${EAN}`;
const GS = '\u001d';
/** Dori markirovkasi: 01 GTIN · 21 seriya(13) · GS 91 kalit · GS 92 kripto. */
const dm = (serial: string, gtin = GTIN14) =>
  `01${gtin}21${serial}${GS}91EE10${GS}92${'A'.repeat(44)}`;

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

describe.skipIf(!PG_URL)('Sklad 2.2 — haqiqiy PostgreSQL', () => {
  const fake = fakeSupabase();
  const svc = new WarehouseService(fake.service as never);
  const db = new WarehouseTenantDb(svc);
  const settings = new WarehouseSettingsService(db);
  const docs = new WarehouseDocumentsService(db, settings);
  const catalog = new WarehouseCatalogService(db, docs);
  const money = new WarehouseMoneyService(db, docs, settings);
  const reports = new WarehouseReportsService(db, docs, settings);
  const media = new WarehouseMediaService(db);
  const t1 = randomUUID();
  const ownerId = randomUUID();
  let A: Actor;
  let keeper: Actor;
  let dir: string;
  let whId: string;
  let productId: string;

  const adminQuery = async (sql: string) => {
    const c = new Client({ connectionString: PG_URL, ssl: false });
    await c.connect();
    try {
      return await c.query(sql);
    } finally {
      await c.end();
    }
  };
  const q = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    db.query<T & Record<string, unknown>>(t1, sql, params);

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'sklad-v22-it-'));
    process.env.SKLAD_MEDIA_DIR = dir;
    process.env.WAREHOUSE_DATABASE_ADMIN_URL = PG_URL;
    process.env.WAREHOUSE_DATABASE_SSLMODE = 'disable';
    fake.tables.warehouse_tenants!.push({
      id: t1,
      name: 'v22',
      slug: 'v22',
      status: 'PROVISIONING',
      owner_user_id: ownerId,
      plan_code: 'starter',
    });
    fake.tables.warehouse_tenant_databases!.push({ tenant_id: t1, status: 'PROVISIONING' });
    await svc.provisionTenant(t1);
    A = actorFor(t1, ownerId, PERMISSION_KEYS, { isOwner: true, controlRole: 'warehouse_owner' });
    keeper = actorFor(t1, randomUUID(), SYSTEM_ROLE_BY_CODE.get('storekeeper')!.permissions);
  });

  afterAll(async () => {
    delete process.env.SKLAD_MEDIA_DIR;
    await svc.closePools();
    const n = warehouseDatabaseNames(t1);
    await adminQuery(`DROP DATABASE IF EXISTS "${n.databaseName}" WITH (FORCE)`).catch(() => {});
    await adminQuery(`DROP ROLE IF EXISTS "${n.databaseRole}"`).catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  });

  it('yangi kompaniyada "Asosiy ombor" o‘zi bor (kirim boshi berk emas)', async () => {
    const list = (await catalog.listWarehouses(A)) as unknown as Array<{
      id: string;
      code: string;
    }>;
    expect(list.map((w) => w.code)).toEqual(['ASOSIY']);
    whId = list[0]!.id;
  });

  it('ombor kodi nomdan yasaladi, band bo‘lsa -2', async () => {
    const a = (await catalog.createWarehouse(A, { name: "Do'kon №2" })) as unknown as {
      code: string;
    };
    const b = (await catalog.createWarehouse(A, { name: "Do'kon №2" })) as unknown as {
      code: string;
    };
    expect(a.code).toBe('DOKON-2');
    expect(b.code).toBe('DOKON-2-2');
  });

  it('polkalar: diapazon bir yo‘la, takrori o‘tkazib yuboriladi; boshqa omborning polkasi rad', async () => {
    const r = (await catalog.createLocations(A, whId, {
      codes: ['A1', 'A2', 'A3'],
    })) as unknown as {
      created: number;
    };
    expect(r.created).toBe(3);
    const again = (await catalog.createLocations(A, whId, { codes: ['a1', 'B1'] })) as unknown as {
      created: number;
    };
    expect(again.created).toBe(1);
    const list = (await catalog.listLocations(A, whId)) as unknown as Array<{ code: string }>;
    expect(list.map((l) => l.code)).toEqual(['A1', 'A2', 'A3', 'B1']);
  });

  it('qadoq (ena-bola): quti shtrix-kodi → 15 dona, quti narxi saqlanadi', async () => {
    const p = (await catalog.createProduct(A, {
      name: 'D-Kalsiy Osteo',
      barcode: EAN,
      sale_price: 60000,
      purchase_price: 41200,
      track_lots: true,
      marking_required: true,
      units: [{ name: 'quti', factor: 15, barcode: BOX, sale_price: 850000 }],
    })) as unknown as { id: string; marking_required: boolean };
    productId = p.id;
    expect(p.marking_required).toBe(true);
    const box = (await catalog.lookup(A, BOX, whId)) as unknown as {
      unit: { factor: number; sale_price: number };
      product: { units: Array<{ sale_price: string }> };
    };
    expect(box.unit).toMatchObject({ factor: 15, sale_price: 850000 });
    expect(num(box.product.units[0]!.sale_price)).toBe(850000);
  });

  it('kirim: polka + markirovka; mahsulot polkaga yoziladi, kodlar omborda', async () => {
    const [a1] = (await catalog.listLocations(A, whId)) as unknown as Array<{ id: string }>;
    const look = (await catalog.lookup(A, dm('SERIAL0000001'), whId)) as unknown as {
      product: { id: string };
      marking: { status: string };
      scan: { serial: string };
    };
    expect(look.product.id).toBe(productId);
    expect(look.scan.serial).toBe('SERIAL0000001');
    expect(look.marking.status).toBe('new');

    const r = await docs.create(keeper, {
      doc_type: 'receipt',
      warehouse_id: whId,
      post: true,
      lines: [
        {
          product_id: productId,
          quantity: 20,
          price: 41200,
          lot_no: 'B2311',
          expiry_date: '2028-05-31',
          location_id: a1!.id,
          marking_codes: [dm('SERIAL0000001'), dm('SERIAL0000002')],
        },
      ],
    });
    expect(r.status).toBe('posted');
    expect(r.warnings.join(' ')).toContain('markirovka 2/20');
    const codes = await q<{ status: string; lot_no: string }>(
      'SELECT status, lot_no FROM marking_codes ORDER BY code',
    );
    expect(codes).toHaveLength(2);
    expect(codes.every((c) => c.status === 'in_stock')).toBe(true);
    const placed = (await reports.stock(A, {
      warehouse_id: whId,
      location_id: a1!.id,
    })) as unknown as {
      items: Array<{ product_id: string; location_code: string; units: unknown[] }>;
    };
    expect(placed.items).toHaveLength(1);
    expect(placed.items[0]).toMatchObject({ product_id: productId, location_code: 'A1' });
    expect(placed.items[0]!.units).toHaveLength(1);
    const after = (await catalog.lookup(A, dm('SERIAL0000001'), whId)) as unknown as {
      marking: { status: string };
      product: { location: { code: string } };
    };
    expect(after.marking.status).toBe('in_stock');
    expect(after.product.location.code).toBe('A1');
  });

  it('markirovka xatolari: takror, boshqa mahsulot, ortiqcha, omborda bor kod', async () => {
    const line = (codes: string[], quantity = 5) => ({
      doc_type: 'receipt' as const,
      warehouse_id: whId,
      post: true,
      lines: [
        {
          product_id: productId,
          quantity,
          price: 41200,
          expiry_date: '2028-05-31',
          marking_codes: codes,
        },
      ],
    });
    await expect(
      docs.create(A, line([dm('SERIAL0000009'), dm('SERIAL0000009')])),
    ).rejects.toMatchObject({
      response: { error: 'MARKING_DUPLICATE' },
    });
    const otherBody = '478000000099';
    const other = `0${otherBody}${gtinCheckDigit(otherBody)}`;
    await expect(docs.create(A, line([dm('SERIAL0000010', other)]))).rejects.toMatchObject({
      response: { error: 'MARKING_WRONG_PRODUCT' },
    });
    await expect(
      docs.create(A, line([dm('SERIAL0000011'), dm('SERIAL0000012')], 1)),
    ).rejects.toMatchObject({ response: { error: 'MARKING_TOO_MANY' } });
    await expect(docs.create(A, line([dm('SERIAL0000001')]))).rejects.toMatchObject({
      response: { error: 'MARKING_IN_STOCK' },
    });
    // Rad etilgan kirimlar hech narsa yozmadi
    expect(await q('SELECT 1 FROM marking_codes')).toHaveLength(2);
  });

  it('sotuv kodni yopadi, takror sotuv rad, storno qaytaradi', async () => {
    const accs = (await money.listAccounts(A)) as unknown as Array<{ id: string; code: string }>;
    const cash = accs.find((x) => x.code === 'CASH')!.id;
    await money.openShift(A, { opening_cash: 0 });
    const sale = await money.checkout(A, {
      idempotency_key: `t-${randomUUID()}`,
      warehouse_id: whId,
      lines: [
        { product_id: productId, quantity: 1, price: 60000, marking_codes: [dm('SERIAL0000001')] },
      ],
      payments: [{ cash_account_id: cash, amount: 60000 }],
    });
    const st = await q<{ status: string }>(
      "SELECT status FROM marking_codes WHERE serial = 'SERIAL0000001'",
    );
    expect(st[0]!.status).toBe('sold');
    await expect(
      money.checkout(A, {
        idempotency_key: `t-${randomUUID()}`,
        warehouse_id: whId,
        lines: [
          {
            product_id: productId,
            quantity: 1,
            price: 60000,
            marking_codes: [dm('SERIAL0000001')],
          },
        ],
        payments: [{ cash_account_id: cash, amount: 60000 }],
      }),
    ).rejects.toMatchObject({ response: { error: 'MARKING_ALREADY_OUT' } });
    await docs.cancel(A, (sale as { id: string }).id, 'Xato chek');
    const back = await q<{ status: string }>(
      "SELECT status FROM marking_codes WHERE serial = 'SERIAL0000001'",
    );
    expect(back[0]!.status).toBe('in_stock');
  });

  it('kirim storno — o‘sha kirim kodlari ro‘yxatdan chiqadi', async () => {
    const r = await docs.create(A, {
      doc_type: 'receipt',
      warehouse_id: whId,
      post: true,
      lines: [
        {
          product_id: productId,
          quantity: 1,
          price: 41200,
          expiry_date: '2028-05-31',
          marking_codes: [dm('SERIAL0000020')],
        },
      ],
    });
    expect(await q("SELECT 1 FROM marking_codes WHERE serial = 'SERIAL0000020'")).toHaveLength(1);
    await docs.cancel(A, r.id, 'Noto‘g‘ri kirim');
    expect(await q("SELECT 1 FROM marking_codes WHERE serial = 'SERIAL0000020'")).toHaveLength(0);
  });

  it('inventarizatsiya polka bo‘yicha joyni yangilaydi', async () => {
    const locs = (await catalog.listLocations(A, whId)) as unknown as Array<{
      id: string;
      code: string;
    }>;
    const b1 = locs.find((l) => l.code === 'B1')!;
    const stock = (await reports.stock(A, { warehouse_id: whId })) as unknown as {
      items: Array<{ product_id: string; qty: string }>;
    };
    const have = num(stock.items.find((i) => i.product_id === productId)!.qty);
    await docs.create(keeper, {
      doc_type: 'count',
      warehouse_id: whId,
      post: true,
      lines: [{ product_id: productId, quantity: have, location_id: b1.id }],
    });
    const p = (await catalog.getProduct(A, productId)) as unknown as {
      locations: Array<{ location_code: string }>;
      marking: { in_stock: number };
    };
    expect(p.locations.map((l) => l.location_code)).toEqual(['B1']);
    expect(p.marking.in_stock).toBe(2);
  });

  it('yetkazib beruvchi anketasi va shartnoma (PDF) — ro‘yxatda fayl soni', async () => {
    const s = (await money.saveParty(A, 'supplier', null, {
      name: 'Oila Savdo',
      legal_name: '"OILA SAVDO" MChJ',
      tax_id: '305123456',
      contact_person: 'Akmal aka',
      phone: '+998901234567',
      bank_name: 'Kapitalbank',
      bank_account: '20208000900123456001',
      mfo: '01018',
      contract_no: 'SH-12/2026',
      contract_date: '2026-01-15',
      contract_until: '2026-12-31',
    })) as unknown as { id: string; legal_name: string };
    expect(s.legal_name).toBe('"OILA SAVDO" MChJ');
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'.padEnd(200, ' '));
    const up = (await media.addSupplierFile(A, s.id, {
      data: pdf.toString('base64'),
      file_name: 'shartnoma.pdf',
    })) as unknown as { media: { ext: string; file_name: string; url: string } };
    expect(up.media).toMatchObject({ ext: 'pdf', file_name: 'shartnoma.pdf' });
    expect(up.media.url).toMatch(/\.pdf\?e=/);
    const list = (await money.listParties(A, 'supplier', { q: 'Oila' })) as unknown as {
      items: Array<{ file_count: number; contract_no: string; mfo: string }>;
    };
    expect(list.items[0]).toMatchObject({ file_count: 1, contract_no: 'SH-12/2026', mfo: '01018' });
    await expect(
      money.saveParty(A, 'supplier', s.id, { bank_account: 'abc' }),
    ).rejects.toBeTruthy();
  });
});
