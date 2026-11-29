import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { z, ZodError, type ZodTypeAny } from 'zod';

import { isUpToDate, migrateTenantDatabase } from './warehouse-migrate';
import { WarehouseService } from './warehouse.service';

// =============================================================================
// Kompaniya bazasiga kirish: hovuz + sxemani avtomatik yangilash + tranzaksiya.
// Har so'rov FAQAT o'sha kompaniya bazasiga (alohida Postgres baza + rol).
// =============================================================================

type PgError = {
  code?: string;
  message?: string;
  detail?: string;
  constraint?: string;
  table?: string;
};

/** Postgres xatosini foydalanuvchiga tushunarli HTTP xatoga aylantiradi. */
export function mapPgError(e: unknown): unknown {
  if (e instanceof HttpException || e instanceof ZodError) return e;
  const pg = e as PgError;
  if (!pg || typeof pg !== 'object' || !pg.code) return e;
  if (pg.code === 'P0001' && pg.message === 'INSUFFICIENT_STOCK') {
    return new BadRequestException({ error: 'INSUFFICIENT_STOCK', message: 'Qoldiq yetmaydi' });
  }
  if (pg.code === 'P0001' && pg.message === 'DOCUMENT_LOCKED') {
    return new ConflictException({
      error: 'DOCUMENT_LOCKED',
      message: "O'tkazilgan hujjat o'zgarmaydi — kerak bo'lsa bekor qiling (storno)",
    });
  }
  if (pg.code === '23514') {
    if (pg.table === 'stock_onhand' || pg.table === 'stock_lot_onhand') {
      return new BadRequestException({ error: 'INSUFFICIENT_STOCK', message: 'Qoldiq yetmaydi' });
    }
    return new BadRequestException({ error: 'CHECK_FAILED', message: 'Qiymat ruxsat etilmagan' });
  }
  if (pg.code === '23505') {
    return new ConflictException({ error: 'DUPLICATE', message: 'Bunday yozuv allaqachon bor' });
  }
  if (pg.code === '23503') {
    return new BadRequestException({ error: 'NOT_FOUND_REF', message: "Bog'liq yozuv topilmadi" });
  }
  if (pg.code === '22P02' || pg.code === '22007' || pg.code === '22008') {
    return new BadRequestException({ error: 'BAD_VALUE', message: "Noto'g'ri qiymat" });
  }
  if (pg.code === '40P01' || pg.code === '40001') {
    return new ConflictException({
      error: 'RETRY',
      message: 'Bir vaqtda o‘zgarish — qayta urinib ko‘ring',
    });
  }
  return e;
}

/** Zod xatosini o'qiladigan 400 ga aylantirib parse qiladi. */
export function parseInput<T extends ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  const first = r.error.issues[0];
  const path = first?.path?.length ? `${first.path.join('.')}: ` : '';
  throw new BadRequestException({
    error: 'VALIDATION_ERROR',
    message: `${path}${first?.message ?? "Noto'g'ri ma'lumot"}`,
    details: r.error.flatten(),
  });
}

@Injectable()
export class WarehouseTenantDb {
  private readonly log = new Logger('WarehouseTenantDb');
  private readonly ready = new Map<string, Promise<void>>();

  constructor(private readonly warehouse: WarehouseService) {}

  private ensureSchema(tenantId: string, pool: Pool): Promise<void> {
    let p = this.ready.get(tenantId);
    if (!p) {
      p = (async () => {
        const c = await pool.connect();
        try {
          if (!(await isUpToDate(c))) {
            const applied = await migrateTenantDatabase(c);
            if (applied.length)
              this.log.log(`Tenant ${tenantId}: sxema ${applied.join(', ')} qo'llandi`);
          }
        } finally {
          c.release();
        }
      })();
      this.ready.set(tenantId, p);
      p.catch(() => this.ready.delete(tenantId));
    }
    return p;
  }

  async pool<T>(tenantId: string, work: (pool: Pool) => Promise<T>): Promise<T> {
    return this.warehouse.withTenantPool(tenantId, async (pool) => {
      await this.ensureSchema(tenantId, pool);
      try {
        return await work(pool);
      } catch (e) {
        throw mapPgError(e);
      }
    });
  }

  async query<R extends Record<string, unknown> = Record<string, unknown>>(
    tenantId: string,
    sql: string,
    params: unknown[] = [],
  ): Promise<R[]> {
    return this.pool(tenantId, async (pool) => (await pool.query<R>(sql, params)).rows);
  }

  async tx<T>(tenantId: string, work: (c: PoolClient) => Promise<T>): Promise<T> {
    return this.pool(tenantId, async (pool) => {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const out = await work(c);
        await c.query('COMMIT');
        return out;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => undefined);
        throw mapPgError(e);
      } finally {
        c.release();
      }
    });
  }
}

/** Audit yozuvi (tranzaksiya ichida). */
export async function auditEvent(
  c: PoolClient,
  actor: string | null,
  action: string,
  entity: string,
  entityId: string | null,
  after: unknown,
  before?: unknown,
): Promise<void> {
  await c.query(
    `INSERT INTO warehouse_audit_events (actor_user_id, action, entity_type, entity_id, before_data, after_data)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      actor,
      action,
      entity,
      entityId,
      before === undefined ? null : JSON.stringify(before),
      JSON.stringify(after ?? null),
    ],
  );
}

/** Hujjat/to'lov raqami: seriya + yil bo'yicha ketma-ket (tranzaksiya ichida — bo'shliqsiz). */
export async function nextSequence(c: PoolClient, series: string, year: number): Promise<number> {
  const r = await c.query<{ last_no: string }>(
    `INSERT INTO doc_sequences (series, year, last_no) VALUES ($1, $2, 1)
     ON CONFLICT (series, year) DO UPDATE SET last_no = doc_sequences.last_no + 1
     RETURNING last_no`,
    [series, year],
  );
  return Number(r.rows[0]!.last_no);
}

export const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
