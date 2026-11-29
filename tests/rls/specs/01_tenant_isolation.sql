-- =============================================================================
-- pgTAP: klinika A foydalanuvchisi klinika B ma'lumotini KO'RMAYDI va O'ZGARTIRA
-- OLMAYDI. Supabase lokal stekida (CI) barcha migratsiyalardan keyin.
-- =============================================================================
-- Ikki qatlam to'g'ri hisoblanadi:
--   • RLS filtrlaydi (0 qator), yoki
--   • `authenticated` rolida jadvalga umuman huquq yo'q ('denied') — bu yanada
--     qattiq: brauzer bemorlar jadvaliga to'g'ridan-to'g'ri kira olmaydi, faqat
--     API (service_role + tenant guard) orqali.
-- Faqat begona qatorni ko'rish/o'zgartirish (1 yoki 'allowed') — XATO.
--
-- Uslub: tayyorgarlik postgres nomidan (session_replication_role=replica — FK/
-- triggerlar o'chiq). Tekshiruv `authenticated`/`anon` roli + JWT claim bilan,
-- har probe DO blokida (huquq xatosi ushlanadi); natija rol yaratgan temp
-- jadvalga; pgTAP tasdiqlari RESET ROLE dan keyin.
-- =============================================================================
BEGIN;
SELECT plan(7);

SET LOCAL session_replication_role = replica;
INSERT INTO clinics (id, slug, name) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'rls-clinic-a', 'RLS Clinic A'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'rls-clinic-b', 'RLS Clinic B');
INSERT INTO patients (id, clinic_id, full_name, created_by) VALUES
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Bemor A', 'a1111111-1111-1111-1111-111111111111'),
  ('b0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Bemor B', 'b2222222-2222-2222-2222-222222222222');
SET LOCAL session_replication_role = origin;

-- --- Klinika A admini ---------------------------------------------------------
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"a1111111-1111-1111-1111-111111111111","role":"authenticated","app_metadata":{"clinic_id":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"clinic_admin"}}',
  true
);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE rls_res (k text PRIMARY KEY, v text);

DO $$
DECLARE n bigint;
BEGIN
  BEGIN
    SELECT count(*) INTO n FROM patients WHERE id = 'b0000000-0000-0000-0000-00000000000b';
    INSERT INTO rls_res VALUES ('other_patient', n::text);
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO rls_res VALUES ('other_patient', 'denied');
  END;

  BEGIN
    SELECT count(*) INTO n FROM clinics WHERE id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    INSERT INTO rls_res VALUES ('other_clinic', n::text);
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO rls_res VALUES ('other_clinic', 'denied');
  END;

  BEGIN
    INSERT INTO patients (clinic_id, full_name, created_by)
    VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Hack', 'a1111111-1111-1111-1111-111111111111');
    INSERT INTO rls_res VALUES ('cross_insert', 'allowed');
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO rls_res VALUES ('cross_insert', 'denied');
  END;

  BEGIN
    UPDATE patients SET full_name = 'Hacked' WHERE id = 'b0000000-0000-0000-0000-00000000000b';
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO rls_res VALUES ('cross_update', n::text);
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO rls_res VALUES ('cross_update', 'denied');
  END;

  BEGIN
    DELETE FROM patients WHERE id = 'b0000000-0000-0000-0000-00000000000b';
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO rls_res VALUES ('cross_delete', n::text);
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO rls_res VALUES ('cross_delete', 'denied');
  END;
END $$;
RESET ROLE;

SELECT ok((SELECT v FROM rls_res WHERE k = 'other_patient') IN ('0', 'denied'),
  'A klinika B bemorini KO''RMAYDI');
SELECT ok((SELECT v FROM rls_res WHERE k = 'other_clinic') IN ('0', 'denied'),
  'A klinika B ni KO''RMAYDI');
SELECT is((SELECT v FROM rls_res WHERE k = 'cross_insert'), 'denied',
  'B ga bemor qo''shish BLOKLANADI');
SELECT ok((SELECT v FROM rls_res WHERE k = 'cross_update') IN ('0', 'denied'),
  'B bemorini o''zgartirish ta''sirsiz');
SELECT ok((SELECT v FROM rls_res WHERE k = 'cross_delete') IN ('0', 'denied'),
  'B bemorini o''chirish ta''sirsiz');
SELECT is(
  (SELECT full_name FROM patients WHERE id = 'b0000000-0000-0000-0000-00000000000b'),
  'Bemor B',
  'B bemori butun qoldi'
);

-- --- Anonim (login'siz) -------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
CREATE TEMP TABLE rls_anon (v text);
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM patients;
  INSERT INTO rls_anon VALUES (n::text);
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO rls_anon VALUES ('denied');
END $$;
RESET ROLE;
SELECT ok((SELECT v FROM rls_anon) IN ('0', 'denied'), 'anon bemorlarni KO''RMAYDI');

SELECT * FROM finish();
ROLLBACK;
