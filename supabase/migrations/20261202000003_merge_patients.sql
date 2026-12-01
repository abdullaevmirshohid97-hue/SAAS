-- =============================================================================
-- BEMOR KARTALARINI BIRLASHTIRISH (UX reja 6-1, 2026-12-02)
-- =============================================================================
-- Bir odam uchun bir necha karta ochilgan (MAGNUS: ismi to'liq bir xil 600+
-- guruh). merge_patients(clinic, keep, drop, actor):
--   • patients(id) ga ishora qiluvchi HAMMA bir ustunli FK'lar (tashrif, chek,
--     ledger, statsionar, tahlil, retsept, rozilik, …) DINAMIK topiladi va
--     drop → keep ga ko'chiriladi — yangi jadval qo'shilsa ham ishlaydi;
--   • patient_ledger APPEND-ONLY (no_update RULE) — faqat shu funksiya ichida
--     vaqtincha o'chiriladi (hard_delete_transaction kabi), oxirida qayta yoqiladi;
--   • yagona cheklov to'qnashuvi (masalan bir bemorga bitta yozuv) bo'lsa — o'sha
--     jadval o'tkazib yuboriladi va natijada "conflict" deb ko'rsatiladi;
--   • keep kartasidagi bo'sh maydonlar (telefon, tug'ilgan sana, …) drop'dan
--     to'ldiriladi; drop karta soft-delete qilinadi (deleted_at);
--   • har birlashtirish patient_merges jurnaliga yoziladi (kim, qachon, nima).
-- Biror xato bo'lsa — HAMMASI bekor (bitta tranzaksiya). Idempotent.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.patient_merges (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id  uuid NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  keep_id    uuid NOT NULL,
  drop_id    uuid NOT NULL,
  drop_name  text,
  actor_id   uuid,
  moved      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.patient_merges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.patient_merges FROM anon, authenticated;
GRANT ALL ON public.patient_merges TO service_role;

CREATE OR REPLACE FUNCTION public.merge_patients(
  p_clinic uuid,
  p_keep uuid,
  p_drop uuid,
  p_actor uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r record;
  n bigint;
  moved jsonb := '{}'::jsonb;
  v_drop_name text;
BEGIN
  IF p_keep IS NULL OR p_drop IS NULL OR p_keep = p_drop THEN
    RAISE EXCEPTION 'Ikki xil bemor tanlang';
  END IF;
  PERFORM 1 FROM patients WHERE id = p_keep AND clinic_id = p_clinic AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Qoladigan bemor topilmadi'; END IF;
  SELECT full_name INTO v_drop_name
    FROM patients WHERE id = p_drop AND clinic_id = p_clinic AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Birlashtiriladigan bemor topilmadi'; END IF;

  ALTER TABLE patient_ledger DISABLE RULE no_update_patient_ledger;
  BEGIN
    FOR r IN
      SELECT c.conrelid::regclass AS tbl, a.attname AS col
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f'
         AND c.confrelid = 'public.patients'::regclass
         AND array_length(c.conkey, 1) = 1
         AND c.conrelid <> 'public.patients'::regclass
    LOOP
      BEGIN
        EXECUTE format('UPDATE %s SET %I = $1 WHERE %I = $2', r.tbl, r.col, r.col)
          USING p_keep, p_drop;
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n > 0 THEN
          moved := moved || jsonb_build_object(r.tbl::text || '.' || r.col, n);
        END IF;
      EXCEPTION WHEN unique_violation THEN
        moved := moved || jsonb_build_object(r.tbl::text || '.' || r.col, 'conflict');
      END;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    ALTER TABLE patient_ledger ENABLE RULE no_update_patient_ledger;
    RAISE;
  END;
  ALTER TABLE patient_ledger ENABLE RULE no_update_patient_ledger;

  -- Bo'sh maydonlarni to'ldirish (keep ustun turadi).
  UPDATE patients k
     SET phone = COALESCE(NULLIF(k.phone, ''), d.phone),
         dob = COALESCE(k.dob, d.dob),
         gender = CASE WHEN k.gender IS NULL OR k.gender = 'unknown' THEN d.gender ELSE k.gender END,
         email = COALESCE(NULLIF(k.email, ''), d.email),
         address = COALESCE(NULLIF(k.address, ''), d.address)
    FROM patients d
   WHERE k.id = p_keep AND d.id = p_drop;

  -- Avval shu kartaga birlashtirilganlar ham endi keep'ga ishora qiladi.
  UPDATE patients SET merged_into_id = p_keep WHERE merged_into_id = p_drop;
  UPDATE patients SET deleted_at = now(), merged_into_id = p_keep WHERE id = p_drop;

  INSERT INTO patient_merges (clinic_id, keep_id, drop_id, drop_name, actor_id, moved)
  VALUES (p_clinic, p_keep, p_drop, v_drop_name, p_actor, moved);

  RETURN jsonb_build_object('ok', true, 'moved', moved);
END;
$$;

REVOKE ALL ON FUNCTION public.merge_patients(uuid, uuid, uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_patients(uuid, uuid, uuid, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
