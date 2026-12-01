import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomInt } from 'node:crypto';

import { SupabaseService } from '../../common/services/supabase.service';

const OTP_TTL_MIN = 5;
const MAX_ATTEMPTS = 5;
const RATE_LIMIT_PER_PHONE_PER_HOUR = 5;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const normalizePhone = (raw: string): string => {
  let v = raw.replace(/\D/g, '');
  if (v.startsWith('00998')) v = v.slice(2);
  // 998 bilan boshlansa — tegilmaydi (kod prefiksi allaqachon bor).
  // 9 xonali bo'lsa — mahalliy raqam, prefiks qo'shiladi.
  if (!v.startsWith('998') && v.length === 9) v = '998' + v;
  return '+' + v;
};

interface EskizTokenCache {
  token: string;
  expires_at: number;
}

/**
 * Eskiz.uz SMS provider — token-based auth, then send SMS.
 * Docs: https://documenter.getpostman.com/view/663428/RzfmES4z
 *
 * Required env:
 *   ESKIZ_EMAIL=<your@email>
 *   ESKIZ_PASSWORD=<api-password>
 *   ESKIZ_FROM=4546                    (sender id, default OK)
 *   ESKIZ_BASE_URL=https://notify.eskiz.uz/api  (default)
 *
 * If ESKIZ_EMAIL is empty, the service runs in DEV MODE — it logs
 * the OTP code instead of calling Eskiz, so you can test locally.
 */
@Injectable()
export class SmsOtpService {
  private readonly log = new Logger(SmsOtpService.name);
  private tokenCache: EskizTokenCache | null = null;
  private readonly base = process.env.ESKIZ_BASE_URL ?? 'https://notify.eskiz.uz/api';
  private readonly from = process.env.ESKIZ_FROM ?? '4546';
  private readonly devMode = !process.env.ESKIZ_EMAIL || !process.env.ESKIZ_PASSWORD;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly jwt: JwtService,
  ) {
    if (this.devMode) {
      this.log.warn(
        'SmsOtpService running in DEV MODE — OTP codes will be logged instead of sent. Set ESKIZ_EMAIL/PASSWORD for production.',
      );
    }
  }

  // -------------------------------------------------------- OTP request flow
  async requestOtp(rawPhone: string, ip?: string, userAgent?: string) {
    const phone = normalizePhone(rawPhone);
    if (!/^\+998\d{9}$/.test(phone)) {
      throw new BadRequestException("Telefon raqam noto'g'ri formatda");
    }

    const admin = this.supabase.admin();

    // Rate limit: max N requests per phone per hour
    const oneHourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const { count } = await admin
      .from('patient_otp_sessions')
      .select('*', { count: 'exact', head: true })
      .eq('phone', phone)
      .gte('created_at', oneHourAgo);
    if ((count ?? 0) >= RATE_LIMIT_PER_PHONE_PER_HOUR) {
      throw new BadRequestException("Juda ko'p urinish. 1 soatdan keyin urinib ko'ring.");
    }

    // Invalidate old codes for this phone
    await admin
      .from('patient_otp_sessions')
      .update({ is_used: true })
      .eq('phone', phone)
      .eq('is_used', false);

    // Generate 6-digit code
    const code = String(randomInt(100_000, 999_999));
    const expiresAt = new Date(Date.now() + OTP_TTL_MIN * 60_000).toISOString();

    const { data: session, error } = await admin
      .from('patient_otp_sessions')
      .insert({
        phone,
        otp_hash: sha256(code),
        expires_at: expiresAt,
        ip_address: ip,
        user_agent: userAgent,
      })
      .select('id')
      .single();
    if (error) throw new BadRequestException(error.message);

    // Send SMS
    const message = `CLARY CARE: tasdiqlash kodingiz ${code}. ${OTP_TTL_MIN} daqiqa amal qiladi.`;
    if (this.devMode) {
      this.log.warn(`[DEV] OTP for ${phone}: ${code}`);
    } else {
      try {
        await this.sendSms(phone.replace('+', ''), message);
      } catch (e) {
        this.log.error(`Eskiz SMS send failed: ${(e as Error).message}`);
        // Mark session unusable so user retries
        await admin.from('patient_otp_sessions').update({ is_used: true }).eq('id', session.id);
        throw new BadRequestException("SMS yuborishda xatolik. Keyinroq urinib ko'ring.");
      }
    }

    return {
      session_id: session.id,
      phone,
      expires_in_sec: OTP_TTL_MIN * 60,
      dev_code: this.devMode ? code : undefined,
    };
  }

  // -------------------------------------------------------- OTP verify flow
  async verifyOtp(rawPhone: string, code: string) {
    const phone = normalizePhone(rawPhone);
    const admin = this.supabase.admin();

    const { data: session, error } = await admin
      .from('patient_otp_sessions')
      .select('*')
      .eq('phone', phone)
      .eq('is_used', false)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!session) throw new UnauthorizedException("Kod muddati o'tgan yoki topilmadi");

    if (session.attempts >= MAX_ATTEMPTS) {
      await admin.from('patient_otp_sessions').update({ is_used: true }).eq('id', session.id);
      throw new UnauthorizedException("Juda ko'p urinish. Yangi kod oling.");
    }

    if (session.otp_hash !== sha256(code)) {
      await admin
        .from('patient_otp_sessions')
        .update({ attempts: session.attempts + 1 })
        .eq('id', session.id);
      throw new UnauthorizedException("Noto'g'ri kod");
    }

    // Mark consumed
    await admin.from('patient_otp_sessions').update({ is_used: true }).eq('id', session.id);

    // Find or create portal_user by phone
    const { data: existing } = await admin
      .from('portal_users')
      .select('*')
      .eq('phone', phone)
      .maybeSingle();

    let user = existing;
    if (!user) {
      // portal_users.id → auth.users(id) FK. Avval auth user yaratamiz
      // (yoki shu telefon bilan mavjud bo'lsa topamiz).
      let authUserId: string;
      const { data: authData, error: authErr } = await admin.auth.admin.createUser({
        phone,
        phone_confirm: true,
        user_metadata: { full_name: phone, portal_user: true },
      });
      if (authErr) {
        const { data: list } = await admin.auth.admin.listUsers();
        const digits = phone.replace(/\D/g, '');
        const found = list?.users?.find((u) => (u.phone ?? '').replace(/\D/g, '') === digits);
        if (!found) throw new BadRequestException(authErr.message);
        authUserId = found.id;
      } else {
        authUserId = authData.user.id;
      }

      const { data: created, error: cErr } = await admin
        .from('portal_users')
        .insert({ id: authUserId, phone, full_name: phone })
        .select('*')
        .single();
      if (cErr) throw new BadRequestException(cErr.message);
      user = created;
    }

    // Issue JWT compatible with AuthGuard (uses SUPABASE_JWT_SECRET).
    // Subject = portal_user_id; role marker so guard can recognize portal user.
    const token = await this.jwt.signAsync(
      {
        sub: user.id,
        role: 'authenticated',
        aud: 'authenticated',
        portal_user: true,
        phone,
      },
      { expiresIn: '30d' },
    );

    return {
      access_token: token,
      token_type: 'Bearer',
      expires_in_sec: 30 * 24 * 3600,
      user: {
        id: user.id,
        phone: user.phone,
        full_name: user.full_name,
        // portal_users'da is_verified ustuni yo'q — OTP tasdiqdan o'tgani uchun true,
        // suspend qilingan bo'lsa false.
        is_verified: !user.is_suspended,
      },
    };
  }

  /**
   * Google orqali kirish (UX reja 6-4/6-5, "Google yetarli" — 2026-12-02).
   * Ilova Supabase Google OAuth bilan sessiya oladi va shu tokenni yuboradi
   * (guard tekshiradi, userId = auth.users.id). Bu yerda:
   *   • portal_users yozuvi (id = auth user) yaratiladi/yangilanadi;
   *   • qabulxona shu Gmail uchun yaratgan bog'lanishlar (portal_patient_links)
   *     shu akkauntga ulanadi;
   *   • OTP bilan bir xil 30 kunlik portal tokeni qaytadi.
   */
  async googleSession(userId: string) {
    const admin = this.supabase.admin();
    const { data: au, error: auErr } = await admin.auth.admin.getUserById(userId);
    if (auErr || !au?.user) throw new UnauthorizedException('Sessiya topilmadi');
    const email = (au.user.email ?? '').trim().toLowerCase();
    if (!email) throw new BadRequestException('Google akkauntida email yo‘q');
    const meta = (au.user.user_metadata ?? {}) as Record<string, unknown>;
    const fullName = String(meta.full_name ?? meta.name ?? email.split('@')[0] ?? 'Bemor');
    const avatar =
      typeof meta.avatar_url === 'string'
        ? meta.avatar_url
        : typeof meta.picture === 'string'
          ? meta.picture
          : null;
    const now = new Date().toISOString();

    const { data: existing } = await admin
      .from('portal_users')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    let user = existing as {
      id: string;
      phone: string | null;
      full_name: string;
      is_suspended?: boolean;
    } | null;
    if (!user) {
      const { data: created, error: cErr } = await admin
        .from('portal_users')
        .insert({
          id: userId,
          email,
          full_name: fullName,
          avatar_url: avatar,
          last_sign_in_at: now,
        })
        .select('*')
        .single();
      if (cErr) throw new BadRequestException(cErr.message);
      user = created as typeof user;
    } else {
      await admin
        .from('portal_users')
        .update({ email, last_sign_in_at: now, ...(avatar ? { avatar_url: avatar } : {}) })
        .eq('id', userId);
    }
    if (user?.is_suspended) throw new UnauthorizedException('Akkaunt bloklangan');

    // Qabulxona bergan bog'lanishlarni shu akkauntga ulash (migratsiyasiz baza — jim).
    const { data: claimed } = await admin
      .from('portal_patient_links')
      .update({ portal_user_id: userId, claimed_at: now })
      .eq('email', email)
      .is('revoked_at', null)
      .is('portal_user_id', null)
      .select('id');

    const token = await this.jwt.signAsync(
      { sub: userId, role: 'authenticated', aud: 'authenticated', portal_user: true, email },
      { expiresIn: '30d' },
    );
    return {
      access_token: token,
      token_type: 'Bearer',
      expires_in_sec: 30 * 24 * 3600,
      claimed: (claimed ?? []).length,
      user: {
        id: userId,
        phone: user?.phone ?? null,
        email,
        full_name: user?.full_name ?? fullName,
        is_verified: true,
      },
    };
  }

  // -------------------------------------------------------- Eskiz internals
  private async getEskizToken(): Promise<string> {
    if (this.tokenCache && this.tokenCache.expires_at > Date.now()) {
      return this.tokenCache.token;
    }
    const res = await fetch(`${this.base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: process.env.ESKIZ_EMAIL,
        password: process.env.ESKIZ_PASSWORD,
      }),
    });
    if (!res.ok) throw new Error(`Eskiz auth failed: ${res.status}`);
    const json = (await res.json()) as { data?: { token?: string } };
    const token = json.data?.token;
    if (!token) throw new Error('Eskiz returned empty token');

    // Eskiz tokens last 30 days; we cache 25
    this.tokenCache = { token, expires_at: Date.now() + 25 * 86_400_000 };
    return token;
  }

  private async sendSms(phoneDigits: string, message: string) {
    const token = await this.getEskizToken();
    const form = new URLSearchParams();
    form.set('mobile_phone', phoneDigits);
    form.set('message', message);
    form.set('from', this.from);

    const res = await fetch(`${this.base}/message/sms/send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Eskiz send failed: ${res.status} ${text}`);
    }
  }
}
