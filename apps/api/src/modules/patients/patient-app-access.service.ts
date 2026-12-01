import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { SupabaseService } from '../../common/services/supabase.service';

// =============================================================================
// BEMOR ILOVASI AKKAUNTI (UX reja 6-4) — qabulxona tomoni
// =============================================================================
// Qabulxonachi bemor kartasida bemorning Gmail manzilini kiritadi. Bemor
// Clary ilovasida AYNAN shu Gmail bilan Google orqali kirsa, akkaunt shu
// bemor yozuviga bog'lanadi (portal_patient_links.claimed_at) va u o'z
// tashriflari, cheklari, tahlillari, retseptlari va to'lovlarini ko'radi.
// Parol yo'q — faqat Google (foydalanuvchi qarori, 2026-12-02).
// Migratsiya 20261202000002 qo'llanmagan bo'lsa — tushunarli xato.
// =============================================================================

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type AppAccess = {
  email: string;
  status: 'pending' | 'active';
  created_at: string;
  claimed_at: string | null;
  last_sign_in_at: string | null;
  clinic_slug: string | null;
} | null;

@Injectable()
export class PatientAppAccessService {
  constructor(private readonly supabase: SupabaseService) {}

  private missing(e: { message?: string; code?: string } | null): boolean {
    return !!e && (e.code === '42P01' || /portal_patient_links/.test(e.message ?? ''));
  }

  async get(clinicId: string, patientId: string): Promise<AppAccess> {
    const admin = this.supabase.admin();
    const [{ data, error }, { data: clinic }] = await Promise.all([
      admin
        .from('portal_patient_links')
        .select('email, created_at, claimed_at, portal_user_id')
        .eq('clinic_id', clinicId)
        .eq('patient_id', patientId)
        .is('revoked_at', null)
        .maybeSingle(),
      admin.from('clinics').select('slug').eq('id', clinicId).maybeSingle(),
    ]);
    if (error) {
      if (this.missing(error)) return null;
      throw new BadRequestException(error.message);
    }
    if (!data) return null;
    const row = data as {
      email: string;
      created_at: string;
      claimed_at: string | null;
      portal_user_id: string | null;
    };
    let lastSignIn: string | null = null;
    if (row.portal_user_id) {
      const { data: pu } = await admin
        .from('portal_users')
        .select('last_sign_in_at')
        .eq('id', row.portal_user_id)
        .maybeSingle();
      lastSignIn = (pu as { last_sign_in_at?: string | null } | null)?.last_sign_in_at ?? null;
    }
    return {
      email: row.email,
      status: row.portal_user_id ? 'active' : 'pending',
      created_at: row.created_at,
      claimed_at: row.claimed_at,
      last_sign_in_at: lastSignIn,
      clinic_slug: (clinic as { slug?: string } | null)?.slug ?? null,
    };
  }

  async set(clinicId: string, userId: string, patientId: string, rawEmail: string) {
    const email = String(rawEmail ?? '')
      .trim()
      .toLowerCase();
    if (!EMAIL_RE.test(email)) throw new BadRequestException("Email noto'g'ri");
    const admin = this.supabase.admin();

    const { data: p } = await admin
      .from('patients')
      .select('id')
      .eq('clinic_id', clinicId)
      .eq('id', patientId)
      .is('deleted_at', null)
      .maybeSingle();
    if (!p) throw new NotFoundException('Bemor topilmadi');

    // Shu Gmail boshqa bemorga (shu klinikada) ulanganmi? — bitta odam ikki
    // kartaga ulanmasin (dublikat bo'lsa avval birlashtirish kerak).
    const { data: other, error: oErr } = await admin
      .from('portal_patient_links')
      .select('patient_id')
      .eq('clinic_id', clinicId)
      .eq('email', email)
      .is('revoked_at', null)
      .neq('patient_id', patientId)
      .limit(1);
    if (oErr) {
      if (this.missing(oErr)) {
        throw new BadRequestException(
          'Bemor ilovasi hali yoqilmagan (baza yangilanishi kerak — migratsiya 20261202000002)',
        );
      }
      throw new BadRequestException(oErr.message);
    }
    if ((other ?? []).length > 0) {
      throw new BadRequestException(
        'Bu Gmail shu klinikadagi boshqa bemor kartasiga ulangan. Dublikat bo‘lsa — avval kartalarni birlashtiring.',
      );
    }

    // Eski faol bog'lanishni bekor qilib, yangisini yozamiz.
    await admin
      .from('portal_patient_links')
      .update({ revoked_at: new Date().toISOString(), revoked_by: userId })
      .eq('clinic_id', clinicId)
      .eq('patient_id', patientId)
      .is('revoked_at', null);

    // Bemor shu Gmail bilan allaqachon kirgan bo'lsa — darhol ulanadi.
    const { data: pu } = await admin
      .from('portal_users')
      .select('id')
      .ilike('email', email)
      .is('deleted_at', null)
      .maybeSingle();
    const portalUserId = (pu as { id?: string } | null)?.id ?? null;

    const { error } = await admin.from('portal_patient_links').insert({
      clinic_id: clinicId,
      patient_id: patientId,
      email,
      created_by: userId,
      portal_user_id: portalUserId,
      claimed_at: portalUserId ? new Date().toISOString() : null,
    });
    if (error) throw new BadRequestException(error.message);

    // Bemor kartasidagi email bo'sh bo'lsa — to'ldiramiz (aloqa uchun).
    await admin
      .from('patients')
      .update({ email })
      .eq('clinic_id', clinicId)
      .eq('id', patientId)
      .is('email', null);

    return this.get(clinicId, patientId);
  }

  async revoke(clinicId: string, userId: string, patientId: string) {
    const { error } = await this.supabase
      .admin()
      .from('portal_patient_links')
      .update({ revoked_at: new Date().toISOString(), revoked_by: userId })
      .eq('clinic_id', clinicId)
      .eq('patient_id', patientId)
      .is('revoked_at', null);
    if (error && !this.missing(error)) throw new BadRequestException(error.message);
    return { ok: true };
  }
}
