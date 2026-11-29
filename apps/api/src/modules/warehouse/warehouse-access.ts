import { ForbiddenException, Injectable } from '@nestjs/common';

import { getContext } from '../../common/context/request-context';
import { WarehouseTenantDb } from './warehouse-db';
import type { WarehouseRequest } from './warehouse-membership.guard';
import { resolveAccess, type Permission, type RoleRow } from './warehouse-rbac';
import { WarehouseSettingsService } from './warehouse-settings';
import { WarehouseService } from './warehouse.service';

// =============================================================================
// So'rov egasi (Actor): kompaniya + xodim + samarali ruxsatlar + ombor huquqi +
// qurilma. Har controller amalidan oldin `need(req, 'ruxsat')`.
// =============================================================================

export const DEVICE_HEADER = 'x-sklad-device';

export type Actor = {
  tenantId: string;
  tenantName: string;
  userId: string;
  controlRole: string;
  roleId: string | null;
  roleCode: string;
  roleName: string;
  perms: Set<Permission>;
  maxDiscountPct: number;
  isOwner: boolean;
  /** null — barcha omborlar. */
  warehouseIds: string[] | null;
  fullName: string | null;
  device: { id: string; name: string; status: string; kind: string } | null;
};

type UserRow = {
  user_id: string;
  is_active: boolean;
  full_name: string | null;
  warehouse_ids: string[] | null;
  role_id: string | null;
  r_id: string | null;
  r_code: string | null;
  r_name: string | null;
  r_is_system: boolean | null;
  r_permissions: string[] | null;
  r_max_discount_pct: string | null;
};

@Injectable()
export class WarehouseAccessService {
  private readonly cache = new Map<string, { at: number; a: Omit<Actor, 'device'> }>();
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly db: WarehouseTenantDb,
    private readonly settings: WarehouseSettingsService,
    private readonly warehouse: WarehouseService,
  ) {}

  invalidate(tenantId: string) {
    for (const k of this.cache.keys()) if (k.startsWith(`${tenantId}:`)) this.cache.delete(k);
  }

  async actor(req: WarehouseRequest): Promise<Actor> {
    const ctx = req.warehouse;
    const userId = getContext().userId;
    if (!ctx || !userId) throw new ForbiddenException();
    const tenantId = ctx.tenant.id;
    const key = `${tenantId}:${userId}`;
    let base = this.cache.get(key);
    if (!base || Date.now() - base.at > 10_000) {
      base = {
        at: Date.now(),
        a: await this.load(tenantId, ctx.tenant.name, userId, ctx.membership.role),
      };
      this.cache.set(key, base);
    }
    const device = await this.device(tenantId, req, userId);
    const a: Actor = { ...base.a, device };
    if (!a.isOwner && !a.perms.has('devices.manage')) {
      const { settings } = await this.settings.get(tenantId);
      if (settings.require_registered_device && device?.status !== 'active') {
        throw new ForbiddenException({
          error: 'DEVICE_NOT_APPROVED',
          message:
            'Bu qurilma tasdiqlanmagan — administrator Sozlamalar → Qurilmalar bo‘limida tasdiqlasin',
        });
      }
    }
    return a;
  }

  private async load(
    tenantId: string,
    tenantName: string,
    userId: string,
    controlRole: string,
  ): Promise<Omit<Actor, 'device'>> {
    let rows = await this.db.query<UserRow>(
      tenantId,
      `SELECT u.user_id, u.is_active, u.full_name, u.warehouse_ids, u.role_id,
              r.id AS r_id, r.code AS r_code, r.name AS r_name, r.is_system AS r_is_system,
              r.permissions AS r_permissions, r.max_discount_pct AS r_max_discount_pct
         FROM warehouse_users u LEFT JOIN roles r ON r.id = u.role_id
        WHERE u.user_id = $1`,
      [userId],
    );
    if (!rows[0]) {
      // Super Admin orqali qo'shilgan a'zo — kompaniya bazasiga birinchi kirishda yoziladi.
      await this.db.query(
        tenantId,
        `INSERT INTO warehouse_users (user_id, role) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING`,
        [userId, controlRole],
      );
      rows = [
        {
          user_id: userId,
          is_active: true,
          full_name: null,
          warehouse_ids: null,
          role_id: null,
          r_id: null,
          r_code: null,
          r_name: null,
          r_is_system: null,
          r_permissions: null,
          r_max_discount_pct: null,
        },
      ];
    }
    const u = rows[0]!;
    if (!u.full_name) {
      // Ism chekda/jurnalda ko'rinsin: CLARY profilidan bir marta olinadi.
      const p = await this.warehouse.profileById(userId).catch(() => null);
      if (p?.full_name || p?.email) {
        u.full_name = p.full_name ?? p.email;
        await this.db
          .query(
            tenantId,
            'UPDATE warehouse_users SET full_name = COALESCE(full_name, $2), email = COALESCE(email, $3) WHERE user_id = $1',
            [userId, u.full_name, p.email],
          )
          .catch(() => undefined);
      }
    }
    if (!u.is_active && controlRole !== 'warehouse_owner') {
      throw new ForbiddenException({ error: 'USER_DISABLED', message: 'Akkauntingiz o‘chirilgan' });
    }
    const role: RoleRow | null = u.r_id
      ? {
          id: u.r_id,
          code: u.r_code!,
          name: u.r_name!,
          is_system: !!u.r_is_system,
          permissions: u.r_permissions,
          max_discount_pct: u.r_max_discount_pct,
        }
      : null;
    const access = resolveAccess(controlRole, role);
    return {
      tenantId,
      tenantName,
      userId,
      controlRole,
      roleId: u.role_id,
      roleCode: access.roleCode,
      roleName: access.roleName,
      perms: new Set(access.permissions),
      maxDiscountPct: access.maxDiscountPct,
      isOwner: access.isOwner,
      warehouseIds: access.isOwner ? null : u.warehouse_ids?.length ? u.warehouse_ids : null,
      fullName: u.full_name,
    };
  }

  /** Qurilma: X-Sklad-Device sarlavhasidagi kalit (brauzer/desktop o'zi yaratadi). */
  private async device(tenantId: string, req: WarehouseRequest, userId: string) {
    const raw = req.headers[DEVICE_HEADER];
    const k = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    if (!k || k.length < 16 || k.length > 80 || !/^[A-Za-z0-9_-]+$/.test(k)) return null;
    const rows = await this.db.query<{ id: string; name: string; status: string; kind: string }>(
      tenantId,
      `SELECT id, name, status, kind FROM devices WHERE device_key = $1`,
      [k],
    );
    const d = rows[0] ?? null;
    if (d) {
      const sk = `${tenantId}:${d.id}`;
      const last = this.seen.get(sk) ?? 0;
      if (Date.now() - last > 60_000) {
        this.seen.set(sk, Date.now());
        void this.db
          .query(
            tenantId,
            `UPDATE devices SET last_seen_at = now(), last_user_id = $2 WHERE id = $1`,
            [d.id, userId],
          )
          .catch(() => undefined);
      }
    }
    return d;
  }
}

export function requirePerm(a: Actor, ...perms: Permission[]): void {
  for (const p of perms) {
    if (!a.perms.has(p)) {
      throw new ForbiddenException({
        error: 'PERMISSION_DENIED',
        message: `Bu amal uchun ruxsat yo‘q (${p})`,
        details: { permission: p },
      });
    }
  }
}

export function hasPerm(a: Actor, p: Permission): boolean {
  return a.perms.has(p);
}

export function assertWarehouse(a: Actor, ...warehouseIds: Array<string | null | undefined>): void {
  if (!a.warehouseIds) return;
  for (const w of warehouseIds) {
    if (w && !a.warehouseIds.includes(w)) {
      throw new ForbiddenException({
        error: 'WAREHOUSE_DENIED',
        message: 'Bu omborda ishlash huquqingiz yo‘q',
      });
    }
  }
}
