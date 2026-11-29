// =============================================================================
// FAQAT LOKAL ISHLAB CHIQISH: Sklad API'ni Supabase'siz ishga tushirish.
// =============================================================================
// Control-plane (Supabase) xotirada soxtalashtiriladi, kompaniya bazasi —
// haqiqiy lokal PostgreSQL. Brauzer uchun JWT shu yerda imzolanadi.
//
//   cd apps/api && ./node_modules/.bin/tsc -p tsconfig.json --outDir dist-dev
//   SKLAD_DEV_PG_URL=postgresql://postgres@127.0.0.1:55432/postgres \
//     node dist-dev/modules/warehouse/testing/dev-server.js
//   (boshqa oynada) cd apps/web-sklad && pnpm dev    → http://localhost:5176
//
// Chiqadi: SESSION=... — brauzerda localStorage["clary.sklad.auth"] ga qo'yiladi.
// PROD'DA ISHLATILMAYDI (sklad-main.ts emas).
// =============================================================================
import { randomUUID } from 'node:crypto';

import { ValidationPipe, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';

import { GlobalExceptionFilter } from '../../../common/filters/global-exception.filter';
import { SupabaseService } from '../../../common/services/supabase.service';
import { SkladAppModule } from '../sklad-app.module';
import { WarehouseService } from '../warehouse.service';
import { fakeSupabase } from './fake-supabase';

async function main() {
  const pg = process.env.SKLAD_DEV_PG_URL;
  if (!pg) throw new Error('SKLAD_DEV_PG_URL kerak (lokal Postgres)');
  process.env.WAREHOUSE_DATABASE_ADMIN_URL = pg;
  process.env.WAREHOUSE_DATABASE_SSLMODE = 'disable';
  process.env.WAREHOUSE_WORKER = 'off';
  process.env.SKLAD_DIGEST_WORKER = 'off';
  process.env.SUPABASE_JWT_SECRET ??= 'sklad-dev-secret';
  const port = Number(process.env.SKLAD_API_PORT ?? 4100);

  const fake = fakeSupabase();
  const tenantId = process.env.SKLAD_DEV_TENANT ?? '7d1b0c3e-0000-4000-8000-00000000d3e0';
  const ownerId = process.env.SKLAD_DEV_OWNER ?? '7d1b0c3e-0000-4000-8000-0000000000a1';
  const tenant = {
    id: tenantId,
    name: 'Demo Ulgurji',
    slug: 'demo',
    status: 'PROVISIONING',
    owner_user_id: ownerId,
    plan_code: 'starter',
  };
  fake.tables.warehouse_tenants!.push(tenant);
  fake.tables.warehouse_tenant_databases!.push({ tenant_id: tenantId, status: 'PROVISIONING' });
  fake.tables.profiles!.push({ id: ownerId, email: 'owner@demo.uz', full_name: 'Demo Ega' });

  const mod = await Test.createTestingModule({ imports: [SkladAppModule] })
    .overrideProvider(SupabaseService)
    .useValue(fake.service)
    .compile();
  const app = mod.createNestApplication();
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1', prefix: 'api/v' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new GlobalExceptionFilter());

  await app.get(WarehouseService).provisionTenant(tenantId);
  const membership = {
    id: randomUUID(),
    tenant_id: tenantId,
    user_id: ownerId,
    role: 'warehouse_owner',
    status: 'ACTIVE',
    created_at: new Date().toISOString(),
  };
  // listMyCompanies ichki join (warehouse_tenants!inner) natijasini kutadi.
  Object.defineProperty(membership, 'warehouse_tenants', { get: () => tenant, enumerable: true });
  fake.tables.warehouse_tenant_memberships!.push(membership);

  await app.listen(port, '127.0.0.1');
  const now = Math.floor(Date.now() / 1000);
  const token = sign(
    {
      sub: ownerId,
      email: 'owner@demo.uz',
      aud: 'authenticated',
      role: 'authenticated',
      exp: now + 30 * 86400,
      iat: now,
    },
    process.env.SUPABASE_JWT_SECRET!,
  );
  const session = {
    access_token: token,
    refresh_token: 'dev',
    token_type: 'bearer',
    expires_in: 30 * 86400,
    expires_at: now + 30 * 86400,
    user: {
      id: ownerId,
      aud: 'authenticated',
      email: 'owner@demo.uz',
      app_metadata: {},
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  };
  console.info(`[sklad-dev] API: http://127.0.0.1:${port}  tenant=demo`);
  console.info(`[sklad-dev] SESSION=${JSON.stringify(session)}`);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
