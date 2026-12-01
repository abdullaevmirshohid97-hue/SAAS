-- =============================================================================
-- PUL QAYERDA — davr bo'yicha harakat + "oxirgi o'tkazma" (UX reja 1-4, 2026-12-02)
-- =============================================================================
-- Kassa ekrani qoldiqni butun tarix bo'yicha ko'rsatardi: "11.11 da seyfda
-- qancha edi, davrda qancha kirdi/chiqdi, oxirgi marta qachon pul o'tgan?"
-- degan savolga javob yo'q edi.
--
-- finance_place_movements(clinic, register, from, to) → jsonb:
--   places[]: har joy (cash | safe | pending | bank) uchun
--     opening  — davr boshidagi qoldiq (from dan oldingi kun oxiri)
--     inflow / outflow / in_count / out_count — davr ichidagi harakat
--     closing  — davr oxiridagi qoldiq (= finance_balances_asof(to))
--     last_in / last_out — oxirgi kirim/chiqim (sana, summa, nima, kim)
--     last_transfer — oxirgi O'TKAZMA (inkasatsiya / bankka tushdi / naqdsiz → seyf)
--   daily[]: kunma-kun qoldiq (kichik grafik uchun; 400 kundan uzun davrda null)
--
-- Sinflash finance_balances_asof bilan AYNAN bir xil (izohdagi 'inkasatsiya',
-- tx_source='safe', finance_method_class, destination) — closing har doim
-- o'sha funksiya bilan teng bo'lishi shart. Faqat YANGI funksiya, idempotent.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.finance_place_movements(
  p_clinic uuid,
  p_register text,
  p_from date,
  p_to date
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  WITH legs AS (
    SELECT l.transaction_id, l.kind, l.amount_uzs::bigint AS amount_uzs, l.notes,
           finance_method_class(l.method::text) AS cls, l.method::text AS method,
           l.created_at, (l.created_at AT TIME ZONE 'Asia/Tashkent')::date AS d
      FROM transaction_payment_legs l
     WHERE l.clinic_id = p_clinic
       AND l.register = p_register
       AND l.is_void = false
       AND (l.tx_source IS NULL OR l.tx_source::text <> 'safe')
       AND (l.created_at AT TIME ZONE 'Asia/Tashkent')::date <= p_to
  ),
  ex AS (
    SELECT e.amount_uzs::bigint AS amount_uzs, e.description, e.recorded_by, e.created_at,
           e.source::text AS source, finance_method_class(e.payment_method::text) AS cls,
           COALESCE(e.expense_date, (e.created_at AT TIME ZONE 'Asia/Tashkent')::date) AS d
      FROM expenses e
     WHERE e.clinic_id = p_clinic AND e.register = p_register AND e.is_void = false
       AND COALESCE(e.expense_date, (e.created_at AT TIME ZONE 'Asia/Tashkent')::date) <= p_to
  ),
  po AS (
    SELECT p.net_uzs::bigint AS amount_uzs, p.paid_by, p.doctor_id,
           COALESCE(p.paid_at, p.created_at) AS ts,
           (COALESCE(p.paid_at, p.created_at) AT TIME ZONE 'Asia/Tashkent')::date AS d,
           p.source::text AS source, finance_method_class(p.method::text) AS cls
      FROM doctor_payouts p
     WHERE p.clinic_id = p_clinic AND p.status = 'paid' AND p_register = 'reception'
       AND (COALESCE(p.paid_at, p.created_at) AT TIME ZONE 'Asia/Tashkent')::date <= p_to
  ),
  dep AS (
    SELECT s.amount_uzs::bigint AS amount_uzs, s.reason, s.recorded_by, s.created_at,
           (s.created_at AT TIME ZONE 'Asia/Tashkent')::date AS d
      FROM safe_deposits s
     WHERE s.clinic_id = p_clinic AND s.register = p_register AND s.is_void = false
       AND (s.created_at AT TIME ZONE 'Asia/Tashkent')::date <= p_to
  ),
  stx AS (
    SELECT t.id, t.amount_uzs::bigint AS amount_uzs, t.notes, t.cashier_id, t.created_at,
           (t.created_at AT TIME ZONE 'Asia/Tashkent')::date AS d
      FROM transactions t
     WHERE t.clinic_id = p_clinic AND t.register = p_register AND t.is_void = false
       AND t.source::text = 'safe'
       AND (t.created_at AT TIME ZONE 'Asia/Tashkent')::date <= p_to
  ),
  st AS (
    SELECT b.amount_uzs::bigint AS amount_uzs, b.destination, b.method::text AS method,
           b.bank_name, b.notes, b.recorded_by, b.created_at,
           (b.created_at AT TIME ZONE 'Asia/Tashkent')::date AS d
      FROM bank_settlements b
     WHERE b.clinic_id = p_clinic AND b.register = p_register AND b.is_void = false
       AND (b.created_at AT TIME ZONE 'Asia/Tashkent')::date <= p_to
  ),
  ev AS (
    -- NAQD (kassa)
    SELECT 'cash'::text AS place, d, created_at AS ts, amount_uzs AS amt, 'Naqd tushum'::text AS lbl,
           false AS xfer, transaction_id AS tx, NULL::uuid AS who, NULL::uuid AS subj, NULL::text AS note
      FROM legs WHERE cls = 'cash' AND kind = 'payment'
    UNION ALL
    SELECT 'cash', d, created_at, -abs(amount_uzs), 'Vozvrat', false, transaction_id, NULL, NULL, notes
      FROM legs WHERE cls = 'cash' AND kind = 'refund'
    UNION ALL
    SELECT 'cash', d, created_at, -abs(amount_uzs), 'Seyfga o''tkazildi', true, transaction_id, NULL, NULL, notes
      FROM legs WHERE cls = 'cash' AND kind = 'adjustment' AND lower(COALESCE(notes, '')) LIKE '%inkasatsiya%'
    UNION ALL
    SELECT 'safe', d, created_at, abs(amount_uzs), 'Kassadan o''tkazildi (inkasatsiya)', true, transaction_id, NULL, NULL, notes
      FROM legs WHERE cls = 'cash' AND kind = 'adjustment' AND lower(COALESCE(notes, '')) LIKE '%inkasatsiya%'
    UNION ALL
    SELECT 'cash', d, created_at, amount_uzs, 'Tuzatish', false, transaction_id, NULL, NULL, notes
      FROM legs WHERE cls = 'cash' AND kind = 'adjustment' AND lower(COALESCE(notes, '')) NOT LIKE '%inkasatsiya%'
    -- NAQDSIZ (terminal / hisob) — bankka hali o'tmagan
    UNION ALL
    SELECT 'pending', d, created_at, amount_uzs, 'Naqdsiz tushum', false, transaction_id, NULL, NULL, method
      FROM legs WHERE cls IN ('card', 'transfer', 'other') AND kind = 'payment' AND amount_uzs > 0
    UNION ALL
    SELECT 'pending', d, created_at, -abs(amount_uzs), 'Naqdsiz vozvrat', false, transaction_id, NULL, NULL, method
      FROM legs WHERE cls IN ('card', 'transfer', 'other')
                  AND (kind = 'refund' OR (kind = 'payment' AND amount_uzs < 0))
    -- Rasxot (finance_balances_asof bilan bir xil uch filtr)
    UNION ALL
    SELECT 'cash', d, created_at, -amount_uzs, 'Rasxot', false, NULL, recorded_by, NULL, description
      FROM ex WHERE cls = 'cash' AND (source IS NULL OR source <> 'safe')
    UNION ALL
    SELECT 'safe', d, created_at, -amount_uzs, 'Rasxot (seyfdan)', false, NULL, recorded_by, NULL, description
      FROM ex WHERE source = 'safe'
    UNION ALL
    SELECT 'bank', d, created_at, -amount_uzs, 'Rasxot (naqdsiz)', false, NULL, recorded_by, NULL, description
      FROM ex WHERE cls <> 'cash'
    -- Maosh
    UNION ALL
    SELECT 'cash', d, ts, -amount_uzs, 'Maosh', false, NULL, paid_by, doctor_id, NULL
      FROM po WHERE cls = 'cash' AND (source IS NULL OR source <> 'safe')
    UNION ALL
    SELECT 'safe', d, ts, -amount_uzs, 'Maosh (seyfdan)', false, NULL, paid_by, doctor_id, NULL
      FROM po WHERE source = 'safe'
    UNION ALL
    SELECT 'bank', d, ts, -amount_uzs, 'Maosh (naqdsiz)', false, NULL, paid_by, doctor_id, NULL
      FROM po WHERE cls <> 'cash'
    -- Seyf: qo'lda kirim va seyfdan to'lov
    UNION ALL
    SELECT 'safe', d, created_at, amount_uzs, 'Seyfga qo''lda kirim', false, NULL, recorded_by, NULL, reason
      FROM dep
    UNION ALL
    SELECT 'safe', d, created_at, -abs(amount_uzs), 'Seyfdan to''lov', false, id, NULL, NULL, notes
      FROM stx
    -- Naqdsiz pulni olish (hisob-kitob)
    UNION ALL
    SELECT 'pending', d, created_at, -amount_uzs, 'Bankka / seyfga olindi', true, NULL, recorded_by, NULL, method
      FROM st
    UNION ALL
    SELECT 'bank', d, created_at, amount_uzs, 'Bankka tushdi', true, NULL, recorded_by, NULL,
           concat_ws(' · ', method, NULLIF(bank_name, ''))
      FROM st WHERE destination = 'bank'
    UNION ALL
    SELECT 'safe', d, created_at, amount_uzs, 'Naqdsiz pul seyfga', true, NULL, recorded_by, NULL, method
      FROM st WHERE destination = 'safe'
  ),
  places AS (
    SELECT * FROM (VALUES ('cash', 1), ('safe', 2), ('pending', 3), ('bank', 4)) v(place, ord)
  ),
  agg AS (
    SELECT place,
           COALESCE(SUM(amt) FILTER (WHERE d < p_from), 0)::bigint AS opening,
           COALESCE(SUM(amt) FILTER (WHERE d >= p_from AND amt > 0), 0)::bigint AS inflow,
           COALESCE(-SUM(amt) FILTER (WHERE d >= p_from AND amt < 0), 0)::bigint AS outflow,
           COUNT(*) FILTER (WHERE d >= p_from AND amt > 0) AS in_count,
           COUNT(*) FILTER (WHERE d >= p_from AND amt < 0) AS out_count,
           COALESCE(SUM(amt), 0)::bigint AS closing
      FROM ev
     GROUP BY place
  ),
  lasts AS (
    SELECT DISTINCT ON (place, k) place, k, ts, amt, lbl, tx, who, subj, note
      FROM (
        SELECT ev.*, CASE WHEN amt > 0 THEN 'in' ELSE 'out' END AS k FROM ev WHERE amt <> 0
        UNION ALL
        SELECT ev.*, 'xfer' AS k FROM ev WHERE xfer AND amt <> 0
      ) z
     ORDER BY place, k, ts DESC
  ),
  lasts_named AS (
    SELECT l.place, l.k,
           jsonb_build_object(
             'at', l.ts,
             'amount', abs(l.amt),
             'label', l.lbl,
             'by', pw.full_name,
             'subject', ps.full_name,
             'note', NULLIF(l.note, '')
           ) AS j
      FROM lasts l
      LEFT JOIN transactions t ON t.id = l.tx
      LEFT JOIN profiles pw ON pw.id = COALESCE(l.who, t.cashier_id)
      LEFT JOIN profiles ps ON ps.id = l.subj
  ),
  days AS (
    SELECT g::date AS d
      FROM generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g
     WHERE p_to - p_from <= 400
  ),
  dn AS (
    SELECT place, d, SUM(amt)::bigint AS net FROM ev WHERE d >= p_from GROUP BY place, d
  ),
  grid AS (
    SELECT days.d, pl.place,
           COALESCE(a.opening, 0)
             + SUM(COALESCE(dn.net, 0)) OVER (PARTITION BY pl.place ORDER BY days.d) AS bal
      FROM days
     CROSS JOIN places pl
      LEFT JOIN agg a ON a.place = pl.place
      LEFT JOIN dn ON dn.place = pl.place AND dn.d = days.d
  )
  SELECT jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'register', p_register,
    'places', (
      SELECT jsonb_agg(
               jsonb_build_object(
                 'place', pl.place,
                 'opening', COALESCE(a.opening, 0),
                 'inflow', COALESCE(a.inflow, 0),
                 'outflow', COALESCE(a.outflow, 0),
                 'in_count', COALESCE(a.in_count, 0),
                 'out_count', COALESCE(a.out_count, 0),
                 'closing', COALESCE(a.closing, 0),
                 'last_in', (SELECT j FROM lasts_named x WHERE x.place = pl.place AND x.k = 'in'),
                 'last_out', (SELECT j FROM lasts_named x WHERE x.place = pl.place AND x.k = 'out'),
                 'last_transfer', (SELECT j FROM lasts_named x WHERE x.place = pl.place AND x.k = 'xfer')
               ) ORDER BY pl.ord)
        FROM places pl
        LEFT JOIN agg a ON a.place = pl.place
    ),
    'daily', (
      SELECT jsonb_agg(
               jsonb_build_object('d', p.d, 'cash', p.cash, 'safe', p.safe,
                                  'pending', p.pending, 'bank', p.bank)
               ORDER BY p.d)
        FROM (
          SELECT g.d,
                 MAX(g.bal) FILTER (WHERE g.place = 'cash')::bigint AS cash,
                 MAX(g.bal) FILTER (WHERE g.place = 'safe')::bigint AS safe,
                 MAX(g.bal) FILTER (WHERE g.place = 'pending')::bigint AS pending,
                 MAX(g.bal) FILTER (WHERE g.place = 'bank')::bigint AS bank
            FROM grid g
           GROUP BY g.d
        ) p
    )
  );
$$;

COMMENT ON FUNCTION public.finance_place_movements(uuid, text, date, date) IS
  'Kassa/seyf/yo''ldagi/bank: davr boshi, kirdi, chiqdi, oxiri, oxirgi kirim/chiqim/o''tkazma va kunma-kun qoldiq. finance_balances_asof bilan bir xil sinflash.';

REVOKE ALL ON FUNCTION public.finance_place_movements(uuid, text, date, date) FROM public;
REVOKE ALL ON FUNCTION public.finance_place_movements(uuid, text, date, date) FROM anon;
REVOKE ALL ON FUNCTION public.finance_place_movements(uuid, text, date, date) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.finance_place_movements(uuid, text, date, date) TO service_role;

NOTIFY pgrst, 'reload schema';
