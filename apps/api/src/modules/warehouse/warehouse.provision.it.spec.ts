// =============================================================================
// INTEGRATSION sinov — haqiqiy PostgreSQL bilan (CI'da O'TKAZIB yuboriladi).
// =============================================================================
// Ishga tushirish (lokal, bo'sh sinov serveri — PROD EMAS):
//   SKLAD_IT_PG_URL=postgresql://postgres@localhost:55432/postgres \
//     ./node_modules/.bin/vitest run src/modules/warehouse/warehouse.provision.it.spec.ts
// Control-plane (Supabase) xotirada soxtalashtiriladi; data-plane — haqiqiy:
// baza/rol yaratish, sxema, ACL va ikki kompaniya izolyatsiyasi tekshiriladi.
// =============================================================================
import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { warehouseDatabaseNames } from './warehouse-utils';
import { WarehouseDataService } from './warehouse-data.service';
import { WarehouseService } from './warehouse.service';

const PG_URL = process.env.SKLAD_IT_PG_URL;

type Row = Record<string, unknown>;

/** Supabase admin klientining Sklad servisi ishlatadigan qismi (xotirada). */
function fakeSupabase() {
  const tables: Record<string, Row[]> = {
    warehouse_tenants: [],
    warehouse_tenant_databases: [],
    warehouse_provisioning_events: [],
  };
  const secrets = new Map<string, { id: string; value: string }>();

  const builder = (table: string) => {
    let filters: Array<[string, unknown]> = [];
    let patch: Row | null = null;
    const rows = () => (tables[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v));
    const run = () => {
      if (patch) for (const r of rows()) Object.assign(r, patch);
      return { data: null, error: null };
    };
    const b = {
      select: () => b,
      order: () => b,
      eq: (k: string, v: unknown) => {
        filters = [...filters, [k, v]];
        return b;
      },
      update: (p: Row) => {
        patch = p;
        return b;
      },
      insert: async (row: Row) => {
        (tables[table] ??= []).push({ ...row });
        return { data: null, error: null };
      },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => void) => resolve(run()),
    };
    return b;
  };

  const admin = {
    from: (t: string) => builder(t),
    rpc: async (fn: string, args: Row) => {
      if (fn === 'upsert_warehouse_db_secret') {
        const name = String(args.p_name);
        const cur = secrets.get(name) ?? { id: randomUUID(), value: '' };
        cur.value = String(args.p_secret);
        secrets.set(name, cur);
        return { data: cur.id, error: null };
      }
      if (fn === 'get_warehouse_db_secret') {
        const db = tables.warehouse_tenant_databases!.find((r) => r.tenant_id === args.p_tenant_id);
        if (!db || db.status !== 'READY') return { data: null, error: null };
        const s = [...secrets.values()].find((x) => x.id === db.vault_secret_id);
        return { data: s?.value ?? null, error: null };
      }
      return { data: null, error: { message: `unexpected rpc ${fn}` } };
    },
  };
  return { tables, secrets, service: { admin: () => admin } };
}

describe.skipIf(!PG_URL)('Sklad provisioning — haqiqiy PostgreSQL', () => {
  const fake = fakeSupabase();
  const svc = new WarehouseService(fake.service as never);
  const t1 = randomUUID();
  const t2 = randomUUID();
  const owner = randomUUID();

  const addTenant = (id: string, slug: string) => {
    fake.tables.warehouse_tenants!.push({
      id,
      name: slug,
      slug,
      status: 'PROVISIONING',
      owner_user_id: owner,
      plan_code: 'starter',
    });
    fake.tables.warehouse_tenant_databases!.push({ tenant_id: id, status: 'PROVISIONING' });
  };

  const adminQuery = async (sql: string, params: unknown[] = []) => {
    const c = new Client({
      connectionString: PG_URL,
      ssl:
        process.env.WAREHOUSE_DATABASE_SSLMODE === 'disable'
          ? false
          : { rejectUnauthorized: process.env.WAREHOUSE_DATABASE_REJECT_UNAUTHORIZED !== 'false' },
    });
    await c.connect();
    try {
      return await c.query(sql, params);
    } finally {
      await c.end();
    }
  };

  beforeAll(() => {
    process.env.WAREHOUSE_DATABASE_ADMIN_URL = PG_URL;
    // Lokal sinov serveri — SSL'siz; masofaviy server (C2) — skript o'zi beradi.
    process.env.WAREHOUSE_DATABASE_SSLMODE ??= 'disable';
    addTenant(t1, 'alfa');
    addTenant(t2, 'beta');
  });

  afterAll(async () => {
    await svc.closePools();
    for (const id of [t1, t2]) {
      const n = warehouseDatabaseNames(id);
      await adminQuery(`DROP DATABASE IF EXISTS "${n.databaseName}" WITH (FORCE)`).catch(() => {});
      await adminQuery(`DROP ROLE IF EXISTS "${n.databaseRole}"`).catch(() => {});
    }
  });

  it('kompaniya bazasini yaratadi va ACTIVE qiladi', async () => {
    await svc.provisionTenant(t1);
    const t = fake.tables.warehouse_tenants!.find((r) => r.id === t1)!;
    const db = fake.tables.warehouse_tenant_databases!.find((r) => r.tenant_id === t1)!;
    expect(t.status).toBe('ACTIVE');
    expect(db.status).toBe('READY');
    expect(db.vault_secret_id).toBeTruthy();
    const names = warehouseDatabaseNames(t1);
    const exists = await adminQuery('SELECT 1 FROM pg_database WHERE datname = $1', [
      names.databaseName,
    ]);
    expect(exists.rowCount).toBe(1);
  });

  it('kompaniya o‘z bazasida ishlay oladi (mahsulotlar jadvali bo‘sh)', async () => {
    const rows = await svc.withTenantPool(t1, async (pool) => {
      const r = await pool.query('SELECT count(*)::int AS n FROM products');
      return r.rows[0].n as number;
    });
    expect(rows).toBe(0);
  });

  it('qayta ishga tushirish xavfsiz (idempotent) — yangi parol Vault’da yangilanadi', async () => {
    const before = [...fake.secrets.values()][0]!.value;
    fake.tables.warehouse_tenants!.find((r) => r.id === t1)!.status = 'PROVISIONING';
    await svc.provisionTenant(t1);
    const after = [...fake.secrets.values()][0]!.value;
    expect(fake.secrets.size).toBe(1); // bitta sir, nomi band xatosi yo'q
    expect(after).not.toBe(before);
    // eski parolli hovuz tashlangan — yangi ulanish ishlaydi
    const n = await svc.withTenantPool(t1, async (pool) => (await pool.query('SELECT 1')).rowCount);
    expect(n).toBe(1);
  });

  it('IZOLYATSIYA: 1-kompaniya roli 2-kompaniya bazasiga ulana olmaydi', async () => {
    await svc.provisionTenant(t2);
    const n1 = warehouseDatabaseNames(t1);
    const n2 = warehouseDatabaseNames(t2);
    // 1-kompaniyaning HAQIQIY ulanishi (Vault'dagi parol bilan). Avval provisioner
    // paroli ishlatilgan edi — parol so'raladigan serverda (scram) ulanish
    // huquq tekshiruvigacha yetmay 28P01 (parol xato) bilan to'xtardi.
    const db1 = fake.tables.warehouse_tenant_databases!.find((r) => r.tenant_id === t1)!;
    const secret1 = [...fake.secrets.values()].find((x) => x.id === db1.vault_secret_id)!.value;
    const ssl =
      process.env.WAREHOUSE_DATABASE_SSLMODE === 'disable'
        ? false
        : { rejectUnauthorized: process.env.WAREHOUSE_DATABASE_REJECT_UNAUTHORIZED !== 'false' };

    // Nazorat: shu login/parol O'Z bazasiga ulanadi (ya'ni parol to'g'ri).
    const own = new Client({ connectionString: secret1, ssl });
    await own.connect();
    expect((await own.query('SELECT current_user AS u')).rows[0].u).toBe(n1.databaseRole);
    await own.end();

    // Xuddi shu login/parol bilan 2-kompaniya bazasiga — rad (CONNECT huquqi yo'q).
    const url = new URL(secret1);
    url.pathname = `/${n2.databaseName}`;
    const c = new Client({ connectionString: url.toString(), ssl });
    // 42501 = insufficient_privilege (server tili qanday bo'lmasin — kod bo'yicha)
    await expect(c.connect()).rejects.toMatchObject({ code: '42501' });
    await c.end().catch(() => {});
  });

  it('IZOLYATSIYA: PUBLIC kompaniya bazasiga CONNECT huquqiga ega emas', async () => {
    const n2 = warehouseDatabaseNames(t2);
    const r = await adminQuery("SELECT has_database_privilege('public', $1, 'CONNECT') AS pub", [
      n2.databaseName,
    ]);
    expect(r.rows[0].pub).toBe(false);
  });

  // --- C3 MVP: kompaniya bazasidagi ish (haqiqiy PostgreSQL) -------------------
  describe('C3: mahsulot, kirim/chiqim, sotuv, qoldiq', () => {
    const data = new WarehouseDataService(svc);
    const actor = owner;
    let w1 = '';
    let w2 = '';
    let p1 = '';

    it('ombor va mahsulot yaratiladi; takroriy SKU — 409', async () => {
      w1 = (await data.createWarehouse(t1, actor, { code: 'MAIN', name: 'Asosiy' })).id;
      w2 = (await data.createWarehouse(t1, actor, { code: 'B2', name: 'Filial ombor' })).id;
      p1 = (
        await data.createProduct(t1, actor, { sku: 'SKU-1', name: 'Un 50kg', base_unit: 'pcs' })
      ).id;
      await expect(
        data.createProduct(t1, actor, { sku: 'SKU-1', name: 'Dublikat' }),
      ).rejects.toThrow(/allaqachon/);
    });

    it('kirim 10 → chiqim 4 → ko‘chirish 2 → sotuv 3: qoldiq to‘g‘ri', async () => {
      await data.createMovement(t1, actor, {
        kind: 'receipt',
        warehouse_id: w1,
        lines: [{ product_id: p1, quantity: 10, unit_cost: 300000 }],
      });
      await data.createMovement(t1, actor, {
        kind: 'issue',
        warehouse_id: w1,
        lines: [{ product_id: p1, quantity: 4 }],
      });
      await data.createMovement(t1, actor, {
        kind: 'transfer',
        warehouse_id: w1,
        to_warehouse_id: w2,
        lines: [{ product_id: p1, quantity: 2 }],
      });
      const sale = await data.createSale(t1, actor, {
        warehouse_id: w1,
        lines: [{ product_id: p1, quantity: 3, unit_price: 350000 }],
      });
      expect(sale.order_number).toMatch(/^S-\d{6}-/);
      const bal = await data.balances(t1);
      const q = (w: string) => Number(bal.find((b) => b.warehouse_id === w)?.quantity ?? 0);
      expect(q(w1)).toBe(1); // 10 − 4 − 2 − 3
      expect(q(w2)).toBe(2);
    });

    it('qoldiqdan ko‘p chiqim — rad, hech narsa yozilmaydi', async () => {
      const before = (await data.movements(t1)).length;
      await expect(
        data.createMovement(t1, actor, {
          kind: 'issue',
          warehouse_id: w1,
          lines: [{ product_id: p1, quantity: 5 }],
        }),
      ).rejects.toMatchObject({ response: { error: 'INSUFFICIENT_STOCK' } });
      expect((await data.movements(t1)).length).toBe(before);
    });

    it('tovar harakati tarixi o‘zgarmas (UPDATE/DELETE bloklangan)', async () => {
      await svc.withTenantPool(t1, async (pool) => {
        await expect(pool.query('UPDATE stock_ledger SET quantity = 999')).rejects.toThrow(
          /o'zgarmas/,
        );
        await expect(pool.query('DELETE FROM stock_ledger')).rejects.toThrow(/o'zgarmas/);
      });
    });

    it('2-kompaniya bazasida 1-kompaniya mahsuloti ko‘rinmaydi', async () => {
      const other = await data.listProducts(t2);
      expect(other.find((p) => p.sku === 'SKU-1')).toBeUndefined();
    });
  });
});
