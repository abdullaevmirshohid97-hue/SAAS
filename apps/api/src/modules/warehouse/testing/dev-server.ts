// =============================================================================
// FAQAT LOKAL ISHLAB CHIQISH: Sklad API'ni Supabase'siz ishga tushirish.
// =============================================================================
// Control-plane (Supabase) xotirada soxtalashtiriladi, kompaniya bazasi —
// haqiqiy lokal PostgreSQL. JWT shu yerda imzolanadi. Supabase Auth'ning
// supabase-js ishlatadigan qismi (/auth/v1/token, /user, /logout) ham shu yerda —
// mobil ilova (emulyator: http://10.0.2.2:4100) haqiqiy login oqimi bilan sinaladi.
//
//   cd apps/api && ./node_modules/.bin/tsc -p tsconfig.json --outDir dist-dev
//   SKLAD_DEV_PG_URL=postgresql://postgres@127.0.0.1:55432/postgres SKLAD_DEV_SEED=1 \
//     node dist-dev/modules/warehouse/testing/dev-server.js
//   (boshqa oynada) cd apps/web-sklad && pnpm dev    → http://localhost:5176
//
// Kirish: owner@demo.uz / demo1234 (ega), keeper@demo.uz / demo1234 (omborchi).
// Chiqadi: SESSION=... — brauzerda localStorage["clary.sklad.auth"] ga qo'yiladi.
// PROD'DA ISHLATILMAYDI (sklad-main.ts emas).
// =============================================================================
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

import { ValidationPipe, VersioningType, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { sign, verify } from 'jsonwebtoken';

import { GlobalExceptionFilter } from '../../../common/filters/global-exception.filter';
import { SupabaseService } from '../../../common/services/supabase.service';
import type { Actor } from '../warehouse-access';
import { WarehouseCatalogService } from '../warehouse-catalog.service';
import { WarehouseDocumentsService } from '../warehouse-documents.service';
import { WarehouseMediaService } from '../warehouse-media';
import { WarehouseMoneyService } from '../warehouse-money.service';
import { PERMISSION_KEYS } from '../warehouse-rbac';
import { SkladAppModule } from '../sklad-app.module';
import { WarehouseService } from '../warehouse.service';
import { fakeSupabase } from './fake-supabase';

type DevUser = { id: string; email: string; full_name: string; role: string };

// --- Demo surat: sof Node'da PNG (gradient + doira) -----------------------------------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function demoPng(
  size: number,
  a: [number, number, number],
  b: [number, number, number],
): Buffer {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const r0 = size * 0.28;
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const t = (x + y) / (2 * size);
      const dx = x - size / 2;
      const dy = y - size / 2;
      const inCircle = dx * dx + dy * dy < r0 * r0;
      const o = row + 1 + x * 3;
      for (let k = 0; k < 3; k++) {
        const v = a[k]! + (b[k]! - a[k]!) * t;
        raw[o + k] = inCircle ? Math.min(255, v + 70) : v;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function main() {
  const pg = process.env.SKLAD_DEV_PG_URL;
  if (!pg) throw new Error('SKLAD_DEV_PG_URL kerak (lokal Postgres)');
  process.env.WAREHOUSE_DATABASE_ADMIN_URL = pg;
  process.env.WAREHOUSE_DATABASE_SSLMODE = 'disable';
  process.env.WAREHOUSE_WORKER = 'off';
  process.env.SKLAD_DIGEST_WORKER = 'off';
  process.env.SUPABASE_JWT_SECRET ??= 'sklad-dev-secret';
  process.env.SKLAD_MEDIA_DIR ??= path.join(tmpdir(), 'clary-sklad-dev-media');
  const port = Number(process.env.SKLAD_API_PORT ?? 4100);
  const secret = process.env.SUPABASE_JWT_SECRET!;

  const fake = fakeSupabase();
  const tenantId = process.env.SKLAD_DEV_TENANT ?? '7d1b0c3e-0000-4000-8000-00000000d3e0';
  const owner: DevUser = {
    id: process.env.SKLAD_DEV_OWNER ?? '7d1b0c3e-0000-4000-8000-0000000000a1',
    email: 'owner@demo.uz',
    full_name: 'Demo Ega',
    role: 'warehouse_owner',
  };
  const keeper: DevUser = {
    id: '7d1b0c3e-0000-4000-8000-0000000000a2',
    email: 'keeper@demo.uz',
    full_name: 'Omborchi Akmal',
    role: 'warehouse_operator',
  };
  const users = [owner, keeper];
  const tenant = {
    id: tenantId,
    name: 'Demo Ulgurji',
    slug: 'demo',
    status: 'PROVISIONING',
    owner_user_id: owner.id,
    plan_code: 'starter',
  };
  fake.tables.warehouse_tenants!.push(tenant);
  fake.tables.warehouse_tenant_databases!.push({ tenant_id: tenantId, status: 'PROVISIONING' });
  for (const u of users)
    fake.tables.profiles!.push({ id: u.id, email: u.email, full_name: u.full_name });

  const mod = await Test.createTestingModule({ imports: [SkladAppModule] })
    .overrideProvider(SupabaseService)
    .useValue(fake.service)
    .compile();
  const app = mod.createNestApplication<NestExpressApplication>();
  app.useBodyParser('json', { limit: '12mb' });

  // --- Supabase Auth (supabase-js v2 ishlatadigan qismi) ------------------------------
  const session = (u: DevUser) => {
    const now = Math.floor(Date.now() / 1000);
    const ttl = 7 * 86400;
    const user = {
      id: u.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: u.email,
      app_metadata: { provider: 'email' },
      user_metadata: { full_name: u.full_name },
      created_at: '2026-11-01T00:00:00.000Z',
    };
    return {
      access_token: sign(
        {
          sub: u.id,
          email: u.email,
          aud: 'authenticated',
          role: 'authenticated',
          exp: now + ttl,
          iat: now,
        },
        secret,
      ),
      refresh_token: `dev-refresh:${u.id}`,
      token_type: 'bearer',
      expires_in: ttl,
      expires_at: now + ttl,
      user,
    };
  };
  const authErr = (res: Response, status: number, msg: string) =>
    res.status(status).json({ error: 'invalid_grant', error_description: msg, msg, code: status });
  // JSON tanani yuqoridagi useBodyParser allaqachon o'qigan (req.body).
  app.use('/auth/v1', (req: Request, res: Response, next: NextFunction) => {
    {
      const body = ((req.body as Record<string, string> | undefined) ?? {}) as Record<
        string,
        string
      >;
      const p = req.path;
      if (req.method === 'POST' && p === '/token') {
        const grant = String(req.query.grant_type ?? '');
        if (grant === 'password') {
          const u = users.find((x) => x.email === String(body.email ?? '').toLowerCase());
          if (!u || body.password !== 'demo1234')
            return authErr(res, 400, 'Invalid login credentials');
          return res.json(session(u));
        }
        if (grant === 'refresh_token') {
          const id = String(body.refresh_token ?? '').replace(/^dev-refresh:/, '');
          const u = users.find((x) => x.id === id);
          if (!u) return authErr(res, 400, 'Invalid Refresh Token');
          return res.json(session(u));
        }
        return authErr(res, 400, 'unsupported grant');
      }
      if (req.method === 'GET' && p === '/user') {
        try {
          const tok = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
          const claims = verify(tok, secret) as { sub: string };
          const u = users.find((x) => x.id === claims.sub);
          if (!u) return authErr(res, 401, 'User not found');
          return res.json(session(u).user);
        } catch {
          return authErr(res, 401, 'invalid JWT');
        }
      }
      if (req.method === 'POST' && p === '/logout') return res.status(204).end();
      return next();
    }
  });

  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1', prefix: 'api/v' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new GlobalExceptionFilter());

  await app.get(WarehouseService).provisionTenant(tenantId);
  for (const u of users) {
    const membership = {
      id: randomUUID(),
      tenant_id: tenantId,
      user_id: u.id,
      role: u.role,
      status: 'ACTIVE',
      created_at: new Date().toISOString(),
    };
    // listMyCompanies ichki join (warehouse_tenants!inner) natijasini kutadi.
    Object.defineProperty(membership, 'warehouse_tenants', { get: () => tenant, enumerable: true });
    fake.tables.warehouse_tenant_memberships!.push(membership);
  }

  if (process.env.SKLAD_DEV_SEED === '1') await seed(app, tenantId, owner.id);

  await app.listen(port, process.env.SKLAD_DEV_HOST ?? '127.0.0.1');
  console.info(
    `[sklad-dev] API: http://127.0.0.1:${port}  tenant=demo  media=${process.env.SKLAD_MEDIA_DIR}`,
  );
  console.info('[sklad-dev] kirish: owner@demo.uz / demo1234, keeper@demo.uz / demo1234');
  console.info(`[sklad-dev] SESSION=${JSON.stringify(session(owner))}`);
}

/** Demo ma'lumot: ombor, yetkazib beruvchi, mahsulotlar (suratli/suratsiz), kirim. */
async function seed(app: INestApplication, tenantId: string, ownerId: string) {
  const A: Actor = {
    tenantId,
    tenantName: 'Demo Ulgurji',
    userId: ownerId,
    controlRole: 'warehouse_owner',
    roleId: null,
    roleCode: 'owner',
    roleName: 'Ega',
    perms: new Set(PERMISSION_KEYS),
    maxDiscountPct: 100,
    isOwner: true,
    warehouseIds: null,
    fullName: 'Demo Ega',
    device: null,
  };
  const catalog = app.get(WarehouseCatalogService);
  const docs = app.get(WarehouseDocumentsService);
  const money = app.get(WarehouseMoneyService);
  const media = app.get(WarehouseMediaService);
  const existing = await catalog.listProducts(A, { limit: '1' });
  if (existing.total > 0) return;
  // 2.2.0 migratsiyasi 'Asosiy ombor' (ASOSIY) ni o'zi yaratadi — shuni ishlatamiz.
  const whs = (await catalog.listWarehouses(A)) as Array<{ id: string; code: string }>;
  const wh =
    whs.find((w) => w.code === 'ASOSIY') ??
    (await catalog.createWarehouse(A, { code: 'main', name: 'Asosiy ombor' }));
  await catalog.createWarehouse(A, { code: 'shop', name: 'Do‘kon', kind: 'store' });
  await catalog.createLocations(A, wh.id, { codes: ['A1', 'A2', 'A3', 'B1', 'B2'] });
  const sup = (await money.saveParty(A, 'supplier', null, {
    name: 'Oila Savdo MChJ',
    phone: '+998901112233',
  })) as {
    id: string;
  };
  const items: Array<{
    name: string;
    barcode: string;
    price: number;
    cost: number;
    colors?: [[number, number, number], [number, number, number]];
  }> = [
    {
      name: 'Choy Ahmad Earl Grey 100g',
      barcode: '4780000000017',
      price: 32000,
      cost: 24500,
      colors: [
        [22, 101, 52],
        [190, 160, 60],
      ],
    },
    {
      name: 'Coca-Cola 1.5 L',
      barcode: '5449000000996',
      price: 14000,
      cost: 10800,
      colors: [
        [200, 16, 46],
        [90, 10, 20],
      ],
    },
    {
      name: 'Makaron Makfa 400g',
      barcode: '4600699500215',
      price: 9500,
      cost: 7200,
      colors: [
        [30, 80, 170],
        [240, 200, 60],
      ],
    },
    {
      name: 'Shakar 1 kg',
      barcode: '4780000000024',
      price: 13000,
      cost: 11000,
      colors: [
        [235, 235, 240],
        [160, 170, 190],
      ],
    },
    { name: 'Guruch Lazer 1 kg', barcode: '4780000000031', price: 21000, cost: 17500 },
    {
      name: 'Kungaboqar yog‘i 1 L',
      barcode: '4780000000048',
      price: 24000,
      cost: 20000,
      colors: [
        [250, 200, 40],
        [200, 120, 20],
      ],
    },
  ];
  const lines: Array<{ product_id: string; quantity: number; price: number }> = [];
  for (const it of items) {
    const p = (await catalog.createProduct(A, {
      name: it.name,
      barcode: it.barcode,
      sale_price: it.price,
      purchase_price: it.cost,
      min_qty: 10,
    })) as { id: string };
    if (it.colors) {
      const main = demoPng(720, it.colors[0], it.colors[1]).toString('base64');
      const thumb = demoPng(240, it.colors[0], it.colors[1]).toString('base64');
      await media.addProductImage(A, p.id, { data: main, thumb });
    }
    lines.push({ product_id: p.id, quantity: 24 + lines.length * 6, price: it.cost });
  }
  await docs.create(A, {
    doc_type: 'receipt',
    warehouse_id: wh.id,
    supplier_id: sup.id,
    external_ref: 'NK-1001',
    lines,
    post: true,
  });
  console.info(`[sklad-dev] demo: ${items.length} mahsulot, 1 kirim`);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
