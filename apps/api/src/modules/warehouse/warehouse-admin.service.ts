import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';

import { requirePerm, WarehouseAccessService, type Actor } from './warehouse-access';
import { auditEvent, parseInput, WarehouseTenantDb } from './warehouse-db';
import {
  ClosePeriodInput,
  DevicePatch,
  DeviceRegisterInput,
  DeviceSettingsSchema,
  RoleInput,
  RolePatch,
  UserInviteInput,
  UserPatch,
} from './warehouse-inputs';
import { tashkentToday } from './warehouse-posting';
import {
  codeToControlRole,
  PERMISSIONS,
  resolveAccess,
  SYSTEM_ROLE_BY_CODE,
  SYSTEM_ROLES,
} from './warehouse-rbac';
import { WAREHOUSE_SCHEMA_VERSION } from './warehouse-schema';
import {
  publicSettings,
  SettingsPatchSchema,
  settingsFrom,
  WarehouseSettingsService,
} from './warehouse-settings';
import { WarehouseService } from './warehouse.service';

// =============================================================================
// Boshqaruv: kontekst, xodimlar (RBAC), rollar, qurilmalar, sozlamalar, davr yopish.
// =============================================================================

@Injectable()
export class WarehouseAdminService {
  constructor(
    private readonly db: WarehouseTenantDb,
    private readonly warehouse: WarehouseService,
    private readonly access: WarehouseAccessService,
    private readonly settingsSvc: WarehouseSettingsService,
  ) {}

  async context(a: Actor, tenant: { id: string; name: string; slug: string }) {
    const { settings, closedThrough } = await this.settingsSvc.get(a.tenantId);
    let device = null;
    if (a.device) {
      const r = await this.db.query(
        a.tenantId,
        'SELECT id, name, kind, status, warehouse_id, settings FROM devices WHERE id = $1',
        [a.device.id],
      );
      if (r[0]) device = { ...r[0], settings: DeviceSettingsSchema.parse(r[0].settings ?? {}) };
    }
    return {
      tenant,
      user: { id: a.userId, full_name: a.fullName },
      role: a.controlRole,
      role_code: a.roleCode,
      role_name: a.roleName,
      permissions: [...a.perms],
      is_owner: a.isOwner,
      max_discount_pct: a.maxDiscountPct,
      warehouse_ids: a.warehouseIds,
      settings: publicSettings(settings),
      closed_through: closedThrough,
      device,
      today: tashkentToday(),
      schema_version: WAREHOUSE_SCHEMA_VERSION,
    };
  }

  permissionsCatalog() {
    return { permissions: PERMISSIONS, system_roles: SYSTEM_ROLES };
  }

  // ---------------------------------------------------------------------------
  // Rollar
  // ---------------------------------------------------------------------------
  async listRoles(a: Actor) {
    requirePerm(a, 'users.manage');
    const rows = await this.db.query<{
      id: string;
      code: string;
      name: string;
      description: string | null;
      is_system: boolean;
      permissions: string[];
      max_discount_pct: string;
      users: number;
    }>(
      a.tenantId,
      `SELECT r.*, (SELECT count(*)::int FROM warehouse_users u WHERE u.role_id = r.id) AS users
         FROM roles r ORDER BY r.is_system DESC, r.name`,
    );
    return rows.map((r) => {
      const sys = r.is_system ? SYSTEM_ROLE_BY_CODE.get(r.code) : undefined;
      return {
        ...r,
        description: r.description ?? sys?.description ?? null,
        permissions: sys ? [...sys.permissions] : r.permissions,
        max_discount_pct: sys ? sys.max_discount_pct : Number(r.max_discount_pct),
      };
    });
  }

  async saveRole(a: Actor, id: string | null, body: unknown) {
    requirePerm(a, 'users.manage');
    return this.db.tx(a.tenantId, async (c) => {
      let row;
      if (id) {
        const v = parseInput(RolePatch, body);
        const cur = await c.query<{ is_system: boolean }>(
          'SELECT is_system FROM roles WHERE id = $1',
          [id],
        );
        if (!cur.rows[0]) throw new NotFoundException('Rol topilmadi');
        if (cur.rows[0].is_system) {
          // Tizim roli — faqat nomi o'zgaradi (ruxsatlari kodda).
          if (v.permissions || v.max_discount_pct !== undefined) {
            throw new BadRequestException(
              'Tizim roli ruxsatlari o‘zgarmaydi — nusxa oling (yangi rol)',
            );
          }
        }
        const r = await c.query(
          `UPDATE roles SET name = COALESCE($2, name), description = COALESCE($3, description),
              permissions = COALESCE($4, permissions), max_discount_pct = COALESCE($5, max_discount_pct),
              updated_at = now() WHERE id = $1 RETURNING *`,
          [
            id,
            v.name ?? null,
            v.description ?? null,
            v.permissions ?? null,
            v.max_discount_pct ?? null,
          ],
        );
        row = r.rows[0];
      } else {
        const v = parseInput(RoleInput, body);
        if (SYSTEM_ROLE_BY_CODE.has(v.code))
          throw new ConflictException('Bu kod tizim roliga tegishli');
        try {
          const r = await c.query(
            `INSERT INTO roles (code, name, description, is_system, permissions, max_discount_pct)
             VALUES ($1, $2, $3, FALSE, $4, $5) RETURNING *`,
            [v.code, v.name, v.description ?? null, v.permissions, v.max_discount_pct],
          );
          row = r.rows[0];
        } catch (e) {
          if ((e as { code?: string }).code === '23505')
            throw new ConflictException('Bu kodli rol bor');
          throw e;
        }
      }
      await auditEvent(c, a.userId, id ? 'role.updated' : 'role.created', 'roles', row.id, row);
      this.access.invalidate(a.tenantId);
      return row;
    });
  }

  async deleteRole(a: Actor, id: string) {
    requirePerm(a, 'users.manage');
    return this.db.tx(a.tenantId, async (c) => {
      const r = await c.query<{ is_system: boolean; code: string }>(
        'SELECT is_system, code FROM roles WHERE id = $1',
        [id],
      );
      if (!r.rows[0]) throw new NotFoundException('Rol topilmadi');
      if (r.rows[0].is_system) throw new ForbiddenException('Tizim rolini o‘chirib bo‘lmaydi');
      const used = await c.query('SELECT 1 FROM warehouse_users WHERE role_id = $1 LIMIT 1', [id]);
      if (used.rowCount) throw new ConflictException('Bu rol xodimlarga biriktirilgan');
      await c.query('DELETE FROM roles WHERE id = $1', [id]);
      await auditEvent(c, a.userId, 'role.deleted', 'roles', id, { code: r.rows[0].code });
      this.access.invalidate(a.tenantId);
      return { ok: true };
    });
  }

  // ---------------------------------------------------------------------------
  // Xodimlar
  // ---------------------------------------------------------------------------
  async listUsers(a: Actor) {
    requirePerm(a, 'users.manage');
    const members = await this.warehouse.listMemberships(a.tenantId);
    const local = await this.db.query<{
      user_id: string;
      is_active: boolean;
      full_name: string | null;
      email: string | null;
      phone: string | null;
      warehouse_ids: string[] | null;
      role_id: string | null;
      role_code: string | null;
      role_name: string | null;
      is_system: boolean | null;
      permissions: string[] | null;
      max_discount_pct: string | null;
      created_at: string;
    }>(
      a.tenantId,
      `SELECT u.user_id, u.is_active, u.full_name, u.email, u.phone, u.warehouse_ids, u.role_id, u.created_at,
              r.code AS role_code, r.name AS role_name, r.is_system, r.permissions, r.max_discount_pct
         FROM warehouse_users u LEFT JOIN roles r ON r.id = u.role_id`,
    );
    const lm = new Map(local.map((l) => [l.user_id, l]));
    return members
      .map((m) => {
        const l = lm.get(m.user_id);
        const acc = resolveAccess(
          m.role,
          l?.role_id
            ? {
                id: l.role_id,
                code: l.role_code!,
                name: l.role_name!,
                is_system: !!l.is_system,
                permissions: l.permissions,
                max_discount_pct: l.max_discount_pct,
              }
            : null,
        );
        return {
          user_id: m.user_id,
          email: m.email ?? l?.email ?? null,
          full_name: l?.full_name ?? m.full_name ?? null,
          phone: l?.phone ?? null,
          control_role: m.role,
          status: m.status,
          is_active: m.status === 'ACTIVE' && (l?.is_active ?? true),
          is_owner: m.role === 'warehouse_owner',
          role_id: l?.role_id ?? null,
          role_code: acc.roleCode,
          role_name: acc.roleName,
          warehouse_ids: l?.warehouse_ids ?? null,
          created_at: l?.created_at ?? m.created_at,
        };
      })
      .sort(
        (x, y) =>
          Number(y.is_owner) - Number(x.is_owner) ||
          (x.full_name ?? x.email ?? '').localeCompare(y.full_name ?? y.email ?? ''),
      );
  }

  async inviteUser(a: Actor, body: unknown) {
    requirePerm(a, 'users.manage');
    const v = parseInput(UserInviteInput, body);
    const roles = await this.db.query<{ id: string; code: string; is_system: boolean }>(
      a.tenantId,
      'SELECT id, code, is_system FROM roles WHERE id = $1',
      [v.role_id],
    );
    const role = roles[0];
    if (!role) throw new BadRequestException('Rol topilmadi');
    if (role.code === 'owner')
      throw new ForbiddenException('Ega roli berilmaydi — egalik Super Admin orqali o‘tkaziladi');
    await this.assertWarehouses(a, v.warehouse_ids ?? null);
    let profile = await this.warehouse.findProfileByEmail(v.email);
    let created = false;
    if (!profile) {
      if (!v.password) {
        throw new NotFoundException({
          error: 'ACCOUNT_NOT_FOUND',
          message: `${v.email} — CLARY akkaunti yo‘q. Parol kiriting: akkaunt shu parol bilan yaratiladi.`,
        });
      }
      const id = await this.warehouse.createIdentity(v.email, v.password, v.full_name ?? null);
      profile = { id, full_name: v.full_name ?? null };
      created = true;
    }
    const members = await this.warehouse.listMemberships(a.tenantId);
    const existing = members.find((m) => m.user_id === profile!.id);
    if (existing?.role === 'warehouse_owner')
      throw new ConflictException('Bu foydalanuvchi — kompaniya egasi');
    await this.warehouse.upsertMembership(
      a.tenantId,
      profile.id,
      codeToControlRole(role.code),
      'ACTIVE',
    );
    await this.db.tx(a.tenantId, async (c) => {
      await c.query(
        `INSERT INTO warehouse_users (user_id, role, role_id, full_name, email, phone, warehouse_ids, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
         ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, role_id = EXCLUDED.role_id,
           full_name = COALESCE(EXCLUDED.full_name, warehouse_users.full_name), email = EXCLUDED.email,
           phone = COALESCE(EXCLUDED.phone, warehouse_users.phone), warehouse_ids = EXCLUDED.warehouse_ids,
           is_active = TRUE, updated_at = now()`,
        [
          profile!.id,
          codeToControlRole(role.code),
          role.id,
          v.full_name ?? profile!.full_name ?? null,
          v.email,
          v.phone ?? null,
          v.warehouse_ids?.length ? v.warehouse_ids : null,
        ],
      );
      await auditEvent(c, a.userId, 'user.invited', 'warehouse_users', profile!.id, {
        email: v.email,
        role: role.code,
        account_created: created,
      });
    });
    this.access.invalidate(a.tenantId);
    return { user_id: profile.id, account_created: created };
  }

  private async assertWarehouses(a: Actor, ids: string[] | null) {
    if (!ids?.length) return;
    const r = await this.db.query<{ id: string }>(
      a.tenantId,
      'SELECT id FROM warehouses WHERE id = ANY($1::uuid[])',
      [ids],
    );
    if (r.length !== new Set(ids).size) throw new BadRequestException('Ombor topilmadi');
  }

  async updateUser(a: Actor, userId: string, body: unknown) {
    requirePerm(a, 'users.manage');
    const v = parseInput(UserPatch, body);
    if (userId === a.userId && (v.is_active === false || v.role_id)) {
      throw new ForbiddenException('O‘z rolingiz/holatingizni o‘zgartira olmaysiz');
    }
    const members = await this.warehouse.listMemberships(a.tenantId);
    const m = members.find((x) => x.user_id === userId);
    if (!m) throw new NotFoundException('Xodim topilmadi');
    if (m.role === 'warehouse_owner') throw new ForbiddenException('Ega o‘zgartirilmaydi');
    await this.assertWarehouses(a, v.warehouse_ids ?? null);
    let controlRole = m.role;
    if (v.role_id) {
      const r = await this.db.query<{ code: string }>(
        a.tenantId,
        'SELECT code FROM roles WHERE id = $1',
        [v.role_id],
      );
      if (!r[0]) throw new BadRequestException('Rol topilmadi');
      if (r[0].code === 'owner') throw new ForbiddenException('Ega roli berilmaydi');
      controlRole = codeToControlRole(r[0].code);
    }
    const status =
      v.is_active === false
        ? 'SUSPENDED'
        : v.is_active === true
          ? 'ACTIVE'
          : (m.status as 'ACTIVE' | 'SUSPENDED');
    if (controlRole !== m.role || status !== m.status) {
      await this.warehouse.upsertMembership(a.tenantId, userId, controlRole, status);
    }
    await this.db.tx(a.tenantId, async (c) => {
      await c.query(
        `INSERT INTO warehouse_users (user_id, role) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING`,
        [userId, controlRole],
      );
      await c.query(
        `UPDATE warehouse_users SET role = $2,
            role_id = CASE WHEN $3::boolean THEN $4::uuid ELSE role_id END,
            warehouse_ids = CASE WHEN $5::boolean THEN $6::uuid[] ELSE warehouse_ids END,
            is_active = COALESCE($7, is_active), full_name = COALESCE($8, full_name), phone = COALESCE($9, phone),
            updated_at = now()
          WHERE user_id = $1`,
        [
          userId,
          controlRole,
          v.role_id !== undefined,
          v.role_id ?? null,
          v.warehouse_ids !== undefined,
          v.warehouse_ids?.length ? v.warehouse_ids : null,
          v.is_active ?? null,
          v.full_name ?? null,
          v.phone ?? null,
        ],
      );
      await auditEvent(c, a.userId, 'user.updated', 'warehouse_users', userId, v);
    });
    this.access.invalidate(a.tenantId);
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // Qurilmalar
  // ---------------------------------------------------------------------------
  async listDevices(a: Actor) {
    requirePerm(a, 'devices.manage');
    return this.db.query(
      a.tenantId,
      `SELECT d.id, d.name, d.kind, d.status, d.warehouse_id, w.name AS warehouse_name, d.settings, d.platform,
              d.last_seen_at, u.full_name AS last_user_name, d.created_at
         FROM devices d LEFT JOIN warehouses w ON w.id = d.warehouse_id
         LEFT JOIN warehouse_users u ON u.user_id = d.last_user_id
        ORDER BY d.status = 'active' DESC, d.last_seen_at DESC NULLS LAST`,
    );
  }

  /** Har qanday xodim o'z qurilmasini ro'yxatga oladi; tasdiqlashni admin qiladi. */
  async registerDevice(a: Actor, body: unknown, userAgent: string | null) {
    const v = parseInput(DeviceRegisterInput, body);
    return this.db.tx(a.tenantId, async (c) => {
      const ex = await c.query(
        'SELECT id, name, kind, status, warehouse_id, settings FROM devices WHERE device_key = $1',
        [v.device_key],
      );
      if (ex.rows[0])
        return { ...ex.rows[0], settings: DeviceSettingsSchema.parse(ex.rows[0].settings ?? {}) };
      const auto = a.isOwner || a.perms.has('devices.manage');
      const r = await c.query(
        `INSERT INTO devices (device_key, name, kind, status, platform, user_agent, created_by, last_seen_at, last_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $7) RETURNING id, name, kind, status, warehouse_id, settings`,
        [
          v.device_key,
          v.name,
          v.kind,
          auto ? 'active' : 'pending',
          v.platform ?? null,
          userAgent?.slice(0, 300) ?? null,
          a.userId,
        ],
      );
      await auditEvent(c, a.userId, 'device.registered', 'devices', r.rows[0].id, {
        name: v.name,
        kind: v.kind,
      });
      return { ...r.rows[0], settings: DeviceSettingsSchema.parse({}) };
    });
  }

  async updateDevice(a: Actor, id: string, body: unknown) {
    const v = parseInput(DevicePatch, body);
    // O'z qurilmasining printer sozlamasini xodim o'zi ham saqlay oladi (kassada sozlash).
    const own = a.device?.id === id && Object.keys(v).every((k) => k === 'settings');
    if (!own) requirePerm(a, 'devices.manage');
    return this.db.tx(a.tenantId, async (c) => {
      const r = await c.query(
        `UPDATE devices SET name = COALESCE($2, name), kind = COALESCE($3, kind), status = COALESCE($4, status),
            warehouse_id = CASE WHEN $5::boolean THEN $6::uuid ELSE warehouse_id END,
            settings = COALESCE($7::jsonb, settings), updated_at = now()
          WHERE id = $1 RETURNING id, name, kind, status, warehouse_id, settings`,
        [
          id,
          v.name ?? null,
          v.kind ?? null,
          v.status ?? null,
          v.warehouse_id !== undefined,
          v.warehouse_id ?? null,
          v.settings ? JSON.stringify(v.settings) : null,
        ],
      );
      if (!r.rows[0]) throw new NotFoundException('Qurilma topilmadi');
      await auditEvent(c, a.userId, 'device.updated', 'devices', id, v);
      return { ...r.rows[0], settings: DeviceSettingsSchema.parse(r.rows[0].settings ?? {}) };
    });
  }

  async deleteDevice(a: Actor, id: string) {
    requirePerm(a, 'devices.manage');
    return this.db.tx(a.tenantId, async (c) => {
      const used = await c.query(
        'SELECT 1 FROM stock_documents WHERE device_id = $1 UNION ALL SELECT 1 FROM cash_shifts WHERE device_id = $1 LIMIT 1',
        [id],
      );
      if (used.rowCount) {
        await c.query(`UPDATE devices SET status = 'blocked', updated_at = now() WHERE id = $1`, [
          id,
        ]);
        return { ok: true, blocked: true };
      }
      await c.query('DELETE FROM devices WHERE id = $1', [id]);
      await auditEvent(c, a.userId, 'device.deleted', 'devices', id, {});
      return { ok: true, blocked: false };
    });
  }

  // ---------------------------------------------------------------------------
  // Sozlamalar, davr yopish, audit
  // ---------------------------------------------------------------------------
  async getSettings(a: Actor) {
    requirePerm(a, 'settings.manage');
    const { settings, closedThrough } = await this.settingsSvc.get(a.tenantId);
    return {
      ...settings,
      telegram_bot_token: settings.telegram_bot_token
        ? '••••' + settings.telegram_bot_token.slice(-4)
        : '',
      closed_through: closedThrough,
    };
  }

  async patchSettings(a: Actor, body: unknown) {
    requirePerm(a, 'settings.manage');
    const v = parseInput(SettingsPatchSchema, body) as Record<string, unknown>;
    if (typeof v.telegram_bot_token === 'string' && v.telegram_bot_token.startsWith('••••'))
      delete v.telegram_bot_token;
    return this.db.tx(a.tenantId, async (c) => {
      const cur = await c.query<{ data: unknown }>('SELECT data FROM company_settings FOR UPDATE');
      const merged = settingsFrom({ ...((cur.rows[0]?.data as object) ?? {}), ...v });
      await c.query('UPDATE company_settings SET data = $1, updated_at = now(), updated_by = $2', [
        JSON.stringify(merged),
        a.userId,
      ]);
      const { telegram_bot_token: _t, ...safe } = v;
      await auditEvent(c, a.userId, 'settings.updated', 'company_settings', null, safe);
      this.settingsSvc.invalidate(a.tenantId);
      this.access.invalidate(a.tenantId);
      return publicSettings(merged);
    });
  }

  async closePeriod(a: Actor, body: unknown) {
    requirePerm(a, 'period.close');
    const v = parseInput(ClosePeriodInput, body);
    if (v.through && v.through >= tashkentToday()) {
      throw new BadRequestException('Faqat o‘tgan kunlarni yopish mumkin');
    }
    return this.db.tx(a.tenantId, async (c) => {
      if (v.through) {
        const open = await c.query<{ number: string }>(
          `SELECT number FROM stock_documents WHERE status IN ('draft', 'reserved', 'in_transit') AND doc_date <= $1 LIMIT 5`,
          [v.through],
        );
        if (open.rows.length) {
          throw new ConflictException({
            error: 'OPEN_DOCUMENTS',
            message: `Davrda yakunlanmagan hujjatlar bor: ${open.rows.map((r) => r.number).join(', ')}`,
          });
        }
      }
      await c.query(
        'UPDATE company_settings SET closed_through = $1, updated_at = now(), updated_by = $2',
        [v.through, a.userId],
      );
      await auditEvent(
        c,
        a.userId,
        v.through ? 'period.closed' : 'period.reopened',
        'company_settings',
        null,
        v,
      );
      this.settingsSvc.invalidate(a.tenantId);
      return { closed_through: v.through };
    });
  }

  async audit(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'audit.view');
    const f = z
      .object({
        entity: z.string().max(60).optional(),
        entity_id: z.string().uuid().optional(),
        actor: z.string().uuid().optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(query);
    return this.db.query(
      a.tenantId,
      `SELECT e.id, e.action, e.entity_type, e.entity_id, e.after_data, e.created_at, e.actor_user_id,
              u.full_name AS actor_name, u.email AS actor_email
         FROM warehouse_audit_events e LEFT JOIN warehouse_users u ON u.user_id = e.actor_user_id
        WHERE ($1::text IS NULL OR e.entity_type = $1) AND ($2::uuid IS NULL OR e.entity_id = $2)
          AND ($3::uuid IS NULL OR e.actor_user_id = $3)
        ORDER BY e.created_at DESC LIMIT $4 OFFSET $5`,
      [f.entity ?? null, f.entity_id ?? null, f.actor ?? null, f.limit, f.offset],
    );
  }
}
