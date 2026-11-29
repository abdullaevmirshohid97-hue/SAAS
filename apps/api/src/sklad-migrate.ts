import { NestFactory } from '@nestjs/core';

import { WarehouseTenantDb } from './modules/warehouse/warehouse-db';
import { appliedVersions } from './modules/warehouse/warehouse-migrate';
import { WAREHOUSE_SCHEMA_VERSION } from './modules/warehouse/warehouse-schema';
import { SkladAppModule } from './modules/warehouse/sklad-app.module';
import { WarehouseService } from './modules/warehouse/warehouse.service';

// =============================================================================
// Deploy'dan keyin BARCHA kompaniya bazalarini joriy sxemaga ko'tarish (CLI).
//   node apps/api/dist-sklad/sklad-migrate.js
// Har baza alohida: xato bo'lsa o'sha baza eski versiyada qoladi (tranzaksiya),
// boshqalari davom etadi. API jarayoni bilan bir vaqtda ishlasa ham xavfsiz
// (advisory lock). Chiqish kodi: 0 — hammasi joyida, 1 — kamida bitta xato.
// =============================================================================

async function main() {
  process.env.WAREHOUSE_WORKER = 'off';
  process.env.SKLAD_DIGEST_WORKER = 'off';
  const app = await NestFactory.createApplicationContext(SkladAppModule, {
    logger: ['error', 'warn'],
  });
  const warehouse = app.get(WarehouseService);
  const db = app.get(WarehouseTenantDb);
  const tenants = (await warehouse.listTenants()) as Array<{
    id: string;
    slug: string;
    status: string;
  }>;
  let failed = 0;
  let ok = 0;
  for (const t of tenants) {
    if (t.status !== 'ACTIVE') continue;
    try {
      const versions = await db.pool(t.id, async (pool) => {
        const c = await pool.connect();
        try {
          return [...(await appliedVersions(c))];
        } finally {
          c.release();
        }
      });
      if (!versions.includes(WAREHOUSE_SCHEMA_VERSION))
        throw new Error(`versiya ${versions.join(',')}`);
      ok++;
      console.info(`✓ ${t.slug}: ${WAREHOUSE_SCHEMA_VERSION}`);
    } catch (e) {
      failed++;
      console.error(`✗ ${t.slug}: ${(e as Error).message}`);
    }
  }
  console.info(`Sklad sxemasi ${WAREHOUSE_SCHEMA_VERSION}: ${ok} ta tayyor, ${failed} ta xato`);
  await app.close();
  process.exit(failed ? 1 : 0);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
