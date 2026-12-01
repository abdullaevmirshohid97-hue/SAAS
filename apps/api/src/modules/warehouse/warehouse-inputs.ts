import { z } from 'zod';

import { PERMISSION_KEYS } from './warehouse-rbac';

// =============================================================================
// CLARY Sklad — API kirish ma'lumotlari (zod). Bitta joyda, testlanadi.
// =============================================================================

const uuid = z.string().uuid();
const money = z.number().min(0).max(1e13);
const qty = z.number().min(0).max(1e9);
export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Sana YYYY-MM-DD');
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).optional().nullable();

export const DOC_TYPES = [
  'receipt',
  'issue',
  'transfer',
  'return_out',
  'count',
  'opening',
  'sale',
  'return_in',
] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const CURRENCIES = ['UZS', 'USD'] as const;
export const UNITS = ['pcs', 'kg', 'g', 'l', 'ml', 'm', 'm2', 'box', 'pack', 'set'] as const;

// --- Hujjat -----------------------------------------------------------------------
export const DocLineInput = z.object({
  product_id: uuid,
  /** Asosiy birlikda (dona/kg). Qadoq tanlangan bo'lsa ham UI asosiy birlikka o'giradi. */
  quantity: qty,
  price: z.number().min(0).max(1e13).optional(),
  discount: money.optional(),
  unit_label: optText(20),
  unit_factor: z.number().positive().max(1e6).optional(),
  lot_id: uuid.optional().nullable(),
  lot_no: optText(60),
  expiry_date: dateStr.optional().nullable(),
  source_line_id: uuid.optional().nullable(),
  note: optText(300),
  /** Omborning joyi (polka/yacheyka) — kirim/inventarizatsiyada mahsulot shu joyga yoziladi. */
  location_id: uuid.optional().nullable(),
  /** Markirovka (DataMatrix) kodlari — har dona uchun bittadan, skanerdan kelgan satr. */
  marking_codes: z.array(z.string().trim().min(8).max(400)).max(5000).optional().nullable(),
});
export type DocLine = z.infer<typeof DocLineInput>;

export const DocumentInput = z
  .object({
    doc_type: z.enum(DOC_TYPES),
    warehouse_id: uuid,
    to_warehouse_id: uuid.optional().nullable(),
    supplier_id: uuid.optional().nullable(),
    customer_id: uuid.optional().nullable(),
    source_document_id: uuid.optional().nullable(),
    reason: optText(60),
    external_ref: optText(80),
    currency: z.enum(CURRENCIES).default('UZS'),
    rate: z.number().positive().max(1e7).optional(),
    price_type: z.enum(['retail', 'wholesale']).optional(),
    extra_cost: money.default(0),
    doc_date: dateStr.optional(),
    note: optText(1000),
    lines: z.array(DocLineInput).min(1, 'Kamida bitta qator kerak').max(1000),
    post: z.boolean().default(false),
    /** Ko'chirishni darhol qabul qilish (yo'lda bosqichisiz). */
    receive_now: z.boolean().default(true),
    confirm_duplicate: z.boolean().optional(),
    /**
     * Mobil oflayn navbat: bir xil kalit bilan qayta yuborilsa ikkinchi hujjat
     * YARATILMAYDI — avvalgisi qaytadi (javob yo'qolgan tarmoq urinishlari).
     */
    idempotency_key: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_.:-]{8,80}$/, 'idempotency_key: 8–80 belgi (harf, raqam, - _ . :)')
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.doc_type === 'transfer') {
      if (!v.to_warehouse_id)
        ctx.addIssue({
          code: 'custom',
          path: ['to_warehouse_id'],
          message: 'Qabul qiluvchi ombor kerak',
        });
      else if (v.to_warehouse_id === v.warehouse_id)
        ctx.addIssue({
          code: 'custom',
          path: ['to_warehouse_id'],
          message: 'Bir omborning o‘ziga ko‘chirib bo‘lmaydi',
        });
    }
    if (v.currency !== 'UZS' && !v.rate) {
      ctx.addIssue({ code: 'custom', path: ['rate'], message: 'Valyuta kursi kerak' });
    }
    if (v.doc_type === 'count') {
      const ids = v.lines.map((l) => `${l.product_id}:${l.lot_id ?? ''}`);
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({
          code: 'custom',
          path: ['lines'],
          message: 'Inventarizatsiyada mahsulot ikki marta',
        });
    } else {
      v.lines.forEach((l, i) => {
        if (!(l.quantity > 0))
          ctx.addIssue({
            code: 'custom',
            path: ['lines', i, 'quantity'],
            message: 'Miqdor 0 dan katta bo‘lsin',
          });
      });
    }
    if (v.doc_type === 'return_in' && !v.source_document_id) {
      ctx.addIssue({
        code: 'custom',
        path: ['source_document_id'],
        message: 'Qaysi sotuvdan qaytgani kerak',
      });
    }
  });
export type DocumentInputT = z.infer<typeof DocumentInput>;

export const DocumentListQuery = z.object({
  type: z.enum(DOC_TYPES).optional(),
  types: z.string().max(200).optional(),
  status: z.enum(['draft', 'reserved', 'in_transit', 'posted', 'cancelled']).optional(),
  from: dateStr.optional(),
  to: dateStr.optional(),
  warehouse_id: uuid.optional(),
  customer_id: uuid.optional(),
  supplier_id: uuid.optional(),
  product_id: uuid.optional(),
  shift_id: uuid.optional(),
  created_by: uuid.optional(),
  q: text(80).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).max(1e7).default(0),
});

export const CancelInput = z.object({ reason: text(300).min(3, 'Sabab kamida 3 belgi') });

// --- Katalog ------------------------------------------------------------------------
const productFields = {
  sku: text(64).min(1),
  barcode: optText(64),
  name: text(200).min(1),
  description: optText(2000),
  category_id: uuid.optional().nullable(),
  brand: optText(80),
  base_unit: z.enum(UNITS),
  purchase_price: money,
  sale_price: money,
  wholesale_price: money.optional().nullable(),
  markup_pct: z.number().min(0).max(10000).optional().nullable(),
  vat_rate: z.number().min(0).max(100).optional().nullable(),
  mxik_code: z
    .string()
    .trim()
    .regex(/^\d{0,17}$/, 'MXIK — 17 tagacha raqam')
    .optional()
    .nullable(),
  package_code: optText(20),
  min_qty: qty.optional().nullable(),
  max_qty: qty.optional().nullable(),
  lead_time_days: z.number().int().min(0).max(365).optional().nullable(),
  track_lots: z.boolean(),
  marking_required: z.boolean(),
  default_supplier_id: uuid.optional().nullable(),
  is_active: z.boolean(),
  note: optText(1000),
};
export const ProductInput = z.object({
  ...productFields,
  sku: productFields.sku.optional(),
  base_unit: productFields.base_unit.default('pcs'),
  purchase_price: money.default(0),
  sale_price: money.default(0),
  track_lots: z.boolean().default(false),
  marking_required: z.boolean().default(false),
  is_active: z.boolean().default(true),
  /** Qadoq (ena): 1 quti = factor dona; o'z shtrix-kodi/QR va (ixtiyoriy) narxi. */
  units: z
    .array(
      z.object({
        name: text(20).min(1),
        factor: z.number().positive().max(1e6),
        barcode: optText(64),
        sale_price: money.optional().nullable(),
      }),
    )
    .max(20)
    .optional(),
});
/** Tahrir — faqat yuborilgan maydonlar (standart qiymatsiz: PATCH narxni 0 qilmasin). */
export const ProductPatch = z
  .object({
    ...Object.fromEntries(Object.entries(productFields).map(([k, v]) => [k, v.optional()])),
    units: ProductInput.shape.units,
  })
  .strict() as unknown as z.ZodType<Partial<z.infer<typeof ProductInput>>>;

export const ProductImportInput = z.object({
  dry_run: z.boolean().default(true),
  rows: z
    .array(
      z.object({
        sku: z.union([z.string(), z.number()]).optional().nullable(),
        barcode: z.union([z.string(), z.number()]).optional().nullable(),
        name: z.union([z.string(), z.number()]).optional().nullable(),
        category: z.union([z.string(), z.number()]).optional().nullable(),
        brand: z.union([z.string(), z.number()]).optional().nullable(),
        unit: z.union([z.string(), z.number()]).optional().nullable(),
        purchase_price: z.union([z.string(), z.number()]).optional().nullable(),
        sale_price: z.union([z.string(), z.number()]).optional().nullable(),
        wholesale_price: z.union([z.string(), z.number()]).optional().nullable(),
        min_qty: z.union([z.string(), z.number()]).optional().nullable(),
        mxik_code: z.union([z.string(), z.number()]).optional().nullable(),
        vat_rate: z.union([z.string(), z.number()]).optional().nullable(),
        quantity: z.union([z.string(), z.number()]).optional().nullable(),
      }),
    )
    .min(1)
    .max(10000),
  /** Ixtiyoriy: miqdor ustuni bo'lsa — shu omborga boshlang'ich qoldiq hujjati. */
  opening_warehouse_id: uuid.optional().nullable(),
});

/**
 * Surat yuklash (mahsulot yoki hujjat). JSON + base64: mobil (expo-file-system)
 * va brauzer (canvas) uchun bir xil, multipart/multer'siz. Kichraytirish
 * mijozda (asosiy ≤1600 px, kichik ≤400 px) — server faqat tekshiradi va saqlaydi.
 */
export const MediaUploadInput = z.object({
  /** Asosiy surat: base64 yoki data:image/...;base64,... (≤ 3 MB; JSON tana chegarasi 5 MB). */
  data: z.string().min(64).max(4_300_000),
  /** Ro'yxatlar uchun kichik nusxa (≤ ~400 KB). Berilmasa — asosiy surat ishlatiladi. */
  thumb: z.string().min(64).max(560_000).optional().nullable(),
  note: optText(300),
  /** Mahsulot: asosiy surat qilib belgilash (birinchi surat avtomatik asosiy). */
  primary: z.boolean().optional(),
  /** Asl fayl nomi (PDF shartnoma va h.k. — ro'yxatda ko'rinadi). */
  file_name: optText(160),
});

export const CategoryInput = z.object({
  name: text(120).min(1),
  parent_id: uuid.optional().nullable(),
  code: optText(32),
  sort_order: z.number().int().min(0).max(100000).optional(),
  is_active: z.boolean().optional(),
});

export const WarehouseInput = z.object({
  /** Berilmasa nomdan yasaladi (ASOSIY, DOKON-2 …). */
  code: text(32).min(1).optional(),
  name: text(120).min(1),
  address: optText(300),
  kind: z.enum(['main', 'store', 'transit', 'defect']).default('main'),
  responsible_user_id: uuid.optional().nullable(),
  note: optText(500),
  is_active: z.boolean().default(true),
});
export const WarehousePatch = z
  .object({
    code: text(32).min(1),
    name: text(120).min(1),
    address: optText(300),
    kind: z.enum(['main', 'store', 'transit', 'defect']),
    responsible_user_id: uuid.nullable(),
    note: optText(500),
    is_active: z.boolean(),
  })
  .partial()
  .strict();

/** Ombor joyi (polka/yacheyka). */
export const LocationInput = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[0-9A-Za-zЀ-ӿ ._/-]+$/, 'Joy kodi: harf, raqam, - . / _'),
  name: optText(120),
  sort_order: z.number().int().min(0).max(100000).optional(),
  is_active: z.boolean().optional(),
});
export const LocationPatch = LocationInput.partial().strict();
/** Bir yo'la bir nechta joy: A1…A12 kabi (mijoz yasaydi). */
export const LocationBulkInput = z.object({
  codes: z.array(LocationInput.shape.code).min(1).max(500),
});
export const ProductLocationInput = z.object({
  warehouse_id: uuid,
  location_id: uuid.nullable(),
});

// --- Kontragentlar ----------------------------------------------------------------------
const partyFields = {
  code: optText(32),
  name: text(200).min(1),
  tax_id: optText(20),
  phone: optText(40),
  email: z.string().trim().email().max(120).optional().nullable().or(z.literal('')),
  address: optText(300),
  note: optText(1000),
  payment_terms_days: z.number().int().min(0).max(365).optional().nullable(),
  is_active: z.boolean(),
};
export const CustomerInput = z.object({
  ...partyFields,
  is_active: z.boolean().default(true),
  credit_limit: money.default(0),
  price_type: z.enum(['retail', 'wholesale']).default('retail'),
});
/** Yetkazib beruvchi anketasi: rekvizitlar va shartnoma. */
const supplierFields = {
  legal_name: optText(200),
  contact_person: optText(120),
  phone2: optText(40),
  bank_name: optText(120),
  bank_account: z
    .string()
    .trim()
    .regex(/^\d{0,24}$/, 'Hisob raqami — 20 ta raqam')
    .optional()
    .nullable(),
  mfo: z
    .string()
    .trim()
    .regex(/^\d{0,9}$/, 'MFO — 5 ta raqam')
    .optional()
    .nullable(),
  vat_code: optText(20),
  contract_no: optText(60),
  contract_date: dateStr.optional().nullable(),
  contract_until: dateStr.optional().nullable(),
};
export const SupplierInput = z.object({
  ...partyFields,
  ...supplierFields,
  is_active: z.boolean().default(true),
});
export const CustomerPatch = z
  .object({
    ...partyFields,
    credit_limit: money,
    price_type: z.enum(['retail', 'wholesale']),
  })
  .partial()
  .strict();
export const SupplierPatch = z
  .object({ ...partyFields, ...supplierFields })
  .partial()
  .strict();

// --- Pul ------------------------------------------------------------------------------------
export const PaymentInput = z
  .object({
    kind: z.enum(['customer_payment', 'supplier_payment', 'expense', 'income']),
    cash_account_id: uuid,
    amount: z.number().positive().max(1e13),
    currency: z.enum(CURRENCIES).default('UZS'),
    rate: z.number().positive().max(1e7).optional(),
    party_id: uuid.optional().nullable(),
    document_id: uuid.optional().nullable(),
    category: optText(60),
    note: optText(500),
    occurred_on: dateStr.optional(),
  })
  .superRefine((v, ctx) => {
    if ((v.kind === 'customer_payment' || v.kind === 'supplier_payment') && !v.party_id) {
      ctx.addIssue({ code: 'custom', path: ['party_id'], message: 'Kontragent tanlang' });
    }
    if (v.currency !== 'UZS' && !v.rate) {
      ctx.addIssue({ code: 'custom', path: ['rate'], message: 'Valyuta kursi kerak' });
    }
  });
export const TransferInput = z
  .object({
    from_account_id: uuid,
    to_account_id: uuid,
    amount: z.number().positive().max(1e13),
    note: optText(300),
  })
  .refine((v) => v.from_account_id !== v.to_account_id, {
    message: 'Bir hisobning o‘ziga o‘tkazib bo‘lmaydi',
  });
export const CashAccountInput = z.object({
  code: text(20)
    .min(1)
    .regex(/^[A-Z0-9_]+$/, 'Kod: katta lotin harf/raqam'),
  name: text(80).min(1),
  kind: z.enum(['cash', 'card', 'bank', 'click', 'payme', 'uzum', 'other']),
  currency: z.enum(CURRENCIES).default('UZS'),
  is_active: z.boolean().default(true),
});

// --- POS --------------------------------------------------------------------------------------
export const PosPaymentInput = z.object({
  cash_account_id: uuid,
  amount: z.number().positive().max(1e13),
});
export const CheckoutInput = z.object({
  idempotency_key: z.string().trim().min(8).max(80),
  warehouse_id: uuid,
  customer_id: uuid.optional().nullable(),
  price_type: z.enum(['retail', 'wholesale']).optional(),
  lines: z
    .array(
      z.object({
        product_id: uuid,
        quantity: z.number().positive().max(1e9),
        price: z.number().min(0).max(1e13),
        discount: money.default(0),
        unit_label: optText(20),
        unit_factor: z.number().positive().max(1e6).optional(),
        lot_id: uuid.optional().nullable(),
        /** Markirovkali tovar: sotilgan donalarning DataMatrix kodlari. */
        marking_codes: z.array(z.string().trim().min(8).max(400)).max(1000).optional().nullable(),
      }),
    )
    .min(1, 'Savat bo‘sh')
    .max(500),
  payments: z.array(PosPaymentInput).max(10).default([]),
  /** Chek uchun: xaridor bergan naqd (qaytim hisoblanadi). */
  tendered: money.optional(),
  note: optText(500),
});
export const ReturnInput = z.object({
  idempotency_key: z.string().trim().min(8).max(80),
  source_document_id: uuid,
  lines: z
    .array(z.object({ source_line_id: uuid, quantity: z.number().positive().max(1e9) }))
    .min(1)
    .max(500),
  refunds: z.array(PosPaymentInput).max(5).default([]),
  reason: text(300).min(2, 'Sabab kerak'),
});
export const ShiftOpenInput = z.object({ opening_cash: money.default(0), note: optText(300) });
export const ShiftCloseInput = z.object({ closing_cash: money, note: optText(500) });

// --- Boshqaruv ---------------------------------------------------------------------------------
export const RoleInput = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{1,39}$/, 'Kod: kichik lotin harf, raqam, _'),
  name: text(80).min(1),
  description: optText(300),
  permissions: z.array(z.enum(PERMISSION_KEYS as [string, ...string[]])).max(100),
  max_discount_pct: z.number().min(0).max(100).default(0),
});
export const RolePatch = RoleInput.omit({ code: true }).partial().strict();

export const UserInviteInput = z.object({
  email: z.string().trim().toLowerCase().email().max(160),
  full_name: optText(120),
  phone: optText(40),
  /** Akkaunt yo'q bo'lsa — shu parol bilan yaratiladi (kassirlar uchun qulay). */
  password: z.string().min(8, 'Parol kamida 8 belgi').max(72).optional(),
  role_id: uuid,
  warehouse_ids: z.array(uuid).max(100).optional().nullable(),
});
export const UserPatch = z
  .object({
    role_id: uuid,
    warehouse_ids: z.array(uuid).max(100).nullable(),
    is_active: z.boolean(),
    full_name: optText(120),
    phone: optText(40),
  })
  .partial()
  .strict();

const printerTarget = z.enum(['browser', 'desktop', 'agent', 'none']);
export const DeviceSettingsSchema = z
  .object({
    receipt: z
      .object({
        target: printerTarget.default('browser'),
        printer_name: text(200).default(''),
        width_mm: z.union([z.literal(58), z.literal(80)]).default(80),
        /** Kalibrlangan kenglik (nuqta): 58mm → 384, 80mm → 576; ba'zi printerlar 512. */
        dots: z.number().int().min(256).max(832).optional(),
        auto_print: z.boolean().default(true),
        copies: z.number().int().min(1).max(3).default(1),
        cut: z.boolean().default(true),
        open_drawer: z.boolean().default(false),
        font_scale: z.number().min(0.7).max(1.6).default(1),
      })
      .default({}),
    label: z
      .object({
        target: printerTarget.default('browser'),
        printer_name: text(200).default(''),
        protocol: z.enum(['tspl', 'escpos']).default('tspl'),
        width_mm: z.number().min(15).max(110).default(58),
        height_mm: z.number().min(10).max(150).default(40),
        gap_mm: z.number().min(0).max(10).default(2),
        dpi: z.union([z.literal(203), z.literal(300)]).default(203),
        show_price: z.boolean().default(true),
        barcode: z.enum(['code128', 'ean13', 'qr']).default('code128'),
      })
      .default({}),
    a4: z
      .object({ target: printerTarget.default('browser'), printer_name: text(200).default('') })
      .default({}),
    scanner: z
      .object({
        enabled: z.boolean().default(true),
        camera: z.boolean().default(false),
        max_gap_ms: z.number().int().min(10).max(120).default(35),
        min_length: z.number().int().min(3).max(20).default(4),
      })
      .default({}),
    default_cash_account_id: uuid.nullable().default(null),
  })
  .default({});
export type DeviceSettings = z.infer<typeof DeviceSettingsSchema>;

export const DeviceRegisterInput = z.object({
  device_key: z
    .string()
    .trim()
    .min(16)
    .max(80)
    .regex(/^[A-Za-z0-9_-]+$/),
  name: text(80).min(1),
  kind: z.enum(['pos', 'desktop', 'tablet', 'phone', 'other']).default('pos'),
  platform: optText(120),
});
export const DevicePatch = z
  .object({
    name: text(80).min(1),
    kind: z.enum(['pos', 'desktop', 'tablet', 'phone', 'other']),
    status: z.enum(['pending', 'active', 'blocked']),
    warehouse_id: uuid.nullable(),
    settings: DeviceSettingsSchema,
  })
  .partial()
  .strict();

export const ClosePeriodInput = z.object({ through: dateStr.nullable() });
