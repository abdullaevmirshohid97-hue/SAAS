-- =============================================================================
-- pgTAP: klinika A foydalanuvchisi klinika B ma'lumotini KO'RMAYDI va O'ZGARTIRA
-- OLMAYDI (RLS). Supabase lokal stekida (CI) barcha migratsiyalardan keyin.
-- =============================================================================
-- Uslub: tayyorgarlik postgres nomidan (session_replication_role=replica —
-- FK/triggerlar o'chiq, auth.users shart emas). Tekshiruv `authenticated`
-- roli + JWT claim bilan; natijalar shu rol yaratgan temp jadvalga yoziladi,
-- pgTAP tasdiqlari esa RESET ROLE dan keyin (pgTAP o'z temp jadvalini
-- postgres nomidan yaratadi — boshqa rol unga yoza olmaydi).
-- =============================================================================
BEGIN;
SELECT plan(8);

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
INSERT INTO rls_res VALUES
  ('own_patient',   (SELECT count(*) FROM patients WHERE id = 'a0000000-0000-0000-0000-00000000000a')::text),
  ('other_patient', (SELECT count(*) FROM patients WHERE id = 'b0000000-0000-0000-0000-00000000000b')::text),
  ('other_clinic',  (SELECT count(*) FROM clinics  WHERE id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')::text);
DO $$
BEGIN
  INSERT INTO patients (clinic_id, full_name, created_by)
  VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Hack', 'a1111111-1111-1111-1111-111111111111');
  INSERT INTO rls_res VALUES ('cross_insert', 'allowed');
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO rls_res VALUES ('cross_insert', 'blocked');
END $$;
WITH u AS (
  UPDATE patients SET full_name = 'Hacked' WHERE id = 'b0000000-0000-0000-0000-00000000000b' RETURNING 1
)
INSERT INTO rls_res VALUES ('cross_update', (SELECT count(*) FROM u)::text);
WITH d AS (
  DELETE FROM patients WHERE id = 'b0000000-0000-0000-0000-00000000000b' RETURNING 1
)
INSERT INTO rls_res VALUES ('cross_delete', (SELECT count(*) FROM d)::text);
RESET ROLE;

SELECT is((SELECT v FROM rls_res WHERE k = 'own_patient'), '1', 'A o''z bemorini ko''radi');
SELECT is((SELECT v FROM rls_res WHERE k = 'other_patient'), '0', 'A klinika B bemorini KO''RMAYDI');
SELECT is((SELECT v FROM rls_res WHERE k = 'other_clinic'), '0', 'A klinika B ni KO''RMAYDI');
SELECT is((SELECT v FROM rls_res WHERE k = 'cross_insert'), 'blocked', 'B ga bemor qo''shish BLOKLANADI');
SELECT is((SELECT v FROM rls_res WHERE k = 'cross_update'), '0', 'B bemorini o''zgartirish ta''sirsiz');
SELECT is((SELECT v FROM rls_res WHERE k = 'cross_delete'), '0', 'B bemorini o''chirish ta''sirsiz');
SELECT is(
  (SELECT full_name FROM patients WHERE id = 'b0000000-0000-0000-0000-00000000000b'),
  'Bemor B',
  'B bemori butun qoldi'
);

-- --- Anonim (login'siz) -------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
CREATE TEMP TABLE rls_anon (n int);
DO $$
BEGIN
  INSERT INTO rls_anon SELECT count(*)::int FROM patients;
EXCEPTION WHEN insufficient_privilege THEN
  -- jadvalga umuman huquq yo'q — bu ham "ko'rmaydi"
  INSERT INTO rls_anon VALUES (0);
END $$;
RESET ROLE;
SELECT is((SELECT n FROM rls_anon), 0, 'anon bemorlarni KO''RMAYDI');

SELECT * FROM finish();
ROLLBACK;
