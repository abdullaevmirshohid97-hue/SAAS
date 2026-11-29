import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { SupabaseService } from '../../common/services/supabase.service';
import { NotificationsService } from '../notifications/notifications.service';
import { addDays, tashkentDate } from '../../common/tashkent-range';

@Injectable()
export class AdminExtrasService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly notifications: NotificationsService,
  ) {}

  private sb() {
    return this.supabase.admin();
  }

  // ── Portal users (axoli) ──────────────────────────────────────────────────

  async listPortalUsers(params: { q?: string; city?: string; suspended?: boolean; page?: number }) {
    const limit = 50;
    const offset = ((params.page ?? 1) - 1) * limit;
    let q = this.sb()
      .from('portal_users')
      .select(
        'id,full_name,phone,email,city,region,country,is_active,is_suspended,created_at,last_sign_in_at',
        { count: 'exact' },
      )
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (params.q)
      q = q.or(`full_name.ilike.%${params.q}%,phone.ilike.%${params.q}%,email.ilike.%${params.q}%`);
    if (params.city) q = q.eq('city', params.city);
    if (params.suspended !== undefined) q = q.eq('is_suspended', params.suspended);

    const { data, count, error } = await q;
    if (error) throw new BadRequestException(error.message);
    return { data: data ?? [], total: count ?? 0 };
  }

  async getPortalUser(id: string) {
    const { data: user } = await this.sb()
      .from('portal_users')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!user) throw new NotFoundException();

    const [bookings, nurseReqs, stats] = await Promise.all([
      this.sb()
        .from('online_queue_bookings')
        .select('id,status,created_at,clinic:clinics(name),slot:online_queue_slots(starts_at)')
        .eq('portal_user_id', id)
        .order('created_at', { ascending: false })
        .limit(20),
      this.sb()
        .from('home_nurse_requests')
        .select('id,status,service,created_at,clinic:clinics(name)')
        .eq('portal_user_id', id)
        .order('created_at', { ascending: false })
        .limit(20),
      this.sb()
        .from('clinic_reviews')
        .select('id,rating,clinic:clinics(name),created_at')
        .eq('portal_user_id', id)
        .limit(10),
    ]);

    return {
      user,
      bookings: bookings.data ?? [],
      nurse_requests: nurseReqs.data ?? [],
      reviews: stats.data ?? [],
    };
  }

  async suspendPortalUser(id: string, reason: string) {
    const { data, error } = await this.sb()
      .from('portal_users')
      .update({ is_suspended: true, suspension_reason: reason })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async unsuspendPortalUser(id: string) {
    const { data, error } = await this.sb()
      .from('portal_users')
      .update({ is_suspended: false, suspension_reason: null })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async portalUserStats() {
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const [total, newThisWeek, byCity, bookingsTotal, nurseTotal] = await Promise.all([
      this.sb()
        .from('portal_users')
        .select('*', { count: 'exact', head: true })
        .is('deleted_at', null),
      this.sb()
        .from('portal_users')
        .select('*', { count: 'exact', head: true })
        .gte('created_at', weekAgo),
      this.sb().from('portal_users').select('city').is('deleted_at', null).not('city', 'is', null),
      this.sb().from('online_queue_bookings').select('*', { count: 'exact', head: true }),
      this.sb().from('home_nurse_requests').select('*', { count: 'exact', head: true }),
    ]);

    const cityCounts: Record<string, number> = {};
    for (const u of (byCity.data ?? []) as Array<{ city: string }>) {
      cityCounts[u.city] = (cityCounts[u.city] ?? 0) + 1;
    }
    const topCities = Object.entries(cityCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([city, count]) => ({ city, count }));

    return {
      total: total.count ?? 0,
      new_this_week: newThisWeek.count ?? 0,
      bookings_total: bookingsTotal.count ?? 0,
      nurse_requests_total: nurseTotal.count ?? 0,
      top_cities: topCities,
    };
  }

  // ── Feature flags ─────────────────────────────────────────────────────────

  async listFeatureFlags(clinicId?: string) {
    let q = this.sb()
      .from('clinic_features')
      .select('clinic_id,feature,enabled,reason,enabled_at,enabled_by,clinic:clinics(id,name)');
    if (clinicId) q = q.eq('clinic_id', clinicId);
    const { data, error } = await q;
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  async setFeatureFlag(
    clinicId: string,
    feature: string,
    enabled: boolean,
    reason: string,
    adminId: string,
  ) {
    const { data, error } = await this.sb()
      .from('clinic_features')
      .upsert(
        {
          clinic_id: clinicId,
          feature,
          enabled,
          reason,
          enabled_at: enabled ? new Date().toISOString() : null,
          enabled_by: adminId,
        },
        { onConflict: 'clinic_id,feature' },
      )
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async bulkSetFeatureFlag(
    clinicIds: string[],
    feature: string,
    enabled: boolean,
    adminId: string,
  ) {
    const rows = clinicIds.map((cid) => ({
      clinic_id: cid,
      feature,
      enabled,
      enabled_at: enabled ? new Date().toISOString() : null,
      enabled_by: adminId,
    }));
    const { error } = await this.sb()
      .from('clinic_features')
      .upsert(rows, { onConflict: 'clinic_id,feature' });
    if (error) throw new BadRequestException(error.message);
    return { updated: clinicIds.length };
  }

  // ── Moderation ────────────────────────────────────────────────────────────

  async listWebProfiles(params: { published?: boolean; page?: number }) {
    const limit = 30;
    const offset = ((params.page ?? 1) - 1) * limit;
    let q = this.sb()
      .from('clinic_web_profiles')
      .select('*,clinic:clinics(id,name,city,logo_url)', { count: 'exact' })
      .order('updated_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (params.published !== undefined) q = q.eq('is_published', params.published);
    const { data, count, error } = await q;
    if (error) throw new BadRequestException(error.message);
    return { data: data ?? [], total: count ?? 0 };
  }

  async moderateWebProfile(clinicId: string, action: 'publish' | 'unpublish') {
    const { data, error } = await this.sb()
      .from('clinic_web_profiles')
      .update({ is_published: action === 'publish' })
      .eq('clinic_id', clinicId)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async listReviewsForModeration(params: { hidden?: boolean; page?: number }) {
    const limit = 50;
    const offset = ((params.page ?? 1) - 1) * limit;
    let q = this.sb()
      .from('clinic_reviews')
      .select(
        'id,rating,comment,helpful_count,is_hidden,is_verified,created_at,clinic:clinics(id,name)',
        { count: 'exact' },
      )
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (params.hidden !== undefined) q = q.eq('is_hidden', params.hidden);
    const { data, count, error } = await q;
    if (error) throw new BadRequestException(error.message);
    return { data: data ?? [], total: count ?? 0 };
  }

  async moderateReview(reviewId: string, hidden: boolean) {
    const { data, error } = await this.sb()
      .from('clinic_reviews')
      .update({ is_hidden: hidden })
      .eq('id', reviewId)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // ── Plan management ───────────────────────────────────────────────────────

  async changePlan(clinicId: string, plan: string, adminId: string) {
    // DB enum subscription_plan: demo / 25pro / 50pro / 120pro
    const validPlans = ['demo', '25pro', '50pro', '120pro'];
    if (!validPlans.includes(plan)) throw new BadRequestException('Invalid plan');

    const { data, error } = await this.sb()
      .from('clinics')
      .update({ current_plan: plan })
      .eq('id', clinicId)
      .select('id,name,current_plan')
      .single();

    if (error) throw new BadRequestException(error.message);

    // Log the action
    await this.sb()
      .from('platform_payments')
      .insert({
        clinic_id: clinicId,
        amount_usd_cents: 0,
        status: 'admin_override',
        notes: `Plan changed to ${plan} by admin ${adminId}`,
      })
      .then(() => {});

    return data;
  }

  // Multi-month chegirma: 3 oy −5%, 6 oy −10%, 12 oy −20%
  private monthDiscount(months: number): number {
    if (months >= 12) return 0.2;
    if (months >= 6) return 0.1;
    if (months >= 3) return 0.05;
    return 0;
  }

  // Super admin bank transfer uchun obunani qo'lda faollashtiradi.
  async activateSubscription(clinicId: string, months: number, adminId: string) {
    // billing_code + joriy tarif narxini olamiz
    const { data: clinic, error: cErr } = await this.sb()
      .from('clinics')
      .select('billing_code, current_plan')
      .eq('id', clinicId)
      .single();
    if (cErr || !clinic?.billing_code) {
      throw new BadRequestException('Klinika billing_code topilmadi');
    }

    // Tarif narxi (chegirmali summa hisobi uchun)
    const { data: plan } = await this.sb()
      .from('plans')
      .select('price_usd_cents')
      .eq('code', clinic.current_plan)
      .maybeSingle();
    const monthlyCents = (plan?.price_usd_cents as number) ?? 0;
    const discount = this.monthDiscount(months);
    const totalCents = Math.round(monthlyCents * months * (1 - discount));

    const { data, error } = await this.sb()
      .rpc('activate_subscription', {
        p_billing_code: clinic.billing_code,
        p_months: months,
      })
      .single();
    if (error) throw new BadRequestException(error.message);

    await this.sb()
      .from('platform_payments')
      .insert({
        clinic_id: clinicId,
        amount_usd_cents: totalCents,
        status: 'admin_activation',
        notes:
          `Subscription activated: ${months} oy` +
          (discount > 0 ? ` (−${discount * 100}% chegirma)` : '') +
          ` = $${(totalCents / 100).toFixed(2)} by admin ${adminId}`,
      })
      .then(() => {});

    return { ...(data as object), months, discount, total_usd_cents: totalCents };
  }

  // ── System health ─────────────────────────────────────────────────────────

  async getSystemHealth() {
    const now = Date.now();
    const checks: Record<
      string,
      { status: 'ok' | 'warn' | 'error'; latency_ms?: number; detail?: string }
    > = {};

    // DB ping
    const dbStart = Date.now();
    try {
      await this.sb().from('clinics').select('id', { count: 'exact', head: true }).limit(1);
      checks.database = { status: 'ok', latency_ms: Date.now() - dbStart };
    } catch (e) {
      checks.database = { status: 'error', detail: String(e) };
    }

    // Counts for health overview
    const hourAgo = new Date(Date.now() - 3600000).toISOString();
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const [clinics, portals, failedNotif, reviews, bookings, activity] = await Promise.all([
      this.sb()
        .from('clinics')
        .select('*', { count: 'exact', head: true })
        .is('deleted_at', null)
        .eq('is_active', true),
      this.sb()
        .from('portal_users')
        .select('*', { count: 'exact', head: true })
        .is('deleted_at', null),
      // Oxirgi 24 soatda yetkazilmagan SMS/email/Telegram xabarlar
      this.sb()
        .from('notifications_outbox')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'failed')
        .gte('created_at', dayAgo),
      this.sb()
        .from('clinic_reviews')
        .select('*', { count: 'exact', head: true })
        .eq('is_hidden', false),
      this.sb()
        .from('online_queue_bookings')
        .select('*', { count: 'exact', head: true })
        .in('status', ['pending', 'confirmed']),
      // Klinikalardagi faollik (oxirgi soat) — activity_journal
      this.sb()
        .from('activity_journal')
        .select('*', { count: 'exact', head: true })
        .gte('created_at', hourAgo),
    ]);
    if ((failedNotif.count ?? 0) > 0) {
      checks.notifications = {
        status: 'warn',
        detail: `${failedNotif.count} ta xabar 24 soatda yetkazilmadi`,
      };
    } else {
      checks.notifications = { status: 'ok' };
    }

    return {
      timestamp: new Date().toISOString(),
      uptime_check: Date.now() - now < 5000 ? 'ok' : 'slow',
      checks,
      counts: {
        active_clinics: clinics.count ?? 0,
        portal_users: portals.count ?? 0,
        failed_notifications_24h: failedNotif.count ?? 0,
        live_reviews: reviews.count ?? 0,
        active_bookings: bookings.count ?? 0,
        activity_1h: activity.count ?? 0,
      },
    };
  }

  // ── Broadcast messaging ───────────────────────────────────────────────────

  async sendBroadcast(params: {
    target: 'all_clinics' | 'by_plan' | 'by_city' | 'specific';
    plan?: string;
    city?: string;
    clinic_ids?: string[];
    subject: string;
    body: string;
    channel: 'in_app' | 'email';
    sender_id: string;
  }) {
    // Resolve target clinic IDs
    let clinicIds: string[] = [];

    if (params.target === 'all_clinics') {
      const { data } = await this.sb()
        .from('clinics')
        .select('id')
        .is('deleted_at', null)
        .eq('is_active', true)
        .eq('is_demo', false); // lidlar uchun 24 soatlik demo klinikalar emas
      clinicIds = (data ?? []).map((c: { id: string }) => c.id);
    } else if (params.target === 'by_plan' && params.plan) {
      const { data } = await this.sb()
        .from('clinics')
        .select('id')
        .eq('current_plan', params.plan)
        .is('deleted_at', null);
      clinicIds = (data ?? []).map((c: { id: string }) => c.id);
    } else if (params.target === 'by_city' && params.city) {
      const { data } = await this.sb()
        .from('clinics')
        .select('id')
        .eq('city', params.city)
        .is('deleted_at', null)
        .eq('is_demo', false);
      clinicIds = (data ?? []).map((c: { id: string }) => c.id);
    } else if (params.target === 'specific' && params.clinic_ids?.length) {
      clinicIds = params.clinic_ids;
    }

    if (clinicIds.length === 0) throw new BadRequestException('Maqsad klinikalar topilmadi');

    // Yetkazish — klinika e'loni (clinic_announcements): klinikadagi har bir
    // xodim ilovaga kirganda oynada ko'radi va "Tanishdim" bosguncha turadi.
    // (Avval xabar platform_payments'ga yozilib, hech kimga yetkazilmas edi.)
    const ids = [...new Set(clinicIds)];
    let delivered = 0;
    let firstId: string | null = null;
    for (let i = 0; i < ids.length; i += 500) {
      const { data, error } = await this.sb()
        .from('clinic_announcements')
        .insert(
          ids.slice(i, i + 500).map((clinic_id) => ({
            clinic_id,
            title: params.subject,
            body: params.body,
            requires_ack: true,
            created_by: params.sender_id,
          })),
        )
        .select('id');
      if (error) throw new BadRequestException(error.message);
      delivered += (data ?? []).length;
      firstId ??= (data?.[0] as { id: string } | undefined)?.id ?? null;
    }

    return {
      broadcast_id: firstId,
      target_count: delivered,
      channel: 'in_app',
      status: 'delivered',
    };
  }

  // ── Enhanced tenant detail ────────────────────────────────────────────────

  async getTenantDetail(id: string) {
    const [clinic, profiles, subs, revenue, webProfile, reviews] = await Promise.all([
      this.sb().from('clinics').select('*').eq('id', id).maybeSingle(),
      this.sb()
        .from('profiles')
        .select('id,full_name,email,role,is_active,last_sign_in_at,created_at')
        .eq('clinic_id', id)
        .order('role'),
      this.sb()
        .from('subscriptions')
        .select('*')
        .eq('clinic_id', id)
        .order('created_at', { ascending: false })
        .limit(5),
      // Kunlik tushum view'i (≤30 qator): kassa asosida, qarzsiz, vozvrat
      // ayirilgan; xom tranzaksiyalar 1000 tadan keyin kesilardi
      this.sb()
        .from('daily_revenue_view')
        .select('revenue_uzs')
        .eq('clinic_id', id)
        .gte('day', addDays(tashkentDate(), -29)),
      this.sb().from('clinic_web_profiles').select('*').eq('clinic_id', id).maybeSingle(),
      this.sb().from('clinic_rating_summary').select('*').eq('clinic_id', id).maybeSingle(),
    ]);

    if (!clinic.data) throw new NotFoundException('Klinika topilmadi');

    const revenue30d = (revenue.data ?? []).reduce(
      (s: number, t: { revenue_uzs: number }) => s + Number(t.revenue_uzs ?? 0),
      0,
    );

    const [apptCount, bookingCount] = await Promise.all([
      this.sb()
        .from('appointments')
        .select('*', { count: 'exact', head: true })
        .eq('clinic_id', id),
      this.sb()
        .from('online_queue_bookings')
        .select('*', { count: 'exact', head: true })
        .eq('clinic_id', id),
    ]);

    return {
      clinic: clinic.data,
      profiles: profiles.data ?? [],
      subscriptions: subs.data ?? [],
      revenue_30d: revenue30d,
      web_profile: webProfile.data,
      rating: reviews.data,
      stats: {
        appointments_total: apptCount.count ?? 0,
        bookings_total: bookingCount.count ?? 0,
        staff_count: (profiles.data ?? []).length,
      },
    };
  }

  // ── Subscriptions overview ────────────────────────────────────────────────

  async subscriptionsOverview() {
    const sb = this.sb();
    const now = new Date();
    const in7d = new Date(now.getTime() + 7 * 86_400_000).toISOString();

    const { data: clinics, error } = await sb
      .from('clinics')
      .select(
        'id, name, slug, current_plan, subscription_status, trial_ends_at, subscription_ends_at, is_suspended, created_at',
      )
      .is('deleted_at', null) // arxivlangan (soft-delete) klinikalar ko'rsatilmaydi
      .order('created_at', { ascending: false });
    if (error) throw new BadRequestException(error.message);

    const list = clinics ?? [];
    const byStatus: Record<string, number> = {};
    const byPlan: Record<string, number> = {};
    let trialActive = 0;
    let trialExpiringSoon = 0;
    let suspended = 0;
    let activePaying = 0;

    for (const c of list as Array<{
      current_plan: string | null;
      subscription_status: string | null;
      trial_ends_at: string | null;
      is_suspended: boolean;
    }>) {
      const status = c.subscription_status ?? 'unknown';
      const plan = c.current_plan ?? 'none';
      byStatus[status] = (byStatus[status] ?? 0) + 1;
      byPlan[plan] = (byPlan[plan] ?? 0) + 1;
      if (c.is_suspended) suspended++;
      if (status === 'trialing') {
        trialActive++;
        if (c.trial_ends_at && c.trial_ends_at < in7d) trialExpiringSoon++;
      }
      if (status === 'active' && !c.is_suspended) activePaying++;
    }

    // Plan revenue (rough MRR using plan list). Narx so'mda — plans.price_uzs.
    const { data: plans } = await sb.from('plans').select('code, price_uzs');
    const priceByCode = Object.fromEntries(
      ((plans ?? []) as Array<{ code: string; price_uzs: number }>).map((p) => [
        p.code,
        Number(p.price_uzs ?? 0),
      ]),
    );
    let mrr = 0;
    for (const c of list as Array<{
      subscription_status: string | null;
      current_plan: string | null;
    }>) {
      if (c.subscription_status === 'active' && c.current_plan) {
        mrr += priceByCode[c.current_plan] ?? 0;
      }
    }

    return {
      totals: {
        clinics: list.length,
        active_paying: activePaying,
        trial_active: trialActive,
        trial_expiring_soon: trialExpiringSoon,
        suspended,
        mrr_uzs: mrr,
        arr_uzs: mrr * 12,
      },
      by_status: byStatus,
      by_plan: byPlan,
      clinics: list,
    };
  }

  // ── Notifications outbox log ──────────────────────────────────────────────

  async notificationsLog(params: { channel?: string; status?: string; days?: number }) {
    const sb = this.sb();
    const since = new Date(Date.now() - (params.days ?? 7) * 86_400_000).toISOString();
    let q = sb
      .from('notifications_outbox')
      .select(
        'id, clinic_id, channel, recipient, subject, body, status, sent_at, last_error, created_at, clinic:clinics(id, name)',
      )
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(500);
    if (params.channel) q = q.eq('channel', params.channel);
    if (params.status) q = q.eq('status', params.status);
    // Ustun nomi xato bo'lgani uchun (error_message) jurnal doim bo'sh chiqardi —
    // endi xato yashirilmaydi.
    const { data, error } = await q;
    if (error) throw new BadRequestException(error.message);
    const items = ((data ?? []) as Array<Record<string, unknown>>).map(({ last_error, ...r }) => ({
      ...r,
      error_message: (last_error as string | null) ?? null,
    }));
    const stats = items.reduce(
      (acc, r) => {
        acc.total++;
        const s = (r as { status?: string }).status;
        if (s === 'sent') acc.sent++;
        else if (s === 'failed') acc.failed++;
        else acc.queued++;
        return acc;
      },
      { total: 0, sent: 0, failed: 0, queued: 0 },
    );
    return { items, stats };
  }

  /** Yetkazilmagan SMS / Telegram xabarini qayta yuborish (klinika provayderi orqali). */
  async resendNotification(id: string) {
    const { data, error } = await this.sb()
      .from('notifications_outbox')
      .select('id, clinic_id, channel, status')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new NotFoundException('Xabar topilmadi');
    const row = data as { id: string; clinic_id: string; channel: string; status: string };
    if (row.status === 'sent') throw new BadRequestException('Xabar allaqachon yetkazilgan');
    if (row.channel !== 'sms' && row.channel !== 'telegram') {
      throw new BadRequestException('Faqat SMS va Telegram xabarlarini qayta yuborish mumkin');
    }
    const r = await this.notifications.retry(row.clinic_id, row.id);
    if (!r.ok) throw new BadRequestException('Qayta yuborib bo‘lmadi');
    return { ok: true };
  }

  // ── Sayt lidlari (leads jadvali — footer obuna, exit-intent) ──────────────
  // sales_leads (contact/demo formalar)dan farqli jadval; ilgari admin UI'da
  // umuman ko'rinmas edi.

  async listSiteLeads(params: { status?: string; source?: string; q?: string; limit?: number }) {
    let q = this.sb()
      .from('leads')
      .select(
        'id, name, phone, email, clinic_name, message, source, status, notes, utm_source, utm_campaign, created_at',
        { count: 'exact' },
      )
      .order('created_at', { ascending: false })
      .limit(Math.min(params.limit ?? 100, 500));
    if (params.status) q = q.eq('status', params.status);
    if (params.source) q = q.eq('source', params.source);
    if (params.q)
      q = q.or(
        `name.ilike.%${params.q}%,phone.ilike.%${params.q}%,email.ilike.%${params.q}%,clinic_name.ilike.%${params.q}%`,
      );
    const { data, count, error } = await q;
    if (error) throw new BadRequestException(error.message);
    return { data: data ?? [], total: count ?? 0 };
  }

  /** Sayt lidlarini (footer/exit-intent) BUTUNLAY o'chirish. */
  async deleteSiteLeads(ids: string[]) {
    const { data, error } = await this.sb().from('leads').delete().in('id', ids).select('id');
    if (error) throw new BadRequestException(error.message);
    return { deleted: (data ?? []).length };
  }

  async updateSiteLead(id: string, patch: { status?: string; notes?: string }) {
    const upd: Record<string, unknown> = {};
    if (patch.status !== undefined) upd.status = patch.status;
    if (patch.notes !== undefined) upd.notes = patch.notes;
    if (Object.keys(upd).length === 0) throw new BadRequestException("Hech narsa o'zgartirilmadi");
    const { data, error } = await this.sb()
      .from('leads')
      .update(upd)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // ── Newsletter obunachilari ────────────────────────────────────────────────

  async listNewsletter() {
    const { data, error } = await this.sb()
      .from('newsletter_subscriptions')
      .select('id, email, locale, source, subscribed_at, unsubscribed_at')
      .order('subscribed_at', { ascending: false })
      .limit(2000);
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  /** CSV eksport — email, locale, source, subscribed_at. */
  async newsletterCsv(): Promise<string> {
    const rows = (await this.listNewsletter()) as Array<{
      email: string;
      locale: string | null;
      source: string | null;
      subscribed_at: string;
      unsubscribed_at: string | null;
    }>;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = 'email,locale,source,subscribed_at,unsubscribed_at';
    const lines = rows.map((r) =>
      [r.email, r.locale, r.source, r.subscribed_at, r.unsubscribed_at].map(esc).join(','),
    );
    return [header, ...lines].join('\n');
  }

  // ── Admin amallar auditi (admin_actions) ──────────────────────────────────

  async listAdminActions(params: { days?: number; limit?: number }) {
    const since = new Date(Date.now() - (params.days ?? 30) * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await this.sb()
      .from('admin_actions')
      .select(
        'id, admin_id, method, path, body_excerpt, ip, created_at, admin:profiles!admin_actions_admin_id_fkey(full_name, email)',
      )
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(Math.min(params.limit ?? 200, 1000));
    if (error) throw new BadRequestException(error.message);
    return (data ?? []).map((r) => {
      const row = r as unknown as {
        id: string;
        method: string;
        path: string;
        body_excerpt: string | null;
        ip: string | null;
        created_at: string;
        admin?: { full_name?: string | null; email?: string | null } | null;
      };
      return {
        id: row.id,
        method: row.method,
        path: row.path,
        body_excerpt: row.body_excerpt,
        ip: row.ip,
        created_at: row.created_at,
        admin_name: row.admin?.full_name ?? row.admin?.email ?? '—',
      };
    });
  }

  // ── Database table sizes ──────────────────────────────────────────────────

  async databaseInsights() {
    const sb = this.sb();
    // Public schema row counts via pg_stat_user_tables
    const { data, error } = await sb.rpc('admin_table_stats').single<{
      tables: Array<{ table_name: string; row_estimate: number; size_bytes: number }>;
    }>();
    if (error) {
      // Function may not exist — return shape with hint
      return {
        tables: [],
        hint: 'Create admin_table_stats() function to populate this view.',
      };
    }
    return data ?? { tables: [] };
  }
}
