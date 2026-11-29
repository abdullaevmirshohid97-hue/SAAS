import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Optional,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { Audit } from '../../common/decorators/audit.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { networkPatientScope } from '../../common/network/network-scope';
import { EntitlementsService } from '../../common/entitlements/entitlements.service';
import { SupabaseService } from '../../common/services/supabase.service';
import { syncSalaryRate, syncSalaryRateIfMissing } from '../../common/payroll-rate.util';
import { InsuranceModule, InsuranceService } from '../insurance/insurance.module';
import {
  computeDebtAmount,
  computeItemTotals,
  isCoverageSufficient,
  resolvePayment,
  type CheckoutServiceRow,
} from './checkout-math';

const PaymentMethod = z.enum([
  'cash',
  'card',
  'transfer',
  'insurance',
  'click',
  'payme',
  'uzum',
  'kaspi',
  'humo',
  'uzcard',
  'debt',
]);

const PatientPayloadSchema = z.object({
  id: z.string().uuid().optional(),
  first_name: z.string().min(1).optional(),
  last_name: z.string().min(1).optional(),
  patronymic: z.string().optional(),
  full_name: z.string().optional(),
  dob: z.string().optional(),
  gender: z.enum(['male', 'female', 'other', 'unknown']).optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  referral_source: z
    .enum([
      'instagram',
      'telegram',
      'facebook',
      'tiktok',
      'youtube',
      'google',
      'billboard',
      'word_of_mouth',
      'doctor',
      'returning',
      'other',
    ])
    .optional(),
  referral_notes: z.string().optional(),
});

const CheckoutItemSchema = z.object({
  service_id: z.string().uuid(),
  quantity: z.number().int().min(1).max(50),
  unit_price_uzs: z.number().int().min(0).optional(),
  discount_uzs: z.number().int().min(0).default(0),
});

const CheckoutSchema = z.object({
  patient: PatientPayloadSchema,
  doctor_id: z.string().uuid().nullish(),
  items: z.array(CheckoutItemSchema).default([]),
  payment_method: PaymentMethod,
  paid_amount_uzs: z.number().int().min(0),
  debt_uzs: z.number().int().min(0).default(0),
  // Aralash (split) to'lov — to'langan qismni bir nechta usulga bo'lish
  // (masalan naqd 120k + karta 80k). Berilsa paid = Σ payments, payment_method='mixed'.
  // Berilmasa — yagona payment_method (eski xulq).
  payments: z
    .array(z.object({ method: PaymentMethod, amount_uzs: z.number().int().positive() }))
    .optional(),
  // Sug'urta: yoqilsa, bemorning faol shartnomasi bo'yicha qoplanadigan qism
  // claim sifatida yoziladi (insurer-AR), bemor faqat copay to'laydi.
  insurance: z.object({ apply: z.boolean().default(false) }).optional(),
  notes: z.string().optional(),
  add_to_queue: z.boolean().default(true),
  shift_id: z.string().uuid().nullish(),
  provider_reference: z.string().optional(),
  // Sprint 2D: bemor allaqachon checked_in / serving bo'lsa shu
  // appointmentga xizmatlarni qo'shish, yangi appointment yaratmaslik.
  existing_appointment_id: z.string().uuid().nullish(),
});

export type CheckoutInput = z.infer<typeof CheckoutSchema>;

@Injectable()
export class ReceptionService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly insurance: InsuranceService,
    @Optional() private readonly entitlements?: EntitlementsService,
  ) {}

  private async resolvePatient(
    clinicId: string,
    userId: string,
    payload: z.infer<typeof PatientPayloadSchema>,
  ) {
    const admin = this.supabase.admin();
    if (payload.id) {
      // Filial tarmog'i: boshqa filialda ro'yxatdan o'tgan bemor ham shu yerda
      // xizmat oladi (umumiy bemor bazasi). Bitta filialda = [clinicId].
      const scope = await networkPatientScope(admin, clinicId);
      const { data, error } = await admin
        .from('patients')
        .select('*')
        .in('clinic_id', scope)
        .eq('id', payload.id)
        .is('deleted_at', null)
        .single();
      if (error || !data) throw new BadRequestException('patient not found');
      return data as { id: string };
    }
    if (!payload.first_name || !payload.last_name) {
      throw new BadRequestException('first_name and last_name required to create patient');
    }
    await this.entitlements?.assertMaxPatients(clinicId);
    const composedName = [payload.last_name, payload.first_name, payload.patronymic]
      .filter(Boolean)
      .join(' ');
    const { data, error } = await admin
      .from('patients')
      .insert({
        clinic_id: clinicId,
        created_by: userId,
        full_name: payload.full_name ?? composedName,
        first_name: payload.first_name,
        last_name: payload.last_name,
        patronymic: payload.patronymic ?? null,
        dob: payload.dob ?? null,
        gender: payload.gender ?? null,
        phone: payload.phone ?? null,
        address: payload.address ?? null,
        referral_source: payload.referral_source ?? null,
        referral_notes: payload.referral_notes ?? null,
      })
      .select('id')
      .single();
    if (error) throw new BadRequestException(error.message);
    return data as { id: string };
  }

  // Doktor identifikatorini "haqiqiy" profiles.id ga aylantiradi.
  // Agar berilgan id staff_profiles dan kelsa (login holatisiz xodim),
  // avtomatik "ghost" profiles qator yaratiladi (login imkonisiz, faqat
  // payroll uchun papka). Keyin staff_profiles.profile_id shu bilan
  // bog'lanadi va keyingi safar takror yaratish kerakmas.
  // Anketadagi salary_percent / salary_fixed_uzs payroll'ga default
  // foiz sifatida sync qilinadi (xizmatga bo'yicha ustun foiz bo'lsa
  // u ham qoladi).
  async resolveDoctorId(clinicId: string, rawId: string): Promise<string> {
    const admin = this.supabase.admin();

    // 1) Agar bu allaqachon profiles.id bo'lsa — to'g'ri qaytaradi.
    const { data: profile } = await admin
      .from('profiles')
      .select('id')
      .eq('id', rawId)
      .eq('clinic_id', clinicId)
      .maybeSingle();
    if (profile) return rawId;

    // 2) Bu staff_profiles.id bo'lishi mumkin.
    const { data: staff } = await admin
      .from('staff_profiles')
      .select(
        'id, profile_id, first_name, last_name, patronymic, phone, salary_type, salary_percent, salary_fixed_uzs, salary_bonus_uzs, position',
      )
      .eq('id', rawId)
      .eq('clinic_id', clinicId)
      .maybeSingle();
    if (!staff) {
      // Hech bir tablitsada topilmadi — original id qaytaramiz, FK xato beradi.
      return rawId;
    }

    const sp = staff as {
      id: string;
      profile_id: string | null;
      first_name: string;
      last_name: string;
      patronymic: string | null;
      phone: string | null;
      salary_type: string | null;
      salary_percent: number | null;
      salary_fixed_uzs: number | null;
      salary_bonus_uzs: number | null;
      position: string;
    };

    // Allaqachon profile bog'langan — uni qaytaramiz.
    if (sp.profile_id) return sp.profile_id;

    // Position'ga qarab ghost role belgilash. Kassir/qabulxona/other — payroll'ga
    // kirmaydi, ghost yaratilmaydi (raw id qaytadi, FK xato bo'ladi).
    const POSITION_TO_ROLE: Record<string, string> = {
      doctor: 'doctor',
      nurse: 'doctor',
      administrator: 'clinic_admin',
      pharmacist: 'doctor',
      lab_tech: 'doctor',
      manager: 'doctor',
      cleaner: 'doctor',
    };
    const ghostRole = POSITION_TO_ROLE[sp.position];
    if (!ghostRole) {
      // cashier, receptionist, other — payroll'ga kirmaydi
      return rawId;
    }

    // Ghost auth.users + profiles yaratamiz — payroll uchun, login imkonisiz.
    // Tasodifiy parol — hech kim bilmaydi, kirish mumkin emas.
    const fullName = [sp.last_name, sp.first_name, sp.patronymic].filter(Boolean).join(' ');
    const ghostEmail = `payroll+${sp.id.slice(0, 8)}@clary.local`;
    const randomPassword = randomUUID() + randomUUID();

    const authClient = admin as unknown as {
      auth: {
        admin: {
          createUser: (input: {
            email: string;
            password: string;
            email_confirm?: boolean;
            user_metadata?: Record<string, unknown>;
          }) => Promise<{
            data: { user: { id: string } | null };
            error: { message: string } | null;
          }>;
        };
      };
    };
    const created = await authClient.auth.admin.createUser({
      email: ghostEmail,
      password: randomPassword,
      email_confirm: true,
      user_metadata: { ghost: true, source: 'staff_profiles', staff_profile_id: sp.id },
    });
    const newProfileId = created.data.user?.id;
    if (!newProfileId) {
      throw new Error(`Ghost auth user yaratilmadi: ${created.error?.message ?? 'unknown'}`);
    }

    // UPSERT (insert emas): auth.users on_auth_user_created trigger profiles satrini
    // default role='staff', clinic_id=NULL bilan yaratadi. Oddiy insert duplicate-key
    // bilan fail bo'lib, ghost qabulxona/maoshda ko'rinmay qolardi. Upsert to'g'ri
    // role/clinic_id ni majburlaydi.
    const { error: insErr } = await admin.from('profiles').upsert(
      {
        id: newProfileId,
        clinic_id: clinicId,
        email: ghostEmail,
        full_name: fullName,
        phone: sp.phone,
        role: ghostRole,
        is_active: true,
      },
      { onConflict: 'id' },
    );
    if (insErr) throw new Error(`Ghost profile yaratilmadi: ${insErr.message}`);

    // staff_profiles.profile_id ni bog'laymiz — keyingi safar takror yaratmaydi.
    await admin.from('staff_profiles').update({ profile_id: newProfileId }).eq('id', sp.id);

    // Anketadagi maoshni payroll global stavkasiga sync (oylik -> monthly_base_uzs).
    await syncSalaryRate(admin, clinicId, newProfileId, sp);

    return newProfileId;
  }

  private async accrueCommission(
    clinicId: string,
    transactionId: string,
    doctorId: string,
    serviceId: string,
    grossUzs: number,
  ): Promise<void> {
    const admin = this.supabase.admin();
    const today = new Date().toISOString().slice(0, 10);

    let rate: { percent: number; fixed_uzs: number } | null = null;
    {
      const { data } = await admin
        .from('doctor_commission_rates')
        .select('percent, fixed_uzs')
        .eq('clinic_id', clinicId)
        .eq('doctor_id', doctorId)
        .eq('service_id', serviceId)
        .eq('is_archived', false)
        .lte('valid_from', today)
        .order('valid_from', { ascending: false })
        .limit(1)
        .maybeSingle();
      rate = data as { percent: number; fixed_uzs: number } | null;
    }
    if (!rate) {
      const { data } = await admin
        .from('doctor_commission_rates')
        .select('percent, fixed_uzs')
        .eq('clinic_id', clinicId)
        .eq('doctor_id', doctorId)
        .is('service_id', null)
        .eq('is_archived', false)
        .lte('valid_from', today)
        .order('valid_from', { ascending: false })
        .limit(1)
        .maybeSingle();
      rate = data as { percent: number; fixed_uzs: number } | null;
    }
    const percent = rate?.percent ?? 0;
    const fixed = rate?.fixed_uzs ?? 0;
    if (percent === 0 && fixed === 0) return;

    const amount = Math.round((Number(grossUzs) * Number(percent)) / 100) + Number(fixed);
    await admin.from('doctor_commissions').upsert(
      {
        clinic_id: clinicId,
        doctor_id: doctorId,
        transaction_id: transactionId,
        service_id: serviceId,
        gross_uzs: grossUzs,
        percent,
        fixed_uzs: fixed,
        amount_uzs: amount,
        status: 'accrued',
      },
      { onConflict: 'clinic_id,transaction_id,doctor_id' },
    );
  }

  /**
   * Bemorning shu shifokorga BUGUNGA oldindan yozilgan (status=scheduled) qabuli.
   * Topilmasa yoki xato bo'lsa null — checkout odatdagidek yangi qabul ochadi.
   */
  private async findTodaysBooking(
    clinicId: string,
    patientId: string,
    doctorId: string,
  ): Promise<string | null> {
    try {
      // Toshkent UTC+5: mahalliy kun chegarasi
      const local = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
      const dayStart = new Date(Date.parse(`${local}T00:00:00Z`) - 5 * 3600_000);
      const dayEnd = new Date(dayStart.getTime() + 86_400_000);
      const { data } = await this.supabase
        .admin()
        .from('appointments')
        .select('id')
        .eq('clinic_id', clinicId)
        .eq('patient_id', patientId)
        .eq('doctor_id', doctorId)
        .eq('status', 'scheduled')
        .gte('scheduled_at', dayStart.toISOString())
        .lt('scheduled_at', dayEnd.toISOString())
        .order('scheduled_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      return (data as { id: string } | null)?.id ?? null;
    } catch {
      return null;
    }
  }

  // Navbat raqami atomik (advisory lock + MAX+1) — race-condition'siz.
  // Prefix shifokor familiyasidan (yoki ismidan) 2 harf, default 'A'.
  // queue_date va queue_seq ham qaytariladi — caller queues INSERT'ga yozadi.
  private async generateTicket(
    clinicId: string,
    doctorId: string | null,
  ): Promise<{ ticket_no: string; queue_date: string; queue_seq: number }> {
    const admin = this.supabase.admin();

    // Prefix: shifokor familiyasining 2 ta birinchi harfi (lotin/kirill).
    // Topilmasa 'A' (anonim / umumiy).
    let prefix = 'A';
    if (doctorId) {
      const { data: doc } = await admin
        .from('profiles')
        .select('full_name')
        .eq('id', doctorId)
        .maybeSingle();
      const fullName = (doc as { full_name: string | null } | null)?.full_name?.trim() ?? '';
      if (fullName) {
        // Familiya (birinchi so'z) yoki ismning birinchi 2 harfini olamiz
        const firstWord = fullName.split(/\s+/)[0] ?? fullName;
        const letters = firstWord.replace(/[^a-zA-Zа-яА-ЯёЁ'']/g, '');
        if (letters.length >= 2) prefix = letters.slice(0, 2).toUpperCase();
        else if (letters.length === 1) prefix = (letters + 'X').toUpperCase();
      }
    }

    // Atomik RPC chaqiruv
    const { data, error } = await admin.rpc(
      'allocate_queue_ticket' as never,
      {
        p_clinic_id: clinicId,
        p_doctor_id: doctorId,
        p_prefix: prefix,
      } as never,
    );
    if (error) {
      throw new BadRequestException(`Navbat raqami yaratilmadi: ${error.message}`);
    }
    const row = Array.isArray(data) ? data[0] : data;
    const r = row as { ticket_no: string; queue_date: string; queue_seq: number } | null;
    if (!r) {
      throw new BadRequestException("Navbat raqami yaratilmadi: bo'sh natija");
    }
    return r;
  }

  async checkout(clinicId: string, userId: string, input: CheckoutInput) {
    const admin = this.supabase.admin();
    const patient = await this.resolvePatient(clinicId, userId, input.patient);

    const serviceIds = [...new Set(input.items.map((i) => i.service_id))];
    const { data: services, error: svcErr } = await admin
      .from('services')
      .select('id, name_i18n, price_uzs, cost_uzs, category_id, doctor_required')
      .eq('clinic_id', clinicId)
      .in('id', serviceIds)
      .eq('is_archived', false);
    if (svcErr) throw new BadRequestException(svcErr.message);
    const svcMap = new Map((services ?? []).map((s) => [s.id as string, s]));
    for (const it of input.items) {
      if (!svcMap.has(it.service_id))
        throw new BadRequestException(`service ${it.service_id} not available`);
    }

    // Hisob-kitob `checkout-math.ts` da — sof, DB'siz, testlar bilan qoplangan.
    // (Yuqoridagi tekshiruv tufayli bu yerda xizmat har doim topiladi.)
    const { total, itemRows } = computeItemTotals(
      input.items,
      svcMap as unknown as ReadonlyMap<string, CheckoutServiceRow>,
    );

    // Sug'urta qoplanishi (opt-in) — bemorning faol shartnomasi bo'yicha covered/copay.
    // Xato sotuvni bloklamaydi (try/catch). covered qism keyin claim sifatida yoziladi.
    let insuranceCovered = 0;
    let insuranceCtx: {
      insurerId: string;
      providerId: string | null;
      lines: Array<{ service_id: string; name?: string; covered: number; copay: number }>;
      copayTotal: number;
    } | null = null;
    if (input.insurance?.apply) {
      try {
        const { data: pIns } = await admin
          .from('patients')
          .select('insurance_company_id')
          .eq('id', patient.id)
          .maybeSingle();
        const insurerId =
          (pIns as { insurance_company_id: string | null } | null)?.insurance_company_id ?? null;
        if (insurerId) {
          const contract = await this.insurance.getActiveContract(clinicId, insurerId);
          if (contract) {
            const cov = this.insurance.computeCoverage(
              contract,
              input.items.map((it, idx) => ({
                service_id: it.service_id,
                category_id:
                  (svcMap.get(it.service_id) as { category_id?: string | null } | undefined)
                    ?.category_id ?? null,
                amount: itemRows[idx]!.final_amount_uzs as number,
                name: itemRows[idx]!.service_name_snapshot as string,
              })),
            );
            insuranceCovered = cov.insurer_total;
            insuranceCtx = {
              insurerId,
              providerId: contract.provider_id,
              lines: cov.lines,
              copayTotal: cov.copay_total,
            };
          }
        }
      } catch {
        /* sug'urta hisobi sotuvni bloklamaydi */
      }
    }

    // Aralash to'lov: berilsa paid = Σ legs, usul = 1 ta bo'lsa o'sha, aks holda 'mixed'.
    const { legs, paidAmount, isMixed, effectiveMethod } = resolvePayment(
      input.payments,
      input.paid_amount_uzs,
      input.payment_method,
    );

    if (!isCoverageSufficient(total, paidAmount, input.debt_uzs ?? 0, insuranceCovered)) {
      throw new BadRequestException('paid + debt + insurance must cover total');
    }

    // Qabulxona to'lovi — faol smena MAJBURIY. Smena yo'q bo'lsa
    // BadRequestException (kassada smena ochish kerak).
    const shiftId = await this.supabase.requireActiveShift(clinicId);

    const { data: trx, error: trxErr } = await admin
      .from('transactions')
      .insert({
        clinic_id: clinicId,
        patient_id: patient.id,
        shift_id: shiftId,
        cashier_id: userId,
        kind: 'payment',
        amount_uzs: paidAmount,
        payment_method: effectiveMethod,
        provider_reference: input.provider_reference ?? null,
        notes: input.notes ?? null,
      })
      // '*' — public_token ham qaytadi (chek QR'i uchun alohida so'rov shart emas).
      // Ustun nomini aniq yozmaymiz: migratsiya yo'q bazada ham checkout yiqilmasin.
      .select('*')
      .single();
    if (trxErr || !trx)
      throw new BadRequestException(trxErr?.message ?? 'failed to create transaction');

    const items = itemRows.map((row) => ({
      ...row,
      clinic_id: clinicId,
      transaction_id: (trx as { id: string }).id,
    }));
    const { error: itemErr } = await admin.from('transaction_items').insert(items);
    if (itemErr) throw new BadRequestException(itemErr.message);

    // Sug'urta claim (insurer-AR -> GL Dr 1210 / Cr 4000). Xato sotuvni bloklamaydi.
    if (insuranceCtx && insuranceCovered > 0) {
      try {
        await this.insurance.createClaim(clinicId, userId, {
          insurer_id: insuranceCtx.insurerId,
          provider_id: insuranceCtx.providerId,
          patient_id: patient.id,
          transaction_id: (trx as { id: string }).id,
          claim_amount_uzs: insuranceCovered,
          copay_amount_uzs: insuranceCtx.copayTotal,
          status: 'submitted',
          lines: insuranceCtx.lines,
        });
      } catch {
        /* claim xatosi sotuvni bloklamaydi */
      }
    }

    // Aralash to'lov bo'lsa — har bir to'lov oyog'ini (leg) yozamiz.
    if (isMixed) {
      const legRows = legs.map((p) => ({
        clinic_id: clinicId,
        transaction_id: (trx as { id: string }).id,
        method: p.method,
        amount_uzs: p.amount_uzs,
        source: p.method === 'cash' ? 'cash_drawer' : 'bank',
      }));
      const { error: legErr } = await admin.from('transaction_payments').insert(legRows);
      if (legErr) throw new BadRequestException(legErr.message);
    }

    // Qarz bo'lsa patient_ledger'ga 'charge' yoziladi (balansga -X qo'shiladi).
    // Bu bemor qarzdor sifatida Qarzdorlar daftarida ko'rinishini ta'minlaydi.
    // XATODAN HIMOYA: qarz hech qachon qoldiqdan (total − paid − insurance) osha
    // olmaydi. Operator ortiqcha nol kiritsa (masalan 270000→2700000) clamp qiladi.
    const { debtAmount } = computeDebtAmount(total, paidAmount, insuranceCovered, input.debt_uzs);
    if (debtAmount > 0) {
      await admin.from('patient_ledger').insert({
        clinic_id: clinicId,
        patient_id: patient.id,
        transaction_id: (trx as { id: string }).id,
        entry_kind: 'charge',
        amount_uzs: -debtAmount,
        description: `Qabulxona qarzi (tx: ${(trx as { id: string }).id.slice(0, 8)})`,
        recorded_by: userId,
      });
    }

    let appointmentId: string | null = null;
    let queueId: string | null = null;
    let ticketNo: string | null = null;

    // Sprint 2D: existing appointment'ga xizmat qo'shish
    if (input.existing_appointment_id) {
      const { data: existingAppt, error: existErr } = await admin
        .from('appointments')
        .select('id, doctor_id, patient_id, status')
        .eq('clinic_id', clinicId)
        .eq('id', input.existing_appointment_id)
        .maybeSingle();
      if (existErr) throw new BadRequestException(existErr.message);
      if (!existingAppt) throw new NotFoundException('appointment not found');
      if ((existingAppt as { patient_id: string }).patient_id !== patient.id) {
        throw new BadRequestException('appointment belongs to a different patient');
      }
      appointmentId = (existingAppt as { id: string }).id;
      await admin
        .from('transactions')
        .update({ appointment_id: appointmentId })
        .eq('clinic_id', clinicId)
        .eq('id', (trx as { id: string }).id);
      // Existing queue row mavjud bo'lsa undan ticket_no'ni olamiz (UI uchun)
      const { data: existingQ } = await admin
        .from('queues')
        .select('id, ticket_no')
        .eq('clinic_id', clinicId)
        .eq('appointment_id', appointmentId)
        .maybeSingle();
      if (existingQ) {
        queueId = (existingQ as { id: string }).id;
        ticketNo = (existingQ as { ticket_no: string | null }).ticket_no ?? null;
      }
    } else if (input.doctor_id && input.add_to_queue) {
      // staff_profiles dan kelgan id ni profiles.id ga aylantirish
      // (kerak bo'lsa ghost profile yaratiladi va default foiz sync qilinadi).
      const resolvedDoctorId = await this.resolveDoctorId(clinicId, input.doctor_id);

      const primaryItem = input.items[0] ?? null;
      const svc = primaryItem ? (svcMap.get(primaryItem.service_id) ?? null) : null;
      const nameI18n = svc ? (svc as { name_i18n: Record<string, string> }).name_i18n : null;

      const apptInsert: Record<string, unknown> = {
        clinic_id: clinicId,
        patient_id: patient.id,
        doctor_id: resolvedDoctorId,
        scheduled_at: new Date().toISOString(),
        status: 'checked_in',
        created_by: userId,
        checked_in_at: new Date().toISOString(),
      };
      if (primaryItem && svc && nameI18n) {
        apptInsert.service_id = primaryItem.service_id;
        apptInsert.service_name_snapshot =
          nameI18n['uz-Latn'] ?? Object.values(nameI18n)[0] ?? 'service';
        apptInsert.service_price_snapshot = Number((svc as { price_uzs: number }).price_uzs);
      }

      // Oldindan yozilgan (AI qabulxona / Telegram / qo'lda) BUGUNGI qabul bo'lsa —
      // yangisini ochmaymiz, o'shani "keldi" qilamiz: jurnalda dublikat bo'lmaydi,
      // yozuv manbasi (source) saqlanadi. Navbat raqami baribir quyida yaratiladi.
      const preBookedId = await this.findTodaysBooking(clinicId, patient.id, resolvedDoctorId);
      if (preBookedId) {
        const arrive: Record<string, unknown> = { ...apptInsert };
        // Yozilgan vaqt va kim yozgani o'zgarmaydi — faqat "keldi" holati
        for (const k of ['clinic_id', 'patient_id', 'created_by', 'scheduled_at']) delete arrive[k];
        const { error: arrErr } = await admin
          .from('appointments')
          .update(arrive)
          .eq('clinic_id', clinicId)
          .eq('id', preBookedId)
          .eq('status', 'scheduled');
        if (arrErr) throw new BadRequestException(arrErr.message);
        appointmentId = preBookedId;
      } else {
        const { data: appt, error: apptErr } = await admin
          .from('appointments')
          .insert(apptInsert)
          .select('id')
          .single();
        if (apptErr) throw new BadRequestException(apptErr.message);
        appointmentId = (appt as { id: string }).id;
      }

      const ticket = await this.generateTicket(clinicId, resolvedDoctorId);
      ticketNo = ticket.ticket_no;
      const { data: q, error: qErr } = await admin
        .from('queues')
        .insert({
          clinic_id: clinicId,
          appointment_id: appointmentId,
          patient_id: patient.id,
          doctor_id: resolvedDoctorId,
          ticket_no: ticket.ticket_no,
          queue_date: ticket.queue_date,
          queue_seq: ticket.queue_seq,
          status: 'waiting',
        })
        .select('id')
        .single();
      if (qErr) throw new BadRequestException(qErr.message);
      queueId = (q as { id: string }).id;

      await admin
        .from('transactions')
        .update({ appointment_id: appointmentId })
        .eq('clinic_id', clinicId)
        .eq('id', (trx as { id: string }).id);
    }

    // ============ PAYROLL ACCRUAL — bo'lakdan ajratilgan, har checkout'da ishlaydi ============
    // Doctor tanlash ustuvorligi: agar foydalanuvchi qabulxonada aniq doctor_id
    // tanlagan bo'lsa, U ustuvor — existing_appointment.doctor_id eski bo'lsa
    // ham yangi doctor ishlatiladi (commission yangi shifokorga yoziladi).
    // appointment.doctor_id'ni ham yangilab qo'yamiz, kelgusi savdolar ham
    // to'g'ri shifokorga ulansin.
    let payrollDoctorId: string | null = null;
    if (input.doctor_id) {
      payrollDoctorId = await this.resolveDoctorId(clinicId, input.doctor_id).catch(() => null);
      if (payrollDoctorId && appointmentId) {
        // Yangi tanlangan doctor eskidan farq qilsa, appointment'ni yangilash.
        await admin
          .from('appointments')
          .update({ doctor_id: payrollDoctorId })
          .eq('clinic_id', clinicId)
          .eq('id', appointmentId)
          .neq('doctor_id', payrollDoctorId);
      }
    } else if (appointmentId) {
      const { data: appt } = await admin
        .from('appointments')
        .select('doctor_id')
        .eq('clinic_id', clinicId)
        .eq('id', appointmentId)
        .maybeSingle();
      payrollDoctorId = (appt as { doctor_id: string | null } | null)?.doctor_id ?? null;
    }
    if (payrollDoctorId) {
      // Shifokorni tranzaksiyaning O'ZIGA yozamiz. MUHIM: ilgari shifokor faqat
      // `doctor_commissions` orqali saqlanardi, u esa komissiya stavkasi 0 bo'lsa
      // YOZILMAYDI (accrueCommission early-return) — natijada chek/jurnal/QR
      // sahifada "Shifokor" bo'sh chiqardi. `transactions.doctor_id` —
      // ko'rsatishning asosiy manbasi (getDetail/journal shundan boshlaydi).
      await admin
        .from('transactions')
        .update({ doctor_id: payrollDoctorId })
        .eq('clinic_id', clinicId)
        .eq('id', (trx as { id: string }).id);

      // Unique (clinic_id, transaction_id, doctor_id) — bitta yozuv per tranzaksiya.
      // Shu sabab itemlarni JAMLAB bir marta yozamiz. Asosiy service — birinchi item.
      const trxId = (trx as { id: string }).id;
      const totalGross = itemRows.reduce((s, r) => s + Number(r.final_amount_uzs ?? 0), 0);
      const primarySvc = input.items[0]?.service_id;
      if (totalGross > 0 && primarySvc) {
        try {
          await this.accrueCommission(clinicId, trxId, payrollDoctorId, primarySvc, totalGross);
        } catch (e) {
          console.warn('[payroll] accrue xato:', (e as Error).message);
        }
      }
    }

    // Chek uchun doctor va cashier ma'lumotlari (toggle bilan ko'rsatish/yashirish).
    // 3 ta mustaqil so'rov PARALLEL — har biri bazaga ~0.25 s; ketma-ket bo'lganda
    // qabulni yakunlash (va chek) shuncha kechikardi.
    const [docRes, spRes, cashierRes] = await Promise.all([
      payrollDoctorId
        ? admin.from('profiles').select('full_name').eq('id', payrollDoctorId).maybeSingle()
        : Promise.resolve({ data: null }),
      payrollDoctorId
        ? admin
            .from('staff_profiles')
            .select('specialization')
            .eq('clinic_id', clinicId)
            .eq('profile_id', payrollDoctorId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      userId
        ? admin.from('profiles').select('full_name').eq('id', userId).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const docName = (docRes.data as { full_name: string | null } | null)?.full_name ?? null;
    const specialty =
      (spRes.data as { specialization: string | null } | null)?.specialization ?? null;
    const doctorInfo: { full_name: string; specialty: string | null } | null = docName
      ? { full_name: docName, specialty }
      : null;
    const cashierName = (cashierRes.data as { full_name: string | null } | null)?.full_name ?? null;

    return {
      patient_id: patient.id,
      transaction_id: (trx as { id: string }).id,
      total_uzs: total,
      paid_uzs: input.paid_amount_uzs,
      debt_uzs: input.debt_uzs ?? 0,
      appointment_id: appointmentId,
      queue_id: queueId,
      ticket_no: ticketNo,
      shift_id: shiftId,
      doctor_name: doctorInfo?.full_name ?? null,
      doctor_specialty: doctorInfo?.specialty ?? null,
      cashier_name: cashierName,
      public_token: (trx as { public_token?: string | null }).public_token ?? null,
    };
  }
}

@ApiTags('reception')
@Controller('reception')
class ReceptionController {
  constructor(
    private readonly svc: ReceptionService,
    private readonly supabase: SupabaseService,
  ) {}

  @Post('checkout')
  @Roles('clinic_admin', 'clinic_owner', 'receptionist')
  @Audit({ action: 'reception.checkout', resourceType: 'transactions' })
  checkout(
    @CurrentUser() u: { clinicId: string | null; userId: string | null },
    @Body() body: unknown,
  ) {
    if (!u.clinicId || !u.userId) throw new ForbiddenException();
    const data = CheckoutSchema.parse(body);
    return this.svc.checkout(u.clinicId, u.userId, data);
  }

  // Sprint 2D: bemorning ochiq appointment'larini topish
  @Get('open-appointments')
  async openByPatient(
    @CurrentUser() u: { clinicId: string | null },
    @Query('patient_id') patientId?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    if (!patientId) throw new BadRequestException('patient_id required');
    const { data, error } = await this.supabase
      .admin()
      .from('appointments')
      .select(
        'id, doctor_id, doctor:profiles!doctor_id(full_name), service_name_snapshot, status, scheduled_at, checked_in_at',
      )
      .eq('clinic_id', u.clinicId)
      .eq('patient_id', patientId)
      .in('status', ['scheduled', 'checked_in', 'in_progress'])
      .order('scheduled_at', { ascending: false })
      .limit(10);
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }
}

@ApiTags('doctors')
@Controller('doctors')
class DoctorsController {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly reception: ReceptionService,
  ) {}

  // Hisob-kitob uchun — payroll bilan ulanadigan barcha shifokorlar.
  // Lazy backfill: staff_profiles (profile_id=NULL) ko'rilganda darhol
  // ghost auth + profiles yaratiladi, anketadagi salary doctor_commission_rates
  // ga sync bo'ladi. Natija — barcha shifokorlar profiles.id bilan qaytadi
  // va payroll endpointlari (rates, ledger, payouts) to'g'ri ishlaydi.
  @Get('payroll-list')
  async payrollList(@CurrentUser() u: { clinicId: string | null }) {
    if (!u.clinicId) throw new ForbiddenException();
    const admin = this.supabase.admin();

    // Maosh barcha faol xodimlarga — kassir/qabulxonachi/praktikant/farrosh ham.
    const PAYROLL_POSITIONS = [
      'doctor',
      'nurse',
      'administrator',
      'pharmacist',
      'lab_tech',
      'manager',
      'cleaner',
      'cashier',
      'receptionist',
      'trainee',
      'other',
    ];

    // 1) Avval profile_id NULL bo'lgan barcha payroll-eligible anketa xodimlarini
    // topib ghost yaratamiz.
    const { data: orphans } = await admin
      .from('staff_profiles')
      .select('id, position')
      .eq('clinic_id', u.clinicId)
      .in('position', PAYROLL_POSITIONS)
      .eq('is_active', true)
      .is('profile_id', null);

    for (const o of (orphans ?? []) as Array<{ id: string }>) {
      try {
        await this.reception.resolveDoctorId(u.clinicId, o.id);
      } catch (e) {
        // ghost yaratilmasa — ro'yxatdan tashqari qoldiramiz, davom
        console.warn(`[payroll-list] resolveDoctorId xato ${o.id}:`, (e as Error).message);
      }
    }

    // 1b) Self-heal: bog'langan ghost profillarda role/clinic_id/full_name
    // buzilgan bo'lsa tuzatamiz (eski yaratilgan ghost'lar uchun).
    // Position -> role map (resolveDoctorId bilan bir xil).
    const POSITION_TO_ROLE: Record<string, string> = {
      doctor: 'doctor',
      nurse: 'doctor',
      administrator: 'clinic_admin',
      pharmacist: 'doctor',
      lab_tech: 'doctor',
      manager: 'doctor',
      cleaner: 'doctor',
      cashier: 'doctor',
      receptionist: 'doctor',
      trainee: 'doctor',
      other: 'doctor',
    };
    const { data: linked } = await admin
      .from('staff_profiles')
      .select(
        'profile_id, first_name, last_name, patronymic, position, salary_type, salary_fixed_uzs, salary_percent, salary_bonus_uzs',
      )
      .eq('clinic_id', u.clinicId)
      .in('position', PAYROLL_POSITIONS)
      .eq('is_active', true)
      .not('profile_id', 'is', null);
    for (const s of (linked ?? []) as Array<{
      profile_id: string;
      first_name: string;
      last_name: string;
      patronymic: string | null;
      position: string;
      salary_type: string | null;
      salary_fixed_uzs: number | null;
      salary_percent: number | null;
      salary_bonus_uzs: number | null;
    }>) {
      // Anketadagi maoshni payroll stavkasiga sync — faqat stavkasi yo'q bo'lsa
      // (idempotent). Eski xodimlar Maosh sahifasi ochilganda avtomatik to'g'rilanadi.
      try {
        await syncSalaryRateIfMissing(admin, u.clinicId, s.profile_id, s);
      } catch (e) {
        console.warn(`[payroll-list] salary sync xato ${s.profile_id}:`, (e as Error).message);
      }
      const expectedRole = POSITION_TO_ROLE[s.position];
      if (!expectedRole) continue;
      const { data: p } = await admin
        .from('profiles')
        .select('role, clinic_id, full_name')
        .eq('id', s.profile_id)
        .maybeSingle();
      if (!p) continue;
      const realName = [s.last_name, s.first_name, s.patronymic].filter(Boolean).join(' ');
      const needsFix =
        p.role !== expectedRole ||
        p.clinic_id !== u.clinicId ||
        (p.full_name ?? '').startsWith('payroll+');
      if (needsFix) {
        await admin
          .from('profiles')
          .update({ role: expectedRole, clinic_id: u.clinicId, full_name: realName })
          .eq('id', s.profile_id);
      }
    }

    // 2) Endi barcha doctor profillarni qaytaramiz (staff_profiles bilan join)
    // is_active=true filter: o'chirilgan xodim dropdown'da chiqmasin.
    const { data: profiles, error } = await admin
      .from('profiles')
      .select('id, full_name, role, phone, avatar_url')
      .eq('clinic_id', u.clinicId)
      .in('role', ['doctor', 'clinic_admin', 'clinic_owner'])
      .eq('is_active', true)
      .order('full_name');
    if (error) throw new NotFoundException(error.message);
    return profiles ?? [];
  }

  // Doktorlar ro'yxati IKKI manbadan keladi:
  // 1) profiles (login user, role='doctor' / clinic_admin / clinic_owner)
  // 2) staff_profiles (anketa, klinik position'lar, login bo'lmasligi mumkin)
  // profile_id allaqachon to'lgan staff_profiles takrorlanmaydi.
  // KLINIK_POSITIONS: doctor, nurse, administrator, pharmacist, lab_tech,
  // manager, cleaner — kassir/qabulxonachi/boshqa qabulxona dropdown'ida
  // YO'Q (chunki ular bemorga "tayinlanmaydi").
  @Get()
  async list(@CurrentUser() u: { clinicId: string | null }) {
    if (!u.clinicId) throw new ForbiddenException();
    const admin = this.supabase.admin();
    const KLINIK_POSITIONS = [
      'doctor',
      'nurse',
      'administrator',
      'pharmacist',
      'lab_tech',
      'manager',
      'cleaner',
    ];

    const [{ data: profiles, error: profErr }, { data: staffRows }] = await Promise.all([
      admin
        .from('profiles')
        .select('id, full_name, role, phone, avatar_url')
        .eq('clinic_id', u.clinicId)
        .in('role', ['doctor', 'clinic_admin', 'clinic_owner'])
        .eq('is_active', true)
        .order('full_name'),
      admin
        .from('staff_profiles')
        .select(
          'id, first_name, last_name, patronymic, phone, profile_id, position, photos, show_in_reception, specialization',
        )
        .eq('clinic_id', u.clinicId)
        .in('position', KLINIK_POSITIONS)
        .eq('is_active', true),
    ]);
    if (profErr) throw new NotFoundException(profErr.message);

    // Anketa xodimlari — faqat login holatisizlari (profile_id NULL).
    // profile_id to'lgan'lar profiles ro'yxatida allaqachon bor.
    // Frontend uchun position'ni saqlash (badge ko'rsatish — Shifokor/Hamshira/...).
    const staffStaff = (
      (staffRows ?? []) as Array<{
        id: string;
        first_name: string;
        last_name: string;
        patronymic: string | null;
        phone: string | null;
        profile_id: string | null;
        position: string;
        photos: string[] | null;
        show_in_reception: boolean | null;
        specialization: string | null;
      }>
    )
      // Faqat "qabulxonada ko'rinsin" belgilangan + login holatisiz xodimlar
      .filter((s) => !s.profile_id && s.show_in_reception !== false)
      .map((s) => ({
        id: s.id,
        full_name: [s.last_name, s.first_name, s.patronymic].filter(Boolean).join(' '),
        // Role frontend uchun (badge), position aniqroq label uchun
        role: s.position === 'administrator' ? 'clinic_admin' : 'doctor',
        position: s.position,
        // Mutaxassislik (anketadan) — qabulxonada ism ostida ko'rsatiladi
        specialization: s.specialization ?? null,
        phone: s.phone,
        avatar_url: (s.photos && s.photos[0]) || null,
        // Marker — frontend bilsin bu xodim staff_profiles dan
        source: 'staff_profile' as const,
      }));

    // profiles ham staff_profiles.position bilan ulanishi mumkin (ghost yaratilgan).
    // Position + show_in_reception'ni profiles.id orqali staff_profiles'dan topamiz.
    const profileToPosition = new Map<string, string>();
    const profileToSpecialization = new Map<string, string>();
    const profileHiddenInReception = new Set<string>();
    for (const s of (staffRows ?? []) as Array<{
      profile_id: string | null;
      position: string;
      show_in_reception: boolean | null;
      specialization: string | null;
    }>) {
      if (s.profile_id) {
        profileToPosition.set(s.profile_id, s.position);
        if (s.specialization) profileToSpecialization.set(s.profile_id, s.specialization);
        // Anketada "qabulxonada ko'rinma" belgilangan bo'lsa, dropdowndan chiqaramiz.
        // Anketasi yo'q (login doctor) — default ko'rinadi.
        if (s.show_in_reception === false) profileHiddenInReception.add(s.profile_id);
      }
    }

    const merged = [
      ...(
        (profiles ?? []) as Array<{
          id: string;
          full_name: string;
          role: string;
          phone: string | null;
          avatar_url: string | null;
        }>
      )
        .filter((p) => !profileHiddenInReception.has(p.id))
        .map((p) => ({
          ...p,
          position: profileToPosition.get(p.id) ?? p.role,
          specialization: profileToSpecialization.get(p.id) ?? null,
          source: 'profile' as const,
        })),
      ...staffStaff,
    ];
    merged.sort((a, b) => a.full_name.localeCompare(b.full_name));
    return merged;
  }
}

@ApiTags('services')
@Controller('services')
class ServicesListController {
  constructor(private readonly supabase: SupabaseService) {}

  @Get()
  async list(
    @CurrentUser() u: { clinicId: string | null },
    @Query('category') category?: string,
    @Query('q') q?: string,
  ) {
    if (!u.clinicId) throw new ForbiddenException();
    let query = this.supabase
      .admin()
      .from('services')
      .select(
        'id, name_i18n, description_i18n, price_uzs, duration_min, doctor_required, category_id, sort_order',
      )
      .eq('clinic_id', u.clinicId)
      .eq('is_archived', false)
      .order('sort_order', { ascending: true })
      .limit(500);
    if (category) query = query.eq('category_id', category);
    const { data, error } = await query;
    if (error) throw new NotFoundException(error.message);
    const rows = data ?? [];
    if (!q) return rows;
    const needle = q.toLowerCase();
    return rows.filter((r) => {
      const n = (r as { name_i18n: Record<string, string> }).name_i18n;
      return Object.values(n).some((v) => v.toLowerCase().includes(needle));
    });
  }
}

@Module({
  imports: [InsuranceModule],
  controllers: [ReceptionController, DoctorsController, ServicesListController],
  providers: [ReceptionService, SupabaseService],
  exports: [ReceptionService],
})
export class ReceptionModule {}
