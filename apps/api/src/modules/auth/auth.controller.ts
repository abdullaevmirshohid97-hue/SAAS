import { Body, Controller, ForbiddenException, Get, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { AllowWithoutClinic } from '../../common/decorators/allow-without-clinic.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';

import { AuthService } from './auth.service';

const ReceiptSettingsSchema = z.object({
  paper_width: z.enum(['58mm', '80mm']).optional(),
  // 12 ta font variant (monospace 4 + sans-serif 5 + serif 3)
  font_family: z
    .enum([
      'mono_courier',
      'mono_jetbrains',
      'mono_roboto',
      'mono_consolas',
      'sans_inter',
      'sans_arial',
      'sans_helvetica',
      'sans_verdana',
      'sans_tahoma',
      'serif_times',
      'serif_georgia',
      'serif_garamond',
      // Eski qiymatlar bilan moslik (backward-compat)
      'monospace',
      'sans-serif',
      'serif',
    ])
    .optional(),
  font_size: z.number().int().min(8).max(24).optional(),
  // 4 ta qalinlik + eski 2 ta bilan moslik
  font_weight: z.enum(['light', 'normal', 'medium', 'bold']).optional(),
  font_style: z.enum(['normal', 'italic']).optional(),
  line_height: z.number().min(1.0).max(2.0).optional(),
  brand_name: z.string().max(120).nullable().optional(),
  slogan: z.string().max(200).nullable().optional(),
  qr_text: z.string().max(500).nullable().optional(),
  qr_enabled: z.boolean().optional(),
  qr_size_mm: z.number().int().min(10).max(50).optional(),
  show_transaction_id: z.boolean().optional(),
  show_doctor: z.boolean().optional(),
  show_doctor_specialty: z.boolean().optional(),
  show_cashier: z.boolean().optional(),
  footer_note: z.string().max(200).nullable().optional(),
});

// A4 blanka sozlamalari (clinics.document_settings). Tashxis xulosasi,
// retsept, yo'llanma — hammasi shu blankada chiqadi.
const PATIENT_FIELDS = ['dob', 'gender', 'phone', 'address', 'mrn', 'pinfl', 'passport'] as const;

const ClinicLogoSchema = z.object({
  logo_url: z.string().url().max(1000).nullable(),
});

const DocumentSettingsSchema = z.object({
  show_logo: z.boolean().optional(),
  name_source: z.enum(['name', 'legal_name']).optional(),
  show_address: z.boolean().optional(),
  show_phone: z.boolean().optional(),
  show_email: z.boolean().optional(),
  license_text: z.string().max(200).optional(),
  footer_text: z.string().max(300).optional(),
  show_signature: z.boolean().optional(),
  show_stamp: z.boolean().optional(),
  // F.I.Sh. har doim chiqadi — ro'yxatga kirmaydi.
  patient_fields: z.array(z.enum(PATIENT_FIELDS)).max(PATIENT_FIELDS.length).optional(),
});

const ClinicSettingsSchema = z.object({
  // Qabulxonada "Dori bilan" tugmasi (dorixonadan dori qo'shib chek qilish)
  reception_pharmacy_enabled: z.boolean().optional(),
  // Laboratoriya rejimi: 'integrated' (sotuv umumiy jurnal/kassaga yoziladi,
  // default) yoki 'standalone' (lab o'z kassa/jurnalini yuritadi).
  lab_mode: z.enum(['integrated', 'standalone']).optional(),
  // Qabulxonada parallel qabullar (bir vaqtda bir nechta ochiq qabul tablari).
  // Default: yoqilgan (undefined = true deb o'qiladi).
  reception_parallel_enabled: z.boolean().optional(),
  // RAHBAR NAZORATI (A3/A4): shu summadan katta rasxot/vozvratni faqat rahbar
  // (owner/admin) kirita oladi; 0 yoki berilmagan = cheklov yo'q.
  expense_approval_limit_uzs: z.number().int().min(0).max(1_000_000_000).optional(),
  refund_approval_limit_uzs: z.number().int().min(0).max(1_000_000_000).optional(),
  // Telegram'da "🔴 KATTA" belgisi bilan ogohlantirish chegarasi (default 1 mln).
  alert_large_amount_uzs: z.number().int().min(0).max(1_000_000_000).optional(),
  // Oy yopish kuni: 10 = davr 11-sanadan keyingi oyning 10-sanasigacha.
  // Ilgari bu faqat brauzerning localStorage'ida edi — ya'ni boshqa
  // kompyuterda boshqa davr chiqardi va Telegram bot bilan mos kelmasdi.
  finance_closing_day: z.number().int().min(1).max(28).optional(),
  // Navbat sahifasida "Navbatni tozalash" tugmasi — bugungi va o'tmishdagi
  // barcha kutayotgan/chaqirilgan navbatlarni bitta bosishda o'tkazib yuboradi.
  // Default: o'chiq (undefined = false) — ommaviy amal bo'lgani uchun.
  queue_skip_all_enabled: z.boolean().optional(),
  // Klinika standart ko'rinishi (UX reja 8-4): "v2:<rejim>:<mavzu>" —
  // xodim o'zi tanlamagan bo'lsa shu qo'llanadi.
  default_theme: z
    .string()
    .regex(/^v2:(system|light|dark|ice):(default|sepia|tea|night|warm|contrast)$/)
    .optional(),
  // Qabulxonadagi qizil "Statsionarga qabul" tugmasi (F1) va bo'limlar:
  // bo'lim → bo'sh xonalar → bemor. Bo'limlar bo'sh = barcha xonalar bitta
  // guruhda. Default (undefined): tugma yoqilgan.
  inpatient_quick_admit: z
    .object({
      enabled: z.boolean(),
      departments: z
        .array(
          z.object({
            id: z.string().min(1).max(40),
            name: z.string().trim().min(1).max(60),
            room_ids: z.array(z.string().uuid()).max(500),
          }),
        )
        .max(20),
    })
    .optional(),
});

const OnboardingSchema = z.object({
  clinicName: z.string().min(2),
  slug: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .min(3),
  country: z.string().default('UZ'),
  region: z.string().optional(),
  city: z.string().optional(),
  timezone: z.string().default('Asia/Tashkent'),
  defaultLocale: z.string().default('uz-Latn'),
  organizationType: z.enum([
    'clinic',
    'hospital',
    'diagnostic_center',
    'dental',
    'laboratory',
    'pharmacy',
  ]),
  staffCountBucket: z.string().optional(),
  logoUrl: z.string().url().optional(),
  primaryColor: z.string().optional(),
});

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly svc: AuthService) {}

  @Get('me')
  me(@CurrentUser() user: { userId: string | null; clinicId: string | null; role: string }) {
    return this.svc.me(user);
  }

  /**
   * Shaxsiy ko'rinish (UX reja 8-3): rejim + mavzu xodim akkauntiga saqlanadi —
   * boshqa kompyuterda ham shu ko'rinish. profiles.theme (mavjud ustun).
   */
  @AllowWithoutClinic()
  @Patch('me/theme')
  updateMyTheme(@CurrentUser() user: { userId: string | null }, @Body() body: unknown) {
    if (!user.userId) throw new ForbiddenException();
    const { theme } = z
      .object({
        theme: z
          .string()
          .regex(/^v2:(system|light|dark|ice):(default|sepia|tea|night|warm|contrast)$/),
      })
      .parse(body);
    return this.svc.updateMyTheme(user.userId, theme);
  }

  @Get('onboarding-status')
  onboardingStatus(@CurrentUser() user: { clinicId: string | null }) {
    return this.svc.onboardingStatus(user.clinicId);
  }

  @AllowWithoutClinic()
  @Post('onboarding')
  onboarding(@CurrentUser() user: { userId: string | null }, @Body() body: unknown) {
    const data = OnboardingSchema.parse(body);
    return this.svc.completeOnboarding(user.userId!, data);
  }

  @Public()
  @Throttle({ public: { ttl: 60_000, limit: 20 } })
  @Post('check-slug')
  checkSlug(@Body() body: { slug: string }) {
    return this.svc.slugAvailable(body.slug);
  }

  // Klinikaning chek printer sozlamalari — faqat admin/owner tahrirlaydi.
  @Patch('clinic/receipt-settings')
  @Roles('clinic_admin', 'clinic_owner', 'super_admin')
  updateReceiptSettings(@CurrentUser() u: { clinicId: string | null }, @Body() body: unknown) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.updateReceiptSettings(u.clinicId, ReceiptSettingsSchema.parse(body));
  }

  // Klinika logotipi. Alohida endpoint, chunki logo_url — jsonb sozlama emas,
  // haqiqiy ustun: bemor portali, hamshira portali, lab va sug'urta ham o'qiydi.
  // null yuborilsa logotip olib tashlanadi.
  @Patch('clinic/logo')
  @Roles('clinic_admin', 'clinic_owner', 'super_admin')
  updateClinicLogo(@CurrentUser() u: { clinicId: string | null }, @Body() body: unknown) {
    if (!u.clinicId) throw new ForbiddenException();
    const { logo_url } = ClinicLogoSchema.parse(body);
    return this.svc.updateClinicLogo(u.clinicId, logo_url);
  }

  // A4 blanka sozlamalari — faqat admin/owner tahrirlaydi.
  @Patch('clinic/document-settings')
  @Roles('clinic_admin', 'clinic_owner', 'super_admin')
  updateDocumentSettings(@CurrentUser() u: { clinicId: string | null }, @Body() body: unknown) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.updateDocumentSettings(u.clinicId, DocumentSettingsSchema.parse(body));
  }

  // Umumiy klinika sozlamalari (modul yoqish/o'chirish) — faqat admin/owner.
  @Patch('clinic/settings')
  @Roles('clinic_admin', 'clinic_owner', 'super_admin')
  updateClinicSettings(@CurrentUser() u: { clinicId: string | null }, @Body() body: unknown) {
    if (!u.clinicId) throw new ForbiddenException();
    return this.svc.updateClinicSettings(u.clinicId, ClinicSettingsSchema.parse(body));
  }
}
