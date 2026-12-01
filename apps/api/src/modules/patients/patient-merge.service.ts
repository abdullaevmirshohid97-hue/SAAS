import { BadRequestException, Injectable } from '@nestjs/common';
import { searchNorm } from '@clary/utils';

import { SupabaseService } from '../../common/services/supabase.service';
import { fetchAllRows } from '../../common/fetch-all';

// =============================================================================
// DUBLIKAT BEMORLAR (UX reja 6-1)
// =============================================================================
// Ismi bir xil kartalar guruhlanadi va har guruhga ishonch belgisi beriladi:
//   • "katta"  — telefon (oxirgi 9 raqam) yoki tug'ilgan sana mos;
//   • "o'rta"  — biror kartada telefon/sana yo'q (taqqoslab bo'lmaydi);
//   • "past"   — telefonlar har xil (ehtimol boshqa odamlar, adash ismlar).
// Avtomatik birlashtirish YO'Q — rahbar har guruhni ko'rib, qaysi karta
// qolishini tanlaydi (merge_patients RPC, migratsiya 20261202000003).
// =============================================================================

type P = {
  id: string;
  full_name: string;
  phone: string | null;
  dob: string | null;
  created_at: string;
};

export type DuplicateGroup = {
  key: string;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  patients: Array<P & { visits: number; last_visit_at: string | null; debt_uzs: number }>;
};

const last9 = (ph: string | null) => (ph ?? '').replace(/\D/g, '').slice(-9);

@Injectable()
export class PatientMergeService {
  constructor(private readonly supabase: SupabaseService) {}

  async duplicates(
    clinicId: string,
    limit = 150,
  ): Promise<{ total_groups: number; groups: DuplicateGroup[] }> {
    const admin = this.supabase.admin();
    const rows = await fetchAllRows<P>((a, b) =>
      admin
        .from('patients')
        .select('id, full_name, phone, dob, created_at')
        .eq('clinic_id', clinicId)
        .is('deleted_at', null)
        .order('id')
        .range(a, b),
    );

    const byName = new Map<string, P[]>();
    for (const p of rows) {
      const k = searchNorm(p.full_name ?? '').trim();
      if (k.length < 3) continue;
      const list = byName.get(k) ?? [];
      list.push(p);
      byName.set(k, list);
    }

    const groups: Array<Omit<DuplicateGroup, 'patients'> & { patients: P[] }> = [];
    for (const [key, list] of byName) {
      if (list.length < 2) continue;
      const phones = list.map((p) => last9(p.phone)).filter((x) => x.length === 9);
      const dobs = list.map((p) => p.dob).filter(Boolean) as string[];
      const samePhone = phones.length >= 2 && new Set(phones).size < phones.length;
      const sameDob = dobs.length >= 2 && new Set(dobs).size < dobs.length;
      const missing = list.some((p) => last9(p.phone).length < 9 && !p.dob);
      let confidence: DuplicateGroup['confidence'];
      let reason: string;
      if (samePhone || sameDob) {
        confidence = 'high';
        reason = samePhone ? 'telefon bir xil' : 'tug‘ilgan sana bir xil';
      } else if (missing || new Set(phones).size <= 1) {
        confidence = 'medium';
        reason = 'telefon yoki tug‘ilgan sana yo‘q — taqqoslab bo‘lmaydi';
      } else {
        confidence = 'low';
        reason = 'telefonlar har xil — ehtimol boshqa odamlar';
      }
      groups.push({ key, confidence, reason, patients: list });
    }
    const rank = { high: 0, medium: 1, low: 2 } as const;
    groups.sort(
      (a, b) => rank[a.confidence] - rank[b.confidence] || b.patients.length - a.patients.length,
    );
    const shown = groups.slice(0, limit);

    // Har karta: tashriflar soni, oxirgi tashrif, qarz — qaysi biri "asosiy"
    // ekanini tanlashga yordam beradi.
    const ids = shown.flatMap((g) => g.patients.map((p) => p.id));
    const visits = new Map<string, { n: number; last: string | null }>();
    const debt = new Map<string, number>();
    for (let i = 0; i < ids.length; i += 150) {
      const chunk = ids.slice(i, i + 150);
      const [txs, bal] = await Promise.all([
        fetchAllRows<{ patient_id: string; created_at: string }>((a, b) =>
          admin
            .from('transactions')
            .select('patient_id, created_at')
            .eq('clinic_id', clinicId)
            .eq('is_void', false)
            .in('patient_id', chunk)
            .order('id')
            .range(a, b),
        ),
        admin.from('patient_balance').select('patient_id, balance_uzs').in('patient_id', chunk),
      ]);
      for (const t of txs) {
        const v = visits.get(t.patient_id) ?? { n: 0, last: null };
        v.n += 1;
        if (!v.last || t.created_at > v.last) v.last = t.created_at;
        visits.set(t.patient_id, v);
      }
      for (const b of (bal.data ?? []) as Array<{ patient_id: string; balance_uzs: number }>) {
        const x = Number(b.balance_uzs ?? 0);
        if (x < 0) debt.set(b.patient_id, (debt.get(b.patient_id) ?? 0) - x);
      }
    }

    return {
      total_groups: groups.length,
      groups: shown.map((g) => ({
        ...g,
        patients: g.patients
          .map((p) => ({
            ...p,
            visits: visits.get(p.id)?.n ?? 0,
            last_visit_at: visits.get(p.id)?.last ?? null,
            debt_uzs: debt.get(p.id) ?? 0,
          }))
          .sort((a, b) => b.visits - a.visits),
      })),
    };
  }

  async merge(clinicId: string, actorId: string, keepId: string, dropId: string) {
    const { data, error } = await this.supabase
      .admin()
      .rpc(
        'merge_patients' as never,
        { p_clinic: clinicId, p_keep: keepId, p_drop: dropId, p_actor: actorId } as never,
      );
    if (error) {
      if (/merge_patients/.test(error.message) && /function|schema cache/i.test(error.message)) {
        throw new BadRequestException(
          'Birlashtirish hali yoqilmagan (baza yangilanishi kerak — migratsiya 20261202000003)',
        );
      }
      throw new BadRequestException(error.message);
    }
    return data as { ok: boolean; moved: Record<string, number | 'conflict'> };
  }
}
