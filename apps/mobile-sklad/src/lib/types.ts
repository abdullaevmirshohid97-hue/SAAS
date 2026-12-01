// API javoblari (Sklad 2.2). Faqat ilova ishlatadigan maydonlar.

export type MediaRef = { sha: string; thumb_sha: string; url: string; thumb_url: string };
export type MediaView = MediaRef & {
  id: string;
  width: number | null;
  height: number | null;
  bytes: number;
  note: string | null;
  is_primary: boolean;
  created_by: string | null;
  created_at: string;
  /** 2.2: fayl turi (pdf — shartnoma) va asl nomi */
  ext?: 'jpg' | 'png' | 'webp' | 'pdf';
  file_name?: string | null;
};

export type Company = { id: string; name: string; slug: string; status: string; role: string };

export type Ctx = {
  tenant: { id: string; name: string; slug: string };
  user: { id: string; full_name: string | null };
  role: string;
  role_code: string;
  role_name: string;
  permissions: string[];
  is_owner: boolean;
  warehouse_ids: string[] | null;
  settings: {
    company_name?: string;
    usd_rate?: number;
    issue_reasons?: string[];
    default_warehouse_id?: string | null;
    [k: string]: unknown;
  };
  device: { id: string; name: string; status: string } | null;
  today: string;
  schema_version: string;
};

/** Qadoq (ena): 1 quti = factor dona; o'z shtrix-kodi/QR va narxi bo'lishi mumkin. */
export type Unit = {
  id?: string;
  name: string;
  factor: string | number;
  barcode: string | null;
  sale_price?: string | number | null;
};

export type LocationRef = { id: string; code: string };

export type Product = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  brand?: string | null;
  base_unit: string;
  category_id?: string | null;
  category_name?: string | null;
  sale_price: string;
  wholesale_price?: string | null;
  purchase_price?: string;
  last_cost?: string;
  avg_cost?: string;
  stock?: string;
  reserved?: string;
  available?: string;
  min_qty?: string | null;
  track_lots: boolean;
  marking_required?: boolean;
  is_active: boolean;
  units?: Unit[] | null;
  /** Tanlangan omborda qaysi polkada turgani (lookup/ro'yxatda omborga qarab). */
  location?: LocationRef | null;
  image: MediaRef | null;
};

export type ProductFull = Product & {
  description?: string | null;
  note?: string | null;
  images: MediaView[];
  stock: Array<{
    warehouse_id: string;
    warehouse_name: string;
    qty: string;
    reserved: string;
    available: string;
    avg_cost?: string;
  }>;
  lots: Array<{ warehouse_name: string; lot_no: string; expiry_date: string | null; qty: string }>;
  receipts: Array<{
    id: string;
    number: string;
    doc_date: string;
    supplier_name: string | null;
    quantity: string;
    unit_cost: string;
  }>;
  sold_30d: number;
  locations?: Array<{
    warehouse_id: string;
    warehouse_name: string;
    location_id: string;
    location_code: string;
  }>;
  marking?: { in_stock: number; sold: number };
};

export type Lookup = {
  product: Product & { unit_id: string | null; unit_name: string | null; factor: string };
  unit: { id: string; name: string; factor: number; sale_price?: number | null } | null;
  scan: {
    kind: string;
    expiry: string | null;
    batch: string | null;
    serial?: string | null;
    gtin?: string | null;
  };
  lot: { lot_id: string; lot_no: string; expiry_date: string | null } | null;
  /** Markirovka kodi (DataMatrix) — 'new' (hali ro'yxatda yo'q), 'in_stock', 'sold'… */
  marking?: { code: string; status: string; warehouse_id: string | null } | null;
};

export type Warehouse = {
  id: string;
  code: string;
  name: string;
  kind: string;
  is_active: boolean;
  address?: string | null;
  note?: string | null;
  sku_count?: number;
  location_count?: number;
};
export type Location = {
  id: string;
  warehouse_id: string;
  code: string;
  name: string | null;
  sort_order: number;
  is_active: boolean;
  product_count: number;
};
export type Party = {
  id: string;
  name: string;
  phone: string | null;
  code?: string | null;
  balance?: string;
};
/** Yetkazib beruvchi anketasi (2.2). */
export type Supplier = Party & {
  tax_id?: string | null;
  email?: string | null;
  address?: string | null;
  note?: string | null;
  is_active?: boolean;
  payment_terms_days?: number | null;
  legal_name?: string | null;
  contact_person?: string | null;
  phone2?: string | null;
  bank_name?: string | null;
  bank_account?: string | null;
  mfo?: string | null;
  vat_code?: string | null;
  contract_no?: string | null;
  contract_date?: string | null;
  contract_until?: string | null;
  file_count?: number;
  last_receipt_on?: string | null;
};
export type Statement = {
  party: Supplier;
  from: string;
  to: string;
  opening: number;
  debit: number;
  credit: number;
  closing: number;
  entries: Array<{
    id: string;
    occurred_on: string;
    entry_type: string;
    amount: string;
    note: string | null;
    document_id: string | null;
    document_number: string | null;
    payment_number: string | null;
    account_name: string | null;
    balance: number;
  }>;
};
export type StaffUser = {
  user_id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  status: string;
  is_active: boolean;
  is_owner: boolean;
  role_id: string | null;
  role_code: string;
  role_name: string;
  warehouse_ids: string[] | null;
};
export type Role = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  users: number;
};

export type DocType =
  | 'receipt'
  | 'issue'
  | 'transfer'
  | 'return_out'
  | 'count'
  | 'opening'
  | 'sale'
  | 'return_in';
export type DocStatus = 'draft' | 'reserved' | 'in_transit' | 'posted' | 'cancelled';

export type DocListItem = {
  id: string;
  doc_type: DocType;
  number: string;
  status: DocStatus;
  doc_date: string;
  warehouse_name: string;
  to_warehouse_name: string | null;
  supplier_name: string | null;
  customer_name: string | null;
  total: string;
  total_base: string;
  currency: string;
  line_count: number;
  external_ref: string | null;
  created_at: string;
};

export type DocLine = {
  id: string;
  line_no: number;
  product_id: string;
  product_name: string;
  sku: string;
  barcode: string | null;
  base_unit: string;
  quantity: string;
  price: string;
  amount: string;
  unit_label: string | null;
  unit_factor: string;
  lot_no: string | null;
  expiry_date: string | null;
  system_qty?: string | null;
  location_code?: string | null;
  marking_codes?: string[] | null;
  note?: string | null;
  image: MediaRef | null;
};

export type Doc = DocListItem & {
  warehouse_id: string;
  to_warehouse_id: string | null;
  supplier_id: string | null;
  reason: string | null;
  note: string | null;
  posted_at: string | null;
  cancelled_at: string | null;
  lines: DocLine[];
  attachments: MediaView[];
};

export type Dashboard = {
  today: { revenue: number; profit?: number; count: number };
  month: { revenue: number; profit?: number; count: number };
  stock: {
    value?: number;
    skus: number;
    low: number;
    reserved: number;
    expiring: number;
    expired: number;
  };
  pending: { drafts: number; in_transit: number; reserved: number; open_shifts: number };
};

export type StockRow = {
  warehouse_id: string;
  warehouse_name: string;
  product_id: string;
  sku: string;
  barcode: string | null;
  product_name: string;
  base_unit: string;
  qty: string;
  reserved: string;
  available: string;
  min_qty: string | null;
  sale_price: string;
  nearest_expiry: string | null;
  days_left: string | null;
  track_lots?: boolean;
  marking_required?: boolean;
  location_id?: string | null;
  location_code?: string | null;
  units?: Unit[] | null;
  image: MediaRef | null;
};

export type Paged<T> = { items: T[]; total: number };
