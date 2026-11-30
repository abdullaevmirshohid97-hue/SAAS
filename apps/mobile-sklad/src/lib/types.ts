// API javoblari (Sklad 2.1). Faqat ilova ishlatadigan maydonlar.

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

export type Unit = { id?: string; name: string; factor: string | number; barcode: string | null };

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
  is_active: boolean;
  units?: Unit[] | null;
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
};

export type Lookup = {
  product: Product & { unit_id: string | null; unit_name: string | null; factor: string };
  unit: { id: string; name: string; factor: number } | null;
  scan: { kind: string; expiry: string | null; batch: string | null };
  lot: { lot_id: string; lot_no: string; expiry_date: string | null } | null;
};

export type Warehouse = {
  id: string;
  code: string;
  name: string;
  kind: string;
  is_active: boolean;
};
export type Party = {
  id: string;
  name: string;
  phone: string | null;
  code?: string | null;
  balance?: string;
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
  image: MediaRef | null;
};

export type Paged<T> = { items: T[]; total: number };
