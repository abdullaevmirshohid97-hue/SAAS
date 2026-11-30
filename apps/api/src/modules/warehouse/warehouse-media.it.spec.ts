// =============================================================================
// INTEGRATSION sinov — suratlar (2.1.0) va hujjat idempotentligi HAQIQIY PostgreSQL'da.
//   SKLAD_IT_PG_URL=postgresql://postgres@127.0.0.1:55432/postgres \
//   ./node_modules/.bin/vitest run src/modules/warehouse/warehouse-media.it.spec.ts
// =============================================================================
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Actor } from './warehouse-access';
import { WarehouseCatalogService } from './warehouse-catalog.service';
import { WarehouseTenantDb } from './warehouse-db';
import { WarehouseDocumentsService } from './warehouse-documents.service';
import { blobPath, WarehouseMediaService } from './warehouse-media';
import { PERMISSION_KEYS, SYSTEM_ROLE_BY_CODE, type Permission } from './warehouse-rbac';
import { WarehouseReportsService } from './warehouse-reports.service';
import { WarehouseSettingsService } from './warehouse-settings';
import { warehouseDatabaseNames } from './warehouse-utils';
import { WarehouseService } from './warehouse.service';
import { fakeSupabase } from './testing/fake-supabase';
import { tinyJpeg } from './testing/images';

const PG_URL = process.env.SKLAD_IT_PG_URL;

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
    controlRole: 'warehouse_operator',
    roleId: null,
    roleCode: 'custom',
    roleName: 'Test',
    perms: new Set(perms),
    maxDiscountPct: 0,
    isOwner: false,
    warehouseIds: null,
    fullName: 'Test',
    device: null,
    ...extra,
  };
}

const b64 = (b: Buffer) => b.toString('base64');

describe.skipIf(!PG_URL)('Sklad 2.1 — suratlar (haqiqiy PostgreSQL + disk)', () => {
  const fake = fakeSupabase();
  const svc = new WarehouseService(fake.service as never);
  const db = new WarehouseTenantDb(svc);
  const settings = new WarehouseSettingsService(db);
  const docs = new WarehouseDocumentsService(db, settings);
  const catalog = new WarehouseCatalogService(db, docs);
  const reports = new WarehouseReportsService(db, docs, settings);
  const media = new WarehouseMediaService(db);
  const t1 = randomUUID();
  const ownerId = randomUUID();
  const keeperId = randomUUID();
  const keeper2Id = randomUUID();
  let A: Actor;
  let keeper: Actor;
  let keeper2: Actor;
  let cashier: Actor;
  let dir: string;
  let productId: string;
  let warehouseId: string;

  const adminQuery = async (sql: string) => {
    const c = new Client({ connectionString: PG_URL, ssl: false });
    await c.connect();
    try {
      return await c.query(sql);
    } finally {
      await c.end();
    }
  };

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'sklad-media-it-'));
    process.env.SKLAD_MEDIA_DIR = dir;
    process.env.WAREHOUSE_DATABASE_ADMIN_URL = PG_URL;
    process.env.WAREHOUSE_DATABASE_SSLMODE = 'disable';
    fake.tables.warehouse_tenants!.push({
      id: t1,
      name: 'media',
      slug: 'media',
      status: 'PROVISIONING',
      owner_user_id: ownerId,
      plan_code: 'starter',
    });
    fake.tables.warehouse_tenant_databases!.push({ tenant_id: t1, status: 'PROVISIONING' });
    await svc.provisionTenant(t1);
    A = actorFor(t1, ownerId, PERMISSION_KEYS, { isOwner: true, controlRole: 'warehouse_owner' });
    const sk = SYSTEM_ROLE_BY_CODE.get('storekeeper')!.permissions;
    keeper = actorFor(t1, keeperId, sk);
    keeper2 = actorFor(t1, keeper2Id, sk);
    cashier = actorFor(t1, randomUUID(), SYSTEM_ROLE_BY_CODE.get('cashier')!.permissions);
    const p = await catalog.createProduct(A, { name: 'Choy Ahmad 100g', sale_price: 25000 });
    productId = (p as { id: string }).id;
    warehouseId = (await catalog.createWarehouse(A, { code: 'main', name: 'Asosiy' })).id;
  });

  afterAll(async () => {
    delete process.env.SKLAD_MEDIA_DIR;
    await svc.closePools();
    const n = warehouseDatabaseNames(t1);
    await adminQuery(`DROP DATABASE IF EXISTS "${n.databaseName}" WITH (FORCE)`).catch(() => {});
    await adminQuery(`DROP ROLE IF EXISTS "${n.databaseRole}"`).catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  });

  it('sxema 2.1.0: media jadvali va products.image_id', async () => {
    const v = await db.query<{ version: string }>(
      t1,
      'SELECT version FROM warehouse_schema_migrations',
    );
    expect(v.map((r) => r.version)).toContain('2.1.0');
    const c = await db.query(
      t1,
      `SELECT 1 FROM information_schema.columns
      WHERE table_name = 'products' AND column_name = 'image_id'`,
    );
    expect(c).toHaveLength(1);
  });

  it('birinchi surat avtomatik asosiy; fayl diskda; ro‘yxat/qidiruv/qoldiqda havola', async () => {
    const main = tinyJpeg(1280, 960, 1);
    const thumb = tinyJpeg(320, 240, 2);
    const r = await media.addProductImage(keeper, productId, {
      data: b64(main),
      thumb: b64(thumb),
    });
    expect(r.duplicate).toBe(false);
    expect(r.images).toHaveLength(1);
    expect(r.media?.is_primary).toBe(true);
    expect(r.media?.width).toBe(1280);
    expect(existsSync(blobPath(t1, r.media!.sha, 'jpg'))).toBe(true);
    expect(existsSync(blobPath(t1, r.media!.thumb_sha, 'jpg'))).toBe(true);

    const list = await catalog.listProducts(A, { q: 'choy' });
    const item = list.items[0] as { image: { sha: string; thumb_url: string } | null };
    expect(item.image?.sha).toBe(r.media!.sha);
    expect(item.image?.thumb_url).toMatch(/^\/api\/v1\/warehouse-media\/.+\.jpg\?e=\d+&s=/);

    const full = (await catalog.getProduct(A, productId)) as {
      image: { sha: string } | null;
      images: Array<{ id: string }>;
    };
    expect(full.image?.sha).toBe(r.media!.sha);
    expect(full.images).toHaveLength(1);
  });

  it('qayta yuborish (mobil navbat) — ikkinchi yozuv yaratilmaydi', async () => {
    const r = await media.addProductImage(keeper, productId, {
      data: b64(tinyJpeg(1280, 960, 1)),
      thumb: b64(tinyJpeg(320, 240, 2)),
    });
    expect(r.duplicate).toBe(true);
    expect(r.images).toHaveLength(1);
  });

  it('asosiy suratni almashtirish va o‘chirilganda keyingisi asosiy bo‘ladi', async () => {
    const second = await media.addProductImage(keeper2, productId, {
      data: b64(tinyJpeg(800, 600, 3)),
    });
    expect(second.images).toHaveLength(2);
    expect(second.media?.is_primary).toBe(false);
    const sw = await media.setPrimaryImage(keeper2, productId, second.media!.id);
    expect(sw.images.find((m) => m.is_primary)?.id).toBe(second.media!.id);

    // Omborchi boshqa xodimning suratini o'chira olmaydi; o'zinikini — mumkin.
    const firstId = second.images.find((m) => m.id !== second.media!.id)!.id;
    await expect(media.removeProductImage(keeper2, productId, firstId)).rejects.toMatchObject({
      status: 403,
    });
    const rm = await media.removeProductImage(keeper2, productId, second.media!.id);
    expect(rm.images).toHaveLength(1);
    expect(rm.images[0]!.is_primary).toBe(true);
    const p = await db.query<{ image_id: string }>(
      t1,
      'SELECT image_id FROM products WHERE id = $1',
      [productId],
    );
    expect(p[0]!.image_id).toBe(firstId);
  });

  it('kassirda surat qo‘shish ruxsati yo‘q; noto‘g‘ri fayl rad etiladi', async () => {
    await expect(
      media.addProductImage(cashier, productId, { data: b64(tinyJpeg(10, 10, 9)) }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      media.addProductImage(keeper, productId, { data: b64(Buffer.alloc(200, 7)) }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('kirim hujjati: qatorlarda mahsulot surati, nakladnoy ilova sifatida', async () => {
    const d = await docs.create(keeper, {
      doc_type: 'receipt',
      warehouse_id: warehouseId,
      lines: [{ product_id: productId, quantity: 12, price: 18000 }],
      external_ref: 'NK-77',
    });
    const att = await media.addDocumentAttachment(keeper, (d as { id: string }).id, {
      data: b64(tinyJpeg(1600, 1200, 11)),
      note: 'Nakladnoy',
    });
    expect(att.attachments).toHaveLength(1);
    const full = (await docs.get(keeper, (d as { id: string }).id)) as {
      lines: Array<{ image: { sha: string } | null }>;
      attachments: Array<{ note: string }>;
    };
    expect(full.lines[0]!.image?.sha).toMatch(/^[0-9a-f]{64}$/);
    expect(full.attachments[0]!.note).toBe('Nakladnoy');
    // Ilovani kassir (kirim ruxsatisiz) qo'sha olmaydi.
    await expect(
      media.addDocumentAttachment(cashier, (d as { id: string }).id, {
        data: b64(tinyJpeg(5, 5, 12)),
      }),
    ).rejects.toMatchObject({ status: 403 });
    const stock = await reports.stock(A, { filter: 'all' });
    expect(Array.isArray(stock.items)).toBe(true);
  });

  it('idempotency_key: bir xil kalit — bitta hujjat (oflayn navbat qayta yuborishi)', async () => {
    const body = {
      doc_type: 'receipt',
      warehouse_id: warehouseId,
      lines: [{ product_id: productId, quantity: 3, price: 18000 }],
      post: true,
      idempotency_key: `mob-${randomUUID()}`,
    };
    const a = (await docs.create(keeper, body)) as { id: string; status: string };
    const b = (await docs.create(keeper, body)) as { id: string; replay?: boolean };
    expect(b.id).toBe(a.id);
    expect(b.replay).toBe(true);
    expect(a.status).toBe('posted');
    const n = await db.query<{ n: number }>(
      t1,
      'SELECT count(*)::int AS n FROM stock_documents WHERE idempotency_key = $1',
      [body.idempotency_key],
    );
    expect(n[0]!.n).toBe(1);
    // Boshqa foydalanuvchi shu kalitni ishlata olmaydi.
    await expect(docs.create(keeper2, body)).rejects.toMatchObject({ status: 409 });
  });
});
