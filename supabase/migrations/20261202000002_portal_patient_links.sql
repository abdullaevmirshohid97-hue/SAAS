-- =============================================================================
-- BEMOR ILOVASI AKKAUNTI — aniq bog'lash (UX reja 6-4 / 6-5, 2026-12-02)
-- =============================================================================
-- Ilgari bemor portali klinika `patients` yozuvlarini TELEFONNING OXIRGI 9
-- RAQAMI bo'yicha topardi. MAGNUS'da bemorlarning ~70% ida telefon yo'q, bo'lsa
-- ham oila a'zolari bitta raqamdan foydalanadi — boshqa odamning tarixi
-- ko'rinib qolishi mumkin edi.
--
-- Endi qabulxonachi bemor kartasida bemorning Gmail manzilini kiritadi →
-- portal_patient_links yozuvi. Bemor ilovada SHU Gmail bilan Google orqali
-- kirganda yozuv uning portal akkauntiga bog'lanadi (claimed) va u faqat shu
-- bemor yozuvining tarixini ko'radi.
--
-- Faqat yangi jadval. RLS yoqilgan, siyosat yo'q — faqat API (service role).
-- Idempotent.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.portal_patient_links (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id      uuid NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  patient_id     uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  email          text NOT NULL CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  portal_user_id uuid REFERENCES public.portal_users(id) ON DELETE SET NULL,
  created_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  claimed_at     timestamptz,
  revoked_at     timestamptz,
  revoked_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

-- Bitta bemorda bir vaqtda bitta faol bog'lanish.
CREATE UNIQUE INDEX IF NOT EXISTS portal_patient_links_active_patient
  ON public.portal_patient_links (clinic_id, patient_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS portal_patient_links_active_email
  ON public.portal_patient_links (email)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS portal_patient_links_active_user
  ON public.portal_patient_links (portal_user_id)
  WHERE revoked_at IS NULL;

ALTER TABLE public.portal_patient_links ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.portal_patient_links FROM anon, authenticated;
GRANT ALL ON public.portal_patient_links TO service_role;

COMMENT ON TABLE public.portal_patient_links IS
  'Bemor ilovasi: klinika bemor yozuvi ↔ Gmail ↔ portal akkaunti. Telefon taxminisiz aniq bog''lash.';

NOTIFY pgrst, 'reload schema';
