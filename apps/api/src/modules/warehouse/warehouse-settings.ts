import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';

import { WarehouseTenantDb } from './warehouse-db';

// =============================================================================
// Kompaniya sozlamalari (company_settings.data JSONB) — zod bilan, standart
// qiymatlar kodda (yangi sozlama qo'shilsa eski bazalar migratsiyasiz oladi).
// =============================================================================

export const DEFAULT_ISSUE_REASONS = [
  'Brak',
  'Yo‘qotish',
  'Muddati o‘tgan',
  'Ichki ehtiyoj',
  'Namuna / reklama',
  'Boshqa',
];
export const DEFAULT_EXPENSE_CATEGORIES = [
  'Ijara',
  'Ish haqi',
  'Kommunal',
  'Transport',
  'Soliq',
  'Bank xizmati',
  'Xo‘jalik',
  'Boshqa',
];

export const SettingsSchema = z.object({
  company_name: z.string().trim().max(160).default(''),
  legal_name: z.string().trim().max(200).default(''),
  inn: z.string().trim().max(20).default(''),
  address: z.string().trim().max(300).default(''),
  phone: z.string().trim().max(40).default(''),
  usd_rate: z.number().positive().max(1e7).default(12800),
  vat_rate: z.number().min(0).max(100).default(12),
  vat_included: z.boolean().default(true),
  require_shift: z.boolean().default(true),
  require_registered_device: z.boolean().default(false),
  allow_expired_sale: z.boolean().default(false),
  expiry_warn_days: z.number().int().min(1).max(365).default(30),
  dead_stock_days: z.number().int().min(7).max(730).default(90),
  price_spike_pct: z.number().min(1).max(500).default(20),
  safety_days: z.number().int().min(0).max(180).default(3),
  default_lead_days: z.number().int().min(0).max(365).default(7),
  default_warehouse_id: z.string().uuid().nullable().default(null),
  receipt_header: z.string().max(500).default(''),
  receipt_footer: z.string().max(500).default('Xaridingiz uchun rahmat!'),
  receipt_show_qr: z.boolean().default(true),
  issue_reasons: z.array(z.string().trim().min(1).max(60)).max(40).default(DEFAULT_ISSUE_REASONS),
  expense_categories: z
    .array(z.string().trim().min(1).max(60))
    .max(60)
    .default(DEFAULT_EXPENSE_CATEGORIES),
  telegram_bot_token: z.string().trim().max(120).default(''),
  telegram_chat_id: z.string().trim().max(40).default(''),
  telegram_daily: z.boolean().default(false),
  telegram_hour: z.number().int().min(0).max(23).default(21),
});
export type Settings = z.infer<typeof SettingsSchema>;

/** PATCH: faqat yuborilgan maydonlar (standart qiymat bilan to'ldirilmaydi). */
export const SettingsPatchSchema = z
  .object(
    Object.fromEntries(
      Object.entries(SettingsSchema.shape).map(([k, v]) => [
        k,
        (v as z.ZodDefault<z.ZodTypeAny>).removeDefault().optional(),
      ]),
    ) as { [K in keyof Settings]: z.ZodOptional<z.ZodType<Settings[K]>> },
  )
  .strict();

export function settingsFrom(raw: unknown): Settings {
  const r = SettingsSchema.safeParse(raw ?? {});
  if (r.success) return r.data;
  // Buzilgan maydon bo'lsa — faqat to'g'rilarini olamiz (sozlama hech qachon ilovani to'xtatmaydi).
  const out = SettingsSchema.parse({});
  const obj = (raw ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(out) as Array<keyof Settings>) {
    const one = SettingsSchema.shape[k].safeParse(obj[k]);
    if (one.success) (out as Record<string, unknown>)[k] = one.data;
  }
  return out;
}

/** Tashqariga (ko'pchilik xodimga) beriladigan qism — maxfiy kalitlarsiz. */
export function publicSettings(s: Settings) {
  const { telegram_bot_token, ...rest } = s;
  return { ...rest, telegram_configured: !!telegram_bot_token };
}

@Injectable()
export class WarehouseSettingsService {
  private readonly cache = new Map<string, { at: number; s: Settings; closed: string | null }>();

  constructor(private readonly db: WarehouseTenantDb) {}

  async get(tenantId: string): Promise<{ settings: Settings; closedThrough: string | null }> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < 5_000) return { settings: hit.s, closedThrough: hit.closed };
    const rows = await this.db.query<{ data: unknown; closed_through: string | null }>(
      tenantId,
      `SELECT data, to_char(closed_through, 'YYYY-MM-DD') AS closed_through FROM company_settings LIMIT 1`,
    );
    const s = settingsFrom(rows[0]?.data);
    const closed = rows[0]?.closed_through ?? null;
    this.cache.set(tenantId, { at: Date.now(), s, closed });
    return { settings: s, closedThrough: closed };
  }

  /** Tranzaksiya ichida (hujjat o'tkazishda davr qulfini aniq o'qish uchun). */
  async getInTx(c: PoolClient): Promise<{ settings: Settings; closedThrough: string | null }> {
    const r = await c.query<{ data: unknown; closed_through: string | null }>(
      `SELECT data, to_char(closed_through, 'YYYY-MM-DD') AS closed_through FROM company_settings LIMIT 1`,
    );
    return {
      settings: settingsFrom(r.rows[0]?.data),
      closedThrough: r.rows[0]?.closed_through ?? null,
    };
  }

  invalidate(tenantId: string) {
    this.cache.delete(tenantId);
  }
}
