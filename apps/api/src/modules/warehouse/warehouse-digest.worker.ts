import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

import type { Actor } from './warehouse-access';
import { WarehouseTenantDb } from './warehouse-db';
import { tashkentToday } from './warehouse-posting';
import { PERMISSION_KEYS } from './warehouse-rbac';
import { WarehouseReportsService } from './warehouse-reports.service';
import { WarehouseSettingsService } from './warehouse-settings';
import { WarehouseService } from './warehouse.service';

/** Fon ishlari uchun tizim nomidan (barcha ruxsatlar, barcha omborlar) — faqat O'QISH. */
export function systemActor(tenantId: string, tenantName: string): Actor {
  return {
    tenantId,
    tenantName,
    userId: '00000000-0000-0000-0000-000000000000',
    controlRole: 'warehouse_owner',
    roleId: null,
    roleCode: 'owner',
    roleName: 'Tizim',
    perms: new Set(PERMISSION_KEYS),
    maxDiscountPct: 0,
    isOwner: true,
    warehouseIds: null,
    fullName: 'CLARY Robot',
    device: null,
  };
}

/**
 * Telegram kunlik xulosa — har kompaniya o'z sozlamasidagi soatda (Toshkent).
 * job_runs jadvali: bir kunda bir marta (bir nechta jarayon bo'lsa ham).
 * O'chirish: SKLAD_DIGEST_WORKER=off.
 */
@Injectable()
export class WarehouseDigestWorker implements OnApplicationShutdown {
  private readonly log = new Logger('WarehouseDigest');
  private running = false;
  private stopping = false;

  constructor(
    private readonly warehouse: WarehouseService,
    private readonly db: WarehouseTenantDb,
    private readonly settings: WarehouseSettingsService,
    private readonly reports: WarehouseReportsService,
  ) {}

  @Interval('warehouse-digest', 5 * 60_000)
  async tick(): Promise<void> {
    if (this.running || this.stopping || process.env.SKLAD_DIGEST_WORKER === 'off') return;
    this.running = true;
    try {
      const hour = new Date(Date.now() + 5 * 3_600_000).getUTCHours();
      const today = tashkentToday();
      const tenants = (await this.warehouse.listTenants()) as Array<{
        id: string;
        name: string;
        status: string;
      }>;
      for (const t of tenants) {
        if (this.stopping) break;
        if (t.status !== 'ACTIVE') continue;
        try {
          const { settings } = await this.settings.get(t.id);
          if (
            !settings.telegram_daily ||
            !settings.telegram_bot_token ||
            !settings.telegram_chat_id
          )
            continue;
          if (hour < settings.telegram_hour) continue;
          const claimed = await this.db.query(
            t.id,
            `INSERT INTO job_runs (job, last_run_on, last_run_at) VALUES ('telegram_digest', $1, now())
             ON CONFLICT (job) DO UPDATE SET last_run_on = EXCLUDED.last_run_on, last_run_at = now()
               WHERE job_runs.last_run_on IS DISTINCT FROM EXCLUDED.last_run_on
             RETURNING job`,
            [today],
          );
          if (!claimed.length) continue;
          const d = await this.reports.digest(systemActor(t.id, t.name));
          await this.reports.telegramSend(t.id, settings, d.text);
        } catch (e) {
          this.log.warn(`Tenant ${t.id}: xulosa yuborilmadi — ${(e as Error).message}`);
        }
      }
    } catch (e) {
      this.log.warn(`Xulosa tiki xato: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  onApplicationShutdown(): void {
    this.stopping = true;
  }
}
