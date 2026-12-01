import type {
  AdminAiReception,
  AiBrainReply,
  AiCallDetail,
  AiCallListItem,
  AiCallStats,
  AiPhoneLine,
  AiReceptionOverview,
  AiReceptionSettings,
  AiReceptionSettingsPatch,
  BookedAppointment,
  BookingDoctor,
  BookingDoctorPatch,
  BookingSlot,
  BookingTimeOff,
} from './ai-reception-types';
import type { AdminOverview } from './admin-types';
import type {
  ReferralPartner,
  ReferralPartnerDetail,
  ReferralPartnerInput,
  ReferralPayoutInput,
  ReferralPayoutResult,
  ReferralSummary,
  StayReferral,
  StayReferralInput,
} from './referral-types';
import type {
  AdminClinicEntitlements,
  AdminClinicRoles,
  AdminEntitlementPlan,
  AdminPlanUpdate,
  ClinicDevice,
  ClinicOverrideInput,
  EntitlementCatalog,
  EntitlementChange,
  EntitlementsData,
  PublicPlansResponse,
} from './entitlement-types';
import type {
  PbxAdminOverview,
  PbxCallListItem,
  PbxDirectoryEntry,
  PbxExtensionCredentials,
  PbxLookupResult,
  PbxSettingsOverview,
  PbxSoftphoneAccount,
  PbxTenant,
  PbxTenantInput,
} from './telephony-types';
import type {
  PatientHistory,
  PatientMatchResult,
  PatientDuplicateGroup,
  PatientRegistryFilter,
  PatientRegistryItem,
  PatientStats,
} from './patient-types';
import type {
  AdminPharmacySubscription,
  DrugRefKind,
  DrugReferenceAdoptResult,
  DrugReferenceClassProgress,
  DrugReferenceHit,
  DrugReferenceLookup,
  DrugReferenceRowBody,
  DrugReferenceStats,
  DrugReferenceSyncLog,
  DrugRegistryRowBody,
  PharmacyCatalogItem,
  PharmacyDevice,
  PharmacyFiscalSettings,
  PharmacyFiscalSummary,
  PharmacyImportMatch,
  PharmacyLookupResult,
  PharmacyOperator,
  PharmacyQuickButtons,
  PharmacyReceiptBody,
  PharmacySaleBody,
  PharmacySaleDetail,
  PharmacyShift,
  PharmacyShiftTotals,
  PharmacyWorkspaceStatus,
} from './pharmacy-types';
import type {
  AdminNetworkCandidate,
  AdminNetworkConfigure,
  AdminNetworkDetail,
  AdminNetworkListItem,
  AdminNetworkNewBranch,
  AdminNetworkPreview,
  NetworkAccess,
  NetworkAuditRow,
  NetworkCashTransfer,
  NetworkCatalogKind,
  NetworkCatalogPushResult,
  NetworkCompareRow,
  NetworkConsolidated,
  NetworkDuplicateGroup,
  NetworkLiveRow,
  NetworkMember,
  NetworkMemberRole,
  NetworkMy,
  NetworkReferral,
  NetworkStaffRow,
  NetworkStockTransfer,
  NetworkStockTransferItem,
} from './network-types';

export interface ClaryApiClientOptions {
  baseUrl: string;
  getAccessToken?: () => Promise<string | null> | string | null;
  /** Har so'rovga qo'shimcha sarlavhalar (masalan dorixona qurilmasi va PIN sessiyasi). */
  getExtraHeaders?: () => Record<string, string> | null | undefined;
  locale?: string;
}

export interface ClaryApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
}

export interface CastBoardRow {
  id: string;
  ticket_code: string | null;
  ticket_color: string | null;
  status: string;
  /** Shifokor bo'yicha kunlik navbat raqami (1, 2, 3...) */
  seq: number | null;
  at: string | null;
  /** Qisqartirilgan ism: "Karimova D." */
  patient: string;
  doctor: string | null;
  /** Shifokorning hozirgi xonasi ("7", "UZI") */
  room: string | null;
}

/** Navbat ovozi: ibora kaliti → yozuv URL */
export type CastVoiceClips = Record<string, string>;

/** TV rejimi: navbat (chaqiruvdan 15 s keyin reklama) yoki faqat reklama. */
export type CastDisplayMode = 'queue' | 'ads';

export interface CastAdVideo {
  id: string;
  title: string | null;
  url: string;
  content_type: string;
  size_bytes: number;
  is_active: boolean;
  sort_order: number;
  created_at: string;
}

export interface CastAdsState {
  videos: CastAdVideo[];
  /** Band joy (yuklanayotganlar ham) */
  usage: { count: number; bytes: number };
  limits: { max_videos: number; max_storage_mb: number; max_file_mb: number };
}

export interface DoctorRoomRow {
  id: string;
  full_name: string;
  role: string;
  room_label: string | null;
}

export interface DoctorQueueRow {
  id: string;
  ticket_no: string | null;
  status: string;
  joined_at: string;
  called_at: string | null;
  started_at: string | null;
  served_at: string | null;
  appointment_id: string | null;
  service_name: string | null;
  patient: {
    id: string;
    full_name: string;
    phone: string | null;
    dob: string | null;
    gender: string | null;
  } | null;
  /** Bugun shu bemorga yozilgan xulosa (yo'q — null) */
  note: { id: string; is_final: boolean } | null;
}

/** Yagona jurnal yozuvi (lenta va eksport). */
export interface JournalFeedEntry {
  id: string;
  source:
    | 'transaction'
    | 'pharmacy_sale'
    | 'inpatient_stay'
    | 'inpatient_ledger'
    | 'inpatient_discharge'
    | 'inpatient_transfer'
    | 'appointment'
    | 'expense'
    | 'inpatient_assignment'
    | 'inpatient_doctor_change'
    | 'inpatient_meal_period'
    | 'shift_opened'
    | 'shift_closed';
  ref_id: string;
  occurred_at: string;
  patient_id: string | null;
  patient_name: string | null;
  patient_phone: string | null;
  doctor_name: string | null;
  diagnosis: string | null;
  /** Maydon darajasidagi xavfsizlik yashirgan bo'lsa */
  diagnosis_hidden?: boolean;
  amount_uzs: number;
  status: 'paid' | 'debt' | 'refund' | 'expense' | 'pending' | 'partial' | 'transfer';
  payment_method: string | null;
  description: string | null;
  note: string | null;
  cashier_name: string | null;
  is_void: boolean;
  department?: string | null;
  items?: Array<{ name: string; quantity: number; amount_uzs: number }>;
}

export type JournalFeedQuery = {
  from?: string;
  to?: string;
  source?:
    | 'all'
    | 'transactions'
    | 'pharmacy'
    | 'inpatient'
    | 'ledger'
    | 'appointments'
    | 'expenses'
    | 'shifts';
  search?: string;
  amount?: number;
  amount_tolerance?: number;
  include_void?: boolean;
  register?: 'reception' | 'inpatient';
};

/** Excel/PDF uchun xizmatlar hisoboti (davrdagi barcha xizmatlar). */
export interface AnalyticsServicesReport {
  range: { from: string; to: string };
  /** 200 tadan ko'p xizmat — eng kattalari olingan */
  truncated: boolean;
  services: Array<{
    service_id: string;
    service_name: string;
    count: number;
    revenue_uzs: number;
    /** Tannarx — ruxsati yo'q rolga null (cost_uzs_hidden) */
    cost_uzs: number | null;
    cost_uzs_hidden?: boolean;
    doctors: Array<{ name: string; times: number }>;
    daily: Array<{ day: string; count: number; revenue: number }>;
  }>;
}

/** Excel/PDF uchun shifokorlar hisoboti; doctor_id berilsa — cheklar ro'yxati bilan. */
export interface AnalyticsDoctorReport {
  range: { from: string; to: string };
  truncated: boolean;
  doctors: Array<{
    doctor_id: string;
    doctor_name: string;
    visits: number;
    patients: number;
    revenue_uzs: number;
    commission_uzs: number;
    services: Array<{ service_name: string; count: number; revenue_uzs: number }>;
  }>;
  visits?: Array<{
    at: string;
    patient_name: string | null;
    services: Array<{ name: string; quantity: number; amount_uzs: number }>;
    amount_uzs: number;
  }>;
}

export interface InpatientDebtor {
  stay_id: string;
  patient_id: string;
  full_name: string;
  phone: string | null;
  address: string | null;
  room_label: string | null;
  doctor_name: string | null;
  admitted_at: string;
  discharged_at: string | null;
  days: number;
  debt_uzs: number;
  debt_reason: string | null;
  discharge_reason: string | null;
  attendant: {
    name: string;
    phone: string | null;
    age: number | null;
    gender: string | null;
  } | null;
}

// --- Dental (stomatologiya) ---
export interface DentalToothRow {
  id: string;
  fdi_number: number;
  surfaces: Record<string, string>;
  status: string;
  color_hex: string | null;
  last_intervention_at: string | null;
  notes: string | null;
  updated_at: string;
}
export interface DentalChartResponse {
  chart: {
    id: string;
    clinic_id: string;
    patient_id: string;
    doctor_id: string | null;
    notes: string | null;
    is_adult: boolean;
    version: number;
    updated_at: string;
  };
  teeth: DentalToothRow[];
}
export interface DentalPlanItem {
  id: string;
  fdi_number: number | null;
  surfaces: Record<string, string> | null;
  service_id: string | null;
  service_name_snapshot: string;
  price_uzs: number;
  quantity: number;
  status: string;
  scheduled_at: string | null;
  done_at: string | null;
  sort_order: number;
  notes: string | null;
  created_at: string;
}
export interface DentalPlan {
  id: string;
  patient_id: string;
  doctor_id: string | null;
  title: string;
  status: string;
  total_uzs: number;
  paid_uzs: number;
  notes: string | null;
  approved_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  doctor: { id: string; full_name: string } | null;
  items: DentalPlanItem[];
}
export interface DentalFile {
  id: string;
  patient_id: string;
  plan_id: string | null;
  fdi_number: number | null;
  kind: string;
  storage_path: string;
  file_name: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  taken_at: string | null;
  notes: string | null;
  created_at: string;
  signed_url: string | null;
}
// --- Kassa auditi ----------------------------------------------------------
export interface CashAuditPeriod {
  period: string; // YYYY-MM (Toshkent vaqti)
  cash_in_uzs: number;
  card_in_uzs: number;
  transfer_in_uzs: number;
  other_in_uzs: number;
  encashed_uzs: number;
  refunds_uzs: number;
  adjustments_uzs: number;
  expenses_uzs: number;
  payroll_uzs: number;
  /** Shu oyda kassa qoldig'i qanchaga o'zgargani. */
  net_cash_uzs: number;
  /** Oy oxiridagi jamlangan kassa qoldig'i. */
  running_cash_uzs: number;
}
export interface NoncashBalance {
  received_uzs: number;
  refunds_uzs: number;
  /** Olingan jami (bank + seyf). */
  settled_uzs: number;
  to_bank_uzs: number;
  to_safe_uzs: number;
  /** Hali olinmagan — "Naqdsiz to'lovdagi pul". */
  pending_uzs: number;
  expenses_uzs: number;
  payroll_uzs: number;
  /** Bankdagi pul. */
  bank_uzs: number;
}

export interface CashAudit {
  totals: {
    cash_on_hand_uzs: number;
    safe_balance_uzs: number;
    cash_in_uzs: number;
    encashed_to_safe_uzs: number;
    cash_out_uzs: number;
    adjustments_uzs: number;
    safe_in_uzs: number;
    safe_out_uzs: number;
    noncash_pending_uzs: number;
    noncash_bank_uzs: number;
    noncash_received_uzs: number;
    noncash_settled_uzs: number;
  };
  periods: CashAuditPeriod[];
  by_method: Array<{ method: string; count: number; total_uzs: number }>;
  noncash_by_method: Array<{
    method: string;
    count: number;
    received_uzs: number;
    settled_uzs: number;
  }>;
  settlements: Array<{
    id: string;
    date: string;
    amount_uzs: number;
    method: string | null;
    destination: 'bank' | 'safe';
    bank_name: string | null;
    reference: string | null;
    notes: string | null;
    who: string | null;
  }>;
  safe_in: Array<{
    date: string;
    amount_uzs: number;
    kind: 'encashment' | 'manual_deposit';
    reason: string | null;
    who: string | null;
    shift_operator: string | null;
  }>;
  safe_out: Array<{
    date: string;
    amount_uzs: number;
    kind: 'expense' | 'payroll';
    reason: string | null;
    who: string | null;
  }>;
  expenses: Array<{
    id: string;
    date: string;
    amount_uzs: number;
    category: string;
    description: string | null;
    method: string;
    source: string;
    who: string | null;
    shift_operator: string | null;
  }>;
  payouts: Array<{
    id: string;
    date: string;
    amount_uzs: number;
    doctor: string | null;
    method: string;
    source: string;
    period_label: string | null;
    notes: string | null;
    who: string | null;
  }>;
}

// --- Informed consent (bemor roziligi) -------------------------------------
export type ConsentCode = 'general' | 'inpatient' | 'dental' | 'personal_data';
export type ConsentStatus = 'printed' | 'signed' | 'refused' | 'revoked';
export type ConsentSigner = 'self' | 'parent' | 'guardian';

export interface ConsentTemplate {
  id: string;
  code: ConsentCode;
  lang: 'uz' | 'ru';
  title: string;
  body: string;
  version: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}
export interface PatientConsent {
  id: string;
  patient_id: string;
  template_id: string | null;
  code: ConsentCode;
  lang: 'uz' | 'ru';
  // Chop etilgan (va imzolangan) matnning muzlatilgan nusxasi.
  title_snapshot: string;
  body_snapshot: string;
  template_version: number | null;
  stay_id: string | null;
  dental_plan_id: string | null;
  appointment_id: string | null;
  status: ConsentStatus;
  signer_name: string | null;
  signer_relation: ConsentSigner;
  signed_at: string | null;
  refused_at: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  storage_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  signed_url: string | null;
  notes: string | null;
  created_at: string;
  patient?: { id: string; full_name: string } | null;
}

export interface DentalLabOrder {
  id: string;
  patient_id: string;
  plan_id: string | null;
  item_id: string | null;
  doctor_id: string | null;
  lab_name: string;
  order_type: string;
  tooth_numbers: number[];
  shade: string | null;
  material: string | null;
  price_uzs: number;
  status: string;
  ordered_at: string;
  due_at: string | null;
  received_at: string | null;
  delivered_at: string | null;
  notes: string | null;
  created_at: string;
  doctor: { id: string; full_name: string } | null;
  patient: { id: string; full_name: string } | null;
}
export interface DentalReport {
  summary: {
    plans_count: number;
    plans_total_uzs: number;
    plans_paid_uzs: number;
    plans_outstanding_uzs: number;
    items_count: number;
    lab_count: number;
    lab_total_uzs: number;
  };
  by_service: Array<{ service: string; count: number; revenue_uzs: number }>;
  by_doctor: Array<{
    doctor_id: string | null;
    doctor_name: string;
    plans: number;
    total_uzs: number;
    paid_uzs: number;
  }>;
  plan_status: Array<{ status: string; count: number }>;
  lab_status: Array<{ status: string; count: number; total_uzs: number }>;
}

// --- Billing docs (super-admin: invoys + shartnoma) ------------------------

/** Clary'ning O'Z rekvizitlari — hujjat "sotuvchi" tomoni. Admin panelda to'ldiriladi. */
export interface BillingSettings {
  company_name: string;
  legal_name: string | null;
  tax_id: string | null;
  oked: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  bank_name: string | null;
  bank_account: string | null;
  bank_mfo: string | null;
  director_name: string | null;
  director_position: string | null;
  vat_percent: number;
  invoice_prefix: string;
  contract_prefix: string;
  invoice_due_days: number;
  offer_url: string | null;
  offer_version: string | null;
  payment_note: string | null;
}

/** Hujjatga muzlatilgan tomon rekvizitlari (keyin o'zgarsa hujjat buzilmaydi). */
export interface BillingParty {
  company_name?: string;
  name?: string;
  legal_name?: string | null;
  tax_id?: string | null;
  oked?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  bank_name?: string | null;
  bank_account?: string | null;
  bank_mfo?: string | null;
  director_name?: string | null;
  director_position?: string | null;
  payment_note?: string | null;
  billing_code?: string | null;
}

export interface AdminInvoiceItem {
  id: string;
  position: number;
  title: string;
  description: string | null;
  unit: string;
  quantity: number;
  unit_price_uzs: number;
  amount_uzs: number;
}

export interface AdminInvoice {
  id: string;
  clinic_id: string;
  clinic: { id: string; name: string } | null;
  number: string | null;
  status: 'draft' | 'sent' | 'paid' | 'overdue' | 'void';
  lang: 'uz' | 'ru';
  plan_code: string | null;
  months: number;
  period_start: string | null;
  period_end: string | null;
  subtotal_uzs: number;
  discount_percent: number;
  discount_uzs: number;
  vat_percent: number;
  vat_uzs: number;
  total_uzs: number;
  issued_at: string;
  due_at: string | null;
  paid_at: string | null;
  sent_at: string | null;
  payment_method: string | null;
  notes: string | null;
  void_reason: string | null;
  issuer: BillingParty;
  customer: BillingParty;
  items: AdminInvoiceItem[];
  is_overdue: boolean;
  days_late: number;
}

export interface AdminContract {
  id: string;
  clinic_id: string;
  clinic: { id: string; name: string } | null;
  number: string | null;
  kind: 'bilateral' | 'offer';
  status: 'draft' | 'sent' | 'signed' | 'terminated';
  lang: 'uz' | 'ru';
  plan_code: string | null;
  monthly_uzs: number;
  billing_period: 'monthly' | 'yearly';
  starts_on: string | null;
  ends_on: string | null;
  signed_at: string | null;
  terminated_at: string | null;
  terms_version: string | null;
  notes: string | null;
  issuer: BillingParty;
  customer: BillingParty;
  created_at: string;
}

/** Bo'sh/undefined qiymatlarni tashlab query string yasaydi. */
function billingQuery(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, String(v));
  }
  return sp.toString();
}

// =============================================================================
// MOLIYAVIY HISOBOT (davr bo'yicha) — API bilan umumiy tiplar
// =============================================================================
/** Hisobotga kiritiladigan bo'limlar — UI'dagi galochkalar. */
export const FINANCE_SECTIONS = [
  'cash',
  'card',
  'transfer',
  'other',
  'refunds',
  'debt',
  'expenses',
  'payroll',
  'transfers',
  'pharmacy',
  'commission',
] as const;
export type FinanceSection = (typeof FINANCE_SECTIONS)[number];
export type FinanceRegister = 'reception' | 'inpatient';
export type FinanceMethodClass = 'cash' | 'card' | 'transfer' | 'other';
export type FinanceDrillSection =
  | 'revenue'
  | 'refund'
  | 'debt'
  | 'expense'
  | 'payroll'
  | 'encashment'
  | 'adjustment'
  /** Ikkala yo'nalish birga (bank + seyf). */
  | 'settlement'
  | 'settlement_bank'
  | 'settlement_safe'
  | 'safe_deposit'
  | 'safe_out'
  | 'all';

/** Pul markazi (GET /finance-report/money-center). */
export type MoneyBalances = {
  cash: number;
  safe: number;
  pending: number;
  bank: number;
  total: number;
};
export type MoneyPeriodTotals = {
  revenue: number;
  revenue_reception: number;
  revenue_inpatient: number;
  by_method: { cash: number; card: number; transfer: number; other: number };
  refunds: number;
  expenses: number;
  payroll: number;
  commission_accrued: number;
  pharmacy_revenue: number;
  pharmacy_profit: number;
  cash_profit: number;
  /** tushum − rasxot − davrda hisoblangan shifokor ulushi. */
  accrued_profit: number;
  profit_with_pharmacy: number;
};

export type PatientAppAccess = {
  email: string;
  /** pending — bemor hali Google bilan kirmagan; active — ulangan. */
  status: 'pending' | 'active';
  created_at: string;
  claimed_at: string | null;
  last_sign_in_at: string | null;
  clinic_slug: string | null;
} | null;

export type AnalyticsDoctorDetail = {
  range: { from: string; to: string };
  cmp: { from: string; to: string };
  doctor: { id: string; name: string | null };
  totals: {
    revenue_uzs: number;
    visits: number;
    patients: number;
    avg_check_uzs: number;
    commission_uzs: number;
    paid_uzs: number;
    active_days: number;
  };
  previous: { revenue_uzs: number; visits: number; patients: number };
  daily: Array<{ day: string; visits: number; patients: number; revenue: number }>;
  services: Array<{ service_name: string; count: number; revenue_uzs: number }>;
  /** [hafta kuni 0=yakshanba][soat 0..23] — qabullar soni */
  heatmap: number[][];
  recent: Array<{
    at: string;
    patient_id: string | null;
    patient_name: string | null;
    services: string[];
    amount_uzs: number;
  }>;
  truncated: boolean;
};

/** Kassa / Pul markazi: bitta joy (kassa, seyf, yo'lda, bank) davr bo'yicha. */
export type MoneyPlaceKey = 'cash' | 'safe' | 'pending' | 'bank';
export type MoneyPlaceEvent = {
  at: string;
  amount: number;
  label: string;
  by: string | null;
  subject: string | null;
  note: string | null;
} | null;
export type MoneyPlace = {
  place: MoneyPlaceKey;
  opening: number;
  /** null — migratsiya (20261202000001) hali qo'llanmagan. */
  inflow: number | null;
  outflow: number | null;
  in_count: number | null;
  out_count: number | null;
  closing: number;
  last_in: MoneyPlaceEvent;
  last_out: MoneyPlaceEvent;
  last_transfer: MoneyPlaceEvent;
};
export type CashierPeriodTotals = {
  revenue: number;
  revenue_count: number;
  by_method: { cash: number; card: number; transfer: number; other: number };
  refunds: number;
  refunds_count: number;
  expenses: number;
  expenses_count: number;
  payroll: number;
  payroll_count: number;
  commission: number;
  encashed: number;
  encash_count: number;
  pharmacy_revenue: number;
  pharmacy_profit: number;
  cash_profit: number;
  accrued_profit: number;
};
export type CashierOverview = {
  register: 'reception' | 'inpatient';
  period: { from: string; to: string; cmp_from: string; cmp_to: string };
  degraded: boolean;
  places: MoneyPlace[];
  daily: Array<{ d: string; cash: number; safe: number; pending: number; bank: number }>;
  pending_by_class: Array<{
    cls: 'card' | 'transfer' | 'other';
    pending_uzs: number;
    methods: string[];
  }>;
  current: CashierPeriodTotals;
  previous: CashierPeriodTotals;
  delta_pct: {
    revenue: number | null;
    expenses: number | null;
    payroll: number | null;
    cash_profit: number | null;
    accrued_profit: number | null;
  };
};

export type MoneyCenter = {
  period: { from: string; to: string; prev_from: string; prev_to: string };
  now: MoneyBalances & {
    by_register: { reception: MoneyBalances; inpatient: MoneyBalances };
    pending_by_method: Array<{ method: string; pending_uzs: number; cnt: number }>;
  };
  obligations: {
    patients_owe: number;
    debtors: number;
    staff_unpaid_commission: number;
    agents_unpaid: number;
    we_owe_total: number;
    net_position: number;
  };
  current: MoneyPeriodTotals;
  previous: MoneyPeriodTotals;
  delta_pct: {
    revenue: number | null;
    expenses: number | null;
    payroll: number | null;
    cash_profit: number | null;
    accrued_profit?: number | null;
  };
  debt: {
    given_uzs: number;
    collected_uzs: number;
    outstanding_end_uzs: number;
    debtors_end: number;
  } | null;
  expenses_by_category: Array<{ category: string; amount_uzs: number }>;
};

export interface FinanceReportRequest {
  from: string;
  to: string;
  register?: FinanceRegister;
  /** Bo'sh/berilmagan = barcha bo'limlar ("Hammasi" tugmasi). */
  sections?: FinanceSection[];
}

export interface FinanceBalanceSet {
  cash: number;
  safe: number;
  pending: number;
  bank: number;
  total: number;
}

export interface FinanceReportLine {
  key: string;
  group: 'income' | 'outflow' | 'transfer' | 'info';
  label: string;
  amount_uzs: number;
  count: number | null;
  drill: { section: FinanceDrillSection; method_class: FinanceMethodClass | 'all' } | null;
}

/** Svertka nazorati: boshlang'ich + kirim − chiqim = yakuniy qoldiq. */
export interface FinanceReconCheck {
  account: string;
  opening: number;
  inflow: number;
  outflow: number;
  computed_closing: number;
  actual_closing: number;
  diff: number;
  ok: boolean;
}

export interface FinanceDrillRow {
  occurred_at: string;
  doc_type: string;
  doc_id: string;
  party: string;
  description: string;
  method: string;
  method_class: string;
  source: string;
  direction: 'in' | 'out';
  amount_uzs: number;
  who: string;
}

/** Maosh — xodim kesimi ("kim qancha oldi"). */
export interface FinancePayrollPerson {
  person_id: string | null;
  person_name: string;
  person_role: string;
  payouts_count: number;
  net_uzs: number;
  cash_uzs: number;
  safe_uzs: number;
  noncash_uzs: number;
  first_paid_at: string | null;
  last_paid_at: string | null;
}

/** Yakun qatori: `add` qo'shiladi, `sub` ayriladi, `total` — natija. */
export interface FinanceSummaryRow {
  key: string;
  label: string;
  amount_uzs: number;
  kind: 'add' | 'sub' | 'total';
  note?: string;
}

export interface FinanceSummaryBlock {
  key: string;
  title: string;
  note: string;
  rows: FinanceSummaryRow[];
}

/** Hisob daftari qatori — qoldiq kartasi ortidagi bitta harakat. */
export interface FinanceLedgerRow {
  occurred_at: string;
  account: 'cash' | 'safe' | 'pending' | 'bank';
  doc_type: string;
  doc_id: string;
  party: string;
  description: string;
  method: string;
  method_class: string;
  direction: 'in' | 'out';
  amount_uzs: number;
  who: string;
}

/** Naqdsiz pul sinf kesimida (kassa sahifasi). */
export interface NoncashClassRow {
  cls: 'card' | 'transfer' | 'other' | 'unassigned';
  received_uzs: number;
  refunds_uzs: number;
  settled_uzs: number;
  pending_uzs: number;
  count: number;
}

/**
 * Naqdsiz qoldiq ANIQ usul kesimida. `NoncashClassRow` dan farqi: Click,
 * Payme, Uzum bu yerda alohida qatorlar (sinf darajasida ular 'other' ga
 * qo'shilib ketadi). 'aralash' = usuli yozilmagan eski hisob-kitoblar.
 */
export interface NoncashMethodRow {
  method: string;
  cls: 'card' | 'transfer' | 'other';
  received_uzs: number;
  refunds_uzs: number;
  settled_uzs: number;
  pending_uzs: number;
  count: number;
}

export interface FinanceReport {
  period: { from: string; to: string; register: string; days: number };
  generated_at: string;
  clinic: { id: string; name: string };
  sections: FinanceSection[];
  opening: FinanceBalanceSet;
  closing: FinanceBalanceSet;
  lines: FinanceReportLine[];
  totals: {
    income_uzs: number;
    outflow_uzs: number;
    net_selected_uzs: number;
    gross_revenue_uzs: number;
    total_expense_uzs: number;
    total_payroll_uzs: number;
    operating_net_uzs: number;
    accrual_profit_uzs: number;
    debt_issued_uzs: number;
    money_delta_uzs: number;
  };
  checks: FinanceReconCheck[];
  warnings: string[];
  closed: { id: string; closed_at: string } | null;
  flows: Record<string, number>;
  /** Faqat "Maoshlar" bo'limi tanlanganda to'ladi. */
  payroll_by_person: FinancePayrollPerson[];
  /** YAKUN — arifmetikasi ko'rinadigan bloklar (veb/PDF/Telegram bir xil). */
  summary_blocks: FinanceSummaryBlock[];
}

export interface FinancePeriodClosing {
  id: string;
  period_from: string;
  period_to: string;
  status: 'closed' | 'reopened';
  cash_system_uzs: number;
  cash_counted_uzs: number | null;
  cash_diff_uzs: number;
  moved_to_safe_uzs: number;
  settled_uzs: number;
  notes: string | null;
  closed_at: string;
  reopened_at: string | null;
  reopen_reason: string | null;
  /** Qaytarishda qaysi yozuvlar bekor qilingani — audit izi. */
  reopen_undone: string | null;
  closed_by: string | null;
}

export class ClaryApiClient {
  constructor(private readonly opts: ClaryApiClientOptions) {}

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<T> {
    const url = this.opts.baseUrl + path;
    const token = this.opts.getAccessToken ? await this.opts.getAccessToken() : null;
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        // Brauzer API javoblarini keshdan bermasin. Aks holda yozuvdan keyingi
        // qayta o'qish (PATCH settings -> GET /auth/me) keshdagi eski javobni
        // oladi va UI o'zgarishni orqaga qaytarib yuboradi. Server tomonda ham
        // javobga `Cache-Control: no-store` qo'yilgan (apps/api/src/main.ts) —
        // bu esa allaqachon keshlangan javoblarni ham chetlab o'tadi.
        // (`RequestInit.cache` ishlatilmadi: bu paketning tur muhitida yo'q.)
        'Cache-Control': 'no-cache',
        'Accept-Language': this.opts.locale ?? 'uz-Latn',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(this.opts.getExtraHeaders?.() ?? {}),
        ...extraHeaders,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const json = (await res
        .json()
        .catch(() => ({ error: { code: 'HTTP_ERROR', message: res.statusText } }))) as {
        error?: { code: string; message: string; details?: unknown };
      };
      // Zod validation errors: details bor bo'lsa, fieldlarni messageda ko'rsatamiz
      let message = json.error?.message ?? res.statusText;
      const details = json.error?.details;
      if (details && typeof details === 'object' && 'fieldErrors' in details) {
        const fieldErrors =
          (details as { fieldErrors?: Record<string, string[]> }).fieldErrors ?? {};
        const fieldMsgs = Object.entries(fieldErrors)
          .map(([f, msgs]) => `${f}: ${(msgs ?? []).join(', ')}`)
          .filter((s) => s.length > 0);
        if (fieldMsgs.length > 0) {
          message = `${message} (${fieldMsgs.join('; ')})`;
        }
      }
      const err = new Error(message) as ClaryApiError;
      err.status = res.status;
      err.code = json.error?.code ?? 'HTTP_ERROR';
      err.details = details;
      throw err;
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  get<T>(path: string, extraHeaders?: Record<string, string>) {
    return this.request<T>('GET', path, undefined, extraHeaders);
  }
  /**
   * JSON yuborib BINAR javob oladi (PDF). `request<T>` javobni har doim JSON
   * deb o'qiydi, shuning uchun alohida yo'l kerak.
   */
  async postBlob(path: string, body?: unknown, extraHeaders?: Record<string, string>) {
    const token = this.opts.getAccessToken ? await this.opts.getAccessToken() : null;
    const res = await fetch(this.opts.baseUrl + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
        'Accept-Language': this.opts.locale ?? 'uz-Latn',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(this.opts.getExtraHeaders?.() ?? {}),
        ...extraHeaders,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const json = (await res.json().catch(() => null)) as {
        error?: { code: string; message: string };
      } | null;
      const err = new Error(json?.error?.message ?? res.statusText) as ClaryApiError;
      err.status = res.status;
      err.code = json?.error?.code ?? 'HTTP_ERROR';
      throw err;
    }
    return res.blob();
  }
  post<T>(path: string, body?: unknown, extraHeaders?: Record<string, string>) {
    return this.request<T>('POST', path, body, extraHeaders);
  }
  patch<T>(path: string, body?: unknown, extraHeaders?: Record<string, string>) {
    return this.request<T>('PATCH', path, body, extraHeaders);
  }
  put<T>(path: string, body?: unknown, extraHeaders?: Record<string, string>) {
    return this.request<T>('PUT', path, body, extraHeaders);
  }
  delete<T>(path: string, bodyOrHeaders?: unknown, extraHeaders?: Record<string, string>) {
    // Backwards-compatible: ikkinchi argument plain object (header'ga o'xshash) bo'lsa
    // header sifatida, aks holda body sifatida ishlatamiz.
    const looksLikeHeaders =
      bodyOrHeaders != null &&
      typeof bodyOrHeaders === 'object' &&
      !Array.isArray(bodyOrHeaders) &&
      Object.values(bodyOrHeaders as Record<string, unknown>).every((v) => typeof v === 'string');
    if (looksLikeHeaders && extraHeaders === undefined) {
      return this.request<T>('DELETE', path, undefined, bodyOrHeaders as Record<string, string>);
    }
    return this.request<T>('DELETE', path, bodyOrHeaders, extraHeaders);
  }

  // Typed endpoint helpers
  patients = {
    list: (params?: { page?: number; pageSize?: number; q?: string }) =>
      this.get<{ items: unknown[]; total: number }>(
        `/api/v1/patients?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    get: (id: string) => this.get<unknown>(`/api/v1/patients/${id}`),
    create: (body: unknown) => this.post<unknown>('/api/v1/patients', body),
    update: (id: string, body: unknown) => this.patch<unknown>(`/api/v1/patients/${id}`, body),
    archive: (id: string) => this.delete<unknown>(`/api/v1/patients/${id}`),
    /** Bemorlar daftari: ro'yxat + tashrif/to'lov/qarz/statsionar. */
    registry: (params: {
      q?: string;
      filter?: PatientRegistryFilter;
      page?: number;
      pageSize?: number;
    }) => {
      const qs = new URLSearchParams();
      if (params.q) qs.set('q', params.q);
      if (params.filter && params.filter !== 'all') qs.set('filter', params.filter);
      qs.set('page', String(params.page ?? 1));
      qs.set('pageSize', String(params.pageSize ?? 30));
      return this.get<{
        items: PatientRegistryItem[];
        total: number;
        page: number;
        pageSize: number;
      }>(`/api/v1/patients/registry?${qs.toString()}`);
    },
    /** Familiya + ism + telefon mos keladigan bemor ("qayta keldi"). */
    match: (params: { last_name: string; first_name: string; phone: string }) =>
      this.get<PatientMatchResult>(
        `/api/v1/patients/match?${new URLSearchParams(params).toString()}`,
      ),
    /** Xotira daftari: xizmatlar, shifokorlar, kasallik tarixi, dorilar, statsionar, qarz. */
    history: (id: string) => this.get<PatientHistory>(`/api/v1/patients/${id}/history`),
    stats: (id: string) => this.get<PatientStats | null>(`/api/v1/patients/${id}/stats`),
    getLogin: (id: string) =>
      this.get<{
        id: string;
        patient_id: string;
        username: string;
        is_active: boolean;
        last_login_at: string | null;
        created_at: string;
      } | null>(`/api/v1/patients/${id}/login`),
    createLogin: (id: string, body: { username: string; password: string }) =>
      this.post<{ id: string; username: string; is_active: boolean }>(
        `/api/v1/patients/${id}/login`,
        body,
      ),
    resetLoginPassword: (id: string, password: string) =>
      this.patch<{ id: string }>(`/api/v1/patients/${id}/login/password`, { password }),
    deleteLogin: (id: string) => this.delete<{ ok: boolean }>(`/api/v1/patients/${id}/login`),
    /** Dublikat kartalar (ismi bir xil) — ishonch darajasi bilan. Faqat rahbariyat. */
    duplicates: () =>
      this.get<{ total_groups: number; groups: PatientDuplicateGroup[] }>(
        '/api/v1/patients/duplicates',
      ),
    /** drop kartasidagi hamma yozuv keep ga ko'chadi, drop o'chiriladi. */
    merge: (keep_id: string, drop_id: string) =>
      this.post<{ ok: boolean; moved: Record<string, number | 'conflict'> }>(
        '/api/v1/patients/merge',
        { keep_id, drop_id },
      ),
    /** Bemor ilovasi (Google / Gmail) — qabulxona bog'laydi. null — hali yo'q. */
    getAppAccess: (id: string) => this.get<PatientAppAccess>(`/api/v1/patients/${id}/app-access`),
    setAppAccess: (id: string, email: string) =>
      this.post<PatientAppAccess>(`/api/v1/patients/${id}/app-access`, { email }),
    revokeAppAccess: (id: string) =>
      this.delete<{ ok: boolean }>(`/api/v1/patients/${id}/app-access`),
    timeline: (id: string) =>
      this.get<{
        patient: {
          id: string;
          full_name: string;
          phone: string | null;
          gender: string | null;
          dob: string | null;
          address: string | null;
        } | null;
        summary: {
          total_spent_uzs: number;
          visits: number;
          prescriptions: number;
          lab_orders: number;
          stays: number;
        };
        events: Array<{
          id: string;
          type:
            | 'visit'
            | 'note'
            | 'lab'
            | 'diagnostic'
            | 'prescription'
            | 'pharmacy'
            | 'payment'
            | 'inpatient'
            | 'vital'
            | 'referral'
            | 'file';
          date: string;
          title: string;
          subtitle?: string | null;
          status?: string;
          ref_id: string;
          module: string;
          abnormal?: boolean;
          amount_uzs?: number;
          icd?: { code: string; name: string };
          attachments?: Array<{ name: string; url: string }>;
          details?: Record<string, unknown>;
        }>;
        appointments: Array<Record<string, unknown>>;
        transactions: Array<Record<string, unknown>>;
        prescriptions: Array<Record<string, unknown>>;
        referrals: Array<Record<string, unknown>>;
        lab_orders: Array<Record<string, unknown>>;
        inpatient_stays: Array<Record<string, unknown>>;
        pharmacy_sales: Array<Record<string, unknown>>;
        clinical_notes: Array<Record<string, unknown>>;
        diagnostics: Array<Record<string, unknown>>;
        vital_signs: Array<Record<string, unknown>>;
        patient_files: Array<Record<string, unknown>>;
      }>(`/api/v1/patients/${id}/timeline`),
  };

  appointments = {
    list: (params?: { from?: string; to?: string; doctor?: string }) =>
      this.get<unknown[]>(
        `/api/v1/appointments?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    create: (body: unknown) => this.post<unknown>('/api/v1/appointments', body),
    remove: (id: string) =>
      this.delete<{ ok: boolean; appointment_id: string }>(`/api/v1/appointments/${id}`),
  };

  queues = {
    list: (params?: { status?: string; doctor_id?: string; date?: string }) =>
      this.get<unknown[]>(
        `/api/v1/queues?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    count: () => this.get<{ count: number }>('/api/v1/queues/count'),
    kanban: (date?: string) =>
      this.get<{
        date: string;
        by_status: Record<string, unknown[]>;
        by_doctor: Array<{
          doctor_id: string | null;
          doctor: { id: string; full_name: string } | null;
          rows: unknown[];
        }>;
      }>(`/api/v1/queues/kanban${date ? `?date=${date}` : ''}`),
    enqueue: (body: {
      patient_id: string;
      doctor_id?: string | null;
      service_id?: string | null;
      priority?: number;
      appointment_id?: string | null;
      referral_id?: string | null;
      source?: 'reception' | 'referral' | 'kiosk' | 'online';
      ticket_color?: string;
      notes?: string;
    }) => this.post<unknown>('/api/v1/queues', body),
    callNext: (doctor_id?: string) => this.post<unknown>('/api/v1/queues/call-next', { doctor_id }),
    call: (id: string) => this.patch<unknown>(`/api/v1/queues/${id}/call`),
    accept: (id: string) => this.patch<unknown>(`/api/v1/queues/${id}/accept`),
    complete: (id: string) => this.patch<unknown>(`/api/v1/queues/${id}/complete`),
    skip: (id: string, reason?: string) =>
      this.patch<unknown>(`/api/v1/queues/${id}/skip`, { reason }),
    // Ommaviy o'tkazib yuborish (admin/egasi, sozlamada yoqilgan bo'lsa).
    bulkSkipPreview: () =>
      this.get<{ today: number; past: number; total: number }>('/api/v1/queues/bulk-skip/preview'),
    bulkSkip: (reason?: string) =>
      this.post<{ skipped: number; today: number; past: number }>('/api/v1/queues/bulk-skip', {
        reason,
      }),
  };

  referrals = {
    list: (params?: {
      status?: string;
      kind?: string;
      patient_id?: string;
      doctor_id?: string;
      specialty?: string;
      target_doctor_id?: string;
    }) =>
      this.get<unknown[]>(
        `/api/v1/referrals?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    create: (body: {
      patient_id: string;
      referral_kind: 'diagnostic' | 'lab' | 'service' | 'inpatient' | 'other';
      target_service_id?: string;
      target_diagnostic_type_id?: string;
      target_lab_test_id?: string;
      target_room_id?: string;
      target_specialty?: string;
      target_doctor_id?: string;
      urgency?: 'routine' | 'urgent' | 'stat';
      clinical_indication?: string;
      notes?: string;
      appointment_id?: string;
      stay_id?: string;
    }) => this.post<unknown>('/api/v1/referrals', body),
    receive: (id: string) => this.patch<unknown>(`/api/v1/referrals/${id}/receive`),
    complete: (id: string) => this.patch<unknown>(`/api/v1/referrals/${id}/complete`),
    cancel: (id: string, reason?: string) =>
      this.patch<unknown>(`/api/v1/referrals/${id}/cancel`, { reason }),
  };

  prescriptions = {
    list: (params?: { status?: string; patient_id?: string; doctor_id?: string }) =>
      this.get<unknown[]>(
        `/api/v1/prescriptions?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    get: (id: string) => this.get<unknown>(`/api/v1/prescriptions/${id}`),
    create: (body: {
      patient_id: string;
      appointment_id?: string;
      stay_id?: string;
      diagnosis_code?: string;
      diagnosis_text?: string;
      instructions?: string;
      valid_until?: string;
      sign?: boolean;
      dispense_at_pharmacy?: boolean;
      items: Array<{
        medication_id?: string;
        medication_name_snapshot: string;
        dosage?: string;
        route?: string;
        frequency?: string;
        duration?: string;
        quantity: number;
        unit_price_snapshot?: number;
        notes?: string;
        schedule_times?: Array<{ time: string; label?: string }>;
        days_count?: number;
        assigned_nurse_id?: string;
      }>;
    }) => this.post<unknown>('/api/v1/prescriptions', body),
    sign: (id: string) => this.patch<unknown>(`/api/v1/prescriptions/${id}/sign`),
    cancel: (id: string) => this.patch<unknown>(`/api/v1/prescriptions/${id}/cancel`),
  };

  catalog = {
    list: (entity: string, params?: { page?: number; pageSize?: number; q?: string }) => {
      const filtered = Object.fromEntries(
        Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ''),
      ) as Record<string, string>;
      const qs = new URLSearchParams(filtered).toString();
      return this.get<{ items: unknown[]; total: number }>(
        `/api/v1/catalog/${entity}${qs ? `?${qs}` : ''}`,
      );
    },
    create: (entity: string, body: unknown) =>
      this.post<unknown>(`/api/v1/catalog/${entity}`, body),
    update: (entity: string, id: string, body: unknown, version?: number) =>
      this.patch<unknown>(
        `/api/v1/catalog/${entity}/${id}${version ? `?version=${version}` : ''}`,
        body,
      ),
    archive: (entity: string, id: string, reason?: string) =>
      this.delete<unknown>(
        `/api/v1/catalog/${entity}/${id}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`,
      ),
    restore: (entity: string, id: string) =>
      this.post<unknown>(`/api/v1/catalog/${entity}/${id}/restore`),
    history: (entity: string, id: string) =>
      this.get<unknown[]>(`/api/v1/catalog/${entity}/${id}/history`),
  };

  inpatient = {
    list: (params?: { status?: string }) =>
      this.get<unknown[]>(
        `/api/v1/inpatient?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    // Statsionar yozuvni SAVATCHAga arxivlab o'chirish (sabab majburiy).
    deleteStay: (id: string, reason: string) =>
      this.delete<{ ok: boolean; kind: string; source_id: string }>(
        `/api/v1/inpatient/stays/${id}`,
        { reason },
        {},
      ),
    dashboard: () =>
      this.get<{
        active_stays: number;
        total_rooms: number;
        occupied_rooms: number;
        today_admissions: number;
        today_discharges: number;
        total_outstanding_uzs: number;
      }>('/api/v1/inpatient/dashboard'),
    getStay: (id: string) =>
      this.get<{
        stay: {
          id: string;
          patient_id: string;
          room_id: string | null;
          bed_no: string | null;
          admitted_at: string;
          discharged_at: string | null;
          status: string;
          planned_discharge_at: string | null;
          admission_reason: string | null;
          discharge_summary: string | null;
          discharge_reason: string | null;
          attending_notes: string | null;
          with_meal: boolean;
          meal_daily_uzs: number | null;
          is_half_day: boolean;
          daily_extras_uzs: number | null;
          attendant_daily_uzs: number | null;
          attendant_name: string | null;
          attendant_phone: string | null;
          attendant_age: number | null;
          attendant_gender: string | null;
          total_cost_uzs: number | null;
          patient: {
            id: string;
            full_name: string;
            phone: string | null;
            dob: string | null;
            gender: string | null;
            address: string | null;
          } | null;
          room: {
            id: string;
            number: string;
            section: string | null;
            floor: number | null;
            building: string | null;
            daily_price_uzs: number | null;
            half_day_price_uzs: number | null;
            meal_daily_uzs: number | null;
            capacity: number;
            type: string | null;
            tier: string | null;
          } | null;
          doctor: { id: string; full_name: string; phone: string | null } | null;
        };
        ledger: Array<{
          id: string;
          entry_kind: 'deposit' | 'charge' | 'refund' | 'adjustment';
          amount_uzs: number;
          description: string | null;
          created_at: string;
          balance_after_uzs: number | null;
        }>;
        balance: number;
        meal_periods: Array<{
          id: string;
          from_date: string;
          to_date: string | null;
          daily_uzs: number;
          created_at: string;
        }>;
        assignments: Array<{
          id: string;
          profile_id: string;
          role: string;
          assigned_at: string;
          profile: { id: string; full_name: string } | null;
        }>;
        care_items: Array<{
          id: string;
          item_type: string;
          name: string;
          scheduled_at: string;
          status: string;
          performed_at: string | null;
          notes: string | null;
        }>;
        vitals: Array<{
          id: string;
          measured_at: string;
          temperature_c: number | null;
          systolic_mmhg: number | null;
          diastolic_mmhg: number | null;
          pulse_bpm: number | null;
          respiration_rpm: number | null;
          spo2_pct: number | null;
          weight_kg: number | null;
          height_cm: number | null;
          notes: string | null;
        }>;
        services: Array<{
          transaction_id: string;
          occurred_at: string;
          paid_uzs: number;
          payment_method: string | null;
          doctor_name: string | null;
          total_uzs: number;
          items: Array<{ name: string; quantity: number; amount_uzs: number }>;
        }>;
        days: number;
        totals: {
          days: number;
          room_daily_uzs: number;
          meal_daily_uzs: number;
          attendant_daily_uzs: number;
          total_room_uzs: number;
          total_meal_uzs: number;
          total_attendant_uzs: number;
          attendant_name: string | null;
          attendant_phone: string | null;
          total_services_uzs: number;
          total_charged_uzs: number;
          total_deposited_uzs: number;
          balance_uzs: number;
          outstanding_uzs: number;
          deposit_uzs: number;
        };
      }>(`/api/v1/inpatient/stays/${id}`),
    // Bemorning faol statsionar stay'i — jurnal oynasida amallar uchun (null = statsionarda emas)
    activeStay: (patientId: string) =>
      this.get<{
        id: string;
        patient_id: string;
        full_name: string;
        room_label: string | null;
        balance: number;
        with_meal: boolean;
        attendant_daily_uzs: number;
        attendant_name: string | null;
      } | null>(`/api/v1/inpatient/active-stay?patient_id=${patientId}`),
    roomMap: () => {
      type RoomItem = {
        id: string;
        number: string;
        floor: number | null;
        section: string | null;
        building: string | null;
        capacity: number;
        daily_price_uzs: number | null;
        half_day_price_uzs: number | null;
        meal_daily_uzs: number | null;
        status: string;
        type: string | null;
        tier: 'lyuks' | 'standart' | 'comfort' | 'depozit' | null;
        includes_meals: boolean;
        notes: string | null;
        occupants: Array<{
          id: string;
          bed_no: string | null;
          patient: { id: string; full_name: string } | null;
          admitted_at: string;
        }>;
        occupied: number;
        vacancy: number;
      };
      return this.get<{
        buildings: Array<{
          building: string;
          floors: Array<{ floor: number; rooms: RoomItem[] }>;
        }>;
        floors: Array<{ floor: number; rooms: RoomItem[] }>;
      }>('/api/v1/inpatient/room-map');
    },
    admit: (body: {
      patient_id: string;
      room_id?: string;
      bed_no?: string;
      tariff_id?: string;
      attending_doctor_id?: string;
      admission_reason?: string;
      meal_plan?: string;
      with_meal?: boolean;
      meal_daily_uzs_override?: number;
      is_half_day?: boolean;
      admitted_at?: string;
      planned_discharge_at?: string;
      referral_id?: string;
      initial_deposit_uzs?: number;
      attendant_daily_uzs?: number;
      attendant_name?: string;
      attendant_phone?: string;
      attendant_age?: number;
      attendant_gender?: 'male' | 'female' | 'other';
      // Yo'llanma (shifokor taklifi / agent). Foiz serverda sherik kartasidan olinadi.
      admission_channel?: 'self' | 'referral';
      referring_doctor_id?: string | null;
      agent_id?: string | null;
    }) => this.post<unknown>('/api/v1/inpatient/admit', body),
    // Bemorning yo'llanmasi: kim yo'llagan, foiz, ulush (pul — faqat admin).
    stayReferral: (stayId: string) =>
      this.get<StayReferral>(`/api/v1/inpatient/stays/${stayId}/referral`),
    updateStayReferral: (stayId: string, body: StayReferralInput) =>
      this.patch<StayReferral>(`/api/v1/inpatient/stays/${stayId}/referral`, body),
    transfer: (
      id: string,
      body: {
        room_id: string;
        bed_no?: string;
        reason?: string;
        attending_doctor_id?: string | null;
      },
    ) => this.patch<unknown>(`/api/v1/inpatient/${id}/transfer`, body),
    changeDoctor: (id: string, body: { attending_doctor_id: string | null; reason?: string }) =>
      this.patch<unknown>(`/api/v1/inpatient/${id}/doctor`, body),
    listMealPeriods: (stayId: string) =>
      this.get<
        Array<{
          id: string;
          stay_id: string;
          from_date: string;
          to_date: string | null;
          daily_uzs: number;
          created_at: string;
        }>
      >(`/api/v1/inpatient/${stayId}/meal-periods`),
    addMealPeriod: (body: {
      stay_id: string;
      from_date: string;
      to_date?: string;
      daily_uzs: number;
    }) => this.post<unknown>('/api/v1/inpatient/meal-periods', body),
    endMealPeriod: (id: string, body: { to_date: string }) =>
      this.patch<unknown>(`/api/v1/inpatient/meal-periods/${id}/end`, body),
    discharge: (
      id: string,
      body: {
        summary?: string;
        discharge_reason:
          | 'recovery'
          | 'treatment_refused'
          | 'negative_review'
          | 'admin'
          | 'transferred'
          | 'deceased'
          | 'other';
        discharge_payment_method?:
          | 'cash'
          | 'card'
          | 'transfer'
          | 'click'
          | 'payme'
          | 'humo'
          | 'uzcard';
        paid_amount_uzs?: number;
        force?: boolean;
        deceased_writeoff?: boolean;
        refund_deposit?: boolean;
        debt_reason?: string;
      },
    ) => this.patch<unknown>(`/api/v1/inpatient/${id}/discharge`, body),
    debtors: () =>
      this.get<{
        active: InpatientDebtor[];
        discharged: InpatientDebtor[];
        totals: { active_debt: number; discharged_debt: number };
      }>('/api/v1/inpatient/debtors'),
    balance: (stayId: string) =>
      this.get<{
        balance_uzs: number;
        outstanding_uzs: number;
        deposit_uzs: number;
        daily_extras_uzs: number;
      }>(`/api/v1/inpatient/${stayId}/balance`),
    updateExtras: (
      stayId: string,
      body: {
        daily_extras_uzs?: number;
        attendant_daily_uzs?: number;
        attendant_name?: string | null;
        attendant_phone?: string | null;
        attendant_age?: number | null;
        attendant_gender?: 'male' | 'female' | 'other' | null;
        admitted_at?: string;
      },
    ) => this.patch<unknown>(`/api/v1/inpatient/${stayId}/extras`, body),
    listIncludedServices: (roomId: string) =>
      this.get<
        Array<{
          id: string;
          room_id: string;
          service_id: string;
          frequency_per_week: number;
          notes: string | null;
          service?: { id: string; name_i18n: Record<string, string>; price_uzs: number } | null;
        }>
      >(`/api/v1/inpatient/rooms/${roomId}/included-services`),
    upsertIncludedService: (body: {
      room_id: string;
      service_id: string;
      frequency_per_week?: number;
      notes?: string;
    }) => this.post<{ id: string }>('/api/v1/inpatient/rooms/included-services', body),
    deleteIncludedService: (id: string) =>
      this.patch<{ ok: true }>(`/api/v1/inpatient/rooms/included-services/${id}/delete`, {}),
    vitals: (patientId: string, body: Record<string, unknown>) =>
      this.post<unknown>(`/api/v1/inpatient/patients/${patientId}/vitals`, body),
    careItems: (stayId: string) => this.get<unknown[]>(`/api/v1/inpatient/${stayId}/care-items`),
    createCareItem: (body: {
      stay_id: string;
      kind: 'medication' | 'injection' | 'procedure' | 'examination' | 'observation' | 'note';
      title: string;
      medication_id?: string;
      dosage?: string;
      quantity?: number;
      route?: string;
      scheduled_at: string;
      assigned_to?: string;
      notes?: string;
    }) => this.post<unknown>('/api/v1/inpatient/care-items', body),
    performCareItem: (id: string, notes?: string) =>
      this.patch<unknown>(`/api/v1/inpatient/care-items/${id}/perform`, { notes }),
    skipCareItem: (id: string, reason?: string) =>
      this.patch<unknown>(`/api/v1/inpatient/care-items/${id}/skip`, { reason }),
    ledger: (patientId: string) =>
      this.get<{ entries: unknown[]; balance: number }>(
        `/api/v1/inpatient/patients/${patientId}/ledger`,
      ),
    addLedger: (body: {
      patient_id: string;
      stay_id?: string;
      entry_kind: 'deposit' | 'charge' | 'refund' | 'adjustment';
      amount_uzs: number;
      description?: string;
      payment_method?: 'cash' | 'card' | 'transfer' | 'click' | 'payme' | 'humo' | 'uzcard';
      // Aralash (split) deposit/refund — har usul uchun alohida tranzaksiya.
      payments?: Array<{ method: string; amount_uzs: number }>;
    }) => this.post<unknown>('/api/v1/inpatient/ledger', body),
    // Statsionar bemorga qo'shimcha xizmat qo'shish (alohida shifokor + komissiya)
    addService: (body: {
      stay_id: string;
      patient_id: string;
      items: Array<{
        service_id: string;
        quantity?: number;
        unit_price_uzs?: number;
        discount_uzs?: number;
      }>;
      doctor_id?: string;
      settle?: 'pay' | 'balance';
      payment_method?:
        | 'cash'
        | 'card'
        | 'transfer'
        | 'click'
        | 'payme'
        | 'humo'
        | 'uzcard'
        | 'debt';
      // Aralash (split) to'lov — settle='pay' uchun.
      payments?: Array<{ method: string; amount_uzs: number }>;
    }) =>
      this.post<{ ok: boolean; transaction_id: string; total_uzs: number; settle: string }>(
        '/api/v1/inpatient/services',
        body,
      ),
    listAssignments: (stayId: string) =>
      this.get<
        Array<{
          id: string;
          profile_id: string;
          role: string;
          assigned_at: string;
          profile: { id: string; full_name: string; role: string } | null;
        }>
      >(`/api/v1/inpatient/${stayId}/assignments`),
    addAssignment: (stayId: string, body: { profile_id: string; role: 'doctor' | 'nurse' }) =>
      this.post<unknown>(`/api/v1/inpatient/${stayId}/assignments`, body),
    removeAssignment: (stayId: string, profileId: string) =>
      this.post<unknown>(`/api/v1/inpatient/${stayId}/assignments/${profileId}/remove`, {}),
    schedule: (date?: string) =>
      this.get<unknown[]>(`/api/v1/inpatient/schedule${date ? `?date=${date}` : ''}`),
  };

  // Agentlar va yo'llanma bergan shifokorlar (Sozlamalar → Agentlar) + ulush hisobi
  referralPartners = {
    list: (params?: { type?: 'agent' | 'doctor'; include_archived?: boolean }) => {
      const q = new URLSearchParams();
      if (params?.type) q.set('type', params.type);
      if (params?.include_archived) q.set('include_archived', 'true');
      const qs = q.toString();
      return this.get<ReferralPartner[]>(`/api/v1/referral-partners${qs ? `?${qs}` : ''}`);
    },
    create: (body: ReferralPartnerInput) =>
      this.post<ReferralPartner>('/api/v1/referral-partners', body),
    // applied_stays — foizi belgilanmagan (0%) holda yotqizilgan bemorlarga ham qo'llangani.
    update: (id: string, body: Partial<ReferralPartnerInput> & { is_archived?: boolean }) =>
      this.patch<ReferralPartner & { applied_stays?: number }>(
        `/api/v1/referral-partners/${id}`,
        body,
      ),
    summary: () => this.get<ReferralSummary>('/api/v1/referral-partners/summary'),
    detail: (id: string) =>
      this.get<ReferralPartnerDetail>(`/api/v1/referral-partners/${id}/detail`),
    pay: (id: string, body: ReferralPayoutInput) =>
      this.post<ReferralPayoutResult>(`/api/v1/referral-partners/${id}/payouts`, body),
    cancelPayout: (payoutId: string) =>
      this.post<{ ok: boolean }>(`/api/v1/referral-partners/payouts/${payoutId}/cancel`, {}),
  };

  // Tarif imkoniyatlari (super-admin tarif muharriri + individual kelishuv)
  entitlements = {
    me: () => this.get<EntitlementsData>('/api/v1/entitlements/me'),
    devices: () => this.get<ClinicDevice[]>('/api/v1/entitlements/devices'),
    updateDevice: (id: string, body: { name?: string; is_revoked?: boolean }) =>
      this.patch<ClinicDevice>(`/api/v1/entitlements/devices/${id}`, body),
    deleteDevice: (id: string) =>
      this.delete<{ ok: boolean }>(`/api/v1/entitlements/devices/${id}`, undefined, {}),
    publicPlans: () => this.get<PublicPlansResponse>('/api/v1/public/plans'),
  };

  subscription = {
    current: () => this.get<unknown>('/api/v1/subscription/current'),
    plans: () =>
      this.get<
        Array<{
          code: string;
          name: string;
          price_usd_cents: number;
          price_yearly_cents: number | null;
          price_uzs: number | null;
          price_yearly_uzs: number | null;
          max_staff: number | null;
          max_devices: number | null;
          max_patients: number | null;
          features: Record<string, boolean>;
          description?: string | null;
          highlights?: string[];
          entitlements?: Record<string, unknown>;
        }>
      >('/api/v1/subscription/plans'),
    usage: () =>
      this.get<{
        staff_used: number;
        staff_limit: number | null;
        devices_used: number;
        devices_limit: number | null;
      }>('/api/v1/subscription/usage'),
    recommendation: () =>
      this.get<{
        recommended_code: string;
        staff_count: number;
        device_count: number;
        reason: string;
      }>('/api/v1/subscription/recommendation'),
    startTrial: (planCode: '25pro' | '50pro' | '120pro') =>
      this.post<{ status: string; trial_ends_at: string }>('/api/v1/subscription/start-trial', {
        plan_code: planCode,
      }),
  };

  audit = {
    activity: (params?: {
      from?: string;
      to?: string;
      actor?: string;
      action?: string;
      resource_type?: string;
      resource_id?: string;
      patient_id?: string;
      limit?: number;
    }) =>
      this.get<
        Array<{
          id: string;
          action: string;
          resource_type: string | null;
          resource_id: string | null;
          summary_i18n: Record<string, string> | null;
          metadata: Record<string, unknown> | null;
          created_at: string;
          actor: { full_name: string; role: string } | null;
        }>
      >(
        `/api/v1/audit/activity?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {}).filter(([, v]) => v !== undefined),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    activityCsvUrl: (params?: {
      from?: string;
      to?: string;
      actor?: string;
      action?: string;
      patient_id?: string;
    }) =>
      `${this.opts.baseUrl}/api/v1/audit/activity.csv?${new URLSearchParams(
        Object.fromEntries(
          Object.entries(params ?? {}).filter(([, v]) => v !== undefined),
        ) as Record<string, string>,
      ).toString()}`,
    settings: (params?: { table?: string; actor?: string }) =>
      this.get<unknown[]>(
        `/api/v1/audit/settings?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
  };

  vault = {
    list: () => this.get<unknown[]>('/api/v1/vault'),
    create: (body: unknown) => this.post<unknown>('/api/v1/vault', body),
    test: (id: string) => this.post<{ success: boolean }>(`/api/v1/vault/${id}/test`),
    revoke: (id: string) => this.delete<unknown>(`/api/v1/vault/${id}`),
  };

  journal = {
    feed: (params?: {
      from?: string;
      to?: string;
      source?:
        | 'all'
        | 'transactions'
        | 'pharmacy'
        | 'inpatient'
        | 'ledger'
        | 'appointments'
        | 'expenses'
        | 'shifts';
      search?: string;
      amount?: number;
      amount_tolerance?: number;
      include_void?: boolean;
      limit?: number;
      register?: 'reception' | 'inpatient';
    }) =>
      this.get<
        Array<{
          id: string;
          source:
            | 'transaction'
            | 'pharmacy_sale'
            | 'inpatient_stay'
            | 'inpatient_ledger'
            | 'inpatient_discharge'
            | 'inpatient_transfer'
            | 'appointment'
            | 'expense'
            | 'inpatient_assignment'
            | 'inpatient_doctor_change'
            | 'inpatient_meal_period'
            | 'shift_opened'
            | 'shift_closed';
          ref_id: string;
          occurred_at: string;
          patient_id: string | null;
          patient_name: string | null;
          patient_phone: string | null;
          doctor_name: string | null;
          diagnosis: string | null;
          amount_uzs: number;
          status: 'paid' | 'debt' | 'refund' | 'expense' | 'pending' | 'partial' | 'transfer';
          payment_method: string | null;
          description: string | null;
          note: string | null;
          cashier_name: string | null;
          is_void: boolean;
          department?: string | null;
          items?: Array<{ name: string; quantity: number; amount_uzs: number }>;
        }>
      >(
        `/api/v1/journal/feed?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {}).filter(([, v]) => v !== undefined),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    /** Excel/PDF: filtrlarga mos BARCHA yozuvlar (holat filtri serverda). */
    exportRows: (
      params: JournalFeedQuery & { status?: 'all' | 'pending' | 'paid' | 'debt' } = {},
    ) =>
      this.get<{ items: JournalFeedEntry[]; truncated: boolean; max_rows: number }>(
        `/api/v1/journal/export?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params)
              .filter(([, v]) => v !== undefined && v !== '')
              .map(([k, v]) => [k, String(v)]),
          ),
        ).toString()}`,
      ),
    summary: (params?: { from?: string; to?: string; register?: 'reception' | 'inpatient' }) =>
      this.get<{
        revenue: number;
        refunds: number;
        expenses: number;
        payroll: number;
        commission_accrued: number;
        pharmacy_profit: number;
        profit: number;
        pharmacy_debt_window: number;
        window: { from: string; to: string };
      }>(
        `/api/v1/journal/summary?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {}).filter(([, v]) => v !== undefined),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    verifyPin: (pin: string) => this.post<{ ok: true }>('/api/v1/journal/pin/verify', { pin }),
    changePin: (current_pin: string, new_pin: string) =>
      this.post<{ ok: true }>('/api/v1/journal/pin/change', { current_pin, new_pin }),
    listNotes: (refType: string, refId: string) =>
      this.get<
        Array<{
          id: string;
          note: string;
          created_at: string;
          author?: { full_name: string } | null;
        }>
      >(`/api/v1/journal/notes/${refType}/${refId}`),
    createNote: (body: { ref_type: string; ref_id: string; note: string }) =>
      this.post<{ id: string }>('/api/v1/journal/notes', body),
    updateNote: (id: string, note: string) =>
      this.patch<{ id: string }>(`/api/v1/journal/notes/${id}`, { note }),
    deleteNote: (id: string) => this.delete<{ ok: true }>(`/api/v1/journal/notes/${id}`),
    voidEntry: (body: { source: string; ref_id: string; pin: string }) =>
      this.post<{ ok: true }>('/api/v1/journal/void', body),

    // Layout (clinic side)
    layout: () =>
      this.get<
        Array<{
          source_key: string;
          display_label_i18n: Record<string, string>;
          color_tone: string;
          icon_key: string;
          sort_order: number;
          is_visible: boolean;
          is_locked_label: boolean;
          is_locked_color: boolean;
          is_locked_icon: boolean;
          is_locked_order: boolean;
          is_locked_visible: boolean;
        }>
      >('/api/v1/journal/layout'),
    listOverrides: () =>
      this.get<
        Array<{
          id: string;
          clinic_id: string;
          source_key: string;
          display_label_i18n: Record<string, string> | null;
          color_tone: string | null;
          icon_key: string | null;
          sort_order: number | null;
          is_visible: boolean | null;
        }>
      >('/api/v1/journal/layout/overrides'),
    upsertOverride: (body: {
      source_key: string;
      display_label_i18n?: Record<string, string> | null;
      color_tone?: string | null;
      icon_key?: string | null;
      sort_order?: number | null;
      is_visible?: boolean | null;
    }) => this.post<unknown>('/api/v1/journal/layout/overrides', body),
    deleteOverride: (sourceKey: string) =>
      this.delete<{ ok: true }>(`/api/v1/journal/layout/overrides/${sourceKey}`),
  };

  // Super admin: jurnal layout defaultlari
  adminJournalLayout = {
    listDefaults: () =>
      this.get<
        Array<{
          id: string;
          source_key: string;
          display_label_i18n: Record<string, string>;
          color_tone: string;
          icon_key: string;
          sort_order: number;
          is_visible: boolean;
          lock_label: boolean;
          lock_color: boolean;
          lock_icon: boolean;
          lock_order: boolean;
          lock_visible: boolean;
        }>
      >('/api/admin/journal-layout/defaults'),
    upsertDefault: (body: {
      source_key: string;
      display_label_i18n?: Record<string, string>;
      color_tone?: string;
      icon_key?: string;
      sort_order?: number;
      is_visible?: boolean;
      lock_label?: boolean;
      lock_color?: boolean;
      lock_icon?: boolean;
      lock_order?: boolean;
      lock_visible?: boolean;
    }) => this.post<unknown>('/api/admin/journal-layout/defaults', body),
    deleteDefault: (sourceKey: string) =>
      this.delete<{ ok: true }>(`/api/admin/journal-layout/defaults/${sourceKey}`),
  };

  transactions = {
    get: (id: string) =>
      this.get<{
        id: string;
        occurred_at: string;
        patient_name: string | null;
        patient_phone: string | null;
        doctor_id: string | null;
        doctor_name: string | null;
        cashier_name: string | null;
        payment_method: string | null;
        // Xom yozuv turi va haqiqatda yig'ilgan pul (transactions.amount_uzs).
        kind?: string;
        amount_uzs?: number;
        // Aralash to'lov bo'laklari (bitta usulda — bo'sh).
        payments?: Array<{ method: string; amount_uzs: number }>;
        notes: string | null;
        is_void: boolean;
        items: Array<{
          service_id: string | null;
          name: string;
          quantity: number;
          unit_price_uzs: number;
          discount_uzs: number;
          final_amount_uzs: number;
        }>;
        total_uzs: number;
        paid_uzs: number;
        debt_uzs: number;
        status: 'paid' | 'partial' | 'debt';
        // Qabulxona "Dori bilan" — bog'langan dorilar (qo'shimcha, chek/batafsil uchun).
        med_items?: Array<{
          name: string;
          quantity: number;
          unit_price_uzs: number;
          discount_uzs: number;
          final_amount_uzs: number;
        }>;
        med_total_uzs?: number;
        med_paid_uzs?: number;
        med_debt_uzs?: number;
      }>(`/api/v1/transactions/${id}`),
    editItems: (
      id: string,
      body: {
        items: Array<{
          service_id: string;
          quantity: number;
          unit_price_uzs: number;
          discount_uzs?: number;
        }>;
        notes?: string;
        // Tranzaksiya shifokori — kelmasa tegilmaydi; null — o'chirish.
        doctor_id?: string | null;
        // Aralash (split) to'lov — to'langan qismni usul bo'yicha bo'lish.
        payments?: Array<{ method: string; amount_uzs: number }>;
        // Bitta to'lov usulini o'zgartirish (split yo'q) — masalan naqd → plastik.
        payment_method?: string;
      },
    ) =>
      this.patch<{
        ok: boolean;
        transaction_id: string;
        old_amount_uzs: number;
        new_amount_uzs: number;
        paid_uzs: number;
        debt_uzs: number;
        diff_uzs: number;
        items_count: number;
      }>(`/api/v1/transactions/${id}/items`, body),
    // FAQAT to'lov usulini o'zgartirish (naqd → plastik yoki aralash). Summa,
    // xizmatlar, qarz, komissiya o'zgarmaydi; xizmatsiz yozuvlarda ham ishlaydi.
    changePaymentMethod: (
      id: string,
      body: {
        payment_method?: string;
        // Aralash: Σ bo'laklar = to'langan summa.
        payments?: Array<{ method: string; amount_uzs: number }>;
        notes?: string;
      },
    ) =>
      this.patch<{
        ok: boolean;
        changed: boolean;
        transaction_id: string;
        old_method: string;
        new_method: string;
        paid_uzs: number;
      }>(`/api/v1/transactions/${id}/payment-method`, body),
    // O'chirish — SAVATCHAga arxivlanadi (sabab majburiy). 3-arg `{}` — `delete`
    // helper'i string-qiymatli body'ni header deb o'ylamasligi uchun.
    delete: (id: string, reason: string) =>
      this.delete<{ ok: boolean; kind: string; source_id: string }>(
        `/api/v1/transactions/${id}`,
        { reason },
        {},
      ),
    void: (id: string, body: { reason: string }) =>
      this.patch<{
        ok: boolean;
        transaction_id: string;
        voided_amount_uzs: number;
      }>(`/api/v1/transactions/${id}/void`, body),
    // Chek QR havolasi uchun public token — patient.clary.uz/t/<token>.
    publicToken: (id: string) =>
      this.get<{ token: string }>(`/api/v1/transactions/${id}/public-token`),
  };

  staffProfiles = {
    list: (params?: { position?: string; active?: boolean }) =>
      this.get<
        Array<{
          id: string;
          clinic_id: string;
          profile_id: string | null;
          last_name: string;
          first_name: string;
          patronymic: string | null;
          phone: string | null;
          email: string | null;
          position: string;
          specialization: string | null;
          education_level: string | null;
          diploma_url: string | null;
          certificates: string[];
          photos: string[];
          salary_type: 'fixed' | 'percent' | 'weekly' | 'bonus' | 'mixed';
          salary_fixed_uzs: number;
          salary_percent: number;
          salary_bonus_uzs: number;
          payday_kind: 'monthly' | 'weekly';
          payday_day: number;
          show_in_reception: boolean;
          inpatient_payroll_mode: 'off' | 'percent' | 'monthly' | 'bonus';
          inpatient_percent: number;
          inpatient_monthly_uzs: number;
          inpatient_admission_bonus_uzs: number;
          is_active: boolean;
          notes: string | null;
          created_at: string;
          profile?: { id: string; full_name: string; role: string; email: string } | null;
        }>
      >(
        `/api/v1/staff-profiles?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {})
              .filter(([, v]) => v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    one: (id: string) => this.get<unknown>(`/api/v1/staff-profiles/${id}`),
    create: (body: Record<string, unknown>) =>
      this.post<{ id: string }>('/api/v1/staff-profiles', body),
    update: (id: string, body: Record<string, unknown>) =>
      this.patch<{ id: string }>(`/api/v1/staff-profiles/${id}`, body),
    remove: (id: string) => this.delete<{ ok: true }>(`/api/v1/staff-profiles/${id}`),
    // Butunlay o'chirish — bazadan butunlay yo'q qiladi.
    hardDelete: (id: string) => this.delete<{ ok: true }>(`/api/v1/staff-profiles/${id}/hard`),
    // Maosh xodimiga ilovaga kirish huquqi berish — login akkaunt yaratiladi.
    grantAccess: (id: string, body: { email: string; role: string }) =>
      this.post<{ id: string; profile_id: string }>(
        `/api/v1/staff-profiles/${id}/grant-access`,
        body,
      ),
  };

  publicApi = {
    newsletter: (body: unknown) => this.post<{ ok: true }>('/api/v1/public/newsletter', body),
    signup: (body: unknown) =>
      this.post<{ userId: string; next: string }>('/api/v1/public/signup', body),
    contact: (body: unknown) => this.post<{ ok: true }>('/api/v1/public/contact', body),
    demoRequest: (body: unknown) => this.post<{ ok: true }>('/api/v1/public/demo-request', body),
  };

  paymentQr = {
    create: (body: {
      provider: 'click' | 'payme';
      amount_uzs: number;
      flow?: 'merchant_qr' | 'customer_scan';
      patient_id?: string | null;
      transaction_id?: string | null;
      shift_id?: string | null;
      idempotency_key?: string;
      expires_in_sec?: number;
    }) =>
      this.post<{
        id: string;
        provider: string;
        flow: string;
        status: string;
        qr_payload: string | null;
        deep_link: string | null;
        amount_uzs: number;
        expires_at: string | null;
      }>('/api/v1/payment-qr', body),
    /** Klinikada kalitlari sozlangan QR provayderlar: { click: bool, payme: bool } */
    providers: () => this.get<Record<string, boolean>>('/api/v1/payment-qr/providers'),
    status: (id: string) =>
      this.get<{
        id: string;
        status: 'pending' | 'succeeded' | 'failed' | 'canceled' | 'expired';
        paid_at: string | null;
      }>(`/api/v1/payment-qr/${id}/status`),
    verifyPass: (id: string, customerToken: string) =>
      this.post<{ status: string; paid_at: string | null }>(
        `/api/v1/payment-qr/${id}/verify-pass`,
        {
          customer_token: customerToken,
        },
      ),
    cancel: (id: string) => this.post<unknown>(`/api/v1/payment-qr/${id}/cancel`),
  };

  reception = {
    openAppointments: (patientId: string) =>
      this.get<
        Array<{
          id: string;
          doctor_id: string | null;
          doctor?: { full_name: string } | null;
          service_name_snapshot: string | null;
          status: string;
          scheduled_at: string | null;
          checked_in_at: string | null;
        }>
      >(`/api/v1/reception/open-appointments?patient_id=${encodeURIComponent(patientId)}`),
    checkout: (body: {
      patient: Record<string, unknown>;
      doctor_id?: string | null;
      items: Array<{
        service_id: string;
        quantity: number;
        unit_price_uzs?: number;
        discount_uzs?: number;
      }>;
      payment_method: string;
      paid_amount_uzs: number;
      debt_uzs?: number;
      // Aralash (split) to'lov — naqd + karta/transfer bo'laklari.
      payments?: Array<{ method: string; amount_uzs: number }>;
      notes?: string;
      add_to_queue?: boolean;
      shift_id?: string | null;
      provider_reference?: string;
      existing_appointment_id?: string | null;
      insurance?: { apply: boolean };
    }) =>
      this.post<{
        patient_id: string;
        transaction_id: string;
        total_uzs: number;
        paid_uzs: number;
        debt_uzs: number;
        appointment_id: string | null;
        queue_id: string | null;
        ticket_no: string | null;
        shift_id: string | null;
        doctor_name: string | null;
        doctor_specialty: string | null;
        cashier_name: string | null;
        /** Chek QR havolasi tokeni (patient.clary.uz/t/<token>) — alohida so'rovsiz. */
        public_token?: string | null;
      }>('/api/v1/reception/checkout', body),
  };

  doctors = {
    list: () =>
      this.get<
        Array<{
          id: string;
          full_name: string;
          role: string;
          phone?: string;
          avatar_url?: string;
          position?: string;
          specialization?: string | null;
        }>
      >('/api/v1/doctors'),
    // Hisob-kitob uchun — anketadagi shifokorlarni ghost profile bilan ulaydi
    // va barcha doctor profillarni qaytaradi (faqat profiles.id'lar).
    payrollList: () =>
      this.get<
        Array<{ id: string; full_name: string; role: string; phone?: string; avatar_url?: string }>
      >('/api/v1/doctors/payroll-list'),
  };

  services = {
    list: (params?: { category?: string; q?: string }) =>
      this.get<
        Array<{
          id: string;
          name_i18n: Record<string, string>;
          description_i18n?: Record<string, string>;
          price_uzs: number;
          duration_min: number;
          doctor_required: boolean;
          category_id?: string | null;
          sort_order: number;
        }>
      >(`/api/v1/services?${new URLSearchParams(params as Record<string, string>).toString()}`),
  };

  // Stomatologiya — dental chart (tish sxemasi) + davolash rejasi + to'lov
  dental = {
    chart: (patientId: string) =>
      this.get<DentalChartResponse>(`/api/v1/dental/chart?patient_id=${patientId}`),
    updateTooth: (body: {
      patient_id: string;
      fdi_number: number;
      status?: string;
      surfaces?: Record<string, string>;
      color_hex?: string | null;
      notes?: string | null;
    }) => this.patch<DentalToothRow>('/api/v1/dental/tooth', body),
    plans: (patientId: string) =>
      this.get<DentalPlan[]>(`/api/v1/dental/plans?patient_id=${patientId}`),
    getPlan: (id: string) => this.get<DentalPlan>(`/api/v1/dental/plans/${id}`),
    createPlan: (body: {
      patient_id: string;
      doctor_id?: string | null;
      title?: string;
      notes?: string | null;
    }) => this.post<DentalPlan>('/api/v1/dental/plans', body),
    updatePlan: (
      id: string,
      body: { title?: string; status?: string; doctor_id?: string | null; notes?: string | null },
    ) => this.patch<DentalPlan>(`/api/v1/dental/plans/${id}`, body),
    addItem: (
      planId: string,
      body: {
        fdi_number?: number | null;
        surfaces?: Record<string, string> | null;
        service_id?: string | null;
        service_name?: string;
        price_uzs?: number;
        quantity?: number;
        notes?: string | null;
      },
    ) => this.post<{ ok: boolean; id: string }>(`/api/v1/dental/plans/${planId}/items`, body),
    updateItem: (
      id: string,
      body: {
        status?: string;
        scheduled_at?: string | null;
        price_uzs?: number;
        quantity?: number;
        notes?: string | null;
      },
    ) => this.patch<{ ok: boolean }>(`/api/v1/dental/items/${id}`, body),
    removeItem: (id: string) => this.delete<{ ok: boolean }>(`/api/v1/dental/items/${id}`),
    payPlan: (
      planId: string,
      body: { payments: Array<{ method: string; amount_uzs: number }>; notes?: string },
    ) =>
      this.post<{ ok: boolean; transaction_id: string; paid_uzs: number }>(
        `/api/v1/dental/plans/${planId}/pay`,
        body,
      ),
    files: (patientId: string) =>
      this.get<DentalFile[]>(`/api/v1/dental/files?patient_id=${patientId}`),
    addFile: (body: {
      patient_id: string;
      storage_path: string;
      kind?: string;
      file_name?: string;
      mime_type?: string;
      size_bytes?: number;
      fdi_number?: number | null;
      plan_id?: string | null;
      taken_at?: string;
      notes?: string;
    }) => this.post<{ ok: boolean; id: string }>('/api/v1/dental/files', body),
    removeFile: (id: string) => this.delete<{ ok: boolean }>(`/api/v1/dental/files/${id}`),
    labOrders: (params?: { patient_id?: string; status?: string }) => {
      const qs = new URLSearchParams();
      if (params?.patient_id) qs.set('patient_id', params.patient_id);
      if (params?.status) qs.set('status', params.status);
      return this.get<DentalLabOrder[]>(
        `/api/v1/dental/lab-orders${qs.toString() ? `?${qs}` : ''}`,
      );
    },
    createLabOrder: (body: {
      patient_id: string;
      lab_name: string;
      order_type?: string;
      tooth_numbers?: number[];
      doctor_id?: string | null;
      plan_id?: string | null;
      item_id?: string | null;
      shade?: string | null;
      material?: string | null;
      price_uzs?: number;
      due_at?: string | null;
      notes?: string | null;
    }) => this.post<DentalLabOrder>('/api/v1/dental/lab-orders', body),
    updateLabOrder: (
      id: string,
      body: {
        status?: string;
        lab_name?: string;
        order_type?: string;
        doctor_id?: string | null;
        tooth_numbers?: number[];
        shade?: string | null;
        material?: string | null;
        price_uzs?: number;
        due_at?: string | null;
        notes?: string | null;
      },
    ) => this.patch<DentalLabOrder>(`/api/v1/dental/lab-orders/${id}`, body),
    removeLabOrder: (id: string) => this.delete<{ ok: boolean }>(`/api/v1/dental/lab-orders/${id}`),
    report: (from: string, to: string) =>
      this.get<DentalReport>(
        `/api/v1/dental/report?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ),
  };

  // Xavfli zona — moliyaviy ma'lumotlarni arxivlab o'chirish + undo (owner)
  dataAdmin = {
    counts: (section: string, from: string, to: string) =>
      this.get<{ section: string; total: number; tables: Array<{ table: string; count: number }> }>(
        `/api/v1/data-admin/counts?section=${section}&from=${from}&to=${to}`,
      ),
    purge: (body: { section: string; from: string; to: string; pin: string; confirm: 'DELETE' }) =>
      this.post<{ batch_id: string; deleted_count: number }>('/api/v1/data-admin/purge', body),
    batches: (limit = 50) =>
      this.get<
        Array<{
          batch_id: string;
          section: string;
          deleted_at: string;
          restored_at: string | null;
          deleted_by_name: string | null;
          record_count: number;
        }>
      >(`/api/v1/data-admin/batches?limit=${limit}`),
    restore: (body: { batch_id: string; pin: string }) =>
      this.post<{ restored_count: number }>('/api/v1/data-admin/restore', body),
  };

  // Savatcha — bittalab o'chirilgan yozuvlar (jurnal/dorixona/statsionar) + qaytarish
  trash = {
    list: (params?: {
      kind?: 'transaction' | 'pharmacy_sale' | 'inpatient';
      includeRestored?: boolean;
    }) =>
      this.get<
        Array<{
          id: string;
          kind: 'transaction' | 'pharmacy_sale' | 'inpatient';
          source_id: string;
          reason: string;
          summary: {
            title: string;
            occurred_at: string | null;
            patient_name: string | null;
            doctor_name: string | null;
            shift_label: string | null;
            services: Array<{ name: string; type: string | null; qty: number; amount: number }>;
            total_uzs: number;
            paid_uzs: number;
            debt_uzs: number;
          };
          deleted_at: string;
          restored_at: string | null;
          deleted_by_name: string | null;
        }>
      >(
        `/api/v1/trash?${new URLSearchParams({
          ...(params?.kind ? { kind: params.kind } : {}),
          ...(params?.includeRestored ? { include_restored: 'true' } : {}),
        }).toString()}`,
      ),
    restore: (id: string) =>
      this.post<{ ok: boolean; id: string }>('/api/v1/trash/restore', { id }),
  };

  shifts = {
    active: () =>
      this.get<{
        id: string;
        opened_at: string;
        operator?: { id: string; full_name: string; role: string };
      } | null>('/api/v1/shifts/active'),
    recentClosed: (limit = 5) =>
      this.get<
        Array<{
          id: string;
          operator_name: string | null;
          opened_at: string;
          closed_at: string;
          expected_cash_uzs: number;
          actual_cash_uzs: number;
          diff_uzs: number;
        }>
      >(`/api/v1/shifts/recent-closed?limit=${limit}`),
    expectedCash: (shiftId: string) =>
      this.get<{
        shift_id: string;
        opening_cash_uzs: number;
        cash_in_uzs: number;
        card_in_uzs: number;
        electronic_in_uzs: number;
        /** Smena ichida seyfga o'tkazilgan naqd (kutilgan qoldiqqa kirmaydi) */
        transfers_to_safe_uzs: number;
        expected_cash_uzs: number;
        opened_at: string;
        closed_at: string | null;
      }>(`/api/v1/shifts/${shiftId}/expected-cash`),
    // Faol smenadagi operator PIN'ini tekshirish — daromad maydonlarini
    // ochish, maxfiy amallar uchun. Smenani kim ochgan bo'lsa o'sha PIN.
    verifyActivePin: (pin: string) =>
      this.post<{ ok: boolean }>('/api/v1/shifts/active/verify-pin', { pin }),
    list: (params?: { from?: string; to?: string }) =>
      this.get<
        Array<{
          id: string;
          opened_at: string;
          closed_at: string | null;
          status: string;
          opening_cash_uzs: number | null;
          actual_cash_uzs: number | null;
          expected_cash_uzs: number | null;
          cash_diff_uzs: number | null;
          closing_notes: string | null;
          operator?: { id: string; full_name: string; role: string } | null;
        }>
      >(`/api/v1/shifts?${new URLSearchParams(params as Record<string, string>).toString()}`),
    open: (body: {
      operator_id: string;
      schedule_id?: string;
      pin: string;
      opening_cash_uzs?: number;
      opened_via?: string;
    }) => this.post<{ id: string }>('/api/v1/shifts/open', body),
    close: (id: string, body: { actual_cash_uzs: number; closing_notes?: string }) =>
      this.patch<unknown>(`/api/v1/shifts/${id}/close`, body),
    // Smena yopish hisoboti — amallar, xodimlar, maosh, sof foyda.
    report: (id: string) =>
      this.get<{
        shift: Record<string, unknown>;
        operator_name: string | null;
        opened_at: string;
        closed_at: string | null;
        transactions: Array<{
          id: string;
          occurred_at: string;
          patient_name: string | null;
          service_name: string | null;
          doctor_name: string | null;
          cashier_name: string | null;
          payment_method: string;
          kind: string;
          amount_uzs: number;
          is_void: boolean;
          source: 'cash_drawer' | 'safe';
          is_encashment: boolean;
          notes: string | null;
        }>;
        pharmacy_sales: Array<{
          id: string;
          occurred_at: string;
          patient_name: string;
          total_uzs: number;
          paid_uzs: number;
          is_void: boolean;
        }>;
        expenses: Array<{
          id: string;
          occurred_at: string;
          source: 'cash_drawer' | 'safe';
          category: string;
          description: string | null;
          payment_method: string | null;
          recorder_name: string | null;
          amount_uzs: number;
        }>;
        staff: Array<{
          name: string;
          role: string;
          appointments: number;
          queue: number;
        }>;
        salary_payouts: Array<{
          id: string;
          doctor_name: string;
          net_uzs: number;
          paid_at: string;
          source: 'cash_drawer' | 'safe';
        }>;
        shift_commissions: Array<{ doctor_name: string; amount_uzs: number }>;
        totals: {
          revenue: number;
          refunds: number;
          expenses: number;
          commission_accrued: number;
          net_profit: number;
          // Maosh to'lovlari — pul harakati (foydaga kirmaydi)
          salaries: number;
          payouts_cash: number;
          payouts_safe: number;
          encashment: number;
          total_expense: number;
        };
      }>(`/api/v1/shifts/${id}/report`),
    // Kunlik Z-hisobot — kun bo'yicha barcha smenalar yopilishi.
    dayReport: (date?: string, register?: 'reception' | 'inpatient') =>
      this.get<{
        date: string;
        register: string;
        by_method: Array<{
          method: string;
          revenue_uzs: number;
          refund_uzs: number;
          net_uzs: number;
        }>;
        transfers_uzs: number;
        totals: {
          revenue_uzs: number;
          refund_uzs: number;
          expenses_uzs: number;
          payroll_uzs: number;
          pharmacy_paid_uzs: number;
          net_uzs: number;
        };
        cash: {
          opening_uzs: number;
          expected_uzs: number;
          actual_uzs: number;
          difference_uzs: number;
          open_shifts_count: number;
        };
        shifts: Array<{
          operator_name: string | null;
          opened_at: string;
          closed_at: string | null;
          opening_cash_uzs: number;
          expected_cash_uzs: number;
          actual_cash_uzs: number | null;
          difference_uzs: number | null;
          closing_notes: string | null;
        }>;
      }>(
        `/api/v1/shifts/day-report?${new URLSearchParams(
          Object.fromEntries(
            Object.entries({ date, register })
              .filter(([, v]) => v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          ) as Record<string, string>,
        ).toString()}`,
      ),
  };

  shiftOperators = {
    list: (includeArchived = false) =>
      this.get<
        Array<{
          id: string;
          full_name: string;
          phone?: string | null;
          role: string;
          color?: string | null;
          is_active: boolean;
          sort_order: number;
          pin_locked_until?: string | null;
        }>
      >(`/api/v1/shift-operators${includeArchived ? '?includeArchived=true' : ''}`),
    create: (body: {
      full_name: string;
      phone?: string;
      role?: string;
      color?: string;
      pin: string;
      profile_id?: string | null;
      sort_order?: number;
    }) => this.post<unknown>('/api/v1/shift-operators', body),
    update: (id: string, body: Record<string, unknown>) =>
      this.patch<unknown>(`/api/v1/shift-operators/${id}`, body),
    changePin: (id: string, pin: string) =>
      this.post<unknown>(`/api/v1/shift-operators/${id}/pin`, { pin }),
    archive: (id: string) => this.delete<unknown>(`/api/v1/shift-operators/${id}`),
  };

  shiftSchedules = {
    list: (includeArchived = false) =>
      this.get<
        Array<{
          id: string;
          name_i18n: Record<string, string>;
          code?: string | null;
          color?: string | null;
          start_time: string;
          end_time: string;
          days_of_week: number[];
        }>
      >(`/api/v1/shift-schedules${includeArchived ? '?includeArchived=true' : ''}`),
    forDate: (date?: string) =>
      this.get<
        Array<{
          id: string;
          name_i18n: Record<string, string>;
          start_time: string;
          end_time: string;
          operators: Array<{
            operator: { id: string; full_name: string; role: string; color?: string | null };
          }>;
        }>
      >(`/api/v1/shift-schedules/for-date${date ? `?date=${date}` : ''}`),
    create: (body: unknown) => this.post<unknown>('/api/v1/shift-schedules', body),
    update: (id: string, body: unknown) =>
      this.patch<unknown>(`/api/v1/shift-schedules/${id}`, body),
    archive: (id: string) => this.delete<unknown>(`/api/v1/shift-schedules/${id}`),
    assignments: (id: string) => this.get<unknown[]>(`/api/v1/shift-schedules/${id}/assignments`),
    addAssignment: (id: string, body: { operator_id: string; is_primary?: boolean }) =>
      this.post<unknown>(`/api/v1/shift-schedules/${id}/assignments`, body),
    removeAssignment: (assignmentId: string) =>
      this.delete<unknown>(`/api/v1/shift-schedules/assignments/${assignmentId}`),
  };

  lab = {
    list: (params?: { status?: string; patient_id?: string; date?: string; q?: string }) =>
      this.get<unknown[]>(
        `/api/v1/lab/orders?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    kanban: (date?: string) =>
      this.get<{ date: string; by_status: Record<string, unknown[]> }>(
        `/api/v1/lab/kanban${date ? `?date=${date}` : ''}`,
      ),
    get: (id: string) => this.get<unknown>(`/api/v1/lab/orders/${id}`),
    create: (body: {
      patient_id: string;
      test_ids?: string[];
      panel_ids?: string[];
      urgency?: 'routine' | 'urgent' | 'stat';
      clinical_notes?: string;
      appointment_id?: string;
      stay_id?: string;
      referral_id?: string;
      notify_sms?: boolean;
      // Lab POS to'lovi. Integratsiya rejimida umumiy jurnal/kassaga yoziladi.
      payment_method?: string;
      paid_uzs?: number;
      debt_uzs?: number;
      discount_uzs?: number;
      icd10_code?: string;
      shift_id?: string;
    }) => this.post<unknown>('/api/v1/lab/orders', body),
    // Lab KASSA — mustaqil daromad + qarzdorlar.
    revenue: (params?: { from?: string; to?: string }) =>
      this.get<{
        count: number;
        total_paid_uzs: number;
        total_debt_uzs: number;
        total_discount_uzs: number;
        by_method: Record<string, number>;
      }>(`/api/v1/lab/revenue?${new URLSearchParams(params as Record<string, string>).toString()}`),
    debtors: () => this.get<unknown[]>('/api/v1/lab/debtors'),
    // FAZA 1 — panellar, ICD-10 tavsiya, LOINC qidiruv
    panels: () =>
      this.get<
        Array<{
          id: string;
          code: string;
          name_i18n: Record<string, string>;
          description: string | null;
          items: Array<{
            id: string;
            sort_order: number;
            test: {
              id: string;
              name_i18n: Record<string, string>;
              price_uzs: number;
              unit: string | null;
            } | null;
          }>;
        }>
      >('/api/v1/lab/panels'),
    recommend: (icd10: string) =>
      this.get<
        Array<{
          loinc_code: string;
          priority: number;
          rationale: string | null;
          name: string;
          category: string | null;
          available: boolean;
          test_id: string | null;
          price_uzs: number | null;
        }>
      >(`/api/v1/lab/recommend?icd10=${encodeURIComponent(icd10)}`),
    loincSearch: (q: string, limit = 20) =>
      this.get<
        Array<{
          loinc_code: string;
          short_name: string;
          long_name: string;
          component: string;
          unit: string | null;
          category: string;
        }>
      >(`/api/v1/lab/loinc/search?q=${encodeURIComponent(q)}&limit=${limit}`),
    // Katalog shablonlari — tayyor testlar/panellarni klinikaga import (narxsiz).
    catalogTemplates: () =>
      this.get<
        Array<{
          code: string;
          loinc_code: string | null;
          name_i18n: Record<string, string>;
          unit: string | null;
          sample_type: string;
          specimen_container: string | null;
          tat_hours: number | null;
          category: string;
          sort_order: number;
        }>
      >('/api/v1/lab/catalog-templates'),
    panelTemplates: () =>
      this.get<
        Array<{
          code: string;
          name_i18n: Record<string, string>;
          description: string | null;
          sort_order: number;
          items: Array<{ loinc_code: string; sort_order: number }>;
        }>
      >('/api/v1/lab/panel-templates'),
    importCatalog: (loincCodes: string[]) =>
      this.post<{ ok: boolean; created: number; skipped: number }>('/api/v1/lab/import-catalog', {
        loinc_codes: loincCodes,
      }),
    importPanel: (panelCode: string) =>
      this.post<{
        ok: boolean;
        panel_id: string;
        tests_created: number;
        tests_skipped: number;
        items: number;
      }>('/api/v1/lab/import-panel', { panel_code: panelCode }),
    collect: (id: string) => this.patch<unknown>(`/api/v1/lab/orders/${id}/collect`),
    start: (id: string) => this.patch<unknown>(`/api/v1/lab/orders/${id}/start`),
    complete: (id: string) => this.patch<unknown>(`/api/v1/lab/orders/${id}/complete`),
    report: (id: string, channel: 'sms' | 'telegram' = 'sms') =>
      this.patch<unknown>(`/api/v1/lab/orders/${id}/report`, { channel }),
    deliver: (id: string) => this.patch<unknown>(`/api/v1/lab/orders/${id}/deliver`),
    cancel: (id: string, reason?: string) =>
      this.patch<unknown>(`/api/v1/lab/orders/${id}/cancel`, { reason }),
    recordResult: (body: {
      order_item_id: string;
      value: string;
      unit?: string;
      reference_range?: string;
      interpretation?: string;
      is_abnormal?: boolean;
      is_final?: boolean;
      attachment_url?: string;
      attachment_mime?: string;
      numeric_value?: number | null;
      loinc_code?: string | null;
      flag?: 'normal' | 'low' | 'high' | 'critical_low' | 'critical_high' | null;
    }) => this.post<unknown>('/api/v1/lab/results', body),
    // FAZA 2 — namuna (tube) kuzatuvi
    createSample: (body: {
      order_id: string;
      sample_type?: 'blood' | 'urine' | 'stool' | 'swab' | 'tissue' | 'other';
    }) =>
      this.post<{
        id: string;
        order_id: string;
        tube_id: string;
        barcode: string;
        sample_type: string;
        status: string;
      }>('/api/v1/lab/samples', body),
    orderSamples: (orderId: string) =>
      this.get<
        Array<{
          id: string;
          tube_id: string;
          barcode: string;
          sample_type: string;
          status: string;
          collected_at: string | null;
        }>
      >(`/api/v1/lab/orders/${orderId}/samples`),
    scanSample: (code: string) =>
      this.get<{ sample: unknown; order: unknown }>(
        `/api/v1/lab/samples/scan/${encodeURIComponent(code)}`,
      ),
    updateSampleStatus: (
      id: string,
      status: 'collected' | 'received' | 'rejected',
      reason?: string,
    ) => this.patch<unknown>(`/api/v1/lab/samples/${id}/status`, { status, reason }),
    // FAZA 3 — validatsiya, dashboard, trend
    validateResult: (id: string, note?: string) =>
      this.patch<{ ok: boolean; decision: string }>(`/api/v1/lab/results/${id}/validate`, { note }),
    rejectResult: (id: string, note?: string) =>
      this.patch<{ ok: boolean; decision: string }>(`/api/v1/lab/results/${id}/reject`, { note }),
    dashboard: () =>
      this.get<{
        pending?: number;
        running?: number;
        urgent?: number;
        completed_today?: number;
        doctor_waiting?: number;
        avg_turnaround_min?: number;
      }>('/api/v1/lab/dashboard'),
    trend: (patientId: string, loinc: string) =>
      this.get<
        Array<{
          id: string;
          numeric_value: number;
          value: string;
          unit: string | null;
          flag: string | null;
          reported_at: string;
        }>
      >(
        `/api/v1/lab/trend?patient_id=${encodeURIComponent(patientId)}&loinc=${encodeURIComponent(loinc)}`,
      ),
  };

  notifications = {
    outbox: (status?: string) =>
      this.get<unknown[]>(`/api/v1/notifications/outbox${status ? `?status=${status}` : ''}`),
    // In-app bildirishnoma feed'i — global notification markazi (har rol).
    feed: (unread = false) =>
      this.get<
        Array<{
          id: string;
          kind: string;
          severity: 'info' | 'warning' | 'urgent';
          title: string;
          body: string | null;
          ref_resource: string | null;
          ref_id: string | null;
          is_read: boolean;
          created_at: string;
        }>
      >(`/api/v1/notifications${unread ? '?unread=true' : ''}`),
    feedCount: () => this.get<{ unread: number }>('/api/v1/notifications/count'),
    markRead: (id: string | 'all') =>
      this.post<{ ok: true }>(`/api/v1/notifications/${id}/read`, {}),
  };

  payroll = {
    // M3 — xodim o'z maoshi va xizmatlari (mobil)
    myOverview: (params?: { from?: string; to?: string }) =>
      this.get<{
        staff: Record<string, unknown> & { full_name: string; role: string };
        summary: { total_uzs?: number } | null;
        outstanding: { owed_uzs?: number } | null;
        last_payout: { net_uzs: number; paid_at: string | null } | null;
        daily: Array<{ day: string; amount_uzs: number; tx_count: number }>;
      }>(
        `/api/v1/payroll/me?${new URLSearchParams((params ?? {}) as Record<string, string>).toString()}`,
      ),
    myServices: (params?: { from?: string; to?: string }) =>
      this.get<{
        from: string;
        to: string;
        total_commission_uzs: number;
        count: number;
        rows: Array<{
          id: string;
          created_at: string;
          commission_uzs: number;
          services: Array<{ name: string; amount_uzs: number; quantity: number }>;
        }>;
      }>(
        `/api/v1/payroll/me/services?${new URLSearchParams((params ?? {}) as Record<string, string>).toString()}`,
      ),
    balances: () =>
      this.get<
        Array<{
          clinic_id: string;
          doctor_id: string;
          full_name: string;
          accrued_uzs: number;
          ledger_uzs: number;
          paid_uzs: number;
          balance_uzs: number;
        }>
      >('/api/v1/payroll/balances'),
    listRates: (doctorId?: string) =>
      this.get<
        Array<{
          id: string;
          doctor_id: string;
          service_id: string | null;
          percent: number;
          fixed_uzs: number;
          valid_from: string;
          valid_to: string | null;
          doctor: { full_name: string } | null;
          service: { name: string } | null;
        }>
      >(`/api/v1/payroll/rates${doctorId ? `?doctor_id=${doctorId}` : ''}`),
    setRate: (body: {
      doctor_id: string;
      service_id?: string | null;
      percent: number;
      fixed_uzs?: number;
      monthly_base_uzs?: number;
      valid_from?: string;
      valid_to?: string | null;
    }) => this.post<unknown>('/api/v1/payroll/rates', body),
    archiveRate: (id: string) => this.post<unknown>(`/api/v1/payroll/rates/${id}/archive`, {}),
    listLedger: (doctorId?: string) =>
      this.get<
        Array<{
          id: string;
          doctor_id: string;
          kind: string;
          amount_uzs: number;
          notes: string | null;
          reference: string | null;
          status: string;
          payout_id: string | null;
          created_at: string;
          doctor: { full_name: string } | null;
        }>
      >(`/api/v1/payroll/ledger${doctorId ? `?doctor_id=${doctorId}` : ''}`),
    createLedger: (body: {
      doctor_id: string;
      kind: 'advance' | 'bonus' | 'penalty' | 'adjustment' | 'debt_write_off';
      amount_uzs: number;
      notes?: string;
      reference?: string;
    }) => this.post<unknown>('/api/v1/payroll/ledger', body),
    listPayouts: (doctorId?: string) =>
      this.get<
        Array<{
          id: string;
          doctor_id: string;
          period_start: string;
          period_end: string;
          period_label: string | null;
          gross_commission_uzs: number;
          advances_uzs: number;
          adjustments_uzs: number;
          net_uzs: number;
          status: string;
          paid_at: string | null;
          method: string | null;
          doctor: { full_name: string } | null;
        }>
      >(`/api/v1/payroll/payouts${doctorId ? `?doctor_id=${doctorId}` : ''}`),
    getPayout: (id: string) =>
      this.get<{
        payout: Record<string, unknown>;
        commissions: Array<Record<string, unknown>>;
        ledger: Array<Record<string, unknown>>;
      }>(`/api/v1/payroll/payouts/${id}`),
    createPayout: (body: {
      doctor_id: string;
      period_start: string;
      period_end: string;
      period_label?: string;
      notes?: string;
    }) => this.post<{ id: string }>('/api/v1/payroll/payouts', body),
    pay: (
      id: string,
      body: { method: string; reference?: string; source?: 'cash_drawer' | 'safe' },
    ) => this.post<unknown>(`/api/v1/payroll/payouts/${id}/pay`, body),
    cancel: (id: string) => this.post<unknown>(`/api/v1/payroll/payouts/${id}/cancel`, {}),
    accrue: (transaction_id: string) =>
      this.post<unknown>('/api/v1/payroll/accrue', { transaction_id }),
    // Stavkasi sozlanmagan tranzaksiyalar — admin tekshiradi
    unaccrued: (doctor_id?: string) =>
      this.get<
        Array<{
          clinic_id: string;
          transaction_id: string;
          doctor_id: string;
          doctor_name: string | null;
          service_id: string | null;
          service_name: string | null;
          amount_uzs: number;
          created_at: string;
        }>
      >(`/api/v1/payroll/unaccrued${doctor_id ? `?doctor_id=${doctor_id}` : ''}`),
    // Bir shifokor uchun period (oy) summary
    periodSummary: (doctor_id: string, from: string, to: string) =>
      this.get<{
        doctor_id: string;
        period_from: string;
        period_to: string;
        commissions_uzs: number;
        monthly_base_uzs: number;
        bonuses_uzs: number;
        advances_uzs: number;
        penalties_uzs: number;
        gross_uzs: number;
        deductions_uzs: number;
        net_uzs: number;
        rate_configured: boolean;
        unaccrued_count: number;
      }>(`/api/v1/payroll/period-summary?doctor_id=${doctor_id}&from=${from}&to=${to}`),
    // Klinika bo'yicha barcha shifokorlar period summary
    clinicPeriodSummary: (from: string, to: string) =>
      this.get<
        Array<{
          doctor_id: string;
          doctor_name: string;
          commissions_uzs: number;
          monthly_base_uzs: number;
          bonuses_uzs: number;
          advances_uzs: number;
          penalties_uzs: number;
          gross_uzs: number;
          deductions_uzs: number;
          net_uzs: number;
          rate_configured: boolean;
          unaccrued_count: number;
        }>
      >(`/api/v1/payroll/clinic-period-summary?from=${from}&to=${to}`),
    inpatientPayrollByPeriod: (from: string, to: string) =>
      this.get<Record<string, number>>(
        `/api/v1/payroll/inpatient-payroll-by-period?from=${from}&to=${to}`,
      ),
    paydayStatus: (from: string, to: string) =>
      this.get<
        Array<{
          doctor_id: string;
          doctor_name: string;
          net_uzs: number;
          paid_uzs: number;
          unpaid_uzs: number;
          payday_kind: 'monthly' | 'weekly';
          payday_day: number;
          position: string | null;
          paid: boolean;
          paid_at: string | null;
          due: boolean;
          due_date: string;
        }>
      >(`/api/v1/payroll/payday-status?from=${from}&to=${to}`),
    shareSummary: (from: string, to: string) =>
      this.get<{
        total_gross_uzs: number;
        total_commission_uzs: number;
        clinic_share_uzs: number;
        by_doctor: Array<{
          doctor_id: string;
          doctor_name: string;
          gross_uzs: number;
          commission_uzs: number;
          clinic_share_uzs: number;
          tx_count: number;
        }>;
      }>(`/api/v1/payroll/share-summary?from=${from}&to=${to}`),
    doctorEarnings: (doctorId: string, from: string, to: string) =>
      this.get<
        Array<{
          id: string;
          date: string;
          time: string;
          patient_name: string | null;
          service_name: string | null;
          gross_uzs: number;
          percent: number;
          amount_uzs: number;
          transaction_id: string;
          cashier_name: string | null;
          shift_operator: string | null;
        }>
      >(`/api/v1/payroll/doctor-earnings?doctor_id=${doctorId}&from=${from}&to=${to}`),
    // Xodim sahifasi — overview (staff + summary + qarzdorlik + oxirgi to'lov + kunlik)
    employeeOverview: (doctorId: string, from: string, to: string) =>
      this.get<{
        staff: {
          doctor_id: string;
          full_name: string;
          role: string;
          position?: string | null;
          salary_type?: string | null;
          salary_fixed_uzs?: number | null;
          salary_percent?: number | null;
          payday_kind?: 'monthly' | 'weekly' | null;
          payday_day?: number | null;
        };
        summary: {
          commissions_uzs: number;
          monthly_base_uzs: number;
          bonuses_uzs: number;
          advances_uzs: number;
          penalties_uzs: number;
          gross_uzs: number;
          deductions_uzs: number;
          net_uzs: number;
        } | null;
        outstanding: {
          owed_from: string;
          owed_to: string;
          last_paid_period_end: string | null;
          accrued_commissions_uzs: number;
          base_uzs: number;
          bonuses_uzs: number;
          advances_uzs: number;
          penalties_uzs: number;
          owed_uzs: number;
        } | null;
        last_payout: {
          id: string;
          period_start: string;
          period_end: string;
          net_uzs: number;
          paid_at: string | null;
          method: string | null;
        } | null;
        daily: Array<{ day: string; amount_uzs: number; tx_count: number }>;
      }>(`/api/v1/payroll/employee-overview?doctor_id=${doctorId}&from=${from}&to=${to}`),
    // Davriy daromadlar — oylik baza, statsionar kunlik bonuslar, boshqa bonuslar
    employeePeriodic: (doctorId: string, from: string, to: string) =>
      this.get<{
        monthly_base: Array<{ month: string; amount_uzs: number }>;
        inpatient: Array<{
          id: string;
          kind: string;
          amount_uzs: number;
          notes: string | null;
          reference: string | null;
          status: string;
          created_at: string;
        }>;
        other_bonuses: Array<{
          id: string;
          kind: string;
          amount_uzs: number;
          notes: string | null;
          reference: string | null;
          status: string;
          created_at: string;
        }>;
      }>(`/api/v1/payroll/employee-periodic?doctor_id=${doctorId}&from=${from}&to=${to}`),
    outstanding: (to: string) =>
      this.get<
        Array<{
          doctor_id: string;
          doctor_name: string;
          owed_from: string;
          owed_to: string;
          last_paid_period_end: string | null;
          accrued_commissions_uzs: number;
          base_uzs: number;
          bonuses_uzs: number;
          advances_uzs: number;
          penalties_uzs: number;
          owed_uzs: number;
        }>
      >(`/api/v1/payroll/outstanding?to=${to}`),
  };

  staff = {
    // M2 — xodim o'z profili (mobil)
    me: () =>
      this.get<{
        id: string;
        email: string;
        full_name: string;
        phone: string | null;
        role: string;
        photo_url: string | null;
        locale: string | null;
        hr: {
          id: string;
          position: string;
          specialization: string | null;
          photos: string[];
        } | null;
      }>('/api/v1/staff/me'),
    updateMe: (body: { full_name?: string; phone?: string | null; photo_url?: string | null }) =>
      this.patch<unknown>('/api/v1/staff/me', body),
    // M3 — statsionar bemorlarim
    myInpatients: () =>
      this.get<
        Array<{
          id: string;
          admitted_at: string;
          status: string;
          patient: { id: string; full_name: string | null; phone: string | null } | null;
          room: {
            number: string;
            floor: number | null;
            name_i18n: Record<string, string> | null;
          } | null;
        }>
      >('/api/v1/staff/me/inpatients'),
    // M1 — admin xodimga parol beradi/ko'radi (faqat clinic_admin/owner)
    setPassword: (id: string, password?: string) =>
      this.post<{ password: string }>(`/api/v1/staff/${id}/password`, { password }),
    // Foydalanuvchi O'Z parolini o'rnatadi. Client'dagi updateUser() yetarli emas:
    // Google bilan ochilgan akkauntga `email` identity ham kerak, u esa
    // service_role RPC orqali qo'shiladi.
    setMyPassword: (password: string) =>
      this.post<{ ok: true }>('/api/v1/staff/me/password', { password }),
    getPassword: (id: string) =>
      this.get<{ password: string | null; set_at: string | null }>(`/api/v1/staff/${id}/password`),
    catalog: () =>
      this.get<{
        groups: Record<string, string[]>;
        all: string[];
        role_defaults: Record<string, string[]>;
      }>('/api/v1/staff/permissions/catalog'),
    list: () =>
      this.get<
        Array<{
          id: string;
          email: string;
          full_name: string;
          phone: string | null;
          role: string;
          is_active: boolean;
          last_sign_in_at: string | null;
          custom_role_id: string | null;
          permissions_override: Record<string, boolean> | null;
          custom_role: { id: string; name: string; permissions: Record<string, boolean> } | null;
          effective_permissions: Record<string, boolean>;
        }>
      >('/api/v1/staff'),
    seatUsage: () => this.get<{ used: number; max: number | null }>('/api/v1/staff/seat-usage'),
    invite: (body: {
      email: string;
      full_name: string;
      phone?: string;
      role: string;
      locale?: string;
      permissions_override?: Record<string, boolean>;
      photo_url?: string;
      documents?: Array<{
        type: 'diploma' | 'certificate' | 'license' | 'id' | 'other';
        name: string;
        url: string;
        uploaded_at?: string;
      }>;
    }) => this.post<unknown>('/api/v1/staff/invite', body),
    update: (
      id: string,
      body: {
        full_name?: string;
        phone?: string;
        role?: string;
        is_active?: boolean;
        custom_role_id?: string | null;
        permissions_override?: Record<string, boolean>;
      },
    ) => this.patch<unknown>(`/api/v1/staff/${id}`, body),
    listRoles: () =>
      this.get<
        Array<{
          id: string;
          name: string;
          description: string | null;
          base_role: string;
          permissions: Record<string, boolean>;
        }>
      >('/api/v1/staff/roles'),
    createRole: (body: {
      name: string;
      description?: string;
      base_role?: string;
      permissions: Record<string, boolean>;
    }) => this.post<{ id: string }>('/api/v1/staff/roles', body),
    updateRole: (
      id: string,
      body: {
        name?: string;
        description?: string;
        base_role?: string;
        permissions?: Record<string, boolean>;
      },
    ) => this.patch<unknown>(`/api/v1/staff/roles/${id}`, body),
    archiveRole: (id: string) => this.post<unknown>(`/api/v1/staff/roles/${id}/archive`, {}),
  };

  marketing = {
    ltv: () =>
      this.get<{
        totals: { patients: number; revenue_uzs: number; avg_ltv_uzs: number };
        lifecycle: Record<string, { count: number; revenue: number }>;
      }>('/api/v1/marketing/ltv'),
    listSegments: () =>
      this.get<
        Array<{
          id: string;
          name: string;
          description: string | null;
          filter_query: Record<string, unknown>;
          patient_count_cached: number | null;
          created_at: string;
        }>
      >('/api/v1/marketing/segments'),
    createSegment: (body: {
      name: string;
      description?: string;
      filter_query: Record<string, unknown>;
      is_dynamic?: boolean;
    }) => this.post<unknown>('/api/v1/marketing/segments', body),
    previewSegment: (body: { filter_query: Record<string, unknown> }, limit = 25) =>
      this.post<{
        count: number;
        sample: Array<{
          patient_id: string;
          full_name: string;
          phone: string | null;
          lifecycle_stage: string;
          total_spent_uzs: number;
          visits_total: number;
          last_activity_at: string | null;
        }>;
      }>(`/api/v1/marketing/segments/preview?limit=${limit}`, body),
    listCampaigns: () =>
      this.get<
        Array<{
          id: string;
          name: string;
          kind: string;
          channel: string;
          status: string;
          stats: Record<string, number> | null;
          scheduled_at: string | null;
          started_at: string | null;
          variants: { default?: { body: string } } | null;
          segment: { id: string; name: string; patient_count_cached: number | null } | null;
        }>
      >('/api/v1/marketing/campaigns'),
    createCampaign: (body: {
      name: string;
      kind?: 'oneshot' | 'drip' | 'triggered';
      channel?: 'sms' | 'email' | 'push' | 'multi';
      target_segment_id?: string;
      filter_query?: Record<string, unknown>;
      message_body?: string;
      scheduled_at?: string;
    }) => this.post<{ id: string }>('/api/v1/marketing/campaigns', body),
    sendCampaign: (id: string, message_body: string) =>
      this.post<{ enqueued: number; total_candidates: number }>(
        `/api/v1/marketing/campaigns/${id}/send`,
        { message_body },
      ),
    sendAdhoc: (body: {
      filter_query: Record<string, unknown>;
      message_body: string;
      dry_run?: boolean;
    }) =>
      this.post<{ dry_run: boolean; count: number; enqueued?: number; sample?: unknown[] }>(
        '/api/v1/marketing/sms/bulk',
        body,
      ),
  };

  analytics = {
    overview: (params?: { preset?: string; from?: string; to?: string }) =>
      this.get<{
        /** Server hisoblagan aniq davr (Toshkent kunlari) */
        range?: { from: string; to: string };
        totals: {
          /** Kassaga tushgan pul (qarzga berilgani emas) − vozvrat */
          revenue_uzs: number;
          expenses_uzs: number;
          /** Davrda to'langan maosh */
          payroll_uzs?: number;
          /** Tushum − rasxot − maosh */
          profit_uzs: number;
          avg_check_uzs: number;
          transactions: number;
          new_patients: number;
          appointments: number;
          pharmacy_revenue_uzs: number;
          /** Qarzga ko'rsatilgan xizmatlar (tushumga kirmaydi) */
          debt_given_uzs?: number;
          /** Davrda undirilgan qarz ("Qarz to'lash") */
          debt_collected_uzs?: number;
          /** Davr oxiridagi jami bemor qarzi */
          debt_outstanding_uzs?: number;
          /** Davr oxirida qarzdor bemorlar soni */
          debtors?: number;
          /** = profit_uzs (aniq nom): kassaga tushgan − rasxot − to'langan maosh */
          cash_profit_uzs?: number;
          /** Dorixona foydasi (sotuv − tannarx) */
          pharmacy_profit_uzs?: number;
          /** Kassa foydasi + dorixona foydasi */
          profit_with_pharmacy_uzs?: number;
          /** Davrda hisoblangan shifokor ulushi */
          commission_accrued_uzs?: number;
          refunds_uzs?: number;
        };
        /** 'ledger' — qarz patient_ledger'dan; 'legacy' — migratsiya hali yo'q */
        debt_source?: 'ledger' | 'legacy';
        daily: Array<{ day: string; revenue: number; expenses: number; pharmacy: number }>;
        appointment_status: Record<string, number>;
      }>(
        `/api/v1/analytics/overview?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    doctors: (params?: { preset?: string; from?: string; to?: string }) =>
      this.get<
        Array<{
          doctor_id: string | null;
          doctor_name: string;
          visits: number;
          patients: number;
          revenue: number;
        }>
      >(
        `/api/v1/analytics/doctors?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    heatmap: (params?: { preset?: string; from?: string; to?: string }) =>
      this.get<{ grid: number[][] }>(
        `/api/v1/analytics/heatmap?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    topServices: (params?: { preset?: string; from?: string; to?: string }) =>
      this.get<
        Array<{
          service_name: string;
          count: number;
          revenue: number;
          cost?: number;
          profit?: number;
          margin_pct?: number;
        }>
      >(
        `/api/v1/analytics/top-services?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    allDoctors: (params?: { preset?: string; from?: string; to?: string }) =>
      this.get<
        Array<{
          doctor_id: string;
          doctor_name: string;
          visits: number;
          patients: number;
          revenue_uzs: number;
          commission_uzs: number;
        }>
      >(
        `/api/v1/analytics/all-doctors?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    serviceDetail: (params?: { preset?: string; from?: string; to?: string }) =>
      this.get<
        Array<{
          service_id: string;
          service_name: string;
          count: number;
          revenue: number;
          doctors: Array<{ name: string; times: number }>;
          daily: Array<{ day: string; count: number; revenue: number }>;
        }>
      >(
        `/api/v1/analytics/service-detail?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    /** Bitta shifokor paneli: kunma-kun bemorlar, xizmatlar, heatmap, oxirgi cheklar. */
    doctorDetail: (params: {
      doctor_id: string;
      from: string;
      to: string;
      cmp_from?: string;
      cmp_to?: string;
    }) =>
      this.get<AnalyticsDoctorDetail>(
        `/api/v1/analytics/doctor-detail?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    /** Excel/PDF hisobot: davrdagi barcha xizmatlar */
    servicesReport: (params?: { preset?: string; from?: string; to?: string }) =>
      this.get<AnalyticsServicesReport>(
        `/api/v1/analytics/report/services?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    /** Excel/PDF hisobot: shifokorlar + xizmatlari; doctor_id — bitta shifokor cheklari bilan */
    doctorReport: (params?: { preset?: string; from?: string; to?: string; doctor_id?: string }) =>
      this.get<AnalyticsDoctorReport>(
        `/api/v1/analytics/report/doctors?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== ''),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    newPatientsTrend: () =>
      this.get<Array<{ day: string; count: number }>>('/api/v1/analytics/new-patients-trend'),
    upcomingBirthdays: (days = 7) =>
      this.get<
        Array<{
          id: string;
          full_name: string | null;
          phone: string | null;
          dob: string;
          next_birthday: string;
          days_until: number;
        }>
      >(`/api/v1/analytics/upcoming-birthdays?days=${days}`),
    // Faza 1: Money Intelligence
    cashAnomalies: (limit = 20) =>
      this.get<
        Array<{
          id: string;
          opened_at: string;
          closed_at: string;
          expected_cash_uzs: number;
          actual_cash_uzs: number;
          diff_uzs: number;
          abs_diff: number;
          anomaly_level: 'normal' | 'medium_anomaly' | 'high_anomaly' | 'insufficient_data';
          operator: { full_name: string } | null;
        }>
      >(`/api/v1/analytics/cash-anomalies?limit=${limit}`),
    refundFraudAlerts: () =>
      this.get<
        Array<{
          cashier_id: string;
          week_start: string;
          refunds_count: number;
          payments_count: number;
          refunds_amount_uzs: number;
          refund_ratio_pct: number;
          risk_level: 'normal' | 'medium_risk' | 'high_risk' | 'insufficient_data';
          cashier: { full_name: string } | null;
        }>
      >('/api/v1/analytics/refund-fraud-alerts'),
    cashForecast: () =>
      this.get<{
        history: Array<{ day: string; dow: number; revenue_uzs: number; tx_count: number }>;
        forecast: Array<{ day: string; dow: number; predicted_uzs: number }>;
        trend_factor: number;
        last_7d_avg: number;
        prev_7d_avg: number;
      }>('/api/v1/analytics/cash-forecast'),
    // Faza 4: AI Layer
    aiDailyInsight: () =>
      this.get<{ lines: string[]; cached: boolean }>('/api/v1/ai/daily-insight'),
    aiIcd10Suggest: (diagnosis: string) =>
      this.post<{ suggestions: Array<{ code: string; description: string }> }>(
        '/api/v1/ai/icd10-suggest',
        { diagnosis },
      ),
    // Faza 5A: AI Copilot (read-only tool-use suhbat, faqat admin/owner)
    aiCopilot: (messages: Array<{ role: 'user' | 'assistant'; content: string }>) =>
      this.post<{ reply: string; tool_calls: string[]; refused: boolean }>('/api/v1/ai/copilot', {
        messages,
      }),
    // Faza 5B: Self-serve BI — Report Builder (oq-ro'yxatli agregatsiya, admin/owner)
    query: (params: {
      dimension: 'time' | 'payment_method' | 'register' | 'source' | 'cashier';
      grain?: 'day' | 'week' | 'month';
      from: string;
      to: string;
    }) =>
      this.post<{
        dimension: string;
        grain: string;
        rows: Array<{
          bucket: string;
          revenue_uzs: number;
          tx_count: number;
          avg_check_uzs: number;
        }>;
      }>('/api/v1/analytics/query', params),
    // Faza 3: Operatsion analitika
    doctorAnomalies: () =>
      this.get<{
        summary: {
          total_doctors: number;
          below_expected: number;
          above_expected: number;
          normal: number;
        };
        doctors: Array<{
          doctor_id: string;
          doctor_name: string;
          total_visits: number;
          total_patients: number;
          total_revenue: number;
          avg_check_uzs: number;
          working_days: number;
          performance_flag: 'below_expected' | 'normal' | 'above_expected' | 'insufficient_data';
        }>;
      }>('/api/v1/analytics/doctor-anomalies'),
    // Faza 2: CRM segmentation
    patientSegments: () =>
      this.get<{
        summary: {
          total: number;
          by_ltv: { vip: number; regular: number; occasional: number; new: number };
          by_churn: { active: number; at_risk: number; churned: number; never_visited: number };
          total_ltv_uzs: number;
        };
        at_risk_top: Array<{
          id: string;
          full_name: string | null;
          phone: string | null;
          ltv_uzs: number;
          visit_count: number;
          last_visit: string | null;
          days_since_last_activity: number;
        }>;
        vip_top: Array<{
          id: string;
          full_name: string | null;
          phone: string | null;
          ltv_uzs: number;
          visit_count: number;
          avg_check_uzs: number;
        }>;
      }>('/api/v1/analytics/patient-segments'),
    inpatientShare: (params?: { preset?: string; from?: string; to?: string }) =>
      this.get<{
        rooms: Array<{
          room_id: string;
          room_number: string;
          room_type: string | null;
          current_stays: number;
          revenue_uzs: number;
        }>;
        period: { total_uzs: number; count: number };
      }>(
        `/api/v1/analytics/inpatient-share?${new URLSearchParams(
          params as Record<string, string>,
        ).toString()}`,
      ),
  };

  // ===========================================================================
  // MOLIYAVIY HISOBOT QURUVCHI — davr bo'yicha (bank ko'chirmasi standarti)
  // ===========================================================================
  financeReport = {
    build: (body: FinanceReportRequest) =>
      this.post<FinanceReport>('/api/v1/finance-report/build', body),

    /** Pul markazi (rahbar): pul qayerda, majburiyatlar, davr va o'tgan davr bilan farq. */
    moneyCenter: (
      params: {
        preset?: string;
        from?: string;
        to?: string;
        cmp_from?: string;
        cmp_to?: string;
      } = {},
    ) =>
      this.get<MoneyCenter>(
        `/api/v1/finance-report/money-center?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),

    drill: (body: {
      from: string;
      to: string;
      register?: FinanceRegister;
      section: FinanceDrillSection;
      method_class?: FinanceMethodClass | 'all';
      limit?: number;
      offset?: number;
    }) =>
      this.post<{
        section: string;
        method_class: string;
        rows: FinanceDrillRow[];
        count: number;
        sum_uzs: number;
        net_uzs: number;
        truncated: boolean;
      }>('/api/v1/finance-report/drill', body),

    /** A4 PDF — serverda yasaladi, Telegram'dagi fayl bilan AYNAN bir xil. */
    pdf: (body: FinanceReportRequest) => this.postBlob('/api/v1/finance-report/pdf', body),

    close: (body: {
      from: string;
      to: string;
      register?: FinanceRegister;
      cash_counted_uzs?: number | null;
      move_cash_to_safe?: boolean;
      settle_noncash?: boolean;
      /** Naqdsiz pulni usul bo'yicha yo'naltirish. Berilsa settle_noncash e'tiborsiz. */
      settle_plan?: Array<{
        method: string;
        amount_uzs: number;
        destination: 'bank' | 'safe';
        bank_account_id?: string | null;
        category?: string | null;
      }>;
      notes?: string;
      force?: boolean;
    }) =>
      this.post<{
        ok: boolean;
        id: string;
        closed_at: string;
        period: { from: string; to: string; register: string };
        steps: string[];
        cash_system_uzs: number;
        cash_counted_uzs: number | null;
        cash_diff_uzs: number;
        correction_tx_id: string | null;
        moved_to_safe_uzs: number;
        settled_uzs: number;
        settle_ids: string[];
        before: { closing: FinanceBalanceSet };
        after: { closing: FinanceBalanceSet };
        /** Hozirgi haqiqiy kassa/seyf — davr o'tgan sana bilan yopilsa farq qiladi. */
        live: { cash: number; safe: number };
        posted_outside_period: boolean;
        report: FinanceReport;
      }>('/api/v1/finance-report/close', body),

    /** Qoldiq kartasi ortidagi barcha harakat (ichki ko'chirma ikki tomonlama). */
    accountLedger: (body: {
      from: string;
      to: string;
      register?: FinanceRegister;
      account: 'cash' | 'safe' | 'pending' | 'bank' | 'all';
      limit?: number;
      offset?: number;
    }) =>
      this.post<{
        account: string;
        rows: FinanceLedgerRow[];
        count: number;
        inflow_uzs: number;
        outflow_uzs: number;
        net_uzs: number;
        truncated: boolean;
      }>('/api/v1/finance-report/account-ledger', body),

    closings: (register: FinanceRegister = 'reception') =>
      this.get<FinancePeriodClosing[]>(`/api/v1/finance-report/closings?register=${register}`),

    snapshot: (id: string) =>
      this.get<{
        id: string;
        period_from: string;
        period_to: string;
        closed_at: string;
        snapshot: FinanceReport;
      }>(`/api/v1/finance-report/closings/snapshot?id=${encodeURIComponent(id)}`),

    /**
     * Davrni qaytarish. `undo_*` bayroqlari yopishda yaratilgan pul
     * harakatlarini ham bekor qiladi (pul jismonan ko'chmagan bo'lsa SHART).
     */
    reopen: (body: {
      id: string;
      reason: string;
      undo_cash_move?: boolean;
      undo_settlement?: boolean;
      undo_correction?: boolean;
    }) =>
      this.post<{
        ok: boolean;
        period: { from: string; to: string };
        undone: string[];
        live: { cash: number; safe: number };
        note: string;
      }>('/api/v1/finance-report/reopen', body),
  };

  // Faza 5C: Jadvallashtirilgan hisobot eksporti (Telegram CSV, admin/owner)
  reportSchedules = {
    list: () =>
      this.get<{
        schedules: Array<{
          id: string;
          name: string;
          dimension: string;
          grain: string;
          cadence: 'daily' | 'weekly' | 'monthly';
          send_hour: number;
          channel: string;
          format: string;
          is_active: boolean;
          last_run_on: string | null;
        }>;
        telegram_connected: boolean;
      }>('/api/v1/report-schedules'),
    create: (body: {
      name: string;
      dimension: string;
      grain: string;
      cadence: 'daily' | 'weekly' | 'monthly';
      send_hour: number;
    }) => this.post<{ id: string }>('/api/v1/report-schedules', body),
    toggle: (id: string, is_active: boolean) =>
      this.patch<{ ok: boolean }>(`/api/v1/report-schedules/${id}`, { is_active }),
    remove: (id: string) => this.delete<{ ok: boolean }>(`/api/v1/report-schedules/${id}`),
    runNow: (id: string) =>
      this.post<{ ok: boolean; reason?: string }>(`/api/v1/report-schedules/${id}/run-now`, {}),
  };

  // Faza 8: Accounting Spine — double-entry General Ledger hisobotlari (admin/owner)
  accounting = {
    chart: () =>
      this.get<
        Array<{
          code: string;
          name: string;
          type: string;
          debit: number;
          credit: number;
          balance: number;
        }>
      >('/api/v1/accounting/chart'),
    trialBalance: (params: { preset?: string; from?: string; to?: string } = {}) =>
      this.get<{
        accounts: Array<{
          code: string;
          name: string;
          type: string;
          debit: number;
          credit: number;
        }>;
        total_debit: number;
        total_credit: number;
        balanced: boolean;
      }>(
        `/api/v1/accounting/trial-balance?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    pnl: (params: { preset?: string; from?: string; to?: string } = {}) =>
      this.get<{
        income: Array<{ code: string; name: string; amount: number }>;
        expense: Array<{ code: string; name: string; amount: number }>;
        total_income: number;
        total_expense: number;
        net_profit: number;
      }>(
        `/api/v1/accounting/pnl?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    cashFlow: (params: { preset?: string; from?: string; to?: string } = {}) =>
      this.get<{
        accounts: Array<{
          code: string;
          name: string;
          inflow: number;
          outflow: number;
          net: number;
        }>;
        net: number;
      }>(
        `/api/v1/accounting/cash-flow?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    balanceSheet: (asOf?: string) =>
      this.get<{
        as_of: string;
        assets: Array<{ code: string; name: string; balance: number }>;
        liabilities: Array<{ code: string; name: string; balance: number }>;
        equity: Array<{ code: string; name: string; balance: number }>;
        retained_earnings: number;
        total_assets: number;
        total_liabilities: number;
        total_equity: number;
        balanced: boolean;
      }>(`/api/v1/accounting/balance-sheet${asOf ? `?as_of=${asOf}` : ''}`),
    journals: (params: { preset?: string; from?: string; to?: string } = {}) =>
      this.get<
        Array<{
          id: string;
          journal_date: string;
          type: string;
          memo: string | null;
          source_table: string | null;
          source_id: string | null;
          lines: Array<{
            debit_uzs: number;
            credit_uzs: number;
            account: { code: string; name: string } | null;
          }>;
        }>
      >(
        `/api/v1/accounting/journals?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    // Pillar 1 v2b — hibrid accrual: AR/AP aging + QQS hisoboti
    arAging: (asOf?: string) =>
      this.get<{
        rows: Array<{
          patient_id: string;
          patient_name: string;
          total_owed: number;
          b0_30: number;
          b31_60: number;
          b61_90: number;
          b90_plus: number;
        }>;
        totals: {
          total_owed: number;
          b0_30: number;
          b31_60: number;
          b61_90: number;
          b90_plus: number;
        };
      }>(`/api/v1/accounting/ar-aging${asOf ? `?as_of=${asOf}` : ''}`),
    apAging: (asOf?: string) =>
      this.get<{
        rows: Array<{
          supplier_id: string | null;
          supplier_name: string;
          total_owed: number;
          b0_30: number;
          b31_60: number;
          b61_90: number;
          b90_plus: number;
        }>;
        totals: {
          total_owed: number;
          b0_30: number;
          b31_60: number;
          b61_90: number;
          b90_plus: number;
        };
      }>(`/api/v1/accounting/ap-aging${asOf ? `?as_of=${asOf}` : ''}`),
    qqsReport: (params: { preset?: string; from?: string; to?: string } = {}) =>
      this.get<{
        from: string;
        to: string;
        taxable_base: number;
        output_vat: number;
        input_vat: number;
        net_payable: number;
      }>(
        `/api/v1/accounting/qqs-report?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    // F3: CFO/Executive dashboard
    executive: (params: { preset?: string; from?: string; to?: string } = {}) =>
      this.get<{
        from: string;
        to: string;
        kpis: {
          cash: number;
          patient_ar: number;
          insurer_ar: number;
          inventory_value: number;
          accounts_payable: number;
          revenue: number;
          expense: number;
          profit: number;
          ebitda: number;
          cash_burn: number;
          /** Kassa tushumi — Analitika/oylik hisobot bilan bir manba (yangi API). */
          cash_revenue?: number;
          /** GL daromadi − kassa tushumi. */
          revenue_gap?: number;
        };
        top_expenses: Array<{ label: string; amount_uzs: number }>;
      }>(
        `/api/v1/accounting/executive?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    // P1: Month Closing
    periods: () =>
      this.get<
        Array<{
          period_year: number;
          period_month: number;
          status: string;
          revenue_uzs: number;
          expense_uzs: number;
          net_profit_uzs: number;
          depreciation_posted: number;
          closed_at: string | null;
        }>
      >('/api/v1/accounting/periods'),
    closeMonth: (body: { year: number; month: number }) =>
      this.post<{
        year: number;
        month: number;
        checklist: { depreciation_posted: number; gl_balanced: boolean; payroll_posted: boolean };
        summary: { revenue: number; expense: number; net_profit: number; tax_estimate: number };
      }>('/api/v1/accounting/close-month', body),
    reopenMonth: (body: { year: number; month: number }) =>
      this.post<{ ok: boolean }>('/api/v1/accounting/reopen-month', body),
    // E5: Tax Center
    taxSettings: () =>
      this.get<{
        clinic_id: string;
        regime: string;
        qqs_pct: number;
        profit_tax_pct: number;
        turnover_tax_pct: number;
        social_tax_pct: number;
      }>('/api/v1/accounting/tax/settings'),
    setTaxSettings: (body: {
      regime?: string;
      qqs_pct?: number;
      profit_tax_pct?: number;
      turnover_tax_pct?: number;
      social_tax_pct?: number;
    }) =>
      this.post<{
        regime: string;
        qqs_pct: number;
        profit_tax_pct: number;
        turnover_tax_pct: number;
        social_tax_pct: number;
      }>('/api/v1/accounting/tax/settings', body),
    taxReport: (params: { preset?: string; from?: string; to?: string } = {}) =>
      this.get<{
        from: string;
        to: string;
        regime: string;
        revenue: number;
        profit: number;
        payroll: number;
        qqs_payable: number;
        profit_tax: number;
        turnover_tax: number;
        social_tax: number;
        total_estimated: number;
      }>(
        `/api/v1/accounting/tax/report?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    // E3: Budget & variance
    budget: (params: { year?: number; month?: number } = {}) =>
      this.get<{
        year: number;
        month: number;
        rows: Array<{
          code: string;
          name: string;
          type: string;
          planned: number;
          actual: number;
          variance: number;
          achieved_pct: number | null;
        }>;
        summary: {
          planned_income: number;
          actual_income: number;
          planned_expense: number;
          actual_expense: number;
        };
      }>(
        `/api/v1/accounting/budget?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    setBudget: (body: {
      period_year: number;
      period_month: number;
      account_code: string;
      planned_uzs: number;
    }) => this.post<{ ok: boolean }>('/api/v1/accounting/budget', body),
    // F1: cost centers + qo'lda provodka
    costCenters: () =>
      this.get<
        Array<{ id: string; code: string; name: string; is_active: boolean; sort_order: number }>
      >('/api/v1/accounting/cost-centers'),
    createCostCenter: (body: { code: string; name: string; sort_order?: number }) =>
      this.post<{ id: string }>('/api/v1/accounting/cost-centers', body),
    updateCostCenter: (id: string, body: { name?: string; is_active?: boolean }) =>
      this.post<{ ok: boolean }>(`/api/v1/accounting/cost-centers/${id}`, body),
    postJournal: (body: {
      journal_date?: string;
      memo: string;
      lines: Array<{
        code: string;
        debit?: number;
        credit?: number;
        cost_center_id?: string;
        department_id?: string;
        project_id?: string;
      }>;
    }) => this.post<{ journal_id: string }>('/api/v1/accounting/journals', body),
  };

  // Faza 9: Procurement — Purchase Order workflow (admin/owner/pharmacist)
  procurement = {
    orders: () =>
      this.get<
        Array<{
          id: string;
          po_no: string;
          status: string;
          supplier_id: string | null;
          ordered_at: string;
          expected_at: string | null;
          subtotal_uzs: number;
          notes: string | null;
          supplier: { name: string } | null;
          items: Array<{
            id: string;
            medication_id: string | null;
            name_snapshot: string;
            qty_ordered: number;
            unit_cost_uzs: number;
            qty_received: number;
          }>;
        }>
      >('/api/v1/procurement/orders'),
    getOrder: (id: string) =>
      this.get<{
        id: string;
        po_no: string;
        status: string;
        supplier_id: string | null;
        ordered_at: string;
        expected_at: string | null;
        subtotal_uzs: number;
        notes: string | null;
        supplier: {
          name: string;
          phone: string | null;
          email: string | null;
          address: string | null;
          tax_id: string | null;
        } | null;
        items: Array<{
          id: string;
          medication_id: string | null;
          name_snapshot: string;
          qty_ordered: number;
          unit_cost_uzs: number;
          qty_received: number;
        }>;
      }>(`/api/v1/procurement/orders/${id}`),
    createOrder: (body: {
      supplier_id?: string;
      expected_at?: string;
      notes?: string;
      items: Array<{
        medication_id?: string;
        name_snapshot: string;
        qty_ordered: number;
        unit_cost_uzs: number;
      }>;
    }) => this.post<{ id: string; po_no: string }>('/api/v1/procurement/orders', body),
    approve: (id: string) =>
      this.post<{ ok: boolean }>(`/api/v1/procurement/orders/${id}/approve`, {}),
    cancel: (id: string) =>
      this.post<{ ok: boolean }>(`/api/v1/procurement/orders/${id}/cancel`, {}),
    receive: (
      id: string,
      body: {
        paid_uzs?: number;
        payment_method?: string;
        items: Array<{
          medication_id: string;
          quantity: number;
          unit_cost_uzs: number;
          batch_no?: string;
          expiry_date?: string;
          profit_percent?: number;
        }>;
      },
    ) =>
      this.post<{ ok: boolean; status: string }>(`/api/v1/procurement/orders/${id}/receive`, body),
    reorderSuggestions: () =>
      this.get<
        Array<{
          medication_id: string;
          name: string;
          qty_in_stock: number;
          reorder_level: number;
          suggested_qty: number;
        }>
      >('/api/v1/procurement/reorder-suggestions'),
    // Faza 9 v2: requisition → approval
    requisitions: () =>
      this.get<
        Array<{
          id: string;
          req_no: string;
          status: string;
          note: string | null;
          created_at: string;
          po_id: string | null;
          items: Array<{
            id: string;
            medication_id: string | null;
            name_snapshot: string;
            qty: number;
            note: string | null;
          }>;
        }>
      >('/api/v1/procurement/requisitions'),
    createRequisition: (body: {
      note?: string;
      items: Array<{ medication_id?: string; name_snapshot: string; qty: number; note?: string }>;
    }) => this.post<{ id: string; req_no: string }>('/api/v1/procurement/requisitions', body),
    approveRequisition: (id: string) =>
      this.post<{ ok: boolean; po_id: string; po_no: string }>(
        `/api/v1/procurement/requisitions/${id}/approve`,
        {},
      ),
    rejectRequisition: (id: string) =>
      this.post<{ ok: boolean }>(`/api/v1/procurement/requisitions/${id}/reject`, {}),
    // Faza 9 v2: supplier invoices + 3-way matching
    invoices: () =>
      this.get<
        Array<{
          id: string;
          invoice_no: string;
          invoice_date: string;
          amount_uzs: number;
          status: string;
          supplier: { name: string } | null;
          po: { po_no: string } | null;
        }>
      >('/api/v1/procurement/invoices'),
    createInvoice: (body: {
      supplier_id?: string;
      po_id?: string;
      invoice_no: string;
      invoice_date?: string;
      amount_uzs: number;
      notes?: string;
    }) => this.post<{ id: string }>('/api/v1/procurement/invoices', body),
    match: (poId: string) =>
      this.get<{
        po_no: string;
        status: string;
        lines: Array<{
          name: string;
          qty_ordered: number;
          qty_received: number;
          unit_cost_uzs: number;
          qty_variance: number;
        }>;
        totals: { ordered_uzs: number; received_uzs: number; invoiced_uzs: number };
        fully_received: boolean;
        invoice_vs_received_uzs: number;
      }>(`/api/v1/procurement/orders/${poId}/match`),
    // Faza 9 v2: auto-reorder sozlamasi
    settings: () =>
      this.get<{ clinic_id: string; auto_reorder_enabled: boolean; reorder_hour: number }>(
        '/api/v1/procurement/settings',
      ),
    updateSettings: (body: { auto_reorder_enabled?: boolean; reorder_hour?: number }) =>
      this.post<{ clinic_id: string; auto_reorder_enabled: boolean; reorder_hour: number }>(
        '/api/v1/procurement/settings',
        body,
      ),
  };

  // Pillar 3: Umumiy inventar (lab reagent / consumable / xo'jalik) — FEFO + GL
  inventory = {
    items: (archived = false) =>
      this.get<
        Array<{
          id: string;
          name: string;
          category: string;
          unit: string;
          reorder_level: number;
          cost_uzs: number;
          is_archived: boolean;
        }>
      >(`/api/v1/inventory/items${archived ? '?archived=true' : ''}`),
    createItem: (body: {
      name: string;
      category?: string;
      unit?: string;
      reorder_level?: number;
      cost_uzs?: number;
    }) => this.post<{ id: string }>('/api/v1/inventory/items', body),
    updateItem: (
      id: string,
      body: {
        name?: string;
        category?: string;
        unit?: string;
        reorder_level?: number;
        cost_uzs?: number;
        is_archived?: boolean;
      },
    ) => this.post<{ ok: boolean }>(`/api/v1/inventory/items/${id}`, body),
    stock: () =>
      this.get<
        Array<{
          item_id: string;
          name: string;
          category: string;
          unit: string;
          reorder_level: number;
          qty_in_stock: number;
          stock_value_uzs: number;
          earliest_expiry: string | null;
          batches_expiring_soon: number;
        }>
      >('/api/v1/inventory/stock'),
    lowStock: () =>
      this.get<
        Array<{
          item_id: string;
          name: string;
          qty_in_stock: number;
          reorder_level: number;
          suggested_qty: number;
        }>
      >('/api/v1/inventory/low-stock'),
    expiring: () =>
      this.get<
        Array<{
          id: string;
          batch_no: string | null;
          expiry_date: string | null;
          qty_remaining: number;
          unit_cost_uzs: number;
          item: { name: string; unit: string } | null;
        }>
      >('/api/v1/inventory/expiring'),
    batches: (itemId?: string) =>
      this.get<
        Array<{
          id: string;
          item_id: string;
          batch_no: string | null;
          expiry_date: string | null;
          qty_received: number;
          qty_remaining: number;
          unit_cost_uzs: number;
          received_at: string;
        }>
      >(`/api/v1/inventory/batches${itemId ? `?item_id=${itemId}` : ''}`),
    receipts: () =>
      this.get<
        Array<{
          id: string;
          receipt_no: string;
          received_at: string;
          total_cost_uzs: number;
          paid_uzs: number;
          payment_status: string;
          supplier: { name: string } | null;
        }>
      >('/api/v1/inventory/receipts'),
    receipt: (body: {
      supplier_id?: string;
      receipt_no?: string;
      paid_uzs?: number;
      payment_method?: string;
      notes?: string;
      items: Array<{
        item_id: string;
        quantity: number;
        unit_cost_uzs: number;
        batch_no?: string;
        expiry_date?: string;
      }>;
    }) => this.post<{ id: string; receipt_no: string }>('/api/v1/inventory/receipt', body),
    consume: (body: { item_id: string; quantity: number; reason?: string }) =>
      this.post<{ ok: boolean }>('/api/v1/inventory/consume', body),
    paySupplier: (body: {
      supplier_id?: string;
      amount_uzs: number;
      payment_method?: string;
      notes?: string;
    }) => this.post<{ ok: boolean }>('/api/v1/inventory/supplier-payment', body),
  };

  // QISM 2 / E4 — Bank Integration
  bank = {
    accounts: () =>
      this.get<
        Array<{
          id: string;
          name: string;
          bank_name: string | null;
          account_number: string | null;
          gl_code: string;
          currency: string;
        }>
      >('/api/v1/bank/accounts'),
    createAccount: (body: {
      name: string;
      bank_name?: string;
      account_number?: string;
      gl_code?: string;
    }) => this.post<{ id: string }>('/api/v1/bank/accounts', body),
    transactions: (accountId: string) =>
      this.get<
        Array<{
          id: string;
          txn_date: string;
          amount_uzs: number;
          description: string | null;
          status: string;
          matched_journal_id: string | null;
        }>
      >(`/api/v1/bank/accounts/${accountId}/transactions`),
    reconciliation: (accountId: string) =>
      this.get<{
        gl_code: string;
        bank_balance: number;
        gl_balance: number;
        difference: number;
        pending_count: number;
        total: number;
      }>(`/api/v1/bank/accounts/${accountId}/reconciliation`),
    import: (body: {
      bank_account_id: string;
      lines: Array<{
        txn_date: string;
        amount_uzs: number;
        description?: string;
        external_ref?: string;
      }>;
    }) => this.post<{ imported: number }>('/api/v1/bank/import', body),
    autoMatch: (accountId: string) =>
      this.post<{ matched: number }>(`/api/v1/bank/accounts/${accountId}/auto-match`, {}),
    setStatus: (txnId: string, status: 'pending' | 'matched' | 'ignored', journal_id?: string) =>
      this.post<{ ok: boolean }>(`/api/v1/bank/transactions/${txnId}/status`, {
        status,
        journal_id,
      }),
  };

  // QISM 2 / E2 — Fixed Assets (asosiy vositalar) + amortizatsiya
  fixedAssets = {
    list: () =>
      this.get<
        Array<{
          id: string;
          code: string;
          name: string;
          category: string;
          acquisition_date: string;
          cost_uzs: number;
          residual_uzs: number;
          useful_life_months: number;
          accumulated_depreciation_uzs: number;
          net_book_value_uzs: number;
          status: string;
          location: string | null;
          qr_code: string | null;
          cost_center: { name: string } | null;
        }>
      >('/api/v1/fixed-assets'),
    create: (body: {
      name: string;
      code?: string;
      category?: string;
      acquisition_date?: string;
      cost_uzs: number;
      residual_uzs?: number;
      useful_life_months?: number;
      cost_center_id?: string;
      location?: string;
      notes?: string;
      capitalize?: boolean;
      payment_method?: string;
    }) => this.post<{ id: string; code: string }>('/api/v1/fixed-assets', body),
    update: (id: string, body: Record<string, unknown>) =>
      this.post<{ ok: boolean }>(`/api/v1/fixed-assets/${id}`, body),
    dispose: (id: string) => this.post<{ ok: boolean }>(`/api/v1/fixed-assets/${id}/dispose`, {}),
    runDepreciation: (period?: string) =>
      this.post<{ posted: number }>('/api/v1/fixed-assets/run-depreciation/now', { period }),
  };

  // Klinika e'lonlari — super-admin bloklovchi xabarlari (X bosilmaguncha)
  announcements = {
    active: () =>
      this.get<
        Array<{
          id: string;
          title: string;
          body: string | null;
          plan_snapshot: string | null;
          amount_uzs: number | null;
          pay_date: string | null;
          contact_phone: string | null;
          created_at: string;
        }>
      >('/api/v1/announcements/active'),
    ack: (id: string) => this.post<{ ok: boolean }>(`/api/v1/announcements/${id}/ack`, {}),
  };

  // DMED integratsiya — klinika admini taklif qabul/rad
  dmed = {
    invitation: {
      active: () =>
        this.get<{
          id: string;
          status: string;
          fhir_base_url: string | null;
          facility_code: string | null;
          invited_at: string | null;
        } | null>('/api/v1/dmed/invitation/active'),
      accept: () => this.post<{ ok: boolean }>('/api/v1/dmed/invitation/accept', {}),
      decline: () => this.post<{ ok: boolean }>('/api/v1/dmed/invitation/decline', {}),
    },
  };

  // Clary Cast — TV navbat ekranlari (pairing). Cast signali Supabase Realtime
  // Broadcast orqali yuboriladi (api-client emas — frontend to'g'ridan supabase).
  cast = {
    // TV (login'siz) — ro'yxatdan o'tish + holat.
    register: (deviceId: string) =>
      this.post<{
        paired: boolean;
        clinic_id: string | null;
        name: string | null;
        pairing_code: string | null;
        mode?: CastDisplayMode;
      }>('/api/v1/public/cast/register', { device_id: deviceId }),
    status: (deviceId: string) =>
      this.get<{
        paired: boolean;
        clinic_id: string | null;
        name: string | null;
        pairing_code: string | null;
        mode?: CastDisplayMode;
      }>(`/api/v1/public/cast/status?device_id=${encodeURIComponent(deviceId)}`),
    // TV — reklama videolari (rejim + yoqilganlar tartib bilan)
    publicAds: (deviceId: string) =>
      this.get<{
        mode: CastDisplayMode;
        videos: Array<{ id: string; url: string; title: string | null }>;
      }>(`/api/v1/public/cast/ads?device_id=${encodeURIComponent(deviceId)}`),
    // Klinika — reklama videolari boshqaruvi
    ads: () => this.get<CastAdsState>('/api/v1/cast/ads'),
    adsUploadUrl: (body: {
      file_name: string;
      size_bytes: number;
      content_type: string;
      title?: string;
    }) =>
      this.post<{ id: string; signed_url: string; content_type: string }>(
        '/api/v1/cast/ads/upload-url',
        body,
      ),
    adsComplete: (id: string) => this.post<CastAdsState>(`/api/v1/cast/ads/${id}/complete`, {}),
    adsPatch: (id: string, body: { title?: string | null; is_active?: boolean }) =>
      this.patch<CastAdsState>(`/api/v1/cast/ads/${id}`, body),
    adsOrder: (ids: string[]) => this.put<CastAdsState>('/api/v1/cast/ads/order', { ids }),
    adsDelete: (id: string) => this.delete<CastAdsState>(`/api/v1/cast/ads/${id}`),
    // TV taxtasi — bugungi navbat (login'siz, faqat bog'langan qurilma)
    board: (deviceId: string) =>
      this.get<{
        paired: boolean;
        clinic_name: string | null;
        called: CastBoardRow[];
        waiting: CastBoardRow[];
      }>(`/api/v1/public/cast/board?device_id=${encodeURIComponent(deviceId)}`),
    // TV — yozib olingan navbat ovozi (standart + klinikaniki)
    publicVoice: (deviceId: string) =>
      this.get<{ clips: CastVoiceClips }>(
        `/api/v1/public/cast/voice?device_id=${encodeURIComponent(deviceId)}`,
      ),
    // Bemorni TV'da qayta chaqirish (holat o'zgarmaydi; "called" bo'lganda server o'zi e'lon qiladi)
    announce: (queueId: string) =>
      this.post<{ ok: boolean; tvs: number; room: string | null }>('/api/v1/cast/announce', {
        queue_id: queueId,
      }),
    voice: () =>
      this.get<{ clinic: CastVoiceClips; default: CastVoiceClips }>('/api/v1/cast/voice'),
    uploadVoice: (key: string, dataBase64: string, contentType: string) =>
      this.put<{ ok: boolean; clips: CastVoiceClips }>(
        `/api/v1/cast/voice/${encodeURIComponent(key)}`,
        { data_base64: dataBase64, content_type: contentType },
      ),
    removeVoice: (key: string) =>
      this.delete<{ ok: boolean; clips: CastVoiceClips }>(
        `/api/v1/cast/voice/${encodeURIComponent(key)}`,
      ),
    // Super admin — platforma standart ovozi
    adminVoice: () => this.get<{ clips: CastVoiceClips }>('/api/v1/admin/cast/voice'),
    adminUploadVoice: (key: string, dataBase64: string, contentType: string) =>
      this.put<{ ok: boolean; clips: CastVoiceClips }>(
        `/api/v1/admin/cast/voice/${encodeURIComponent(key)}`,
        { data_base64: dataBase64, content_type: contentType },
      ),
    adminRemoveVoice: (key: string) =>
      this.delete<{ ok: boolean; clips: CastVoiceClips }>(
        `/api/v1/admin/cast/voice/${encodeURIComponent(key)}`,
      ),
    // Klinika — TV boshqaruvi.
    listDisplays: () =>
      this.get<
        Array<{
          id: string;
          device_id: string;
          name: string | null;
          is_paired: boolean;
          last_seen_at: string | null;
          online: boolean;
          mode?: CastDisplayMode;
        }>
      >('/api/v1/cast/displays'),
    pairDisplay: (code: string, name: string, mode: CastDisplayMode = 'queue') =>
      this.post<{ id: string; device_id: string; name: string | null; mode?: CastDisplayMode }>(
        '/api/v1/cast/displays/pair',
        { code, name, mode },
      ),
    updateDisplay: (id: string, body: { mode?: CastDisplayMode; name?: string }) =>
      this.patch<{ ok: boolean }>(`/api/v1/cast/displays/${id}`, body),
    removeDisplay: (id: string) => this.delete<{ ok: boolean }>(`/api/v1/cast/displays/${id}`),
  };

  // Filial tarmog'i: almashtirish, tarmoq markazi, HQ boshqaruvi, filiallararo amallar
  company = {
    access: () => this.get<NetworkAccess>('/api/v1/company/access'),
    switchBranch: (clinicId: string) =>
      this.post<{ clinic_id: string; role: string; is_home: boolean }>('/api/v1/company/switch', {
        clinic_id: clinicId,
      }),
    my: () => this.get<NetworkMy>('/api/v1/company/my'),
    consolidated: (params: { from?: string; to?: string } = {}) =>
      this.get<NetworkConsolidated>(
        `/api/v1/company/consolidated?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    live: (day?: string) =>
      this.get<{ day: string; branches: NetworkLiveRow[] }>(
        `/api/v1/company/live${day ? `?day=${day}` : ''}`,
      ),
    compare: (params: { from?: string; to?: string } = {}) =>
      this.get<{ from: string; to: string; branches: NetworkCompareRow[] }>(
        `/api/v1/company/compare?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    staff: () => this.get<NetworkStaffRow[]>('/api/v1/company/staff'),
    moveStaff: (staffId: string, toClinicId: string) =>
      this.post<{ ok: boolean; from: string; to: string; has_login: boolean }>(
        `/api/v1/company/staff/${staffId}/move`,
        { to_clinic_id: toClinicId },
      ),
    audit: (limit = 100) => this.get<NetworkAuditRow[]>(`/api/v1/company/audit?limit=${limit}`),
    members: () => this.get<NetworkMember[]>('/api/v1/company/members'),
    addMember: (body: {
      email: string;
      role: NetworkMemberRole;
      accessible_clinic_ids?: string[];
    }) =>
      this.post<{ ok: boolean; user_id: string; full_name: string }>(
        '/api/v1/company/members',
        body,
      ),
    updateMember: (
      id: string,
      body: { role?: NetworkMemberRole; accessible_clinic_ids?: string[] },
    ) => this.patch<{ ok: boolean }>(`/api/v1/company/members/${id}`, body),
    removeMember: (id: string) => this.delete<{ ok: boolean }>(`/api/v1/company/members/${id}`),
    updateSettings: (body: { name?: string; shared_patients?: boolean }) =>
      this.patch<{ ok: boolean }>('/api/v1/company/settings', body),
    updateBranch: (
      id: string,
      body: { branch_code?: string | null; branch_color?: string | null },
    ) => this.patch<{ ok: boolean }>(`/api/v1/company/branches/${id}`, body),
    pushCatalog: (body: {
      source_clinic_id?: string;
      target_clinic_ids: string[];
      kinds: NetworkCatalogKind[];
      update_prices?: boolean;
    }) => this.post<NetworkCatalogPushResult>('/api/v1/company/catalog/push', body),
    pushSettings: (body: {
      source_clinic_id?: string;
      target_clinic_ids: string[];
      keys: Array<'receipt' | 'document' | 'logo' | 'workflow'>;
    }) => this.post<{ ok: boolean; updated: number }>('/api/v1/company/settings/push', body),
    branchServices: (clinicId: string) =>
      this.get<
        Array<{
          id: string;
          name_i18n: Record<string, string>;
          price_uzs: number;
          category: { name_i18n: Record<string, string> } | null;
        }>
      >(`/api/v1/company/branches/${clinicId}/services`),
    referrals: () =>
      this.get<{ outgoing: NetworkReferral[]; incoming: NetworkReferral[] }>(
        '/api/v1/company/referrals',
      ),
    createReferral: (body: {
      target_clinic_id: string;
      patient_id: string;
      target_service_id?: string;
      urgency?: 'routine' | 'urgent' | 'stat';
      clinical_indication?: string;
      notes?: string;
    }) => this.post<{ id: string }>('/api/v1/company/referrals', body),
    stockTransfers: () => this.get<NetworkStockTransfer[]>('/api/v1/company/transfers/stock'),
    stockTransfer: (id: string) =>
      this.get<NetworkStockTransfer & { items: NetworkStockTransferItem[] }>(
        `/api/v1/company/transfers/stock/${id}`,
      ),
    sendStock: (body: {
      to_clinic_id: string;
      items: Array<{ medication_id: string; quantity: number }>;
      notes?: string;
    }) =>
      this.post<{ transfer_id: string; lines: number; total_cost_uzs: number }>(
        '/api/v1/company/transfers/stock',
        body,
      ),
    receiveStock: (id: string) =>
      this.post<{ ok: boolean; receipt_id: string }>(
        `/api/v1/company/transfers/stock/${id}/receive`,
      ),
    cancelStock: (id: string, reason: string) =>
      this.post<{ ok: boolean }>(`/api/v1/company/transfers/stock/${id}/cancel`, { reason }),
    cashTransfers: () => this.get<NetworkCashTransfer[]>('/api/v1/company/transfers/cash'),
    sendCash: (body: {
      to_clinic_id?: string;
      amount_uzs: number;
      register?: 'reception' | 'inpatient';
      notes?: string;
    }) =>
      this.post<{ transfer_id: string; transaction_id: string }>(
        '/api/v1/company/transfers/cash',
        body,
      ),
    receiveCash: (id: string) =>
      this.post<{ ok: boolean; deposit_id: string }>(
        `/api/v1/company/transfers/cash/${id}/receive`,
      ),
    cancelCash: (id: string, reason: string) =>
      this.post<{ ok: boolean }>(`/api/v1/company/transfers/cash/${id}/cancel`, { reason }),
    duplicates: () => this.get<NetworkDuplicateGroup[]>('/api/v1/company/patients/duplicates'),
    mergePatients: (keepId: string, dropId: string) =>
      this.post<{ ok: boolean; moved: Record<string, number> }>('/api/v1/company/patients/merge', {
        keep_id: keepId,
        drop_id: dropId,
      }),
  };

  // Sug'urta (Faza A) — markaziy direktoriya o'qish + per-clinic shartnoma
  insurance = {
    providers: () =>
      this.get<
        Array<{
          id: string;
          code: string;
          name: string;
          type: string;
          logo_url: string | null;
          integration_mode: string;
        }>
      >('/api/v1/insurance/providers'),
    contracts: () =>
      this.get<
        Array<{
          id: string;
          name: string;
          provider_id: string | null;
          contract_no: string | null;
          copay_percent: number;
          commission_percent: number;
          covered_category_ids: string[];
          contract_start: string | null;
          contract_end: string | null;
          max_benefit_uzs: number | null;
          contact_person: string | null;
          phone: string | null;
          email: string | null;
          provider: { id: string; name: string; code: string; integration_mode: string } | null;
        }>
      >('/api/v1/insurance/contracts'),
    createContract: (body: {
      name: string;
      provider_id?: string;
      contract_no?: string;
      copay_percent?: number;
      commission_percent?: number;
      covered_category_ids?: string[];
      contract_start?: string;
      contract_end?: string;
      max_benefit_uzs?: number;
      contact_person?: string;
      phone?: string;
      email?: string;
    }) => this.post<{ id: string }>('/api/v1/insurance/contracts', body),
    updateContract: (id: string, body: Record<string, unknown>) =>
      this.post<{ ok: boolean }>(`/api/v1/insurance/contracts/${id}`, body),
    // Faza B: coverage preview (reception) + claims + settlements
    coveragePreview: (body: {
      patient_id: string;
      items: Array<{
        service_id: string;
        quantity: number;
        unit_price_uzs?: number;
        discount_uzs?: number;
      }>;
    }) =>
      this.post<{
        applicable: boolean;
        insurer_id?: string;
        provider_id?: string | null;
        insurer_total: number;
        copay_total: number;
        lines: Array<{
          service_id: string;
          name?: string;
          amount: number;
          covered: number;
          copay: number;
        }>;
      }>('/api/v1/insurance/coverage-preview', body),
    claims: (status?: string) =>
      this.get<
        Array<{
          id: string;
          claim_no: string;
          claim_amount_uzs: number;
          copay_amount_uzs: number;
          paid_amount_uzs: number;
          status: string;
          created_at: string;
          denial_reason: string | null;
          insurer: { name: string } | null;
          provider: { name: string } | null;
          patient: { full_name: string } | null;
        }>
      >(`/api/v1/insurance/claims${status ? `?status=${status}` : ''}`),
    getClaim: (id: string) =>
      this.get<{
        id: string;
        claim_no: string;
        claim_amount_uzs: number;
        copay_amount_uzs: number;
        paid_amount_uzs: number;
        status: string;
        created_at: string;
        insurer: { name: string; contract_no: string | null } | null;
        provider: { name: string } | null;
        patient: { full_name: string; insurance_policy_no: string | null } | null;
        items: Array<{
          id: string;
          name_snapshot: string | null;
          covered_amount_uzs: number;
          copay_amount_uzs: number;
        }>;
      }>(`/api/v1/insurance/claims/${id}`),
    submitClaim: (id: string) =>
      this.post<{ ok: boolean }>(`/api/v1/insurance/claims/${id}/submit`, {}),
    payClaim: (id: string, body: { amount_uzs?: number; method?: string }) =>
      this.post<{ id: string }>(`/api/v1/insurance/claims/${id}/pay`, body),
    denyClaim: (id: string, reason: string) =>
      this.post<{ ok: boolean }>(`/api/v1/insurance/claims/${id}/deny`, { reason }),
    settlements: () =>
      this.get<
        Array<{
          id: string;
          amount_uzs: number;
          method: string;
          settled_at: string;
          notes: string | null;
          insurer: { name: string } | null;
        }>
      >('/api/v1/insurance/settlements'),
    createSettlement: (body: {
      insurer_id?: string;
      method: string;
      settled_at?: string;
      notes?: string;
      allocations: Array<{ claim_id: string; amount_uzs: number }>;
    }) => this.post<{ id: string }>('/api/v1/insurance/settlements', body),
    aging: (asOf?: string) =>
      this.get<{
        rows: Array<{
          insurer_name: string;
          total_owed: number;
          b0_30: number;
          b31_60: number;
          b61_90: number;
          b90_plus: number;
        }>;
        totals: {
          total_owed: number;
          b0_30: number;
          b31_60: number;
          b61_90: number;
          b90_plus: number;
        };
      }>(`/api/v1/insurance/aging${asOf ? `?as_of=${asOf}` : ''}`),
  };

  cashier = {
    /** Kassa: pul qayerda (davr boshi → oxiri, oxirgi o'tkazma) + davr aylanmasi. */
    overview: (params: {
      register: 'reception' | 'inpatient';
      from: string;
      to: string;
      preset?: string;
      cmp_from?: string;
      cmp_to?: string;
    }) =>
      this.get<CashierOverview>(
        `/api/v1/cashier/overview?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params).filter(([, v]) => v != null && v !== ''),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    kpis: (register?: string) =>
      this.get<{
        today: number;
        yesterday: number;
        today_total: number;
        yesterday_total: number;
        month_revenue: number;
        month_expenses: number;
        month_payroll: number;
        month_commission_accrued: number;
        month_pharmacy_profit: number;
        month_profit: number;
        by_payment_method_today: Record<string, number>;
        by_payment_method_today_total: Record<string, number>;
        open_shifts: number;
        pharmacy_debt: number;
        inpatient_debt: number;
      }>(`/api/v1/cashier/kpis${register ? `?register=${register}` : ''}`),
    topDebtors: (limit = 5) =>
      this.get<
        Array<{
          patient_id: string;
          full_name: string | null;
          phone: string | null;
          debt_uzs: number;
        }>
      >(`/api/v1/cashier/top-debtors?limit=${limit}`),
    safeBalance: (register?: string) =>
      this.get<{
        encashed_total_uzs: number;
        manual_deposited_uzs: number;
        total_in_uzs: number;
        withdrawn_from_safe_uzs: number;
        safe_balance_uzs: number;
      }>(`/api/v1/cashier/safe-balance${register ? `?register=${register}` : ''}`),
    cashOnHand: (register?: string) =>
      this.get<{
        cash_on_hand_uzs: number;
        cash_in_uzs: number;
        encashed_to_safe_uzs: number;
        cash_out_uzs: number;
        adjustments_uzs: number;
      }>(`/api/v1/cashier/cash-on-hand${register ? `?register=${register}` : ''}`),
    // Kassa auditi — "Seyfga o'tmagan naqd" ortidagi to'liq manzara
    // (davriy taqsimot, usul bo'yicha, seyf, rasxot, maosh).
    cashAudit: (register?: string) =>
      this.get<CashAudit>(`/api/v1/cashier/audit${register ? `?register=${register}` : ''}`),
    // Naqdsiz pul (karta/o'tkazma) — naqd bilan bir xil model.
    noncashBalance: (register?: string) =>
      this.get<NoncashBalance>(
        `/api/v1/cashier/noncash-balance${register ? `?register=${register}` : ''}`,
      ),
    /** Plastik / o'tkazma / boshqa — alohida (kassa kartalari uchun). */
    noncashByClass: (register = 'reception') =>
      this.get<NoncashClassRow[]>(`/api/v1/cashier/noncash-by-class?register=${register}`),
    /**
     * Qoldiq ANIQ usul kesimida — Click va Payme alohida qatorlar.
     * `noncashByClass` ularni bitta 'other' sinfiga qo'shib yuboradi, oy
     * yopishda esa har birini boshqa hisobga yo'naltirish kerak.
     */
    noncashPendingByMethod: (register = 'reception') =>
      this.get<NoncashMethodRow[]>(
        `/api/v1/cashier/noncash-pending-by-method?register=${register}`,
      ),
    settleToBank: (body: {
      amount_uzs: number;
      /** 'bank' — hisobda qoladi; 'safe' — naqd yechib seyfga qo'yiladi. */
      destination?: 'bank' | 'safe';
      method?: string | null;
      /** Qaysi bank hisobiga (bank_accounts). Berilsa bank_name shundan to'ladi. */
      bank_account_id?: string | null;
      /** "Boshqa kategoriya" yorlig'i — destination bank bo'lib qoladi. */
      category?: string | null;
      bank_name?: string;
      reference?: string;
      notes?: string;
      register?: string;
    }) =>
      this.post<{
        ok: boolean;
        id: string;
        amount_uzs: number;
        destination: 'bank' | 'safe';
        bank_name: string | null;
        category: string | null;
      }>('/api/v1/cashier/settle-to-bank', body),
    cashOnHandEntries: (register?: string) =>
      this.get<
        Array<{
          id: string;
          ref_type:
            | 'cash_payment'
            | 'cash_refund'
            | 'encashment'
            | 'cash_adjustment'
            | 'cash_expense'
            | 'cash_payroll'
            | 'carry_forward';
          direction: 'in' | 'out';
          amount_uzs: number;
          reason: string;
          created_at: string;
          author: string | null;
        }>
      >(`/api/v1/cashier/cash-on-hand-entries${register ? `?register=${register}` : ''}`),
    safeEntries: (limit = 200, register?: string) =>
      this.get<
        Array<{
          id: string;
          ref_type:
            | 'encashment'
            | 'manual_deposit'
            | 'safe_refund'
            | 'safe_expense'
            | 'safe_adjustment'
            | 'safe_payroll';
          ref_id: string;
          direction: 'in' | 'out';
          amount_uzs: number;
          reason: string;
          created_at: string;
          author: string | null;
          editable: boolean;
        }>
      >(`/api/v1/cashier/safe-entries?limit=${limit}${register ? `&register=${register}` : ''}`),
    addSafeDeposit: (body: { amount_uzs: number; reason: string; register?: string }) =>
      this.post<{
        id: string;
        amount_uzs: number;
        reason: string;
        created_at: string;
      }>('/api/v1/cashier/safe-deposit', body),
    updateSafeDeposit: (id: string, body: { amount_uzs?: number; reason?: string }) =>
      this.patch<{ ok: boolean }>(`/api/v1/cashier/safe-deposit/${id}`, body),
    deleteSafeDeposit: (id: string) =>
      this.delete<{ ok: boolean }>(`/api/v1/cashier/safe-deposit/${id}`),
    cashFlow: (params?: { from?: string; to?: string; register?: string }) =>
      this.get<
        Array<{
          method: string;
          in_uzs: number;
          out_uzs: number;
          net_uzs: number;
        }>
      >(
        `/api/v1/cashier/cash-flow?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    encash: (body: {
      amount_uzs: number;
      destination: string;
      notes?: string;
      register?: string;
    }) =>
      this.post<{
        ok: boolean;
        transaction_id: string;
        amount_uzs: number;
        destination: string;
      }>('/api/v1/cashier/encash', body),
    adjustment: (body: {
      type: 'cash_correction' | 'patient_balance_correction';
      amount_uzs: number;
      payment_method: string;
      reason: string;
      patient_id?: string;
    }) =>
      this.post<{
        ok: boolean;
        transaction_id: string;
        amount_uzs: number;
        type: string;
      }>('/api/v1/cashier/adjustment', body),
    transactions: (params?: {
      from?: string;
      to?: string;
      method?: string;
      kind?: string;
      include_void?: boolean;
      amount?: number;
      search?: string;
      limit?: number;
      register?: string;
    }) =>
      this.get<unknown[]>(
        `/api/v1/cashier/transactions?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    expenses: (params?: { from?: string; to?: string; category?: string; register?: string }) =>
      this.get<unknown[]>(
        `/api/v1/cashier/expenses?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    createExpense: (body: {
      category_id?: string;
      amount_uzs: number;
      description?: string;
      supplier_id?: string;
      payment_method?: string;
      expense_date?: string;
      receipt_url?: string;
      source?: 'cash_drawer' | 'safe';
      register?: 'reception' | 'inpatient';
    }) => this.post<unknown>('/api/v1/cashier/expenses', body),
    voidExpense: (id: string) => this.patch<unknown>(`/api/v1/cashier/expenses/${id}/void`),
    shiftBreakdown: (id: string) =>
      this.get<Record<string, { in: number; out: number; net: number }>>(
        `/api/v1/cashier/shifts/${id}/breakdown`,
      ),

    // Vozvrat — mijozga pul qaytarish
    refund: (body: {
      patient_id: string;
      amount_uzs: number;
      payment_method:
        | 'cash'
        | 'card'
        | 'transfer'
        | 'click'
        | 'payme'
        | 'humo'
        | 'uzcard'
        | 'uzum'
        | 'kaspi';
      reason: string;
      refund_of_transaction_id?: string;
      source?: 'cash_drawer' | 'safe';
    }) => this.post<{ id: string }>('/api/v1/cashier/refund', body),

    // Bemor depozitidan naqd pul chiqarish
    depositWithdraw: (body: {
      patient_id: string;
      amount_uzs: number;
      payment_method:
        | 'cash'
        | 'card'
        | 'transfer'
        | 'click'
        | 'payme'
        | 'humo'
        | 'uzcard'
        | 'uzum'
        | 'kaspi';
      reason?: string;
      source?: 'cash_drawer' | 'safe';
    }) =>
      this.post<{ id: string; new_balance_uzs: number }>('/api/v1/cashier/deposit-withdraw', body),

    // Qarzdorlar ro'yxati
    debtors: () =>
      this.get<
        Array<{
          id: string;
          full_name: string;
          phone: string | null;
          dob: string | null;
          debt_uzs: number;
        }>
      >('/api/v1/cashier/debtors'),

    // Qarz to'lash
    debtPayment: (body: {
      patient_id: string;
      amount_uzs: number;
      payment_method:
        | 'cash'
        | 'card'
        | 'transfer'
        | 'click'
        | 'payme'
        | 'humo'
        | 'uzcard'
        | 'uzum'
        | 'kaspi';
      notes?: string;
    }) =>
      this.post<{ id: string; balance_after_uzs: number }>('/api/v1/cashier/debt-payment', body),

    // Qarzini berganlar — qarz to'lovlari tarixi
    debtPayments: (params: { limit?: number; from?: string; to?: string } = {}) => {
      const qs = new URLSearchParams(
        Object.entries(params)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, String(v)] as [string, string]),
      ).toString();
      return this.get<
        Array<{
          transaction_id: string;
          patient_id: string | null;
          full_name: string | null;
          phone: string | null;
          amount_uzs: number;
          payment_method: string;
          created_at: string;
          notes: string | null;
        }>
      >(`/api/v1/cashier/debt-payments${qs ? `?${qs}` : ''}`);
    },

    // Bemor balansi (depozit qoldig'i)
    patientBalance: (patientId: string) =>
      this.get<{ patient_id: string; balance_uzs: number }>(
        `/api/v1/cashier/patients/${patientId}/balance`,
      ),
  };

  pharmacy = {
    dashboard: () =>
      this.get<{
        totals: {
          qty_in_stock: number;
          stock_value_uzs: number;
          today_revenue_uzs: number;
          today_debt_uzs: number;
          low_stock_count: number;
          expiring_count: number;
          expired_count: number;
        };
        low_stock: Array<{
          medication_id: string;
          name: string;
          qty_in_stock: number;
          reorder_level: number | null;
          pack_qty?: number;
          unit_name?: string | null;
        }>;
        expiring: Array<{
          id: string;
          medication: { name: string } | null;
          batch_no: string | null;
          expiry_date: string | null;
          qty_remaining: number;
        }>;
        expired: Array<{
          id: string;
          medication: { name: string } | null;
          batch_no: string | null;
          expiry_date: string | null;
          qty_remaining: number;
        }>;
      }>('/api/v1/pharmacy/dashboard'),
    searchMedications: (q?: string) =>
      this.get<
        Array<{
          medication_id: string;
          name: string;
          form: string | null;
          strength?: string | null;
          price_uzs: number;
          qty_in_stock: number;
          qty_sellable?: number;
          reorder_level: number | null;
          barcode?: string | null;
          manufacturer?: string | null;
          pack_qty?: number;
          blister_qty?: number | null;
          unit_name?: string | null;
          pack_price_uzs?: number | null;
          blister_price_uzs?: number | null;
          sell_by_unit?: boolean;
        }>
      >(`/api/v1/pharmacy/medications/search${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    /** POS uchun to'liq katalog (brauzerdagi tez qidiruv va skaner). */
    posCatalog: () =>
      this.get<{ items: PharmacyCatalogItem[]; generated_at: string }>(
        '/api/v1/pharmacy/pos/catalog',
      ),
    /** Sotuv oynasining tezkor tugmalari. */
    quickButtons: () => this.get<PharmacyQuickButtons>('/api/v1/pharmacy/quick-buttons'),
    saveQuickButtons: (body: PharmacyQuickButtons) =>
      this.put<PharmacyQuickButtons>('/api/v1/pharmacy/quick-buttons', body),
    /**
     * Skaner kodi: EAN / QR / GS1 DataMatrix tahlili + dori. `reference: true` —
     * klinikada topilmasa davlat katalogidan ham (kerak bo'lsa MXIK'dan jonli).
     */
    lookup: (code: string, opts?: { reference?: boolean }) =>
      this.get<PharmacyLookupResult>(
        `/api/v1/pharmacy/lookup?code=${encodeURIComponent(code)}${opts?.reference ? '&ref=1' : ''}`,
      ),
    // ---- Davlat dori katalogi (MXIK) ---------------------------------------------
    reference: {
      /** Nom / MNN / shtrix-kod / MXIK — 1 harfdan boshlab. */
      search: (q: string, opts?: { kind?: DrugRefKind; limit?: number }) => {
        const qs = new URLSearchParams({ q });
        if (opts?.kind) qs.set('kind', opts.kind);
        if (opts?.limit) qs.set('limit', String(opts.limit));
        return this.get<DrugReferenceHit[]>(`/api/v1/pharmacy/reference/search?${qs.toString()}`);
      },
      lookup: (code: string, live = false) =>
        this.get<DrugReferenceLookup>(
          `/api/v1/pharmacy/reference/lookup?code=${encodeURIComponent(code)}&live=${live ? 1 : 0}`,
        ),
      /** Qadoq kodlari (fiskal chek) va sotuv birligiga mos tavsiya. */
      packages: (mxik: string, sellByUnit = false) =>
        this.get<{
          packages: Array<{ code: string; name: string; qty: number }>;
          package_code: string | null;
        }>(
          `/api/v1/pharmacy/reference/packages?mxik=${encodeURIComponent(mxik)}&sell_by_unit=${sellByUnit ? 1 : 0}`,
        ),
      /** O'z bazadagi (MXIK'siz) dori uchun umumiy bazadagi mos yozuv. */
      suggest: (medicationId: string) =>
        this.get<{
          reference: DrugReferenceHit | null;
          by: 'barcode' | 'name' | null;
          candidates: number;
          /** Avtomatik biriktirish mumkin (shtrix-kod yoki bir ma'noli nom/doza). */
          confident: boolean;
        }>(`/api/v1/pharmacy/reference/suggest?medication_id=${encodeURIComponent(medicationId)}`),
      /** Mavjud doriga katalog ma'lumotini biriktirish (faqat bo'sh maydonlar, dublikatsiz). */
      enrich: (body: {
        medication_id: string;
        mxik_code: string;
        packages?: Array<{ code: string; name: string; qty: number }> | null;
      }) =>
        this.post<{ medication_id: string; updated: string[]; pack_mismatch: number | null }>(
          '/api/v1/pharmacy/reference/enrich',
          body,
        ),
      /** Katalogdagi dorini klinika bazasiga qo'shish (bor bo'lsa — o'sha dori). */
      adopt: (body: {
        mxik_code: string;
        barcode?: string | null;
        sell_by_unit?: boolean | null;
        /** Brauzer MXIK'dan olgan qadoq kodlari (server o'zi ololmasa ishlatiladi). */
        packages?: Array<{ code: string; name: string; qty: number }> | null;
      }) => this.post<DrugReferenceAdoptResult>('/api/v1/pharmacy/reference/adopt', body),
    },
    reconcileStock: () =>
      this.post<{ ok: boolean; updated: number }>('/api/v1/pharmacy/reconcile-stock', {}),
    returnSaleItems: (
      id: string,
      body: { items: Array<{ sale_item_id: string; qty: number }>; reason?: string },
    ) =>
      this.post<{
        ok: boolean;
        refund_uzs?: number;
        paid_back_uzs?: number;
        cash_back_uzs?: number;
        fiscal?: PharmacyFiscalSummary | null;
      }>(`/api/v1/pharmacy/sales/${id}/return`, body),
    listSales: (params?: { from?: string; to?: string; patient_id?: string }) =>
      this.get<unknown[]>(
        `/api/v1/pharmacy/sales?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    salesReport: (params?: {
      from?: string;
      to?: string;
      pharmacy_clinic_id?: string;
      pharmacy_doctor_id?: string;
    }) =>
      this.get<{
        totals: {
          revenue: number;
          qty: number;
          profit: number | null;
          doctor_share: number;
          sales_count: number;
        };
        by_doctor: Array<{
          doctor_id: string | null;
          doctor_name: string;
          revenue: number;
          qty: number;
          profit: number | null;
          doctor_share: number;
          sales_count: number;
        }>;
        sales: Array<{
          id: string;
          created_at: string;
          total_uzs: number;
          paid_uzs: number;
          debt_uzs: number;
          payment_method: string;
          clinic_name: string | null;
          doctor_name: string | null;
          operator_name?: string | null;
          register_no?: number | null;
          fiscal_status?: string | null;
          items_count: number;
          qty: number;
        }>;
      }>(
        `/api/v1/pharmacy/sales-report?${new URLSearchParams((params ?? {}) as Record<string, string>).toString()}`,
      ),
    getSale: (id: string) => this.get<PharmacySaleDetail>(`/api/v1/pharmacy/sales/${id}`),
    createSale: (body: PharmacySaleBody) =>
      this.post<PharmacySaleDetail>('/api/v1/pharmacy/sales', body),
    prescriptionsPending: () => this.get<unknown[]>('/api/v1/pharmacy/prescriptions/pending'),
    prescriptionById: (idOrRx: string) =>
      this.get<{
        id: string;
        rx_number: string | null;
        status: string;
        diagnosis_text: string | null;
        instructions: string | null;
        valid_until: string | null;
        created_at: string;
        patient: {
          id: string;
          full_name: string;
          phone: string | null;
          pinfl: string | null;
        } | null;
        doctor: { id: string; full_name: string } | null;
        items: Array<{
          id: string;
          medication_id: string | null;
          medication_name_snapshot: string;
          dosage: string | null;
          route: string | null;
          quantity: number;
          dispensed_qty: number;
          unit_price_snapshot: number | null;
        }>;
      }>(`/api/v1/pharmacy/prescriptions/${encodeURIComponent(idOrRx)}`),
    findByBarcode: (code: string) =>
      this.get<{
        id: string;
        name: string;
        form: string | null;
        price_uzs: number;
        stock: number;
        barcode: string | null;
        image_url?: string | null;
      }>(`/api/v1/pharmacy/medications/barcode/${encodeURIComponent(code)}`),
    importCsv: (
      rows: Array<{
        name: string;
        barcode?: string;
        manufacturer?: string;
        strength?: string;
        form?: string;
        price_uzs: number;
        cost_uzs?: number;
        reorder_level?: number;
      }>,
    ) =>
      this.post<{
        inserted: number;
        updated: number;
        errors: Array<{ row: number; message: string }>;
      }>('/api/v1/pharmacy/medications/import-csv', { rows }),
    receipt: (body: PharmacyReceiptBody) =>
      this.post<{ id: string; receipt_id: string; duplicate: boolean; total_cost_uzs?: number }>(
        '/api/v1/pharmacy/receipts',
        body,
      ),
    getReceipt: (id: string) =>
      this.get<
        Record<string, unknown> & {
          id: string;
          receipt_no: string | null;
          total_cost_uzs: number;
          received_at: string;
          supplier: { id: string; name: string } | null;
          items: Array<{
            id: string;
            quantity: number;
            unit_cost_uzs: number;
            total_cost_uzs: number;
            batch_no: string | null;
            expiry_date: string | null;
            unit_kind: string | null;
            entered_qty: number | null;
            entered_cost_uzs: number | null;
            pack_qty: number | null;
            sale_price_uzs: number | null;
            old_price_uzs: number | null;
            medication: {
              id: string;
              name: string;
              strength: string | null;
              form: string | null;
              barcode: string | null;
              price_uzs: number;
              pack_qty: number;
              pack_price_uzs: number | null;
              unit_name: string | null;
            } | null;
          }>;
        }
      >(`/api/v1/pharmacy/receipts/${id}`),
    importMatch: (body: {
      supplier_id?: string;
      rows: Array<{
        idx: number;
        name: string;
        strength?: string;
        barcode?: string;
        mxik?: string;
      }>;
    }) => this.post<PharmacyImportMatch[]>('/api/v1/pharmacy/import/match', body),
    getImportProfile: (supplierId?: string) =>
      this.get<{ mapping: Record<string, unknown>; updated_at: string } | null>(
        `/api/v1/pharmacy/import/profile${supplierId ? `?supplier_id=${supplierId}` : ''}`,
      ),
    saveImportProfile: (body: { supplier_id?: string; mapping: Record<string, unknown> }) =>
      this.put<{ ok: true }>('/api/v1/pharmacy/import/profile', body),
    duplicateCheck: (body: { supplier_id?: string; receipt_no?: string; file_hash?: string }) =>
      this.post<{
        duplicates: Array<{
          id: string;
          receipt_no: string | null;
          received_at: string;
          total_cost_uzs: number;
          file_name: string | null;
          reason: 'file' | 'invoice';
        }>;
      }>('/api/v1/pharmacy/receipts/duplicate-check', body),
    listDrafts: () =>
      this.get<
        Array<{
          id: string;
          title: string | null;
          lines_count: number;
          updated_at: string;
          created_at: string;
        }>
      >('/api/v1/pharmacy/receipt-drafts'),
    getDraft: (id: string) =>
      this.get<{
        id: string;
        title: string | null;
        payload: Record<string, unknown>;
        updated_at: string;
      }>(`/api/v1/pharmacy/receipt-drafts/${id}`),
    createDraft: (body: {
      title?: string;
      payload: Record<string, unknown>;
      lines_count?: number;
    }) => this.post<{ id: string; updated_at: string }>('/api/v1/pharmacy/receipt-drafts', body),
    saveDraft: (
      id: string,
      body: { title?: string; payload: Record<string, unknown>; lines_count?: number },
    ) =>
      this.put<{ id: string; updated_at: string }>(`/api/v1/pharmacy/receipt-drafts/${id}`, body),
    deleteDraft: (id: string) => this.delete<{ ok: true }>(`/api/v1/pharmacy/receipt-drafts/${id}`),
    bulkCreateMedications: (body: {
      items: Array<{
        name: string;
        strength?: string;
        form?: string;
        manufacturer?: string;
        barcode?: string;
        mxik_code?: string;
        pack_qty?: number;
        unit_name?: string;
        price_uzs?: number;
        requires_prescription?: boolean;
      }>;
    }) =>
      this.post<{ created: Array<{ index: number; id: string | null; error?: string }> }>(
        '/api/v1/pharmacy/medications/bulk',
        body,
      ),
    setPackSize: (id: string, body: { pack_qty: number; convert_stock: boolean }) =>
      this.post<{ converted: boolean; pack_qty: number }>(
        `/api/v1/pharmacy/medications/${id}/pack-size`,
        body,
      ),
    priceHistory: (id: string) =>
      this.get<
        Array<{
          id: string;
          old_price_uzs: number | null;
          new_price_uzs: number | null;
          old_pack_price_uzs: number | null;
          new_pack_price_uzs: number | null;
          source: string;
          receipt_id: string | null;
          created_at: string;
          changer: { full_name: string } | null;
        }>
      >(`/api/v1/pharmacy/medications/${id}/price-history`),
    listBarcodes: (id: string) =>
      this.get<
        Array<{
          id: string;
          code: string;
          raw_code: string | null;
          kind: string;
          created_at: string;
        }>
      >(`/api/v1/pharmacy/medications/${id}/barcodes`),
    addBarcode: (
      id: string,
      body: { code: string; kind?: 'manufacturer' | 'internal' | 'supplier' },
    ) =>
      this.post<{ ok: true; code: string; existed: boolean }>(
        `/api/v1/pharmacy/medications/${id}/barcodes`,
        body,
      ),
    internalBarcode: (id: string) =>
      this.post<{ ok: true; code: string; ean13: string }>(
        `/api/v1/pharmacy/medications/${id}/barcodes/internal`,
        {},
      ),
    removeBarcode: (id: string, barcodeId: string) =>
      this.delete<{ ok: true }>(`/api/v1/pharmacy/medications/${id}/barcodes/${barcodeId}`),
    // Mijoz-klinikalar (B2B)
    listClinics: () =>
      this.get<
        Array<{
          id: string;
          name: string;
          contact_person: string | null;
          phone: string | null;
          notes: string | null;
          debt_uzs: number;
          doctors: Array<{ id: string; full_name: string; phone: string | null }>;
        }>
      >('/api/v1/pharmacy/clinics'),
    createClinic: (body: {
      name: string;
      contact_person?: string;
      phone?: string;
      notes?: string;
    }) => this.post<{ id: string }>('/api/v1/pharmacy/clinics', body),
    updateClinic: (
      id: string,
      body: { name?: string; contact_person?: string; phone?: string; notes?: string },
    ) => this.patch<unknown>(`/api/v1/pharmacy/clinics/${id}`, body),
    archiveClinic: (id: string) => this.delete<{ ok: true }>(`/api/v1/pharmacy/clinics/${id}`),
    addClinicDoctor: (clinicId: string, body: { full_name: string; phone?: string }) =>
      this.post<{ id: string }>(`/api/v1/pharmacy/clinics/${clinicId}/doctors`, body),
    archiveClinicDoctor: (id: string) =>
      this.delete<{ ok: true }>(`/api/v1/pharmacy/doctors/${id}`),
    clinicLedger: (id: string) =>
      this.get<{ entries: Array<Record<string, unknown>>; debt_uzs: number }>(
        `/api/v1/pharmacy/clinics/${id}/ledger`,
      ),
    payClinicDebt: (
      id: string,
      body: { amount_uzs: number; payment_method?: string; notes?: string },
    ) => this.post<unknown>(`/api/v1/pharmacy/clinics/${id}/payment`, body),
    voidSale: (id: string, body?: { reason?: string }) =>
      this.post<{ ok: true; fiscal?: PharmacyFiscalSummary | null }>(
        `/api/v1/pharmacy/sales/${id}/void`,
        body ?? {},
      ),
    /** Prixod tarixi (kirim hujjatlari). */
    listReceipts: (limit = 100) =>
      this.get<
        Array<{
          id: string;
          receipt_no: string | null;
          total_cost_uzs: number;
          paid_uzs?: number;
          payment_status: string | null;
          received_at: string | null;
          created_at: string;
          is_void: boolean;
          voided_at: string | null;
          voided_reason: string | null;
          source?: string | null;
          file_name?: string | null;
          invoice_date?: string | null;
          items_count: number;
          supplier: { id: string; name: string } | null;
        }>
      >(`/api/v1/pharmacy/receipts?limit=${limit}`),
    /**
     * Prixodni bekor qilish — ombor, harakatlar, yetkazib beruvchi daftari va
     * narx qaytariladi. Prixoddan biror dona sotilgan bo'lsa server rad etadi.
     */
    voidReceipt: (id: string, body?: { reason?: string }) =>
      this.post<{ ok: true }>(`/api/v1/pharmacy/receipts/${id}/void`, body ?? {}),
    // Savdoni SAVATCHAga arxivlab o'chirish (sabab majburiy).
    deleteSale: (id: string, reason: string) =>
      this.delete<{ ok: boolean; kind: string; source_id: string }>(
        `/api/v1/pharmacy/sales/${id}`,
        { reason },
        {},
      ),
    finance: () =>
      this.get<{
        month_revenue: number;
        month_profit: number | null;
        month_purchases: number;
        supplier_debt_total: number;
        customer_debt_total: number;
        supplier_debts: Array<{ supplier_id: string; name: string; debt_uzs: number }>;
        customer_debts: Array<{ pharmacy_clinic_id: string; name: string; debt_uzs: number }>;
      }>('/api/v1/pharmacy/finance'),
    paySupplier: (body: {
      supplier_id: string;
      amount_uzs: number;
      payment_method?: string;
      notes?: string;
    }) => this.post<{ ok: true; applied: number }>('/api/v1/pharmacy/supplier-payment', body),
    // Yetkazib beruvchi firmalar + oldi-berdi (ledger)
    listSuppliers: () =>
      this.get<
        Array<{
          id: string;
          name: string;
          contact_person: string | null;
          phone: string | null;
          address: string | null;
          tax_id?: string | null;
          debt_uzs: number;
        }>
      >('/api/v1/pharmacy/suppliers'),
    createSupplier: (body: {
      name: string;
      contact_person?: string;
      phone?: string;
      address?: string;
      tax_id?: string;
    }) => this.post<{ id: string; name: string }>('/api/v1/pharmacy/suppliers', body),
    updateSupplier: (
      id: string,
      body: {
        name?: string;
        contact_person?: string;
        phone?: string;
        address?: string;
        tax_id?: string;
      },
    ) => this.patch<{ id: string }>(`/api/v1/pharmacy/suppliers/${id}`, body),
    archiveSupplier: (id: string) => this.delete<{ ok: true }>(`/api/v1/pharmacy/suppliers/${id}`),
    supplierLedger: (id: string, params?: { from?: string; to?: string; q?: string }) => {
      const qs = new URLSearchParams();
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      if (params?.q) qs.set('q', params.q);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return this.get<{
        balance: number;
        entries: Array<{
          id: string;
          entry_kind: 'purchase' | 'payment' | 'debt' | 'adjustment';
          amount_uzs: number;
          payment_method: string | null;
          invoice_no: string | null;
          receipt_id: string | null;
          occurred_at: string;
          notes: string | null;
          created_at: string;
        }>;
      }>(`/api/v1/pharmacy/suppliers/${id}/ledger${suffix}`);
    },
    addSupplierEntry: (
      id: string,
      body: {
        entry_kind: 'payment' | 'debt' | 'adjustment';
        amount_uzs: number;
        payment_method?: string;
        invoice_no?: string;
        occurred_at?: string;
        notes?: string;
      },
    ) => this.post<{ id: string }>(`/api/v1/pharmacy/suppliers/${id}/ledger`, body),
    // Dorilar — to'liq boshqaruv
    listMedicationsFull: (q?: string) =>
      this.get<
        Array<{
          id: string;
          name: string;
          category_id: string | null;
          manufacturer: string | null;
          strength: string | null;
          form: string | null;
          barcode: string | null;
          price_uzs: number;
          cost_uzs: number | null;
          reorder_level: number | null;
          requires_prescription: boolean;
          image_url: string | null;
          pack_qty: number;
          blister_qty: number | null;
          unit_name: string | null;
          pack_price_uzs: number | null;
          blister_price_uzs: number | null;
          sell_by_unit: boolean;
          mxik_code: string | null;
          package_code: string | null;
          vat_percent: number | null;
          generic_name: string | null;
          qty_in_stock: number;
          qty_sellable: number;
          earliest_expiry: string | null;
          category_name: string | null;
          barcodes_count: number;
        }>
      >(`/api/v1/pharmacy/medications-full${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    createMedication: (body: Record<string, unknown>) =>
      this.post<{ id: string }>('/api/v1/pharmacy/medications', body),
    updateMedication: (id: string, body: Record<string, unknown>) =>
      this.patch<unknown>(`/api/v1/pharmacy/medications/${id}`, body),
    archiveMedication: (id: string) =>
      this.delete<{ ok: true }>(`/api/v1/pharmacy/medications/${id}`),
    listMedCategories: () =>
      this.get<Array<{ id: string; name: string }>>('/api/v1/pharmacy/medication-categories'),
    createMedCategory: (body: { name: string }) =>
      this.post<{ id: string; name: string }>('/api/v1/pharmacy/medication-categories', body),

    // ---- Dorixona kassasi (har kassaga smena) ---------------------------------
    shifts: {
      current: (registerNo?: number) =>
        this.get<{
          register_no: number;
          required: boolean;
          shift: PharmacyShift | null;
          totals: PharmacyShiftTotals | null;
        }>(`/api/v1/pharmacy/shifts/current${registerNo ? `?register_no=${registerNo}` : ''}`),
      settings: () =>
        this.get<{ kassa_enabled: boolean; workspace: boolean }>(
          '/api/v1/pharmacy/shifts/settings',
        ),
      saveSettings: (body: { kassa_enabled: boolean }) =>
        this.put<{ kassa_enabled: boolean }>('/api/v1/pharmacy/shifts/settings', body),
      open: (body: { opening_cash_uzs: number; register_no?: number }) =>
        this.post<PharmacyShift>('/api/v1/pharmacy/shifts/open', body),
      close: (id: string, body: { actual_cash_uzs: number; notes?: string }) =>
        this.post<PharmacyShiftTotals>(`/api/v1/pharmacy/shifts/${id}/close`, body),
      list: (params?: { from?: string; to?: string; register_no?: number }) => {
        const qs = new URLSearchParams();
        if (params?.from) qs.set('from', params.from);
        if (params?.to) qs.set('to', params.to);
        if (params?.register_no) qs.set('register_no', String(params.register_no));
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        return this.get<PharmacyShift[]>(`/api/v1/pharmacy/shifts${suffix}`);
      },
      report: (id: string) =>
        this.get<{
          shift: PharmacyShift;
          totals: PharmacyShiftTotals;
          movements: Array<{
            id: string;
            kind: string;
            method: string;
            amount_uzs: number;
            notes: string | null;
            operator_name: string | null;
            created_at: string;
          }>;
          by_operator: Array<{ name: string; count: number; total_uzs: number }>;
          sales_count: number;
        }>(`/api/v1/pharmacy/shifts/${id}/report`),
      addMovement: (body: {
        kind: 'expense' | 'encashment' | 'cash_in' | 'cash_out';
        amount_uzs: number;
        notes?: string;
        register_no?: number;
      }) => this.post<{ id: string }>('/api/v1/pharmacy/shifts/movements', body),
    },

    // ---- Fiskal chek --------------------------------------------------------
    fiscal: {
      settings: () => this.get<PharmacyFiscalSettings>('/api/v1/pharmacy/fiscal/settings'),
      saveSettings: (body: {
        enabled: boolean;
        provider: 'test' | 'http';
        company_tin?: string | null;
        company_name?: string | null;
        terminal_id?: string | null;
        endpoint_url?: string | null;
        secret?: string;
        auto_send?: boolean;
        block_without_mxik?: boolean;
        default_vat_percent?: number;
      }) => this.put<PharmacyFiscalSettings>('/api/v1/pharmacy/fiscal/settings', body),
      receipts: (status?: string) =>
        this.get<
          Array<
            PharmacyFiscalSummary & {
              sale_id: string;
              kind: string;
              ref_key: string;
              provider: string | null;
              total_uzs: number | null;
              attempts: number;
              created_at: string;
              sent_at: string | null;
            }
          >
        >(`/api/v1/pharmacy/fiscal/receipts${status ? `?status=${status}` : ''}`),
      retry: (id: string) =>
        this.post<PharmacyFiscalSummary | null>(`/api/v1/pharmacy/fiscal/receipts/${id}/retry`, {}),
      sendSale: (saleId: string) =>
        this.post<PharmacyFiscalSummary | null>(`/api/v1/pharmacy/fiscal/sales/${saleId}/send`, {}),
    },
  };

  /** Alohida "Dorixona" kirishi: holat, qurilma, PIN operatorlar. */
  pharmacyWs = {
    status: () => this.get<PharmacyWorkspaceStatus>('/api/v1/pharmacy-ws/status'),
    registerDevice: (body: { device_key: string; name: string; register_no?: number | null }) =>
      this.post<{ id: string; name: string; register_no: number | null; is_revoked: boolean }>(
        '/api/v1/pharmacy-ws/devices/register',
        body,
      ),
    devices: () => this.get<PharmacyDevice[]>('/api/v1/pharmacy-ws/devices'),
    updateDevice: (id: string, body: { name?: string; register_no?: number | null }) =>
      this.patch<PharmacyDevice>(`/api/v1/pharmacy-ws/devices/${id}`, body),
    revokeDevice: (id: string) =>
      this.post<{ ok: true }>(`/api/v1/pharmacy-ws/devices/${id}/revoke`, {}),
    restoreDevice: (id: string) =>
      this.post<{ ok: true }>(`/api/v1/pharmacy-ws/devices/${id}/restore`, {}),
    loginList: () =>
      this.get<
        Array<{
          id: string;
          full_name: string;
          role: 'admin' | 'cashier';
          register_no: number | null;
          pin_locked_until: string | null;
        }>
      >('/api/v1/pharmacy-ws/operators/login-list'),
    setup: (body: { full_name: string; pin: string }) =>
      this.post<{ token: string; expires_at: string; operator: PharmacyOperator }>(
        '/api/v1/pharmacy-ws/operators/setup',
        body,
      ),
    login: (body: { operator_id: string; pin: string }) =>
      this.post<{ token: string; expires_at: string; operator: PharmacyOperator }>(
        '/api/v1/pharmacy-ws/operators/login',
        body,
      ),
    logout: () => this.post<{ ok: true }>('/api/v1/pharmacy-ws/operators/logout', {}),
    operators: () => this.get<PharmacyOperator[]>('/api/v1/pharmacy-ws/operators'),
    createOperator: (body: {
      full_name: string;
      role: 'admin' | 'cashier';
      register_no?: number | null;
      pin: string;
      can_return?: boolean;
      can_receive?: boolean;
      can_discount?: boolean;
    }) => this.post<PharmacyOperator>('/api/v1/pharmacy-ws/operators', body),
    updateOperator: (
      id: string,
      body: {
        full_name?: string;
        role?: 'admin' | 'cashier';
        register_no?: number | null;
        pin?: string;
        can_return?: boolean;
        can_receive?: boolean;
        can_discount?: boolean;
        is_active?: boolean;
      },
    ) => this.patch<PharmacyOperator>(`/api/v1/pharmacy-ws/operators/${id}`, body),
  };

  admin = {
    // ---- Davlat dori katalogi (MXIK) va davlat reestri ----
    drugReference: {
      stats: () =>
        this.get<{
          stats: DrugReferenceStats;
          logs: DrugReferenceSyncLog[];
          syncing: boolean;
          /** Server MXIK API'ga ulana oladimi (oxirgi tarmoq xatosi). */
          mxik?: { available: boolean; last_error: string | null; retry_at: string | null };
        }>('/api/v1/admin/drug-reference/stats'),
      /** Brauzer orqali yuklash (server MXIK'ga ulana olmasa). */
      browserSyncStart: () =>
        this.post<{ id: string; started_at: string }>(
          '/api/v1/admin/drug-reference/browser-sync/start',
          {},
        ),
      browserSyncRows: (body: { sync_id: string; rows: DrugReferenceRowBody[] }) =>
        this.post<{ upserted: number }>('/api/v1/admin/drug-reference/browser-sync/rows', body),
      browserSyncFinish: (body: {
        sync_id: string;
        classes: Record<string, DrugReferenceClassProgress>;
      }) =>
        this.post<{ status: 'ok' | 'partial' | 'error'; upserted: number; deactivated: number }>(
          '/api/v1/admin/drug-reference/browser-sync/finish',
          body,
        ),
      search: (q: string, opts?: { kind?: DrugRefKind; limit?: number }) => {
        const qs = new URLSearchParams({ q });
        if (opts?.kind) qs.set('kind', opts.kind);
        if (opts?.limit) qs.set('limit', String(opts.limit));
        return this.get<DrugReferenceHit[]>(`/api/v1/admin/drug-reference/search?${qs.toString()}`);
      },
      sync: () =>
        this.post<{ id: string; already_running: boolean }>(
          '/api/v1/admin/drug-reference/sync',
          {},
        ),
      registryImport: (body: { import_id: string; rows: DrugRegistryRowBody[] }) =>
        this.post<{ inserted: number }>('/api/v1/admin/drug-reference/registry/import', body),
      registryActivate: (body: { import_id: string; file_name?: string | null }) =>
        this.post<{
          matched: number;
          rows: number;
          rows_active: number;
          reg_active: number;
          reg_inactive: number;
          rx_required: number;
        }>('/api/v1/admin/drug-reference/registry/activate', body),
      registryDiscard: (body: { import_id: string }) =>
        this.post<{ deleted: number }>('/api/v1/admin/drug-reference/registry/discard', body),
    },
    // ---- Alohida "Dorixona" obunasi (klinikaga biriktirish) ----
    pharmacySubscriptions: () =>
      this.get<AdminPharmacySubscription[]>('/api/v1/admin/pharmacy-subscriptions'),
    tenantPharmacy: (id: string) =>
      this.get<{
        clinic: { id: string; name: string; slug: string };
        subscription: AdminPharmacySubscription | null;
        devices: Array<{
          id: string;
          name: string;
          register_no: number | null;
          last_seen_at: string;
          is_revoked: boolean;
          created_at: string;
          user_agent: string | null;
        }>;
        operators: Array<{
          id: string;
          full_name: string;
          role: 'admin' | 'cashier';
          register_no: number | null;
          is_active: boolean;
          pin_locked_until: string | null;
        }>;
        events: Array<{
          id: string;
          action: string;
          months: number | null;
          amount_uzs: number | null;
          discount_pct: number | null;
          ends_at_before: string | null;
          ends_at_after: string | null;
          notes: string | null;
          created_at: string;
        }>;
        defaults: { price_uzs: number; max_devices: number };
      }>(`/api/v1/admin/tenants/${id}/pharmacy`),
    attachPharmacy: (
      id: string,
      body: {
        email: string;
        full_name?: string;
        password?: string;
        months: number;
        price_uzs?: number;
        max_devices?: number;
        notes?: string;
      },
    ) =>
      this.post<{ ok: true; account_email: string; ends_at: string; magic_link: string | null }>(
        `/api/v1/admin/tenants/${id}/pharmacy/attach`,
        body,
      ),
    extendPharmacy: (id: string, body: { months: number; notes?: string }) =>
      this.post<{ ok: true; ends_at: string }>(`/api/v1/admin/tenants/${id}/pharmacy/extend`, body),
    suspendPharmacy: (id: string) =>
      this.post<{ ok: true }>(`/api/v1/admin/tenants/${id}/pharmacy/suspend`, {}),
    resumePharmacy: (id: string) =>
      this.post<{ ok: true }>(`/api/v1/admin/tenants/${id}/pharmacy/resume`, {}),
    cancelPharmacy: (id: string) =>
      this.post<{ ok: true }>(`/api/v1/admin/tenants/${id}/pharmacy/cancel`, {}),
    updatePharmacy: (
      id: string,
      body: { price_uzs?: number; max_devices?: number; notes?: string | null },
    ) => this.patch<{ ok: true }>(`/api/v1/admin/tenants/${id}/pharmacy`, body),
    revokePharmacyDevice: (id: string, deviceId: string) =>
      this.post<{ ok: true }>(
        `/api/v1/admin/tenants/${id}/pharmacy/devices/${deviceId}/revoke`,
        {},
      ),
    restorePharmacyDevice: (id: string, deviceId: string) =>
      this.post<{ ok: true }>(
        `/api/v1/admin/tenants/${id}/pharmacy/devices/${deviceId}/restore`,
        {},
      ),
    resetPharmacyAdminPin: (id: string, pin: string) =>
      this.post<{ ok: true }>(`/api/v1/admin/tenants/${id}/pharmacy/reset-admin-pin`, { pin }),
    overview: () => this.get<AdminOverview>('/api/v1/admin/overview'),
    listDoctors: (params?: { q?: string; clinic_id?: string }) =>
      this.get<
        Array<{
          id: string;
          full_name: string;
          email: string;
          phone: string | null;
          role: string;
          is_active: boolean;
          last_sign_in_at: string | null;
          created_at: string;
          clinic_id: string;
          clinic: { id: string; name: string } | null;
        }>
      >(
        `/api/v1/admin/doctors?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== ''),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    listPharmacies: (clinicId?: string) =>
      this.get<
        Array<{
          clinic_id: string;
          clinic_name: string;
          medications_count: number;
          low_stock: number;
          sales_30d_uzs: number;
        }>
      >(`/api/v1/admin/pharmacies${clinicId ? `?clinic_id=${clinicId}` : ''}`),
    platformAnalytics: (days = 30) =>
      this.get<{
        series: Array<{ day: string; revenue: number; expenses: number }>;
        leaderboard: Array<{
          clinic_id: string;
          clinic_name: string;
          revenue: number;
          expenses: number;
          profit: number;
        }>;
      }>(`/api/v1/admin/analytics?days=${days}`),
    listTenants: (params?: { q?: string; include_deleted?: boolean }) =>
      this.get<
        Array<{
          id: string;
          name: string;
          slug: string;
          city?: string | null;
          current_plan: string;
          subscription_status: string;
          trial_ends_at?: string | null;
          subscription_ends_at?: string | null;
          grace_ends_at?: string | null;
          is_suspended: boolean;
          is_demo?: boolean | null;
          deleted_at: string | null;
          created_at: string;
          company_id?: string | null;
          is_hq?: boolean;
        }>
      >(
        `/api/v1/admin/tenants?${new URLSearchParams(
          Object.fromEntries(
            Object.entries({
              q: params?.q,
              include_deleted: params?.include_deleted ? 'true' : undefined,
            }).filter(([, v]) => v !== undefined && v !== ''),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    changePlan: (id: string, plan: string) =>
      this.post<unknown>(`/api/v1/admin/tenants/${id}/change-plan`, { plan }),
    updateTenant: (id: string, body: { name?: string; slug?: string }) =>
      this.patch<unknown>(`/api/v1/admin/tenants/${id}`, body),
    // Admin paneldan yangi klinika ochish — egasiga magic-link qaytaradi.
    createTenant: (body: {
      name: string;
      slug: string;
      city?: string;
      plan?: 'demo' | '25pro' | '50pro' | '120pro';
      owner_email: string;
      owner_full_name?: string;
    }) =>
      this.post<{
        clinic: { id: string; name: string; slug: string };
        owner_user_id: string;
        magic_link: string | null;
      }>('/api/v1/admin/tenants', body),
    deleteTenant: (id: string) => this.delete<unknown>(`/api/v1/admin/tenants/${id}`),
    hardDeleteTenant: (id: string, confirmName: string, password: string) =>
      this.delete<{ ok: boolean; deleted_clinic_id: string; deleted_name: string }>(
        `/api/v1/admin/tenants/${id}/hard`,
        { confirm_name: confirmName, password },
      ),
    // Kod (4020) bilan ARXIVGA o'tkazish (soft-delete, qaytariladi) — Tahrir > Xavfli zona.
    archiveClinicByCode: (id: string, code: string) =>
      this.post<unknown>(`/api/v1/admin/tenants/${id}/archive`, { code }),
    // Arxivlangan klinikalar ro'yxati (bemor/tranzaksiya sanog'i bilan) — Arxiv moduli.
    listArchivedTenants: () =>
      this.get<
        Array<{
          id: string;
          name: string;
          current_plan: string | null;
          deleted_at: string;
          created_at: string;
          patients: number;
          transactions: number;
        }>
      >(`/api/v1/admin/tenants/archived`),
    // Kod (4020) bilan BUTUNLAY o'chirish (purge) — Arxiv modulidan, qaytarib bo'lmaydi.
    hardDeleteClinicByCode: (id: string, code: string) =>
      this.post<{ ok: boolean; deleted_clinic_id: string; deleted_name: string }>(
        `/api/v1/admin/tenants/${id}/hard-delete`,
        { code },
      ),
    restoreTenant: (id: string) => this.post<unknown>(`/api/v1/admin/tenants/${id}/restore`, {}),
    suspendTenant: (id: string, reason: string) =>
      this.post<unknown>(`/api/v1/admin/tenants/${id}/suspend`, { reason }),
    unsuspendTenant: (id: string) =>
      this.post<unknown>(`/api/v1/admin/tenants/${id}/unsuspend`, {}),
    impersonate: (targetUserId: string, reason: string) =>
      this.post<{
        session: unknown;
        target: { id: string; email: string; clinic_id: string; role: string };
        action_link: string | null;
      }>('/api/v1/admin/impersonate/token', { target_user_id: targetUserId, reason }),
    listPatients: (params?: { q?: string; clinic_id?: string; limit?: number; offset?: number }) =>
      this.get<{
        data: Array<{
          id: string;
          full_name: string;
          phone: string | null;
          birth_date: string | null;
          gender: string | null;
          created_at: string;
          clinic_id: string;
          clinic: { id: string; name: string } | null;
        }>;
        total: number;
      }>(
        `/api/v1/admin/patients?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== ''),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    patientTimeline: (id: string) =>
      this.get<{
        patient: {
          id: string;
          clinic_id: string;
          full_name: string;
          phone: string | null;
          birth_date: string | null;
          gender: string | null;
          created_at: string;
          clinic: { id: string; name: string } | null;
        };
        appointments: Array<Record<string, unknown>>;
        lab_orders: Array<Record<string, unknown>>;
        prescriptions: Array<Record<string, unknown>>;
        diagnostic_orders: Array<Record<string, unknown>>;
        transactions: Array<Record<string, unknown>>;
        home_nurse_visits: Array<Record<string, unknown>>;
      }>(`/api/v1/admin/patients/${id}/timeline`),
    financeOverview: (days = 30) =>
      this.get<{
        totals: {
          revenue_uzs: number;
          expenses_uzs: number;
          debts_uzs: number;
          profit_uzs: number;
          subscriptions_usd: number;
        };
        by_method: Array<{ method: string; amount_uzs: number }>;
        leaderboard: Array<{
          clinic_id: string;
          clinic_name: string;
          revenue: number;
          expenses: number;
          debts: number;
          profit: number;
        }>;
      }>(`/api/v1/admin/finance/overview?days=${days}`),
    medicationsRanking: (limit = 100) =>
      this.get<
        Array<{
          name: string;
          qty: number;
          revenue: number;
          clinic_id: string;
          clinic_name: string;
        }>
      >(`/api/v1/admin/medications/ranking?limit=${limit}`),
    diagnosticsPopularity: () =>
      this.get<
        Array<{
          equipment_id: string;
          name: string;
          modality: string;
          orders: number;
          clinic_id: string;
          clinic_name: string;
        }>
      >('/api/v1/admin/diagnostics/popularity'),
    // --- Plans (tariflar) ---
    listPlans: () =>
      this.get<
        Array<{
          id: string;
          code: string;
          name: string;
          price_usd_cents: number;
          price_uzs: number | null;
          price_yearly_uzs: number | null;
          max_staff: number | null;
          max_devices: number | null;
          max_patients: number | null;
          features: Record<string, unknown>;
          is_active: boolean;
          sort_order: number;
        }>
      >('/api/v1/admin/plans'),
    updatePlan: (
      code: string,
      body: {
        name?: string;
        price_uzs?: number;
        price_yearly_uzs?: number;
        max_staff?: number | null;
        max_devices?: number | null;
        max_patients?: number | null;
        is_active?: boolean;
      },
    ) => this.patch<unknown>(`/api/v1/admin/plans/${code}`, body),

    // --- Tarif muharriri va klinikaga individual yondashuv ---
    entitlementsCatalog: () => this.get<EntitlementCatalog>('/api/v1/admin/entitlements/catalog'),
    entitlementPlans: () => this.get<AdminEntitlementPlan[]>('/api/v1/admin/entitlements/plans'),
    updateEntitlementPlan: (code: string, body: AdminPlanUpdate) =>
      this.patch<AdminEntitlementPlan>(`/api/v1/admin/entitlements/plans/${code}`, body),
    copyEntitlementPlan: (code: string, from: string) =>
      this.post<AdminEntitlementPlan>(
        `/api/v1/admin/entitlements/plans/${code}/copy-from/${from}`,
        {},
      ),
    entitlementHistory: (params: { clinic_id?: string; plan_code?: string; limit?: number } = {}) =>
      this.get<EntitlementChange[]>(
        `/api/v1/admin/entitlements/history?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params)
              .filter(([, v]) => v !== undefined && v !== '')
              .map(([k, v]) => [k, String(v)]),
          ),
        ).toString()}`,
      ),
    clinicEntitlements: (clinicId: string) =>
      this.get<AdminClinicEntitlements>(`/api/v1/admin/entitlements/clinics/${clinicId}`),
    saveClinicEntitlements: (clinicId: string, body: ClinicOverrideInput) =>
      this.put<AdminClinicEntitlements>(`/api/v1/admin/entitlements/clinics/${clinicId}`, body),
    resetClinicEntitlements: (clinicId: string) =>
      this.delete<AdminClinicEntitlements>(
        `/api/v1/admin/entitlements/clinics/${clinicId}`,
        undefined,
        {},
      ),
    clinicDevices: (clinicId: string) =>
      this.get<ClinicDevice[]>(`/api/v1/admin/entitlements/clinics/${clinicId}/devices`),
    updateClinicDevice: (
      clinicId: string,
      deviceId: string,
      body: { name?: string; is_revoked?: boolean; is_trusted?: boolean },
    ) =>
      this.patch<ClinicDevice>(
        `/api/v1/admin/entitlements/clinics/${clinicId}/devices/${deviceId}`,
        body,
      ),
    deleteClinicDevice: (clinicId: string, deviceId: string) =>
      this.delete<{ ok: boolean }>(
        `/api/v1/admin/entitlements/clinics/${clinicId}/devices/${deviceId}`,
        undefined,
        {},
      ),
    clinicRoles: (clinicId: string) =>
      this.get<AdminClinicRoles>(`/api/v1/admin/entitlements/clinics/${clinicId}/roles`),
    updateClinicStaff: (
      clinicId: string,
      userId: string,
      body: { role?: string; custom_role_id?: string | null; is_active?: boolean },
    ) =>
      this.patch<{ ok: boolean }>(
        `/api/v1/admin/entitlements/clinics/${clinicId}/staff/${userId}`,
        body,
      ),
    createClinicRole: (
      clinicId: string,
      body: {
        name: string;
        description?: string | null;
        base_role?: string;
        permissions: Record<string, boolean>;
      },
    ) => this.post<unknown>(`/api/v1/admin/entitlements/clinics/${clinicId}/custom-roles`, body),
    updateClinicRole: (
      clinicId: string,
      roleId: string,
      body: {
        name?: string;
        description?: string | null;
        base_role?: string;
        permissions?: Record<string, boolean>;
        is_archived?: boolean;
      },
    ) =>
      this.patch<unknown>(
        `/api/v1/admin/entitlements/clinics/${clinicId}/custom-roles/${roleId}`,
        body,
      ),
    deleteClinicRole: (clinicId: string, roleId: string) =>
      this.delete<{ ok: boolean; archived: boolean }>(
        `/api/v1/admin/entitlements/clinics/${clinicId}/custom-roles/${roleId}`,
        undefined,
        {},
      ),

    // --- Billing docs (invoys + shartnoma/oferta) ---
    billingSettings: () => this.get<BillingSettings>('/api/v1/admin/billing/settings'),
    updateBillingSettings: (body: Partial<BillingSettings>) =>
      this.patch<BillingSettings>('/api/v1/admin/billing/settings', body),
    billingSummary: () =>
      this.get<{
        paid_total_uzs: number;
        awaiting_uzs: number;
        overdue_uzs: number;
        overdue_count: number;
        invoices_count: number;
      }>('/api/v1/admin/billing/summary'),
    listInvoices: (params: { clinic_id?: string; status?: string; limit?: number } = {}) =>
      this.get<AdminInvoice[]>(`/api/v1/admin/billing/invoices?${billingQuery(params)}`),
    getInvoice: (id: string) => this.get<AdminInvoice>(`/api/v1/admin/billing/invoices/${id}`),
    createInvoice: (body: {
      clinic_id: string;
      period_start: string;
      months?: number;
      plan_code?: string | null;
      items?: Array<{
        title: string;
        description?: string | null;
        unit?: string;
        quantity?: number;
        unit_price_uzs: number;
      }>;
      discount_percent?: number;
      vat_percent?: number;
      due_days?: number;
      lang?: 'uz' | 'ru';
      notes?: string | null;
    }) => this.post<AdminInvoice>('/api/v1/admin/billing/invoices', body),
    invoiceAction: (
      id: string,
      action: 'send' | 'pay' | 'void' | 'draft',
      body: { paid_at?: string; payment_method?: string; reason?: string } = {},
    ) => this.post<AdminInvoice>(`/api/v1/admin/billing/invoices/${id}/${action}`, body),
    deleteInvoice: (id: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/billing/invoices/${id}/delete`),
    /** Hujjatni klinikaga e-pochta bilan jo'natish (html — mijozda render qilingan). */
    emailInvoice: (id: string, body: { html: string; subject?: string; message?: string }) =>
      this.post<{ ok: boolean; sent_to: string[] }>(
        `/api/v1/admin/billing/invoices/${id}/email`,
        body,
      ),
    listContracts: (params: { clinic_id?: string; status?: string; limit?: number } = {}) =>
      this.get<AdminContract[]>(`/api/v1/admin/billing/contracts?${billingQuery(params)}`),
    getContract: (id: string) => this.get<AdminContract>(`/api/v1/admin/billing/contracts/${id}`),
    createContract: (body: {
      clinic_id: string;
      kind?: 'bilateral' | 'offer';
      lang?: 'uz' | 'ru';
      plan_code?: string | null;
      monthly_uzs?: number;
      billing_period?: 'monthly' | 'yearly';
      starts_on: string;
      ends_on?: string | null;
      notes?: string | null;
    }) => this.post<AdminContract>('/api/v1/admin/billing/contracts', body),
    contractAction: (
      id: string,
      action: 'send' | 'sign' | 'terminate' | 'draft',
      body: { signed_at?: string } = {},
    ) => this.post<AdminContract>(`/api/v1/admin/billing/contracts/${id}/${action}`, body),
    deleteContract: (id: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/billing/contracts/${id}/delete`),
    emailContract: (id: string, body: { html: string; subject?: string; message?: string }) =>
      this.post<{ ok: boolean; sent_to: string[] }>(
        `/api/v1/admin/billing/contracts/${id}/email`,
        body,
      ),

    // --- Insurance providers (markaziy direktoriya) ---
    listInsuranceProviders: () =>
      this.get<
        Array<{
          id: string;
          code: string;
          name: string;
          legal_name: string | null;
          type: string;
          logo_url: string | null;
          phone: string | null;
          email: string | null;
          website: string | null;
          integration_mode: string;
          api_base: string | null;
          api_key: string | null;
          is_active: boolean;
          sort_order: number;
        }>
      >('/api/v1/admin/insurance-providers'),
    createInsuranceProvider: (body: {
      code: string;
      name: string;
      legal_name?: string;
      type?: string;
      phone?: string;
      email?: string;
      website?: string;
      sort_order?: number;
    }) => this.post<{ id: string }>('/api/v1/admin/insurance-providers', body),
    updateInsuranceProvider: (id: string, body: Record<string, unknown>) =>
      this.patch<unknown>(`/api/v1/admin/insurance-providers/${id}`, body),

    // --- Clinic "Batafsil": message / branches / insurance / reminders ---
    sendTenantMessage: (
      id: string,
      body: {
        channels: ('in_app' | 'telegram' | 'email')[];
        plan_snapshot?: string;
        amount_uzs?: number;
        pay_date?: string;
        contact_phone?: string;
        note?: string;
      },
    ) =>
      this.post<{ in_app: boolean; telegram: boolean; email: boolean; email_error?: string }>(
        `/api/v1/admin/tenants/${id}/message`,
        body,
      ),
    // Filial tarmoqlari (super-admin): 1 HQ + 10 tagacha filial
    networks: () => this.get<AdminNetworkListItem[]>('/api/v1/admin/networks'),
    networkByClinic: (clinicId: string) =>
      this.get<{ company_id: string }>(`/api/v1/admin/networks/by-clinic/${clinicId}`),
    network: (id: string) => this.get<AdminNetworkDetail>(`/api/v1/admin/networks/${id}`),
    configureNetwork: (id: string, body: AdminNetworkConfigure) =>
      this.patch<{ ok: boolean }>(`/api/v1/admin/networks/${id}`, body),
    networkCandidates: (id: string, q?: string) =>
      this.get<AdminNetworkCandidate[]>(
        `/api/v1/admin/networks/${id}/candidates${q ? `?q=${encodeURIComponent(q)}` : ''}`,
      ),
    networkPreview: (id: string, clinicId: string) =>
      this.get<AdminNetworkPreview>(`/api/v1/admin/networks/${id}/preview?clinic_id=${clinicId}`),
    networkLink: (id: string, clinicId: string) =>
      this.post<{ ok: boolean; patients_moved: number; is_hq: boolean }>(
        `/api/v1/admin/networks/${id}/link`,
        { clinic_id: clinicId },
      ),
    networkUnlink: (id: string, clinicId: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/networks/${id}/unlink`, { clinic_id: clinicId }),
    networkSetHq: (id: string, clinicId: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/networks/${id}/hq`, { clinic_id: clinicId }),
    networkCreateBranch: (id: string, body: AdminNetworkNewBranch) =>
      this.post<{
        clinic: { id: string; name: string; slug: string };
        catalog: unknown;
        manager_user_id: string | null;
        magic_link: string | null;
      }>(`/api/v1/admin/networks/${id}/branches`, body),
    networkAddMember: (
      id: string,
      body: { email: string; role: NetworkMemberRole; accessible_clinic_ids?: string[] },
    ) => this.post<{ ok: boolean }>(`/api/v1/admin/networks/${id}/members`, body),
    networkRemoveMember: (id: string, memberId: string) =>
      this.delete<{ ok: boolean }>(`/api/v1/admin/networks/${id}/members/${memberId}`),
    tenantBranches: (id: string) =>
      this.get<{
        company_id: string | null;
        branches: Array<{
          id: string;
          name: string;
          is_hq: boolean;
          branch_code: string | null;
          current_plan: string | null;
          city: string | null;
        }>;
      }>(`/api/v1/admin/tenants/${id}/branches`),
    linkBranch: (id: string, branchClinicId: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/tenants/${id}/branches/link`, {
        branch_clinic_id: branchClinicId,
      }),
    unlinkBranch: (id: string, branchClinicId: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/tenants/${id}/branches/unlink`, {
        branch_clinic_id: branchClinicId,
      }),
    tenantInsurance: (id: string) =>
      this.get<
        Array<{
          id: string;
          name: string;
          copay_percent: number;
          provider: { name: string } | null;
        }>
      >(`/api/v1/admin/tenants/${id}/insurance`),
    linkInsurance: (
      id: string,
      body: {
        name: string;
        provider_id?: string;
        copay_percent?: number;
        covered_category_ids?: string[];
        contract_start?: string;
        contract_end?: string;
        max_benefit_uzs?: number;
      },
    ) => this.post<{ id: string }>(`/api/v1/admin/tenants/${id}/insurance`, body),
    tenantReminders: (id: string) =>
      this.get<Array<{ id: string; note: string; is_done: boolean; created_at: string }>>(
        `/api/v1/admin/tenants/${id}/reminders`,
      ),
    addReminder: (id: string, note: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/tenants/${id}/reminders`, { note }),
    doneReminder: (id: string, rid: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/tenants/${id}/reminders/${rid}/done`, {}),

    // --- DMED integratsiya (onboarding) ---
    getDmedConnection: (id: string) =>
      this.get<
        | {
            status: string;
            has_secret: boolean;
            client_id: string | null;
            fhir_base_url: string | null;
            facility_code: string | null;
            scopes: string[];
            invited_at: string | null;
            accepted_at: string | null;
            declined_at: string | null;
            force_activated: boolean;
            last_sync_at: string | null;
            last_error: string | null;
          }
        | { status: 'not_configured'; has_secret: false }
      >(`/api/v1/admin/tenants/${id}/dmed`),
    saveDmedConnection: (
      id: string,
      body: {
        client_id: string;
        secret?: string;
        fhir_base_url: string;
        facility_code: string;
        scopes?: string[];
      },
    ) => this.put<{ ok: boolean }>(`/api/v1/admin/tenants/${id}/dmed`, body),
    inviteDmed: (id: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/tenants/${id}/dmed/invite`, {}),
    activateDmed: (id: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/tenants/${id}/dmed/activate`, {}),
    disconnectDmed: (id: string) =>
      this.post<{ ok: boolean }>(`/api/v1/admin/tenants/${id}/dmed/disconnect`, {}),
    testDmed: (id: string) =>
      this.post<{ ok: boolean; message?: string }>(`/api/v1/admin/tenants/${id}/dmed/test`, {}),
    getDmedAuditLog: (id: string) =>
      this.get<
        Array<{
          id: string;
          action: string;
          actor_user_id: string | null;
          detail: Record<string, unknown>;
          created_at: string;
        }>
      >(`/api/v1/admin/tenants/${id}/dmed/audit`),

    // --- Telegram bots ---
    listTelegramBots: () =>
      this.get<
        Array<{
          id: string;
          clinic_id: string;
          bot_username: string;
          is_active: boolean;
          registered_at: string;
          clinic: { id: string; name: string } | null;
        }>
      >('/api/v1/admin/telegram-bots'),
    toggleTelegramBot: (id: string, isActive: boolean) =>
      this.post<unknown>(`/api/v1/admin/telegram-bots/${id}/toggle`, { is_active: isActive }),

    /**
     * Platforma backup'ini egasining Telegram botiga hoziroq yuborish.
     * Avtomatik jadval: har kuni 02:20 (Asia/Tashkent). day — YYYY-MM-DD.
     */
    sendPlatformBackup: (day?: string) =>
      this.post<{ ok: boolean; day: string; files: number }>(
        `/api/v1/admin/telegram-reports/backup/send${day ? `?day=${day}` : ''}`,
      ),
    /**
     * Navbatdan tashqari jonli hisobot — tizim holati + bugungi ko'rsatkichlar
     * Telegram botga darhol yuboriladi. withFiles=false → faqat xabar.
     */
    /** Umumiy hisobot boti webhook'i + ichki sozlamalari — bir marta. */
    setupAppBot: () =>
      this.post<{ ok: boolean; bot: string | null; webhook_url: string }>(
        '/api/v1/admin/telegram-reports/app-bot/setup',
      ),
    /** Super-admin sifatida botga ulanish kodi (yangi lidlar real vaqtda). */
    appAdminCode: () =>
      this.post<{
        code: string;
        expires_at: string;
        bot_username: string | null;
        deep_link: string | null;
      }>('/api/v1/admin/telegram-reports/app-bot/admin-code'),
    sendLiveStatus: (withFiles = true) =>
      this.post<{ ok: boolean; day: string; files: number }>(
        `/api/v1/admin/telegram-reports/status/send${withFiles ? '' : '?files=0'}`,
      ),

    // --- Sales leads (web kontakt formasidan) ---
    listLeads: (params?: { status?: string; q?: string; limit?: number; offset?: number }) =>
      this.get<{
        items: Array<{
          id: string;
          full_name: string;
          email: string;
          phone: string | null;
          clinic_name: string | null;
          message: string | null;
          source: string | null;
          status: string;
          notes: string | null;
          assigned_to: string | null;
          created_at: string;
          // Xabar holati — ro'yxatda bir qarashda ko'rinishi uchun.
          messages?: { total: number; delivered: number; read: number };
        }>;
        total: number;
      }>(
        `/api/v1/admin/leads?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {})
              .filter(([, v]) => v !== undefined && v !== '')
              .map(([k, v]) => [k, String(v)]),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    updateLead: (
      id: string,
      body: { status?: string; notes?: string; assigned_to?: string | null },
    ) => this.patch<unknown>(`/api/v1/admin/leads/${id}`, body),
    /** Sales lidlarini butunlay o'chirish (bitta yoki tanlanganlar). */
    deleteLeads: (ids: string[]) =>
      this.post<{ deleted: number }>('/api/v1/admin/leads/delete', { ids }),
    // Telegram bot foydalanuvchilari — bemor / klinika / ega alohida.
    telegramUsers: (limit = 200) =>
      this.get<{
        counts: { patients: number; clinics: number; owners: number };
        patients: Array<{
          chat_id: number;
          phone: string;
          username: string | null;
          first_name: string | null;
          is_active: boolean;
          linked_at: string;
          last_seen_at: string | null;
          clinics: string[];
        }>;
        clinics: Array<{
          chat_id: number;
          username: string | null;
          first_name: string | null;
          role: string | null;
          is_active: boolean;
          bound_at: string;
          last_seen_at: string | null;
          clinic: { name: string } | null;
        }>;
        owners: Array<{
          chat_id: number;
          username: string | null;
          first_name: string | null;
          is_active: boolean;
          bound_at: string;
          clinic: { name: string } | null;
        }>;
      }>(`/api/v1/admin/telegram-users?limit=${limit}`),
    // Lidga xabar — mijoz demo klinikasiga kirganda bloklovchi modal bo'lib
    // ochiladi. Demo tirik bo'lsa darhol, aks holda keyingi demo ochilganda.
    listLeadMessages: (id: string) =>
      this.get<{
        items: Array<{
          id: string;
          title: string;
          body: string;
          created_at: string;
          delivered_at: string | null;
          clinic_id: string | null;
          announcement_id: string | null;
          // Mijoz klinikadagi modalni yopgan vaqt (ack) — haqiqiy "o'qildi".
          read_at: string | null;
        }>;
        demo_live: boolean;
        demo_expires_at: string | null;
        can_deliver_later: boolean;
      }>(`/api/v1/admin/leads/${id}/messages`),
    sendLeadMessage: (
      id: string,
      body: { title: string; body: string; contact_phone?: string | null },
    ) =>
      this.post<{ id: string; delivered: boolean; clinic_id: string | null }>(
        `/api/v1/admin/leads/${id}/messages`,
        body,
      ),
    // Hisobot bot so'rovlari — markaziy botdan kelgan ega ro'yxat so'rovlari.
    listOwnerRequests: () =>
      this.get<
        Array<{
          id: string;
          telegram_chat_id: number;
          telegram_username: string | null;
          full_name: string | null;
          phone: string | null;
          clinic_name: string | null;
          message: string | null;
          status: 'pending' | 'approved' | 'rejected';
          clinic_id: string | null;
          created_at: string;
        }>
      >('/api/v1/admin/telegram-reports/requests'),
    approveOwnerRequest: (id: string, clinicId?: string) =>
      this.post<unknown>(`/api/v1/admin/telegram-reports/requests/${id}/approve`, {
        clinic_id: clinicId,
      }),
    rejectOwnerRequest: (id: string) =>
      this.post<unknown>(`/api/v1/admin/telegram-reports/requests/${id}/reject`, {}),
    setupCentralBot: () =>
      this.post<{ ok: boolean; bot?: string; webhook_url: string }>(
        '/api/v1/admin/telegram-reports/central/setup',
        {},
      ),
    // Admin amallar auditi — barcha mutatsion /admin/* chaqiriqlar.
    listAdminActions: (params?: { days?: number; limit?: number }) =>
      this.get<
        Array<{
          id: string;
          method: string;
          path: string;
          body_excerpt: string | null;
          ip: string | null;
          created_at: string;
          admin_name: string;
        }>
      >(
        `/api/v1/admin/audit/actions?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {})
              .filter(([, v]) => v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    // Impersonatsiya tarixi — kim qachon qaysi klinikaga kirgan.
    listImpersonations: (params?: { clinic_id?: string; days?: number; limit?: number }) =>
      this.get<
        Array<{
          id: string;
          reason: string;
          started_at: string;
          ended_at: string | null;
          support_ticket_id: string | null;
          admin_name: string;
          target_name: string;
          clinic_id: string | null;
          clinic_name: string;
        }>
      >(
        `/api/v1/admin/impersonations?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {})
              .filter(([, v]) => v !== undefined && v !== '')
              .map(([k, v]) => [k, String(v)]),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    // Sayt lidlari — `leads` jadvali (footer obuna, exit-intent); sales_leads'dan alohida.
    listSiteLeads: (params?: { status?: string; source?: string; q?: string; limit?: number }) =>
      this.get<{
        data: Array<{
          id: string;
          name: string | null;
          phone: string | null;
          email: string | null;
          clinic_name: string | null;
          message: string | null;
          source: string;
          status: string;
          notes: string | null;
          utm_source: string | null;
          utm_campaign: string | null;
          created_at: string;
        }>;
        total: number;
      }>(
        `/api/v1/admin/leads-site?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {})
              .filter(([, v]) => v !== undefined && v !== '')
              .map(([k, v]) => [k, String(v)]),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    updateSiteLead: (id: string, body: { status?: string; notes?: string }) =>
      this.patch<unknown>(`/api/v1/admin/leads-site/${id}`, body),
    /** Sayt lidlarini butunlay o'chirish. */
    deleteSiteLeads: (ids: string[]) =>
      this.post<{ deleted: number }>('/api/v1/admin/leads-site/delete', { ids }),
    listNewsletter: () =>
      this.get<
        Array<{
          id: string;
          email: string;
          locale: string | null;
          source: string | null;
          subscribed_at: string;
          unsubscribed_at: string | null;
        }>
      >('/api/v1/admin/newsletter'),
    newsletterCsv: () => this.get<{ csv: string }>('/api/v1/admin/newsletter?format=csv'),
  };

  site = {
    publicContent: (locale = 'uz-Latn') =>
      this.get<{
        locale: string;
        entries: Array<{
          key: string;
          kind: string;
          sort_order: number;
          content: Record<string, unknown>;
          content_i18n: Record<string, Record<string, unknown>>;
          data: Record<string, unknown>;
        }>;
        by_kind: Record<string, Array<Record<string, unknown>>>;
        by_key: Record<string, Record<string, unknown>>;
        media: Array<{
          id: string;
          kind: string;
          url: string;
          poster_url: string | null;
          alt_i18n: Record<string, string>;
          width: number | null;
          height: number | null;
          tags: string[];
          created_at: string;
        }>;
      }>(`/api/v1/site/content?locale=${encodeURIComponent(locale)}`),
    adminListEntries: () =>
      this.get<
        Array<{
          id: string;
          key: string;
          kind: string;
          content_i18n: Record<string, Record<string, unknown>>;
          draft_content_i18n: Record<string, Record<string, unknown>> | null;
          data: Record<string, unknown>;
          draft_data: Record<string, unknown> | null;
          sort_order: number;
          status: 'draft' | 'published' | 'archived';
          is_visible: boolean;
          published_at: string | null;
          version: number;
        }>
      >('/api/v1/admin/site/entries'),
    adminCreate: (body: {
      key: string;
      kind: string;
      content_i18n?: Record<string, Record<string, unknown>>;
      data?: Record<string, unknown>;
      sort_order?: number;
      is_visible?: boolean;
    }) => this.post<{ id: string }>('/api/v1/admin/site/entries', body),
    adminUpdate: (
      id: string,
      body: {
        content_i18n?: Record<string, Record<string, unknown>>;
        data?: Record<string, unknown>;
        sort_order?: number;
        is_visible?: boolean;
        kind?: string;
      },
    ) => this.post<unknown>(`/api/v1/admin/site/entries/${id}/update`, body),
    adminPublish: (id: string, comment?: string) =>
      this.post<unknown>(`/api/v1/admin/site/entries/${id}/publish`, { comment }),
    adminArchive: (id: string) =>
      this.post<unknown>(`/api/v1/admin/site/entries/${id}/archive`, {}),
    adminRevisions: (id: string) =>
      this.get<Array<Record<string, unknown>>>(`/api/v1/admin/site/entries/${id}/revisions`),
    adminMedia: () =>
      this.get<
        Array<{
          id: string;
          kind: string;
          url: string;
          poster_url: string | null;
          alt_i18n: Record<string, string>;
          width: number | null;
          height: number | null;
          tags: string[];
          created_at: string;
        }>
      >('/api/v1/admin/site/media'),
    adminAddMedia: (body: {
      kind: 'image' | 'video' | 'document';
      url: string;
      poster_url?: string | null;
      alt_i18n?: Record<string, string>;
      tags?: string[];
    }) => this.post<unknown>('/api/v1/admin/site/media', body),
    adminDeleteMedia: (id: string) =>
      this.post<unknown>(`/api/v1/admin/site/media/${id}/delete`, {}),
    // Landing saytni qayta qurish (deploy) — CMS o'zgarishlari shundan keyin ko'rinadi.
    rebuild: () =>
      this.post<{ id: string; status: string; started_at: string }>(
        '/api/v1/admin/site/rebuild',
        {},
      ),
    rebuildStatus: () =>
      this.get<{
        enabled: boolean;
        last_build: {
          id: string;
          status: 'running' | 'success' | 'failed';
          started_at: string;
          finished_at: string | null;
          log_tail: string | null;
        } | null;
      }>('/api/v1/admin/site/rebuild/status'),
  };

  diagnostics = {
    listOrders: () =>
      this.get<
        Array<{
          id: string;
          name_snapshot: string;
          status: string;
          urgency: string;
          scheduled_at?: string;
        }>
      >('/api/v1/diagnostics/orders'),
    listEquipment: (includeInactive = false) =>
      this.get<
        Array<{
          id: string;
          clinic_id: string;
          name_i18n: Record<string, string>;
          category: string;
          model: string | null;
          manufacturer: string | null;
          serial_no: string | null;
          room_id: string | null;
          service_id: string | null;
          diagnostic_type_id: string | null;
          price_uzs: number | null;
          duration_min: number;
          preparation_i18n: Record<string, string>;
          is_active: boolean;
          metadata: Record<string, unknown>;
          created_at: string;
          room?: { id: string; name: string } | null;
          service?: { id: string; name_i18n: Record<string, string> } | null;
          diagnostic_type?: { id: string; name_i18n: Record<string, string> } | null;
        }>
      >(`/api/v1/diagnostics/equipment${includeInactive ? '?include_inactive=true' : ''}`),
    createEquipment: (body: {
      name_i18n: Record<string, string>;
      category: string;
      model?: string;
      manufacturer?: string;
      serial_no?: string;
      room_id?: string | null;
      service_id?: string | null;
      diagnostic_type_id?: string | null;
      price_uzs?: number;
      duration_min?: number;
      preparation_i18n?: Record<string, string>;
      metadata?: Record<string, unknown>;
    }) => this.post<{ id: string }>('/api/v1/diagnostics/equipment', body),
    updateEquipment: (
      id: string,
      body: Partial<{
        name_i18n: Record<string, string>;
        category: string;
        model: string;
        manufacturer: string;
        serial_no: string;
        room_id: string | null;
        service_id: string | null;
        diagnostic_type_id: string | null;
        price_uzs: number;
        duration_min: number;
        preparation_i18n: Record<string, string>;
        is_active: boolean;
      }>,
    ) => this.patch<{ id: string }>(`/api/v1/diagnostics/equipment/${id}`, body),
    archiveEquipment: (id: string) =>
      this.delete<{ ok: boolean }>(`/api/v1/diagnostics/equipment/${id}`),
  };

  nursePortalClinic = {
    listRequests: (status?: string) =>
      this.get<
        Array<{
          id: string;
          portal_user_id: string;
          clinic_id: string;
          service: string;
          requester_name: string;
          requester_phone: string;
          address: string;
          address_notes: string | null;
          geo_lat: number | null;
          geo_lng: number | null;
          requested_at: string;
          preferred_at: string | null;
          is_urgent: boolean;
          notes: string | null;
          status: string;
          quoted_price_uzs: number | null;
          estimate_total_uzs: number | null;
          created_at: string;
          assigned_nurse_profile_id: string | null;
          patient: { id: string; full_name: string; phone: string | null } | null;
          assigned_nurse: { id: string; full_name: string; phone: string | null } | null;
        }>
      >(`/api/v1/clinic/nurse-portal/requests${status ? `?status=${status}` : ''}`),
    listNurses: () =>
      this.get<Array<{ id: string; full_name: string; phone: string | null; role: string }>>(
        '/api/v1/clinic/nurse-portal/nurses',
      ),
    assign: (body: {
      request_id: string;
      nurse_profile_id: string;
      quoted_price_uzs?: number;
      scheduled_times?: string[];
      sessions_per_day?: number;
      days_count?: number;
    }) => this.post<unknown>('/api/v1/clinic/nurse-portal/assign-nurse', body),
    listMessages: (id: string) =>
      this.get<
        Array<{
          id: string;
          sender_kind: string;
          body: string | null;
          attachments: unknown[];
          created_at: string;
        }>
      >(`/api/v1/clinic/nurse-portal/requests/${id}/messages`),
    sendMessage: (
      id: string,
      body: {
        body?: string;
        attachments?: Array<{ type: 'image' | 'file'; url: string; name?: string }>;
      },
    ) => this.post<unknown>(`/api/v1/clinic/nurse-portal/requests/${id}/messages`, body),
  };

  nurse = {
    listTasks: (params?: {
      assigned_to?: string;
      status?: string;
      patient_id?: string;
      mine?: boolean;
    }) => {
      const qs = new URLSearchParams();
      if (params?.assigned_to) qs.set('assigned_to', params.assigned_to);
      if (params?.status) qs.set('status', params.status);
      if (params?.patient_id) qs.set('patient_id', params.patient_id);
      if (params?.mine) qs.set('mine', 'true');
      return this.get<
        Array<{
          id: string;
          title: string;
          notes: string | null;
          category: string;
          priority: number;
          status: string;
          due_at: string | null;
          started_at: string | null;
          completed_at: string | null;
          result_notes: string | null;
          patient_id: string | null;
          assigned_to: string | null;
          stay_id: string | null;
          created_at: string;
          patient?: { id: string; full_name: string; phone: string | null } | null;
          assignee?: { id: string; full_name: string } | null;
        }>
      >(`/api/v1/nurse/tasks${qs.toString() ? `?${qs}` : ''}`);
    },
    createTask: (body: {
      patient_id?: string | null;
      stay_id?: string | null;
      assigned_to?: string | null;
      title: string;
      notes?: string;
      category?: string;
      priority?: number;
      due_at?: string;
    }) => this.post<{ id: string }>('/api/v1/nurse/tasks', body),
    updateTask: (
      id: string,
      body: {
        title?: string;
        notes?: string | null;
        category?: string;
        priority?: number;
        due_at?: string | null;
        assigned_to?: string | null;
        status?: 'pending' | 'in_progress' | 'done' | 'skipped' | 'canceled';
        result_notes?: string | null;
      },
    ) => this.patch<{ id: string }>(`/api/v1/nurse/tasks/${id}`, body),
    // Hamshira vazifani o'ziga biriktiradi ("Vazifa qabul qilish").
    claimTask: (id: string) => this.post<{ id: string }>(`/api/v1/nurse/tasks/${id}/claim`, {}),
    listEmergencies: (all = false) =>
      this.get<
        Array<{
          id: string;
          clinic_id: string;
          room_id: string | null;
          patient_id: string | null;
          initiated_by: string;
          message: string;
          severity: 'normal' | 'high' | 'critical';
          acknowledged_at: string | null;
          acknowledged_by: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          broadcast_at: string;
          profiles?: { id: string; full_name: string } | null;
          room?: { id: string; name: string } | null;
        }>
      >(`/api/v1/nurse/emergencies${all ? '?all=true' : ''}`),
    triggerEmergency: (body: {
      room_id?: string | null;
      patient_id?: string | null;
      message?: string;
      severity?: 'normal' | 'high' | 'critical';
    }) => this.post<{ id: string }>('/api/v1/nurse/emergencies', body),
    ackEmergency: (id: string) =>
      this.post<{ id: string }>(`/api/v1/nurse/emergencies/${id}/ack`, {}),
    resolveEmergency: (id: string) =>
      this.post<{ id: string }>(`/api/v1/nurse/emergencies/${id}/resolve`, {}),

    // Sprint 2A: nurse_schedules (floor x day_of_week routing)
    listSchedules: () =>
      this.get<
        Array<{
          id: string;
          nurse_id: string;
          floor: number;
          day_of_week: number;
          start_time: string;
          end_time: string;
          is_active: boolean;
          nurse?: { id: string; full_name: string; role: string } | null;
        }>
      >('/api/v1/nurse/schedules'),
    upsertSchedule: (body: {
      nurse_id: string;
      floor: number;
      day_of_week: number;
      start_time?: string;
      end_time?: string;
      is_active?: boolean;
    }) => this.post<{ id: string }>('/api/v1/nurse/schedules', body),
    deleteSchedule: (id: string) =>
      this.patch<{ ok: true }>(`/api/v1/nurse/schedules/${id}/delete`, {}),
  };

  telegram = {
    getBot: () =>
      this.get<{
        id: string;
        bot_username: string;
        is_active: boolean;
        webhook_secret: string;
        registered_at: string;
      } | null>('/api/v1/telegram/bot'),
    registerBot: (body: { bot_token: string; bot_username: string }) =>
      this.post<{ id: string; bot_username: string; webhook_url: string }>(
        '/api/v1/telegram/bot/register',
        body,
      ),
    unregisterBot: () => this.post<{ ok: true }>('/api/v1/telegram/bot/unregister', {}),
  };

  // Hisobot bot — klinika egasi uchun Telegram hisobotlar (bemor botidan alohida).
  telegramReports = {
    /** Hisobot bot ulanganmi — Robot panelida tugmani oldindan o'chirish uchun. */
    status: () => this.get<{ connected: boolean }>('/api/v1/telegram-reports/status'),
    /** Moliyaviy hisobotni ega chatlariga yuborish (matn + A4 PDF). */
    sendFinance: (body: {
      from: string;
      to: string;
      register?: FinanceRegister;
      sections?: FinanceSection[];
    }) =>
      this.post<{ ok: true; sent: number; pdf: boolean }>(
        '/api/v1/telegram-reports/send-finance',
        body,
      ),

    // --- Umumiy Clary hisobot boti (@claryappbot) ---
    // Klinika o'z boti yaratmaydi: kod olib, botga yuboradi. Bir chat —
    // faqat bitta klinika (server va baza darajasida majburlanadi).
    appBindCode: () =>
      this.post<{
        code: string;
        expires_at: string;
        bot_username: string | null;
        deep_link: string | null;
      }>('/api/v1/telegram-reports/app-bot/bind-code', {}),
    appLinks: () =>
      this.get<
        Array<{
          chat_id: number;
          username: string | null;
          first_name: string | null;
          is_active: boolean;
          daily_digest: boolean;
          bound_at: string;
          last_seen_at: string | null;
        }>
      >('/api/v1/telegram-reports/app-bot/links'),
    revokeAppLink: (chatId: number) =>
      this.post<{ ok: true }>(`/api/v1/telegram-reports/app-bot/links/${chatId}/revoke`, {}),

    getBot: () =>
      this.get<{
        id: string;
        bot_username: string;
        is_active: boolean;
        bind_code: string | null;
        bind_code_expires_at: string | null;
        events: Record<string, boolean>;
        registered_at: string;
      } | null>('/api/v1/telegram-reports/bot'),
    registerBot: (body: { bot_token: string; bot_username: string }) =>
      this.post<{
        id: string;
        bot_username: string;
        webhook_url: string;
        bind_code: string;
        bind_code_expires_at: string;
      }>('/api/v1/telegram-reports/bot/register', body),
    unregisterBot: () => this.post<{ ok: true }>('/api/v1/telegram-reports/bot/unregister', {}),
    newBindCode: () =>
      this.post<{ bind_code: string; bind_code_expires_at: string }>(
        '/api/v1/telegram-reports/bot/bind-code',
        {},
      ),
    listChats: () =>
      this.get<
        Array<{
          id: string;
          chat_id: number;
          username: string | null;
          first_name: string | null;
          is_active: boolean;
          bound_at: string;
        }>
      >('/api/v1/telegram-reports/chats'),
    removeChat: (id: string) => this.delete<{ ok: true }>(`/api/v1/telegram-reports/chats/${id}`),
    updateEvents: (
      body: Partial<Record<'shift' | 'encash' | 'expense' | 'refund' | 'safe', boolean>>,
    ) => this.patch<{ events: Record<string, boolean> }>('/api/v1/telegram-reports/events', body),
  };

  doctor = {
    dashboard: (doctorId?: string) =>
      this.get<{
        queue: {
          waiting: DoctorQueueRow[];
          called: DoctorQueueRow[];
          serving: DoctorQueueRow[];
          /** Bugun ko'rilganlar (oxirgisi birinchi) */
          served: DoctorQueueRow[];
          served_today: number;
        };
        today_income_uzs: number;
        pending_lab: number;
        pending_reports: number;
        recent_patients: Array<{
          id: string;
          scheduled_at: string;
          patient: { id: string; full_name: string; phone: string | null } | null;
        }>;
      }>(`/api/v1/doctor/dashboard${doctorId ? `?doctor_id=${doctorId}` : ''}`),
    patientClinical: (patientId: string) =>
      this.get<{
        vitals: Array<{
          id: string;
          recorded_at: string;
          temperature_c: number | null;
          pulse_bpm: number | null;
          systolic_mmhg: number | null;
          diastolic_mmhg: number | null;
          respiration_rate: number | null;
          oxygen_saturation: number | null;
          weight_kg: number | null;
          height_cm: number | null;
          notes: string | null;
        }>;
        notes: Array<{
          id: string;
          soap_subjective: string | null;
          soap_objective: string | null;
          soap_assessment: string | null;
          soap_plan: string | null;
          diagnosis_code: string | null;
          diagnosis_text: string | null;
          is_final: boolean;
          signed_at: string | null;
          created_at: string;
          author: { full_name: string } | null;
        }>;
      }>(`/api/v1/doctor/patients/${patientId}/clinical`),
    recordVitals: (body: {
      patient_id: string;
      appointment_id?: string | null;
      temperature_c?: number | null;
      pulse_bpm?: number | null;
      systolic_mmhg?: number | null;
      diastolic_mmhg?: number | null;
      respiration_rate?: number | null;
      oxygen_saturation?: number | null;
      weight_kg?: number | null;
      height_cm?: number | null;
      notes?: string | null;
    }) => this.post<{ id: string }>('/api/v1/doctor/vitals', body),
    saveConsultation: (body: {
      patient_id: string;
      appointment_id?: string | null;
      /** Qoralama — berilsa yangilanadi (yangi qator yaratilmaydi). */
      note_id?: string | null;
      soap_subjective?: string | null;
      soap_objective?: string | null;
      soap_assessment?: string | null;
      soap_plan?: string | null;
      diagnosis_code?: string | null;
      diagnosis_text?: string | null;
      sign?: boolean;
    }) => this.post<{ id: string }>('/api/v1/doctor/consultation', body),
    /** Shu shifokorning bugungi oxirgi xulosa/qoralamasi (qabulga qaytganda). */
    visitDraft: (patientId: string) =>
      this.get<{
        id: string;
        soap_subjective: string | null;
        soap_objective: string | null;
        soap_assessment: string | null;
        soap_plan: string | null;
        diagnosis_code: string | null;
        diagnosis_text: string | null;
        is_final: boolean;
        created_at: string;
      } | null>(`/api/v1/doctor/patients/${patientId}/draft`),
    /** Qabulni yakunlash: xulosa imzolanadi, vitals yoziladi, navbat ko'rildi. */
    finishVisit: (body: {
      queue_id: string;
      patient_id: string;
      appointment_id?: string | null;
      note_id?: string | null;
      soap_subjective?: string | null;
      soap_objective?: string | null;
      soap_assessment?: string | null;
      soap_plan?: string | null;
      diagnosis_code?: string | null;
      diagnosis_text?: string | null;
      vitals?: {
        temperature_c?: number | null;
        pulse_bpm?: number | null;
        systolic_mmhg?: number | null;
        diastolic_mmhg?: number | null;
        oxygen_saturation?: number | null;
        weight_kg?: number | null;
        height_cm?: number | null;
      } | null;
    }) => this.post<{ ok: boolean; note_id: string | null }>('/api/v1/doctor/finish-visit', body),
    /** Shifokorning hozirgi xonasi (TV chaqiruvi shu bilan aytiladi) */
    room: (doctorId?: string) =>
      this.get<{ room_label: string | null; available: boolean }>(
        `/api/v1/doctor/room${doctorId ? `?doctor_id=${doctorId}` : ''}`,
      ),
    setRoom: (roomLabel: string | null, doctorId?: string) =>
      this.put<{ id: string; room_label: string | null }>('/api/v1/doctor/room', {
        room_label: roomLabel,
        ...(doctorId ? { doctor_id: doctorId } : {}),
      }),
    rooms: () => this.get<DoctorRoomRow[]>('/api/v1/doctor/rooms'),

    // FAZA 2 — medical history
    getHistory: (patientId: string) =>
      this.get<{
        allergies?: string[];
        chronic_conditions?: string[];
        surgeries?: Array<{ name: string; year?: string; notes?: string }>;
        current_medications?: Array<{ name: string; dose?: string; notes?: string }>;
        blood_type?: string | null;
        medical_notes?: string | null;
      }>(`/api/v1/doctor/patients/${patientId}/history`),
    updateHistory: (
      patientId: string,
      body: {
        allergies?: string[];
        chronic_conditions?: string[];
        surgeries?: Array<{ name: string; year?: string; notes?: string }>;
        current_medications?: Array<{ name: string; dose?: string; notes?: string }>;
        blood_type?: string | null;
        medical_notes?: string | null;
      },
    ) => this.post<unknown>(`/api/v1/doctor/patients/${patientId}/history`, body),

    // FAZA 2 — files
    listFiles: (patientId: string) =>
      this.get<
        Array<{
          id: string;
          kind: string;
          title: string;
          url: string;
          mime_type: string | null;
          size_bytes: number | null;
          notes: string | null;
          created_at: string;
        }>
      >(`/api/v1/doctor/patients/${patientId}/files`),
    addFile: (body: {
      patient_id: string;
      kind:
        | 'xray'
        | 'mri'
        | 'ct'
        | 'ultrasound'
        | 'lab'
        | 'prescription'
        | 'photo'
        | 'document'
        | 'other';
      title: string;
      url: string;
      mime_type?: string | null;
      size_bytes?: number | null;
      notes?: string | null;
    }) => this.post<{ id: string }>('/api/v1/doctor/files', body),
    deleteFile: (id: string) => this.post<{ ok: true }>(`/api/v1/doctor/files/${id}/delete`, {}),

    // FAZA 2 — diagnosis templates (shaxsiy; visibility='clinic' bo'lsa umumiy)
    listTemplates: () =>
      this.get<
        Array<{
          id: string;
          name: string;
          diagnosis_code: string | null;
          diagnosis_text: string | null;
          soap_subjective: string | null;
          soap_objective: string | null;
          soap_assessment: string | null;
          soap_plan: string | null;
          usage_count: number;
          visibility: 'private' | 'clinic';
          /** true = shu shifokorniki (tahrirlash/o'chirish mumkin) */
          is_mine: boolean;
        }>
      >('/api/v1/doctor/templates'),
    createTemplate: (body: {
      name: string;
      diagnosis_code?: string | null;
      diagnosis_text?: string | null;
      soap_subjective?: string | null;
      soap_objective?: string | null;
      soap_assessment?: string | null;
      soap_plan?: string | null;
      visibility?: 'private' | 'clinic';
    }) => this.post<{ id: string }>('/api/v1/doctor/templates', body),
    updateTemplate: (
      id: string,
      body: {
        name?: string;
        diagnosis_code?: string | null;
        diagnosis_text?: string | null;
        soap_subjective?: string | null;
        soap_objective?: string | null;
        soap_assessment?: string | null;
        soap_plan?: string | null;
        visibility?: 'private' | 'clinic';
      },
    ) => this.post<{ id: string }>(`/api/v1/doctor/templates/${id}/update`, body),
    deleteTemplate: (id: string) =>
      this.post<{ ok: true }>(`/api/v1/doctor/templates/${id}/delete`, {}),
    useTemplate: (id: string) => this.post<{ ok: true }>(`/api/v1/doctor/templates/${id}/use`, {}),

    // FAZA 2 — financial
    financial: (patientId: string) =>
      this.get<{
        ledger_balance_uzs: number;
        outstanding_debt_uzs: number;
        total_paid_uzs: number;
      }>(`/api/v1/doctor/patients/${patientId}/financial`),

    // FAZA 3 — analytics
    analytics: (doctorId?: string) =>
      this.get<{
        period_days: number;
        total_appointments: number;
        completed_appointments: number;
        unique_patients: number;
        repeat_patients: number;
        income_uzs: number;
        avg_per_day: number;
        daily_patients: Array<{ day: string; count: number }>;
        top_diagnoses: Array<{ code: string; text: string; count: number }>;
      }>(`/api/v1/doctor/analytics${doctorId ? `?doctor_id=${doctorId}` : ''}`),

    // Notifications feed
    notifications: (unread = false) =>
      this.get<
        Array<{
          id: string;
          kind: string;
          severity: 'info' | 'warning' | 'urgent';
          title: string;
          body: string | null;
          ref_resource: string | null;
          ref_id: string | null;
          is_read: boolean;
          created_at: string;
        }>
      >(`/api/v1/doctor/notifications${unread ? '?unread=true' : ''}`),
    notificationsCount: () => this.get<{ unread: number }>('/api/v1/doctor/notifications/count'),
    markNotificationRead: (id: string | 'all') =>
      this.post<{ ok: true }>(`/api/v1/doctor/notifications/${id}/read`, {}),
  };

  icd10 = {
    search: (q: string, limit = 20) =>
      this.get<
        Array<{
          code: string;
          name_uz: string;
          name_ru: string;
          name_en: string;
          category: string;
        }>
      >(`/api/v1/icd10/search?q=${encodeURIComponent(q)}&limit=${limit}`),

    // Shifokorning sevimlilari va oxirgi ishlatganlari — serverda saqlanadi,
    // ya'ni kompyuter almashsa ham qoladi (ilgari localStorage'da edi).
    my: () =>
      this.get<{
        favorites: Array<{ code: string; name_uz: string; name_ru: string | null }>;
        recent: Array<{ code: string; name_uz: string; name_ru: string | null }>;
      }>('/api/v1/icd10/my'),
    markUsed: (code: string) =>
      this.post<{ ok: true }>(`/api/v1/icd10/my/${encodeURIComponent(code)}/use`, {}),
    toggleFavorite: (code: string) =>
      this.post<{ is_favorite: boolean }>(
        `/api/v1/icd10/my/${encodeURIComponent(code)}/favorite`,
        {},
      ),
    /** Brauzerdagi eski ro'yxatni bir marta ko'chirish. */
    importLegacy: (body: { favorites: string[]; recent: string[] }) =>
      this.post<{ imported: number }>('/api/v1/icd10/my/import', body),
  };

  /**
   * ICD-10 + ICD-11 birlashtirilgan qidiruv. /icd10/* dan farqli — bu
   * ikkala klassifikatorni bitta so'rovda qidiradi va tizim (code_system)
   * bilan belgilaydi. ICD-11 hozircha BO'SH (WHO ma'lumoti yuklanmagan) —
   * `status()` orqali buni oldindan bilib, UI'da mos ko'rsatish mumkin.
   */
  diagnosisCodes = {
    search: (q: string, system: 'all' | 'icd10' | 'icd11' = 'all', limit = 20) =>
      this.get<
        Array<{
          code_system: 'icd10' | 'icd11';
          code: string;
          title_uz: string | null;
          title_ru: string | null;
          title_en: string | null;
          chapter: string | null;
        }>
      >(
        `/api/v1/diagnosis-codes/search?q=${encodeURIComponent(q)}&system=${system}&limit=${limit}`,
      ),
    /** Har tizimda nechta kod borligi — ICD-11 bo'sh bo'lsa UI shuni bilib ko'rsatadi. */
    status: () =>
      this.get<{
        icd10: { available: boolean; count: number };
        icd11: { available: boolean; count: number };
      }>('/api/v1/diagnosis-codes/status'),
    /** Sevimlilar + oxirgi ishlatganlar — ikkala tizim aralash. */
    my: () =>
      this.get<{
        favorites: Array<{
          code: string;
          code_system: 'icd10' | 'icd11';
          title: string;
          last_used_at: string;
        }>;
        recent: Array<{
          code: string;
          code_system: 'icd10' | 'icd11';
          title: string;
          last_used_at: string;
        }>;
      }>('/api/v1/diagnosis-codes/my'),
    markUsed: (code: string, system: 'icd10' | 'icd11') =>
      this.post<{ ok: true }>(`/api/v1/diagnosis-codes/my/${encodeURIComponent(code)}/use`, {
        code_system: system,
      }),
    toggleFavorite: (code: string, system: 'icd10' | 'icd11') =>
      this.post<{ is_favorite: boolean }>(
        `/api/v1/diagnosis-codes/my/${encodeURIComponent(code)}/favorite`,
        { code_system: system },
      ),
  };

  printers = {
    list: () =>
      this.get<
        Array<{
          id: string;
          name: string;
          connection_type: 'lan' | 'usb' | 'bluetooth';
          ip_address: string | null;
          port: number;
          usb_vendor_id: string | null;
          usb_product_id: string | null;
          bt_mac: string | null;
          bt_name: string | null;
          paper_width_mm: 58 | 80;
          is_default: boolean;
          is_active: boolean;
          location: string | null;
          has_cutter: boolean;
          has_cash_drawer: boolean;
          purpose: 'receipt' | 'queue' | 'report' | 'label';
          preset_key: string | null;
          encoding: 'CP1251' | 'UTF-8' | 'CP866';
        }>
      >('/api/v1/thermal-printers'),
    defaultByPurpose: (purpose: 'receipt' | 'queue' | 'report' | 'label' = 'receipt') =>
      this.get<{
        id: string;
        connection_type: 'lan' | 'usb' | 'bluetooth';
        ip_address: string | null;
        port: number;
        usb_vendor_id: string | null;
        usb_product_id: string | null;
        bt_mac: string | null;
        paper_width_mm: 58 | 80;
        has_cutter: boolean;
        has_cash_drawer: boolean;
        encoding: 'CP1251' | 'UTF-8' | 'CP866';
        purpose: 'receipt' | 'queue' | 'report' | 'label';
      } | null>(`/api/v1/thermal-printers/default?purpose=${purpose}`),
    create: (body: {
      name: string;
      connection_type: 'lan' | 'usb' | 'bluetooth';
      ip_address?: string;
      port?: number;
      usb_vendor_id?: string;
      usb_product_id?: string;
      bt_mac?: string;
      bt_name?: string;
      paper_width_mm?: 58 | 80;
      is_default?: boolean;
      location?: string;
      has_cutter?: boolean;
      has_cash_drawer?: boolean;
      purpose?: 'receipt' | 'queue' | 'report' | 'label';
      preset_key?: string;
      encoding?: 'CP1251' | 'UTF-8' | 'CP866';
    }) => this.post<{ id: string }>('/api/v1/thermal-printers', body),
    update: (id: string, body: Record<string, unknown>) =>
      this.patch<unknown>(`/api/v1/thermal-printers/${id}`, body),
    remove: (id: string) => this.patch<{ ok: true }>(`/api/v1/thermal-printers/${id}/delete`, {}),
    print: (body: {
      printer_id?: string;
      kind: 'queue_ticket' | 'receipt' | 'lab_summary' | 'rx_summary' | 'other';
      reference_id?: string;
      content: {
        header?: string;
        subheader?: string;
        title?: string;
        lines?: Array<{
          text: string;
          align?: 'left' | 'center' | 'right';
          bold?: boolean;
          double?: boolean;
        }>;
        items?: Array<{ name: string; qty?: number; amount?: number }>;
        total_uzs?: number;
        paid_uzs?: number;
        debt_uzs?: number;
        footer?: string;
        cut?: boolean;
      };
    }) =>
      this.post<{ ok: boolean; job_id: string; status: string }>(
        '/api/v1/thermal-printers/print',
        body,
      ),
  };

  // ── Patient portal (mobile app) — SMS OTP auth + public clinic browsing ─────
  // Auth oqimi xodimnikidan farqli: Supabase session emas, maxsus OTP JWT.
  // Token AsyncStorage'da saqlanadi va getAccessToken orqali Bearer sifatida
  // uzatiladi. DEV rejimda (ESKIZ_EMAIL yo'q) requestOtp `dev_code` qaytaradi.
  patient = {
    // M4 — davolanish holati (klinika + statsionar xona) va hamshira chaqirish
    treatmentStatus: () =>
      this.get<{
        treatments: Array<{
          clinic_patient_id: string;
          clinic: {
            id: string;
            name: string;
            logo_url: string | null;
            phone: string | null;
            address: string | null;
          } | null;
          inpatient: {
            stay_id: string;
            admitted_at: string;
            room: { number: string; floor: number | null; name: string | null } | null;
          } | null;
        }>;
      }>('/api/v1/patient/treatment'),
    inpatientNurseCall: (stayId: string, note?: string) =>
      this.post<{ ok: boolean; already: boolean }>('/api/v1/patient/treatment/nurse-call', {
        stay_id: stayId,
        note,
      }),
    requestOtp: (phone: string) =>
      this.post<{ session_id: string; phone: string; expires_in_sec: number; dev_code?: string }>(
        '/api/v1/patient/auth/otp/request',
        { phone },
      ),
    verifyOtp: (phone: string, code: string) =>
      this.post<{
        access_token: string;
        token_type: 'Bearer';
        expires_in_sec: number;
        user: { id: string; phone: string; full_name: string; is_verified: boolean };
      }>('/api/v1/patient/auth/otp/verify', { phone, code }),

    searchClinics: (params?: {
      query?: string;
      city?: string;
      specialty?: string;
      min_rating?: number;
      page?: number;
    }) =>
      this.get<{ data: unknown[]; total: number }>(
        `/api/v1/patient/clinics?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {})
              .filter(([, v]) => v !== undefined && v !== null && v !== '')
              .map(([k, v]) => [k, String(v)]),
          ) as Record<string, string>,
        ).toString()}`,
      ),
    nearbyClinics: (city: string) =>
      this.get<unknown[]>(`/api/v1/patient/clinics/nearby?city=${encodeURIComponent(city)}`),
    getClinic: (slug: string) =>
      this.get<unknown>(`/api/v1/patient/clinics/${encodeURIComponent(slug)}`),
    getSlots: (slug: string, params: { from: string; to: string; doctor_id?: string }) =>
      this.get<unknown[]>(
        `/api/v1/patient/clinics/${encodeURIComponent(slug)}/slots?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params).filter(([, v]) => v !== undefined) as [string, string][],
          ),
        ).toString()}`,
      ),

    getReviews: (slug: string, page = 1) =>
      this.get<unknown>(`/api/v1/patient/clinics/${encodeURIComponent(slug)}/reviews?page=${page}`),
    createReview: (slug: string, body: { rating: number; comment?: string; booking_id?: string }) =>
      this.post<unknown>(`/api/v1/patient/clinics/${encodeURIComponent(slug)}/reviews`, body),
    toggleReviewHelpful: (id: string) =>
      this.post<unknown>(`/api/v1/patient/reviews/${id}/helpful`),

    queueStatus: (bookingId: string) => this.get<unknown>(`/api/v1/patient/queue/${bookingId}`),

    nurseTariffs: (params?: { city?: string; service?: string }) =>
      this.get<unknown[]>(
        `/api/v1/patient/nurse/tariffs?${new URLSearchParams(
          Object.fromEntries(
            Object.entries(params ?? {}).filter(([, v]) => v !== undefined) as [string, string][],
          ),
        ).toString()}`,
      ),

    // Tibbiy ma'lumotlar — bemor telefoni orqali klinika yozuvlariga bog'lanadi
    medicalRecords: () =>
      this.get<{
        patients: Array<{
          id: string;
          full_name: string;
          clinic: { name: string; slug: string; logo_url: string | null } | null;
        }>;
        diagnoses: Array<{
          id: string;
          source: 'treatment_note' | 'prescription';
          patient_name: string | null;
          clinic: { name: string; slug: string; logo_url: string | null } | null;
          doctor_name: string | null;
          diagnosis_code: string | null;
          diagnosis_text: string | null;
          assessment: string | null;
          plan: string | null;
          is_final: boolean;
          occurred_at: string | null;
        }>;
        labs: Array<{
          id: string;
          patient_name: string | null;
          clinic: { name: string; slug: string; logo_url: string | null } | null;
          status: string;
          urgency: string | null;
          occurred_at: string | null;
          items: Array<{
            name: string;
            status: string;
            results: Array<{
              value: string | null;
              unit: string | null;
              reference_range: string | null;
              flag: string | null;
              is_abnormal: boolean | null;
              interpretation: string | null;
            }>;
          }>;
        }>;
        diagnostics: Array<{
          id: string;
          patient_name: string | null;
          clinic: { name: string; slug: string; logo_url: string | null } | null;
          name: string | null;
          status: string;
          occurred_at: string | null;
          results: Array<{ findings: string | null; impression: string | null; is_final: boolean }>;
        }>;
      }>('/api/v1/patient/medical/records'),

    // Navbat so'rovi (slotsiz — klinika tasdiqlaydi)
    requestAppointment: (body: {
      clinic_id: string;
      doctor_id?: string | null;
      preferred_at?: string;
      preferred_note?: string;
      reason?: string;
    }) => this.post<{ id: string; status: string }>('/api/v1/patient/appointments/request', body),
    myAppointments: () =>
      this.get<
        Array<{
          id: string;
          status: 'pending' | 'confirmed' | 'rejected' | 'canceled' | 'completed';
          doctor_id: string | null;
          doctor_name: string | null;
          preferred_at: string | null;
          preferred_note: string | null;
          reason: string | null;
          response_note: string | null;
          scheduled_at: string | null;
          created_at: string;
          clinic: { name: string; slug: string; logo_url: string | null } | null;
        }>
      >('/api/v1/patient/appointments/mine'),
    cancelAppointment: (id: string) =>
      this.post<{ id: string; status: string }>(`/api/v1/patient/appointments/${id}/cancel`),

    listBookings: () => this.get<unknown[]>('/api/v1/patient/bookings'),
    createBooking: (body: { slot_id: string; reason?: string }) =>
      this.post<unknown>('/api/v1/patient/bookings', body),
    cancelBooking: (id: string, reason?: string) =>
      this.post<unknown>(`/api/v1/patient/bookings/${id}/cancel`, { reason }),

    createNurseRequest: (body: {
      clinic_id: string;
      tariff_id?: string;
      service: string;
      requester_name: string;
      requester_phone: string;
      address: string;
      address_notes?: string;
      geo_lat?: number;
      geo_lng?: number;
      preferred_at?: string;
      is_urgent?: boolean;
      notes?: string;
    }) => this.post<{ id: string; status: string }>('/api/v1/patient/nurse/requests', body),
    listMyNurseRequests: () =>
      this.get<
        Array<{
          id: string;
          service: string;
          status: string;
          address: string;
          geo_lat: number | null;
          geo_lng: number | null;
          is_urgent: boolean;
          notes: string | null;
          preferred_at: string | null;
          quoted_price_uzs: number | null;
          estimate_total_uzs: number | null;
          created_at: string;
        }>
      >('/api/v1/patient/nurse/requests/mine'),
  };

  // ── KLINIKA: bemorlardan kelgan navbat so'rovlari (appointment_requests) ────
  clinicAppointments = {
    list: (status?: string) =>
      this.get<
        Array<{
          id: string;
          status: 'pending' | 'confirmed' | 'rejected' | 'canceled' | 'completed';
          doctor_id: string | null;
          doctor_name: string | null;
          patient_name_snapshot: string;
          patient_phone_snapshot: string;
          preferred_at: string | null;
          preferred_note: string | null;
          reason: string | null;
          response_note: string | null;
          scheduled_at: string | null;
          created_at: string;
        }>
      >(`/api/v1/clinic/appointment-requests${status ? `?status=${status}` : ''}`),
    respond: (
      id: string,
      body: { action: 'confirm' | 'reject'; scheduled_at?: string; response_note?: string },
    ) =>
      this.patch<{ id: string; status: string }>(
        `/api/v1/clinic/appointment-requests/${id}/respond`,
        body,
      ),
  };

  // ── HAMSHIRA (self): biriktirilgan uy chaqiruvlari (nurse-portal) ──────────
  nursePortal = {
    myStatus: () => this.get<unknown>('/api/v1/nurse-portal/me'),
    myProfile: () =>
      this.get<{
        id: string;
        full_name: string | null;
        email: string | null;
        phone: string | null;
        photo_url: string | null;
        role: string;
        position: string | null;
        specialization: string | null;
        education_level: string | null;
        clinic_id: string | null;
        clinic: { id: string; name: string; city: string | null; logo_url: string | null } | null;
      }>('/api/v1/nurse-portal/me/profile'),
    tasks: (status?: string) =>
      this.get<
        Array<{
          id: string;
          service: string;
          status: string;
          requester_name: string;
          requester_phone: string;
          address: string;
          address_notes: string | null;
          geo_lat: number | null;
          geo_lng: number | null;
          is_urgent: boolean;
          notes: string | null;
          preferred_at: string | null;
          quoted_price_uzs: number | null;
          sessions_per_day: number | null;
          days_count: number | null;
          created_at: string;
          clinic?: { name: string } | null;
        }>
      >(`/api/v1/nurse-portal/tasks${status ? `?status=${status}` : ''}`),
    startTask: (id: string) => this.patch<unknown>(`/api/v1/nurse-portal/tasks/${id}/start`),
    completeTask: (id: string, body?: { notes?: string; proof_image_url?: string }) =>
      this.patch<unknown>(`/api/v1/nurse-portal/tasks/${id}/complete`, body ?? {}),
    taskMessages: (id: string) =>
      this.get<Array<{ id: string; sender_kind: string; body: string | null; created_at: string }>>(
        `/api/v1/nurse-portal/tasks/${id}/messages`,
      ),
    sendTaskMessage: (id: string, body: { body: string }) =>
      this.post<unknown>(`/api/v1/nurse-portal/tasks/${id}/messages`, body),
  };

  // Bemor roziligi (informed consent) — shablon + imzolangan hujjat
  consents = {
    templates: () =>
      this.get<{
        templates: ConsentTemplate[];
        placeholders: Array<{ key: string; desc: string }>;
      }>('/api/v1/consents/templates'),
    createTemplate: (body: {
      code: ConsentCode;
      lang?: 'uz' | 'ru';
      title: string;
      body: string;
    }) => this.post<ConsentTemplate>('/api/v1/consents/templates', body),
    updateTemplate: (id: string, body: { title?: string; body?: string; is_active?: boolean }) =>
      this.patch<ConsentTemplate>(`/api/v1/consents/templates/${id}`, body),

    list: (params?: { patient_id?: string; status?: ConsentStatus }) =>
      this.get<PatientConsent[]>(
        `/api/v1/consents?${new URLSearchParams(params as Record<string, string>).toString()}`,
      ),
    get: (id: string) => this.get<PatientConsent>(`/api/v1/consents/${id}`),
    // Yaratish = chop etish uchun matnni snapshot bilan muzlatish.
    create: (body: {
      patient_id: string;
      code: ConsentCode;
      lang?: 'uz' | 'ru';
      stay_id?: string | null;
      dental_plan_id?: string | null;
      appointment_id?: string | null;
      doctor_id?: string | null;
      doctor_name?: string | null;
      procedure?: string | null;
      signer_name?: string | null;
      signer_relation?: ConsentSigner;
    }) => this.post<PatientConsent>('/api/v1/consents', body),
    sign: (
      id: string,
      body: {
        signer_name?: string | null;
        signer_relation?: ConsentSigner;
        storage_path?: string | null;
        file_name?: string | null;
        mime_type?: string | null;
        size_bytes?: number | null;
        notes?: string | null;
      },
    ) => this.patch<PatientConsent>(`/api/v1/consents/${id}/sign`, body),
    refuse: (id: string, body: { notes?: string | null }) =>
      this.patch<PatientConsent>(`/api/v1/consents/${id}/refuse`, body),
    revoke: (id: string, body: { reason: string }) =>
      this.patch<PatientConsent>(`/api/v1/consents/${id}/revoke`, body),
  };

  // AI qabulxona + navbat dvigateli (telefon / Telegram / qabulxona)
  aiReception = {
    overview: () => this.get<AiReceptionOverview>('/api/v1/ai-reception/settings'),
    saveSettings: (body: AiReceptionSettingsPatch) =>
      this.put<AiReceptionSettings>('/api/v1/ai-reception/settings', body),

    lines: () => this.get<AiPhoneLine[]>('/api/v1/ai-reception/lines'),
    createLine: (body: {
      line_key: string;
      phone_number?: string | null;
      forwarded_from?: string | null;
      label?: string | null;
    }) => this.post<AiPhoneLine>('/api/v1/ai-reception/lines', body),
    updateLine: (
      id: string,
      body: Partial<Pick<AiPhoneLine, 'phone_number' | 'forwarded_from' | 'label' | 'is_active'>>,
    ) => this.patch<AiPhoneLine>(`/api/v1/ai-reception/lines/${id}`, body),
    deleteLine: (id: string) => this.delete<{ ok: true }>(`/api/v1/ai-reception/lines/${id}`),

    doctors: () => this.get<BookingDoctor[]>('/api/v1/ai-reception/doctors'),
    saveDoctor: (staffId: string, body: BookingDoctorPatch) =>
      this.put<BookingDoctor>(`/api/v1/ai-reception/doctors/${staffId}`, body),
    addTimeOff: (
      staffId: string,
      body: { starts_at: string; ends_at: string; reason?: string | null },
    ) =>
      this.post<{
        time_off: BookingTimeOff;
        affected_appointments: Array<{
          id: string;
          scheduled_at: string;
          patient_name: string | null;
        }>;
      }>(`/api/v1/ai-reception/doctors/${staffId}/time-off`, body),
    removeTimeOff: (id: string) => this.delete<{ ok: true }>(`/api/v1/ai-reception/time-off/${id}`),

    slots: (params: { staff_id: string; from?: string; days?: number }) => {
      const qs = new URLSearchParams({ staff_id: params.staff_id });
      if (params.from) qs.set('from', params.from);
      if (params.days) qs.set('days', String(params.days));
      return this.get<{
        doctor: { staff_id: string; full_name: string; slot_minutes: number };
        slots: BookingSlot[];
      }>(`/api/v1/ai-reception/slots?${qs.toString()}`);
    },
    book: (body: {
      staff_id: string;
      starts_at: string;
      patient_id?: string;
      patient?: { full_name: string; phone: string };
      reason?: string;
      call_id?: string;
    }) =>
      this.post<{
        appointment_id: string;
        patient_id: string;
        patient_name: string;
        starts_at: string;
        doctor_name: string;
        new_patient: boolean;
      }>('/api/v1/ai-reception/book', body),
    upcoming: (params?: { from?: string; to?: string; source?: string }) => {
      const qs = new URLSearchParams();
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      if (params?.source) qs.set('source', params.source);
      return this.get<BookedAppointment[]>(`/api/v1/ai-reception/upcoming?${qs.toString()}`);
    },
    cancelAppointment: (id: string, reason?: string) =>
      this.post<{ ok: true }>(`/api/v1/ai-reception/appointments/${id}/cancel`, { reason }),

    calls: (params?: {
      filter?: 'all' | 'callback' | 'booked';
      channel?: 'phone' | 'telegram';
      from?: string;
      to?: string;
      page?: number;
    }) => {
      const qs = new URLSearchParams();
      if (params?.filter && params.filter !== 'all') qs.set('filter', params.filter);
      if (params?.channel) qs.set('channel', params.channel);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      qs.set('page', String(params?.page ?? 1));
      return this.get<{ items: AiCallListItem[]; total: number; page: number; pageSize: number }>(
        `/api/v1/ai-reception/calls?${qs.toString()}`,
      );
    },
    call: (id: string) => this.get<AiCallDetail>(`/api/v1/ai-reception/calls/${id}`),
    callbackDone: (id: string, note?: string) =>
      this.post<{ ok: true }>(`/api/v1/ai-reception/calls/${id}/callback-done`, { note }),
    stats: (params?: { from?: string; to?: string }) => {
      const qs = new URLSearchParams();
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      return this.get<AiCallStats>(`/api/v1/ai-reception/stats?${qs.toString()}`);
    },

    simulateStart: (body?: { caller_phone?: string | null }) =>
      this.post<{ call_id: string; greeting: string }>(
        '/api/v1/ai-reception/simulate/start',
        body ?? {},
      ),
    simulateTurn: (body: { call_id: string; text: string }) =>
      this.post<AiBrainReply>('/api/v1/ai-reception/simulate/turn', body),

    // Super admin
    adminGet: (clinicId: string) =>
      this.get<AdminAiReception>(`/api/v1/admin/tenants/${clinicId}/ai-reception`),
    adminSet: (clinicId: string, body: { ai_allowed?: boolean; monthly_call_limit?: number }) =>
      this.put<AiReceptionSettings>(`/api/v1/admin/tenants/${clinicId}/ai-reception`, body),
  };

  // Bulutli ATS: klinika IP-telefoniyasi, ichki raqamlar, softfon, qo'ng'iroqlar jurnali
  telephony = {
    settings: () => this.get<PbxSettingsOverview>('/api/v1/telephony/settings'),
    saveSettings: (body: PbxTenantInput) => this.put<PbxTenant>('/api/v1/telephony/settings', body),

    createExtension: (body: {
      label: string;
      ext?: string | null;
      profile_id?: string | null;
      in_ring_group?: boolean;
      can_call_out?: boolean;
    }) => this.post<{ id: string; ext: string }>('/api/v1/telephony/extensions', body),
    updateExtension: (
      id: string,
      body: {
        label?: string;
        profile_id?: string | null;
        in_ring_group?: boolean;
        can_call_out?: boolean;
        is_active?: boolean;
      },
    ) => this.patch<{ ok: true }>(`/api/v1/telephony/extensions/${id}`, body),
    resetExtensionPassword: (id: string) =>
      this.post<{ ok: true }>(`/api/v1/telephony/extensions/${id}/reset-password`, {}),
    deleteExtension: (id: string) =>
      this.delete<{ ok: true }>(`/api/v1/telephony/extensions/${id}`),
    extensionCredentials: (id: string) =>
      this.get<PbxExtensionCredentials>(`/api/v1/telephony/extensions/${id}/credentials`),

    me: () => this.get<PbxSoftphoneAccount>('/api/v1/telephony/me'),
    directory: () => this.get<PbxDirectoryEntry[]>('/api/v1/telephony/directory'),
    lookup: (phone: string) =>
      this.get<PbxLookupResult>(`/api/v1/telephony/lookup?phone=${encodeURIComponent(phone)}`),

    calls: (params?: {
      filter?: 'all' | 'missed' | 'in' | 'out';
      from?: string;
      to?: string;
      page?: number;
    }) => {
      const qs = new URLSearchParams();
      if (params?.filter && params.filter !== 'all') qs.set('filter', params.filter);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      qs.set('page', String(params?.page ?? 1));
      return this.get<{ items: PbxCallListItem[]; total: number; page: number; pageSize: number }>(
        `/api/v1/telephony/calls?${qs.toString()}`,
      );
    },
    recordingUrl: (id: string) =>
      this.get<{ url: string | null }>(`/api/v1/telephony/calls/${id}/recording`),
    callbackDone: (id: string) =>
      this.post<{ ok: true }>(`/api/v1/telephony/calls/${id}/callback-done`, {}),

    // Super admin
    adminGet: (clinicId: string) =>
      this.get<PbxAdminOverview>(`/api/v1/admin/tenants/${clinicId}/telephony`),
  };
}

export function createClient(opts: ClaryApiClientOptions) {
  return new ClaryApiClient(opts);
}
