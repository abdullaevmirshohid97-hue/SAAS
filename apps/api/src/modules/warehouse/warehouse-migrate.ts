import type { ClientBase } from 'pg';

import { WAREHOUSE_MIGRATIONS, WAREHOUSE_SCHEMA_VERSION } from './warehouse-schema';

// =============================================================================
// Kompaniya bazasi migratsiyasi — versiyali, bitta-bitta tranzaksiyada.
// =============================================================================
// • Advisory lock: bir vaqtda ikki so'rov (yoki ikki jarayon) bir bazani
//   yangilamaydi — ikkinchisi kutadi va hammasi qo'llanganini ko'radi.
// • Har versiya BEGIN/COMMIT ichida: xato bo'lsa butunlay qaytariladi, baza
//   avvalgi versiyada qoladi (yarim holat yo'q).
// =============================================================================

const LOCK_KEY = 'clary-sklad-schema';

export async function appliedVersions(client: ClientBase): Promise<Set<string>> {
  const exists = await client.query<{ ok: boolean }>(
    `SELECT to_regclass('warehouse_schema_migrations') IS NOT NULL AS ok`,
  );
  if (!exists.rows[0]?.ok) return new Set();
  const r = await client.query<{ version: string }>(
    'SELECT version FROM warehouse_schema_migrations',
  );
  return new Set(r.rows.map((x) => x.version));
}

/** Kerakli versiyalarni qo'llaydi. Qaytadi: shu chaqiruvda qo'llangan versiyalar. */
export async function migrateTenantDatabase(client: ClientBase): Promise<string[]> {
  await client.query('SELECT pg_advisory_lock(hashtext($1))', [LOCK_KEY]);
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS warehouse_schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const done = await appliedVersions(client);
    const applied: string[] = [];
    for (const m of WAREHOUSE_MIGRATIONS) {
      if (done.has(m.version)) continue;
      await client.query('BEGIN');
      try {
        for (const statement of m.statements) await client.query(statement);
        await client.query(
          'INSERT INTO warehouse_schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING',
          [m.version],
        );
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        const err = e as Error;
        err.message = `Sklad sxemasi ${m.version}: ${err.message}`;
        throw err;
      }
      applied.push(m.version);
    }
    if (applied.length) {
      await client.query(
        `UPDATE warehouse_meta SET schema_version = $1 WHERE schema_version IS DISTINCT FROM $1`,
        [WAREHOUSE_SCHEMA_VERSION],
      );
    }
    return applied;
  } finally {
    await client
      .query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_KEY])
      .catch(() => undefined);
  }
}

/** Baza eng oxirgi versiyadami (tez tekshiruv — lock olmaydi). */
export async function isUpToDate(client: ClientBase): Promise<boolean> {
  const done = await appliedVersions(client);
  return done.has(WAREHOUSE_SCHEMA_VERSION);
}
