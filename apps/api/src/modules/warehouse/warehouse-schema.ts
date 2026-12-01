// =============================================================================
// CLARY Sklad — kompaniya (tenant) bazasi sxemasi, VERSIYALI migratsiyalar.
// =============================================================================
// Bu SQL faqat kompaniyaning ALOHIDA Postgres bazasida (tenant roli nomidan)
// bajariladi — CLARY Clinic/Supabase bazasiga hech qachon tegmaydi.
//
// Qoidalar:
//   • Har versiya bitta tranzaksiyada (warehouse-migrate.ts) — yarim qo'llanmaydi.
//   • Qo'llangan versiya warehouse_schema_migrations da; qayta ishlamaydi.
//   • Tartib — ro'yxat tartibi (satr solishtirish emas). Yangi o'zgarish = YANGI
//     versiya oxiriga; eski versiyani o'zgartirish TAQIQLANADI.
//   • Baza birinchi so'rovda avtomatik yangilanadi (deploy'da qo'lda qadam yo'q).
// =============================================================================

export type WarehouseMigration = { version: string; statements: readonly string[] };

/** 1.0.0 + 1.1.0 (C3 MVP) — idempotent; eski bazalarda qayta ishlasa ham xavfsiz. */
const BASELINE_1_1_0: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS warehouse_schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS warehouse_meta (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    tenant_id UUID NOT NULL,
    schema_version TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS warehouse_users (
    user_id UUID PRIMARY KEY,
    role TEXT NOT NULL CHECK (role IN ('warehouse_owner', 'warehouse_admin', 'warehouse_manager', 'warehouse_operator', 'warehouse_viewer')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS warehouses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    address TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS product_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id UUID REFERENCES product_categories(id),
    name TEXT NOT NULL,
    code TEXT UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id UUID REFERENCES product_categories(id),
    sku TEXT NOT NULL UNIQUE,
    barcode TEXT UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    base_unit TEXT NOT NULL DEFAULT 'pcs',
    purchase_price NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
    sale_price NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS stock_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_id UUID NOT NULL REFERENCES warehouses(id),
    product_id UUID NOT NULL REFERENCES products(id),
    movement_type TEXT NOT NULL CHECK (movement_type IN ('opening', 'receipt', 'issue', 'transfer_in', 'transfer_out', 'adjustment', 'return_in', 'return_out')),
    quantity NUMERIC(18, 3) NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    reference_type TEXT,
    reference_id UUID,
    note TEXT,
    created_by UUID,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_stock_ledger_product_warehouse_date
    ON stock_ledger(product_id, warehouse_id, occurred_at DESC)`,
  `CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    tax_id TEXT,
    phone TEXT,
    email TEXT,
    credit_limit NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS suppliers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    tax_id TEXT,
    phone TEXT,
    email TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS purchase_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number TEXT NOT NULL UNIQUE,
    supplier_id UUID NOT NULL REFERENCES suppliers(id),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'partially_received', 'received', 'cancelled')),
    currency CHAR(3) NOT NULL DEFAULT 'UZS',
    total_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS purchase_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES products(id),
    quantity NUMERIC(18, 3) NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(18, 2) NOT NULL CHECK (unit_cost >= 0),
    received_quantity NUMERIC(18, 3) NOT NULL DEFAULT 0 CHECK (received_quantity >= 0)
  )`,
  `CREATE TABLE IF NOT EXISTS sales_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number TEXT NOT NULL UNIQUE,
    customer_id UUID NOT NULL REFERENCES customers(id),
    warehouse_id UUID NOT NULL REFERENCES warehouses(id),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'picking', 'packed', 'dispatched', 'completed', 'cancelled')),
    currency CHAR(3) NOT NULL DEFAULT 'UZS',
    total_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS sales_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sales_order_id UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES products(id),
    quantity NUMERIC(18, 3) NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(18, 2) NOT NULL CHECK (unit_price >= 0)
  )`,
  `CREATE TABLE IF NOT EXISTS warehouse_audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id UUID,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID,
    before_data JSONB,
    after_data JSONB,
    request_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_warehouse_audit_created_at
    ON warehouse_audit_events(created_at DESC)`,
  // --- 1.1.0 (C3 MVP): harakat turlari, o'zgarmas ledger, qoldiq, chakana xaridor ---
  `ALTER TABLE stock_ledger DROP CONSTRAINT IF EXISTS stock_ledger_movement_type_check`,
  `ALTER TABLE stock_ledger ADD CONSTRAINT stock_ledger_movement_type_check CHECK (movement_type IN (
    'opening', 'receipt', 'issue', 'transfer_in', 'transfer_out', 'adjustment', 'adjustment_in',
    'adjustment_out', 'return_in', 'return_out', 'sale'))`,
  // Tovar harakati tarixi O'ZGARMAS: xato — teskari harakat bilan tuzatiladi.
  `CREATE OR REPLACE FUNCTION stock_ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $fn$
    BEGIN
      RAISE EXCEPTION 'stock_ledger o''zgarmas: tuzatish uchun teskari harakat yozing';
    END;
  $fn$`,
  `DROP TRIGGER IF EXISTS stock_ledger_no_update ON stock_ledger`,
  `CREATE TRIGGER stock_ledger_no_update BEFORE UPDATE OR DELETE ON stock_ledger
    FOR EACH ROW EXECUTE FUNCTION stock_ledger_immutable()`,
  // Qoldiq = kirimlar − chiqimlar (ombor × mahsulot).
  `CREATE OR REPLACE VIEW stock_balances AS
    SELECT warehouse_id, product_id,
           SUM(CASE WHEN movement_type IN ('opening', 'receipt', 'transfer_in', 'return_in',
                                           'adjustment', 'adjustment_in')
                    THEN quantity ELSE -quantity END) AS quantity,
           MAX(occurred_at) AS last_movement_at
      FROM stock_ledger
     GROUP BY warehouse_id, product_id`,
  // Chakana sotuv uchun standart xaridor (sales_orders.customer_id NOT NULL).
  `INSERT INTO customers (code, name) VALUES ('WALKIN', 'Chakana xaridor') ON CONFLICT (code) DO NOTHING`,
];

const ts = 'TIMESTAMPTZ NOT NULL DEFAULT now()';
const IN_TYPES = `('opening','receipt','transfer_in','return_in','adjustment','adjustment_in','reversal_in')`;

/**
 * 2.0.0 — Sklad 2.0 poydevori (Oracle uslubi): sozlamalar, RBAC, qurilmalar,
 * hujjatlar (qoralama → o'tkazilgan → storno), qoldiq jadvali + o'rtacha tannarx
 * (trigger), partiya/muddat, kontragent hisobi, kassa/to'lov/smena. Eski
 * (1.1.0) harakatlar "ESKI-" hujjatlarga yig'iladi, qoldiq jurnaldan tiklanadi.
 */
const V2_0_0: readonly string[] = [
  // --- Sozlamalar -------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS company_settings (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    closed_through DATE,
    updated_by UUID,
    updated_at ${ts}
  )`,
  `INSERT INTO company_settings (singleton) VALUES (TRUE) ON CONFLICT DO NOTHING`,

  // --- RBAC -------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{1,39}$'),
    name TEXT NOT NULL,
    description TEXT,
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    permissions TEXT[] NOT NULL DEFAULT '{}',
    max_discount_pct NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (max_discount_pct BETWEEN 0 AND 100),
    created_at ${ts},
    updated_at ${ts}
  )`,
  `INSERT INTO roles (code, name, is_system) VALUES
    ('owner', 'Ega', TRUE), ('admin', 'Administrator', TRUE), ('manager', 'Menejer', TRUE),
    ('operator', 'Operator', TRUE), ('storekeeper', 'Omborchi', TRUE), ('cashier', 'Kassir', TRUE),
    ('accountant', 'Buxgalter', TRUE), ('viewer', 'Kuzatuvchi', TRUE)
    ON CONFLICT (code) DO NOTHING`,
  `ALTER TABLE warehouse_users ADD COLUMN IF NOT EXISTS role_id UUID REFERENCES roles(id)`,
  `ALTER TABLE warehouse_users ADD COLUMN IF NOT EXISTS full_name TEXT`,
  `ALTER TABLE warehouse_users ADD COLUMN IF NOT EXISTS email TEXT`,
  `ALTER TABLE warehouse_users ADD COLUMN IF NOT EXISTS phone TEXT`,
  // NULL — barcha omborlar; aks holda faqat shu omborlarda ishlaydi.
  `ALTER TABLE warehouse_users ADD COLUMN IF NOT EXISTS warehouse_ids UUID[]`,
  `ALTER TABLE warehouse_users ADD COLUMN IF NOT EXISTS updated_at ${ts}`,

  // --- Omborlar (Oracle: organization/subinventory) ----------------------------
  `ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'main'
    CHECK (kind IN ('main', 'store', 'transit', 'defect'))`,
  `ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS responsible_user_id UUID`,
  `ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS note TEXT`,

  // --- Qurilmalar (kassa, desktop, planshet) + printer sozlamalari --------------
  `CREATE TABLE IF NOT EXISTS devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_key TEXT NOT NULL UNIQUE CHECK (length(device_key) BETWEEN 16 AND 80),
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'pos' CHECK (kind IN ('pos', 'desktop', 'tablet', 'phone', 'other')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'blocked')),
    warehouse_id UUID REFERENCES warehouses(id),
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    platform TEXT,
    user_agent TEXT,
    last_seen_at TIMESTAMPTZ,
    last_user_id UUID,
    created_by UUID,
    created_at ${ts},
    updated_at ${ts}
  )`,

  // --- Katalog (Oracle: Item Master) -------------------------------------------
  `ALTER TABLE product_categories ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS brand TEXT`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS mxik_code TEXT`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS package_code TEXT`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5, 2) CHECK (vat_rate IS NULL OR vat_rate BETWEEN 0 AND 100)`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS wholesale_price NUMERIC(18, 2) CHECK (wholesale_price IS NULL OR wholesale_price >= 0)`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS markup_pct NUMERIC(7, 2) CHECK (markup_pct IS NULL OR markup_pct >= 0)`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS min_qty NUMERIC(18, 3) CHECK (min_qty IS NULL OR min_qty >= 0)`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS max_qty NUMERIC(18, 3) CHECK (max_qty IS NULL OR max_qty >= 0)`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS lead_time_days INT CHECK (lead_time_days IS NULL OR lead_time_days BETWEEN 0 AND 365)`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS track_lots BOOLEAN NOT NULL DEFAULT FALSE`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS last_cost NUMERIC(18, 4) NOT NULL DEFAULT 0`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS default_supplier_id UUID REFERENCES suppliers(id)`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS note TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_products_name ON products (lower(name))`,
  `CREATE INDEX IF NOT EXISTS idx_products_category ON products (category_id)`,
  // Qo'shimcha birlik / qadoq (1 quti = 12 dona) — o'z shtrix-kodi bo'lishi mumkin.
  `CREATE TABLE IF NOT EXISTS product_units (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    factor NUMERIC(18, 3) NOT NULL CHECK (factor > 0),
    barcode TEXT UNIQUE,
    created_at ${ts}
  )`,
  `CREATE INDEX IF NOT EXISTS idx_product_units_product ON product_units (product_id)`,

  // --- Partiya / yaroqlilik muddati ---------------------------------------------
  `CREATE TABLE IF NOT EXISTS stock_lots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES products(id),
    lot_no TEXT NOT NULL DEFAULT '',
    expiry_date DATE,
    created_at ${ts}
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_stock_lots_key
    ON stock_lots (product_id, lot_no, COALESCE(expiry_date, DATE '9999-12-31'))`,

  // --- Kontragentlar ------------------------------------------------------------
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS address TEXT`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS note TEXT`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS price_type TEXT NOT NULL DEFAULT 'retail'
    CHECK (price_type IN ('retail', 'wholesale'))`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS payment_terms_days INT`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS updated_at ${ts}`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS address TEXT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS note TEXT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS payment_terms_days INT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS updated_at ${ts}`,
  `CREATE INDEX IF NOT EXISTS idx_customers_name ON customers (lower(name))`,
  `CREATE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers (lower(name))`,

  // --- Kassa hisoblari va smenalar -----------------------------------------------
  `CREATE TABLE IF NOT EXISTS cash_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('cash', 'card', 'bank', 'click', 'payme', 'uzum', 'other')),
    currency CHAR(3) NOT NULL DEFAULT 'UZS',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INT NOT NULL DEFAULT 0,
    created_at ${ts}
  )`,
  `INSERT INTO cash_accounts (code, name, kind, sort_order) VALUES
    ('CASH', 'Naqd kassa', 'cash', 1), ('CARD', 'Plastik karta', 'card', 2),
    ('BANK', 'Bank (o''tkazma)', 'bank', 3), ('CLICK', 'Click', 'click', 4), ('PAYME', 'Payme', 'payme', 5)
    ON CONFLICT (code) DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS cash_shifts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    number TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    user_id UUID NOT NULL,
    device_id UUID REFERENCES devices(id),
    warehouse_id UUID REFERENCES warehouses(id),
    opened_at ${ts},
    opening_cash NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
    closed_at TIMESTAMPTZ,
    closing_cash NUMERIC(18, 2),
    expected_cash NUMERIC(18, 2),
    totals JSONB,
    note TEXT
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_cash_shifts_open_user ON cash_shifts (user_id) WHERE status = 'open'`,

  // --- Hujjatlar ------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS doc_sequences (
    series TEXT NOT NULL,
    year INT NOT NULL,
    last_no BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (series, year)
  )`,
  `CREATE TABLE IF NOT EXISTS stock_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doc_type TEXT NOT NULL CHECK (doc_type IN
      ('receipt', 'issue', 'transfer', 'return_out', 'count', 'opening', 'sale', 'return_in')),
    number TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'reserved', 'in_transit', 'posted', 'cancelled')),
    doc_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Tashkent')::date),
    warehouse_id UUID NOT NULL REFERENCES warehouses(id),
    to_warehouse_id UUID REFERENCES warehouses(id),
    supplier_id UUID REFERENCES suppliers(id),
    customer_id UUID REFERENCES customers(id),
    source_document_id UUID REFERENCES stock_documents(id),
    reason TEXT,
    external_ref TEXT,
    currency CHAR(3) NOT NULL DEFAULT 'UZS',
    rate NUMERIC(18, 4) NOT NULL DEFAULT 1 CHECK (rate > 0),
    price_type TEXT,
    extra_cost NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (extra_cost >= 0),
    subtotal NUMERIC(18, 2) NOT NULL DEFAULT 0,
    discount_total NUMERIC(18, 2) NOT NULL DEFAULT 0,
    total NUMERIC(18, 2) NOT NULL DEFAULT 0,
    total_base NUMERIC(18, 2) NOT NULL DEFAULT 0,
    cost_total NUMERIC(18, 2) NOT NULL DEFAULT 0,
    paid_base NUMERIC(18, 2) NOT NULL DEFAULT 0,
    note TEXT,
    meta JSONB NOT NULL DEFAULT '{}'::jsonb,
    device_id UUID REFERENCES devices(id),
    shift_id UUID REFERENCES cash_shifts(id),
    idempotency_key TEXT UNIQUE,
    created_by UUID,
    created_at ${ts},
    updated_at ${ts},
    posted_by UUID,
    posted_at TIMESTAMPTZ,
    received_by UUID,
    received_at TIMESTAMPTZ,
    cancelled_by UUID,
    cancelled_at TIMESTAMPTZ,
    cancel_reason TEXT,
    CHECK (doc_type <> 'transfer' OR (to_warehouse_id IS NOT NULL AND to_warehouse_id <> warehouse_id))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_stock_documents_type_date ON stock_documents (doc_type, doc_date DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_documents_created ON stock_documents (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_documents_customer ON stock_documents (customer_id)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_documents_supplier ON stock_documents (supplier_id)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_documents_shift ON stock_documents (shift_id)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_documents_source ON stock_documents (source_document_id)`,
  `CREATE TABLE IF NOT EXISTS stock_document_lines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES stock_documents(id) ON DELETE CASCADE,
    line_no INT NOT NULL,
    product_id UUID NOT NULL REFERENCES products(id),
    quantity NUMERIC(18, 3) NOT NULL CHECK (quantity >= 0),
    unit_label TEXT,
    unit_factor NUMERIC(18, 3) NOT NULL DEFAULT 1 CHECK (unit_factor > 0),
    price NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (price >= 0),
    discount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
    amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
    lot_id UUID REFERENCES stock_lots(id),
    lot_no TEXT,
    expiry_date DATE,
    system_qty NUMERIC(18, 3),
    source_line_id UUID REFERENCES stock_document_lines(id),
    note TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_stock_document_lines_doc ON stock_document_lines (document_id, line_no)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_document_lines_product ON stock_document_lines (product_id)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_document_lines_source ON stock_document_lines (source_line_id)`,

  // --- Jurnal kengaytmasi ----------------------------------------------------------
  `ALTER TABLE stock_ledger ADD COLUMN IF NOT EXISTS document_id UUID REFERENCES stock_documents(id)`,
  `ALTER TABLE stock_ledger ADD COLUMN IF NOT EXISTS line_id UUID REFERENCES stock_document_lines(id)`,
  `ALTER TABLE stock_ledger ADD COLUMN IF NOT EXISTS lot_id UUID REFERENCES stock_lots(id)`,
  `ALTER TABLE stock_ledger ADD COLUMN IF NOT EXISTS doc_date DATE`,
  // Sotuv/vozvrat qatorida: bir birlik sof narxi (asosiy valyutada) — tushum jurnaldan hisoblanadi.
  `ALTER TABLE stock_ledger ADD COLUMN IF NOT EXISTS unit_price NUMERIC(18, 4)`,
  `ALTER TABLE stock_ledger DROP CONSTRAINT IF EXISTS stock_ledger_movement_type_check`,
  `ALTER TABLE stock_ledger ADD CONSTRAINT stock_ledger_movement_type_check CHECK (movement_type IN (
    'opening', 'receipt', 'issue', 'transfer_in', 'transfer_out', 'adjustment', 'adjustment_in',
    'adjustment_out', 'return_in', 'return_out', 'sale', 'reversal_in', 'reversal_out'))`,
  `CREATE INDEX IF NOT EXISTS idx_stock_ledger_document ON stock_ledger (document_id)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_ledger_line ON stock_ledger (line_id)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_ledger_docdate ON stock_ledger (doc_date, product_id)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_ledger_type_date ON stock_ledger (movement_type, occurred_at)`,

  // --- Eski (1.1.0) harakatlar → "ESKI-" hujjatlar ------------------------------------
  `CREATE OR REPLACE FUNCTION sklad_legacy_doc_type(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $fn$
    SELECT CASE
      WHEN t IN ('transfer_in', 'transfer_out') THEN 'transfer'
      WHEN t IN ('adjustment', 'adjustment_in', 'adjustment_out') THEN 'count'
      WHEN t IN ('sale', 'return_in', 'return_out', 'opening', 'receipt') THEN t
      ELSE 'issue' END
  $fn$`,
  `DO $mig$
  DECLARE g RECORD; d UUID; n INT := 0; walkin UUID;
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM stock_ledger WHERE document_id IS NULL) THEN RETURN; END IF;
    SELECT id INTO walkin FROM customers WHERE code = 'WALKIN';
    ALTER TABLE stock_ledger DISABLE TRIGGER stock_ledger_no_update;
    FOR g IN
      SELECT l.occurred_at, l.created_by, sklad_legacy_doc_type(l.movement_type) AS doc_type,
             (array_agg(l.warehouse_id ORDER BY l.created_at) FILTER (WHERE l.movement_type <> 'transfer_in'))[1] AS wh,
             (array_agg(l.warehouse_id ORDER BY l.created_at) FILTER (WHERE l.movement_type = 'transfer_in'))[1] AS to_wh,
             max(l.reference_id::text) FILTER (WHERE l.reference_type = 'sales_order') AS so_id,
             max(l.note) AS note
        FROM stock_ledger l
       WHERE l.document_id IS NULL
       GROUP BY l.occurred_at, l.created_by, sklad_legacy_doc_type(l.movement_type)
       ORDER BY l.occurred_at
    LOOP
      n := n + 1;
      INSERT INTO stock_documents (doc_type, number, status, doc_date, warehouse_id, to_warehouse_id,
                                   customer_id, note, created_by, created_at, posted_by, posted_at, meta)
      VALUES (g.doc_type, 'ESKI-' || lpad(n::text, 6, '0'), 'posted',
              (g.occurred_at AT TIME ZONE 'Asia/Tashkent')::date, COALESCE(g.wh, g.to_wh),
              CASE WHEN g.doc_type = 'transfer' THEN g.to_wh END,
              CASE WHEN g.doc_type = 'sale' THEN walkin END, g.note, g.created_by, g.occurred_at,
              g.created_by, g.occurred_at,
              jsonb_build_object('legacy', true, 'sales_order_id', g.so_id))
      RETURNING id INTO d;
      UPDATE stock_ledger l
         SET document_id = d, doc_date = (g.occurred_at AT TIME ZONE 'Asia/Tashkent')::date
       WHERE l.document_id IS NULL AND l.occurred_at = g.occurred_at
         AND l.created_by IS NOT DISTINCT FROM g.created_by
         AND sklad_legacy_doc_type(l.movement_type) = g.doc_type;
    END LOOP;
    INSERT INTO stock_document_lines (document_id, line_no, product_id, quantity, price, amount)
    SELECT l.document_id, row_number() OVER (PARTITION BY l.document_id ORDER BY l.created_at, l.id),
           l.product_id, l.quantity, l.unit_cost, round(l.quantity * l.unit_cost, 2)
      FROM stock_ledger l JOIN stock_documents sd ON sd.id = l.document_id
     WHERE sd.number LIKE 'ESKI-%' AND l.movement_type <> 'transfer_in';
    UPDATE stock_document_lines li SET price = soi.unit_price, amount = round(li.quantity * soi.unit_price, 2)
      FROM stock_documents sd, sales_order_items soi
     WHERE sd.id = li.document_id AND sd.doc_type = 'sale' AND sd.number LIKE 'ESKI-%'
       AND soi.sales_order_id = (sd.meta->>'sales_order_id')::uuid AND soi.product_id = li.product_id;
    UPDATE stock_ledger l SET line_id = li.id
      FROM stock_document_lines li
     WHERE li.document_id = l.document_id AND li.product_id = l.product_id AND l.line_id IS NULL;
    UPDATE stock_documents sd SET subtotal = t.s, total = t.s, total_base = t.s,
           paid_base = CASE WHEN sd.doc_type = 'sale' THEN t.s ELSE 0 END
      FROM (SELECT document_id, COALESCE(sum(amount), 0) AS s FROM stock_document_lines GROUP BY 1) t
     WHERE t.document_id = sd.id AND sd.number LIKE 'ESKI-%';
    ALTER TABLE stock_ledger ENABLE TRIGGER stock_ledger_no_update;
  END $mig$`,
  `DROP FUNCTION IF EXISTS sklad_legacy_doc_type(TEXT)`,

  // Posted hujjat qatorlari o'zgarmaydi (faqat qoralama tahrirlanadi).
  `CREATE OR REPLACE FUNCTION stock_document_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
    DECLARE st TEXT;
    BEGIN
      SELECT status INTO st FROM stock_documents WHERE id = COALESCE(NEW.document_id, OLD.document_id);
      IF st IS NOT NULL AND st <> 'draft' THEN
        RAISE EXCEPTION 'DOCUMENT_LOCKED' USING ERRCODE = 'P0001',
          DETAIL = 'O''tkazilgan hujjat qatorlari o''zgarmaydi — storno qiling';
      END IF;
      RETURN COALESCE(NEW, OLD);
    END;
  $fn$`,
  `DROP TRIGGER IF EXISTS stock_document_lines_guard ON stock_document_lines`,
  `CREATE TRIGGER stock_document_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON stock_document_lines
    FOR EACH ROW EXECUTE FUNCTION stock_document_lines_guard()`,

  // --- Qoldiq jadvali (Oracle: on-hand) — jurnaldan trigger bilan --------------------
  `CREATE TABLE IF NOT EXISTS stock_onhand (
    warehouse_id UUID NOT NULL REFERENCES warehouses(id),
    product_id UUID NOT NULL REFERENCES products(id),
    qty NUMERIC(18, 3) NOT NULL DEFAULT 0 CHECK (qty >= 0),
    reserved NUMERIC(18, 3) NOT NULL DEFAULT 0 CHECK (reserved >= 0),
    avg_cost NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (avg_cost >= 0),
    last_in_at TIMESTAMPTZ,
    last_out_at TIMESTAMPTZ,
    updated_at ${ts},
    PRIMARY KEY (warehouse_id, product_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_stock_onhand_product ON stock_onhand (product_id)`,
  `CREATE TABLE IF NOT EXISTS stock_lot_onhand (
    warehouse_id UUID NOT NULL REFERENCES warehouses(id),
    lot_id UUID NOT NULL REFERENCES stock_lots(id),
    qty NUMERIC(18, 3) NOT NULL DEFAULT 0 CHECK (qty >= 0),
    PRIMARY KEY (warehouse_id, lot_id)
  )`,
  // Eski jurnaldan boshlang'ich holat (manfiy qoldiq avval ham taqiqlangan edi).
  `INSERT INTO stock_onhand (warehouse_id, product_id, qty, avg_cost, last_in_at, last_out_at)
   SELECT warehouse_id, product_id,
          GREATEST(SUM(CASE WHEN movement_type IN ${IN_TYPES} THEN quantity ELSE -quantity END), 0),
          COALESCE(round(SUM(quantity * unit_cost) FILTER (WHERE movement_type IN ('receipt', 'opening') AND unit_cost > 0)
                   / NULLIF(SUM(quantity) FILTER (WHERE movement_type IN ('receipt', 'opening') AND unit_cost > 0), 0), 4), 0),
          MAX(occurred_at) FILTER (WHERE movement_type IN ${IN_TYPES}),
          MAX(occurred_at) FILTER (WHERE movement_type NOT IN ${IN_TYPES})
     FROM stock_ledger GROUP BY warehouse_id, product_id
   ON CONFLICT DO NOTHING`,
  `UPDATE products p SET last_cost = x.unit_cost
     FROM (SELECT DISTINCT ON (product_id) product_id, unit_cost FROM stock_ledger
            WHERE movement_type IN ('receipt', 'opening') AND unit_cost > 0
            ORDER BY product_id, occurred_at DESC) x
    WHERE x.product_id = p.id AND p.last_cost = 0`,
  // Formula warehouse-posting.ts applyMovement() bilan AYNAN bir xil (testlanadi).
  `CREATE OR REPLACE FUNCTION stock_ledger_apply() RETURNS trigger LANGUAGE plpgsql AS $fn$
    DECLARE cq NUMERIC; ca NUMERIC; nq NUMERIC; na NUMERIC; s INT;
    BEGIN
      s := CASE WHEN NEW.movement_type IN ${IN_TYPES} THEN 1 ELSE -1 END;
      INSERT INTO stock_onhand (warehouse_id, product_id) VALUES (NEW.warehouse_id, NEW.product_id)
        ON CONFLICT DO NOTHING;
      SELECT qty, avg_cost INTO cq, ca FROM stock_onhand
       WHERE warehouse_id = NEW.warehouse_id AND product_id = NEW.product_id FOR UPDATE;
      IF s > 0 THEN
        nq := cq + NEW.quantity;
        na := CASE WHEN nq > 0 THEN (cq * ca + NEW.quantity * NEW.unit_cost) / nq ELSE ca END;
        UPDATE stock_onhand SET qty = nq, avg_cost = GREATEST(round(na, 4), 0),
               last_in_at = NEW.occurred_at, updated_at = now()
         WHERE warehouse_id = NEW.warehouse_id AND product_id = NEW.product_id;
      ELSE
        nq := cq - NEW.quantity;
        IF nq < 0 THEN
          RAISE EXCEPTION 'INSUFFICIENT_STOCK' USING ERRCODE = 'P0001',
            DETAIL = format('product=%s warehouse=%s need=%s have=%s', NEW.product_id, NEW.warehouse_id, NEW.quantity, cq);
        END IF;
        na := CASE WHEN nq > 0 THEN (cq * ca - NEW.quantity * NEW.unit_cost) / nq ELSE ca END;
        UPDATE stock_onhand SET qty = nq, avg_cost = GREATEST(round(na, 4), 0),
               last_out_at = NEW.occurred_at, updated_at = now()
         WHERE warehouse_id = NEW.warehouse_id AND product_id = NEW.product_id;
      END IF;
      IF NEW.lot_id IS NOT NULL THEN
        INSERT INTO stock_lot_onhand (warehouse_id, lot_id) VALUES (NEW.warehouse_id, NEW.lot_id)
          ON CONFLICT DO NOTHING;
        UPDATE stock_lot_onhand SET qty = qty + s * NEW.quantity
         WHERE warehouse_id = NEW.warehouse_id AND lot_id = NEW.lot_id;
      END IF;
      RETURN NEW;
    END;
  $fn$`,
  `DROP TRIGGER IF EXISTS stock_ledger_apply ON stock_ledger`,
  `CREATE TRIGGER stock_ledger_apply AFTER INSERT ON stock_ledger
    FOR EACH ROW EXECUTE FUNCTION stock_ledger_apply()`,
  // Eski API/hisobotlar uchun moslik: qoldiq endi jadvaldan.
  `DROP VIEW IF EXISTS stock_balances`,
  `CREATE VIEW stock_balances AS
    SELECT warehouse_id, product_id, qty::numeric AS quantity, updated_at AS last_movement_at
      FROM stock_onhand`,

  // --- Kontragent hisobi (qarz daftari) — FAQAT qo'shiladi ------------------------------
  `CREATE TABLE IF NOT EXISTS party_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    party_type TEXT NOT NULL CHECK (party_type IN ('customer', 'supplier')),
    party_id UUID NOT NULL,
    entry_type TEXT NOT NULL,
    amount NUMERIC(18, 2) NOT NULL CHECK (amount <> 0),
    document_id UUID REFERENCES stock_documents(id),
    payment_id UUID,
    occurred_on DATE NOT NULL,
    note TEXT,
    created_by UUID,
    created_at ${ts}
  )`,
  `CREATE INDEX IF NOT EXISTS idx_party_ledger_party ON party_ledger (party_type, party_id, occurred_on)`,
  `CREATE INDEX IF NOT EXISTS idx_party_ledger_document ON party_ledger (document_id)`,
  `CREATE OR REPLACE FUNCTION party_ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $fn$
    BEGIN
      RAISE EXCEPTION 'party_ledger o''zgarmas: tuzatish uchun teskari yozuv qiling';
    END;
  $fn$`,
  `DROP TRIGGER IF EXISTS party_ledger_no_update ON party_ledger`,
  `CREATE TRIGGER party_ledger_no_update BEFORE UPDATE OR DELETE ON party_ledger
    FOR EACH ROW EXECUTE FUNCTION party_ledger_immutable()`,

  // --- To'lovlar --------------------------------------------------------------------------
  `CREATE TABLE IF NOT EXISTS payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    number TEXT NOT NULL UNIQUE,
    direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    kind TEXT NOT NULL CHECK (kind IN
      ('sale', 'refund', 'customer_payment', 'supplier_payment', 'expense', 'income', 'transfer')),
    status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'cancelled')),
    cash_account_id UUID NOT NULL REFERENCES cash_accounts(id),
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    currency CHAR(3) NOT NULL DEFAULT 'UZS',
    rate NUMERIC(18, 4) NOT NULL DEFAULT 1 CHECK (rate > 0),
    amount_currency NUMERIC(18, 2) NOT NULL CHECK (amount_currency > 0),
    party_type TEXT CHECK (party_type IS NULL OR party_type IN ('customer', 'supplier')),
    party_id UUID,
    document_id UUID REFERENCES stock_documents(id),
    transfer_group UUID,
    -- Storno: teskari yo'nalishdagi YANGI yozuv (asl yozuv o'chirilmaydi — hisobot siljimaydi).
    reverses_id UUID REFERENCES payments(id),
    category TEXT,
    note TEXT,
    occurred_on DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Tashkent')::date),
    shift_id UUID REFERENCES cash_shifts(id),
    device_id UUID REFERENCES devices(id),
    created_by UUID,
    created_at ${ts},
    cancelled_by UUID,
    cancelled_at TIMESTAMPTZ,
    cancel_reason TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payments_account_date ON payments (cash_account_id, occurred_on)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_document ON payments (document_id)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_party ON payments (party_type, party_id)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_shift ON payments (shift_id)`,
  `CREATE INDEX IF NOT EXISTS idx_warehouse_audit_entity ON warehouse_audit_events (entity_type, entity_id)`,
  // Fon ishlari (Telegram kunlik xulosa va h.k.) — bir kunda bir marta, bitta jarayon.
  `CREATE TABLE IF NOT EXISTS job_runs (
    job TEXT PRIMARY KEY,
    last_run_on DATE,
    last_run_at TIMESTAMPTZ
  )`,
];

/**
 * 2.1.0 — mahsulot suratlari va hujjat ilovalari (masalan, nakladnoy surati).
 * Faylning O'ZI diskda (SKLAD_MEDIA_DIR/<tenant>/<aa>/<sha256>.<ext>), bazada
 * faqat metama'lumot. Kontent-adreslangan: bir xil surat bir marta saqlanadi,
 * qurilmalar ham sha256 bo'yicha keshlaydi (eskirmaydi). O'chirish — yumshoq.
 */
const V2_1_0: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS media (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_type TEXT NOT NULL CHECK (owner_type IN ('product', 'document')),
    owner_id UUID NOT NULL,
    sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    ext TEXT NOT NULL CHECK (ext IN ('jpg', 'png', 'webp')),
    bytes INTEGER NOT NULL CHECK (bytes > 0),
    width INTEGER,
    height INTEGER,
    thumb_sha256 TEXT NOT NULL CHECK (thumb_sha256 ~ '^[0-9a-f]{64}$'),
    thumb_ext TEXT NOT NULL CHECK (thumb_ext IN ('jpg', 'png', 'webp')),
    thumb_bytes INTEGER NOT NULL CHECK (thumb_bytes > 0),
    sort INTEGER NOT NULL DEFAULT 0,
    note TEXT,
    device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
    created_by UUID,
    created_at ${ts},
    deleted_at TIMESTAMPTZ,
    deleted_by UUID
  )`,
  // Bitta egaga bir xil surat ikki marta biriktirilmaydi (mobil qayta yuborishi — idempotent).
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_media_owner_sha ON media (owner_type, owner_id, sha256)
     WHERE deleted_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS idx_media_owner ON media (owner_type, owner_id, sort) WHERE deleted_at IS NULL`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS image_id UUID REFERENCES media(id) ON DELETE SET NULL`,
];

/**
 * 2.2.0 — telefondagi birinchi haqiqiy sinovdan keyin (2026-12-01):
 *   • yangi kompaniyada "Asosiy ombor" avtomatik (ombor bo'lmasa kirim boshi berk edi);
 *   • omborda joylar (polka/yacheyka: A1, A2 …) va mahsulot qaysi polkada turgani;
 *   • qadoq (ena) narxi — 1 quti = 15 dona, quti alohida narxda sotilishi mumkin;
 *   • markirovka (DataMatrix): har dona kodi kirimda ro'yxatga olinadi, sotuvda yopiladi;
 *   • yetkazib beruvchi anketasi (yuridik nomi, bank rekvizitlari, shartnoma) va
 *     shartnoma nusxalari (rasm yoki PDF) — media egasi 'supplier'.
 */
const V2_2_0: readonly string[] = [
  `INSERT INTO warehouses (code, name, kind)
     SELECT 'ASOSIY', 'Asosiy ombor', 'main' WHERE NOT EXISTS (SELECT 1 FROM warehouses)`,

  // --- Joylar (polka/yacheyka) --------------------------------------------------
  `CREATE TABLE IF NOT EXISTS warehouse_locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    code TEXT NOT NULL CHECK (length(code) BETWEEN 1 AND 32),
    name TEXT,
    sort_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at ${ts},
    updated_at ${ts}
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_warehouse_locations_code
     ON warehouse_locations (warehouse_id, lower(code))`,
  // Mahsulot shu omborda qaysi joyda turadi (kirim/inventarizatsiyada yangilanadi).
  `CREATE TABLE IF NOT EXISTS product_locations (
    warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    location_id UUID NOT NULL REFERENCES warehouse_locations(id) ON DELETE CASCADE,
    updated_by UUID,
    updated_at ${ts},
    PRIMARY KEY (warehouse_id, product_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_product_locations_location ON product_locations (location_id)`,
  `ALTER TABLE stock_document_lines ADD COLUMN IF NOT EXISTS location_id UUID
     REFERENCES warehouse_locations(id) ON DELETE SET NULL`,

  // --- Qadoq (ena) narxi --------------------------------------------------------
  `ALTER TABLE product_units ADD COLUMN IF NOT EXISTS sale_price NUMERIC(18, 2)
     CHECK (sale_price IS NULL OR sale_price >= 0)`,

  // --- Markirovka -----------------------------------------------------------------
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS marking_required BOOLEAN NOT NULL DEFAULT FALSE`,
  `ALTER TABLE stock_document_lines ADD COLUMN IF NOT EXISTS marking_codes TEXT[]`,
  `CREATE TABLE IF NOT EXISTS marking_codes (
    code TEXT PRIMARY KEY,
    raw TEXT NOT NULL,
    product_id UUID NOT NULL REFERENCES products(id),
    gtin TEXT,
    serial TEXT,
    lot_no TEXT,
    expiry_date DATE,
    status TEXT NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock', 'sold', 'written_off')),
    warehouse_id UUID REFERENCES warehouses(id),
    receipt_line_id UUID REFERENCES stock_document_lines(id) ON DELETE SET NULL,
    out_line_id UUID REFERENCES stock_document_lines(id) ON DELETE SET NULL,
    created_at ${ts},
    updated_at ${ts}
  )`,
  `CREATE INDEX IF NOT EXISTS idx_marking_codes_product ON marking_codes (product_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_marking_codes_receipt ON marking_codes (receipt_line_id)`,
  `CREATE INDEX IF NOT EXISTS idx_marking_codes_out ON marking_codes (out_line_id)`,

  // --- Yetkazib beruvchi anketasi ----------------------------------------------------
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS legal_name TEXT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS contact_person TEXT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS phone2 TEXT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS bank_name TEXT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS bank_account TEXT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS mfo TEXT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS vat_code TEXT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS contract_no TEXT`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS contract_date DATE`,
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS contract_until DATE`,

  // --- Media: yetkazib beruvchi hujjatlari + PDF -------------------------------------
  `ALTER TABLE media DROP CONSTRAINT IF EXISTS media_owner_type_check`,
  `ALTER TABLE media ADD CONSTRAINT media_owner_type_check
     CHECK (owner_type IN ('product', 'document', 'supplier'))`,
  `ALTER TABLE media DROP CONSTRAINT IF EXISTS media_ext_check`,
  `ALTER TABLE media ADD CONSTRAINT media_ext_check CHECK (ext IN ('jpg', 'png', 'webp', 'pdf'))`,
  `ALTER TABLE media DROP CONSTRAINT IF EXISTS media_thumb_ext_check`,
  `ALTER TABLE media ADD CONSTRAINT media_thumb_ext_check
     CHECK (thumb_ext IN ('jpg', 'png', 'webp', 'pdf'))`,
  `ALTER TABLE media ADD COLUMN IF NOT EXISTS file_name TEXT`,
];

export const WAREHOUSE_MIGRATIONS: readonly WarehouseMigration[] = [
  { version: '1.1.0', statements: BASELINE_1_1_0 },
  { version: '2.0.0', statements: V2_0_0 },
  { version: '2.1.0', statements: V2_1_0 },
  { version: '2.2.0', statements: V2_2_0 },
];

export const WAREHOUSE_SCHEMA_VERSION =
  WAREHOUSE_MIGRATIONS[WAREHOUSE_MIGRATIONS.length - 1]!.version;
