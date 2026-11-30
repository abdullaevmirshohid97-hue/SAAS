// =============================================================================
// CLARY Sklad — RBAC (rol → ruxsatlar). Sof modul, testlanadi.
// =============================================================================
// • Ruxsatlar katalogi KODDA (bir joyda) — UI ham shu ro'yxatni oladi.
// • Tizim rollari (owner, admin, manager, ...) ruxsatlari ham KODDA: yangi
//   ruxsat qo'shilsa, eski kompaniyalarga migratsiyasiz yetadi. Bazada faqat
//   rol yozuvi (id/kod/nom) — xodimga biriktirish uchun.
// • Maxsus (custom) rollar ruxsatlari bazada (roles.permissions).
// • Control-plane a'zoligidagi rol (warehouse_owner ... warehouse_viewer) —
//   standart rol: xodimga alohida rol berilmagan bo'lsa shu ishlatiladi.
//   Ega (warehouse_owner) har doim HAMMA ruxsatga ega (o'zini qulflab qo'ymaydi).
// =============================================================================

export const PERMISSIONS = [
  // Umumiy
  { key: 'dashboard.view', group: 'Umumiy', label: 'Bosh sahifani ko‘rish' },
  { key: 'audit.view', group: 'Umumiy', label: 'Audit jurnalini ko‘rish' },
  // Ombor
  { key: 'stock.view', group: 'Ombor', label: 'Qoldiqni ko‘rish' },
  { key: 'stock.value', group: 'Ombor', label: 'Tannarx va summani ko‘rish' },
  { key: 'docs.view', group: 'Ombor', label: 'Hujjatlar jurnalini ko‘rish' },
  { key: 'docs.receipt', group: 'Ombor', label: 'Kirim (yetkazib beruvchidan)' },
  { key: 'docs.issue', group: 'Ombor', label: 'Hisobdan chiqarish' },
  { key: 'docs.transfer', group: 'Ombor', label: 'Omborlararo ko‘chirish' },
  { key: 'docs.return_out', group: 'Ombor', label: 'Yetkazib beruvchiga qaytarish' },
  { key: 'docs.count', group: 'Ombor', label: 'Inventarizatsiya' },
  { key: 'docs.opening', group: 'Ombor', label: 'Boshlang‘ich qoldiq' },
  { key: 'docs.cancel', group: 'Ombor', label: 'Hujjatni bekor qilish (storno)' },
  { key: 'warehouses.manage', group: 'Ombor', label: 'Omborlarni boshqarish' },
  // Katalog
  { key: 'products.view', group: 'Katalog', label: 'Mahsulotlarni ko‘rish' },
  { key: 'products.manage', group: 'Katalog', label: 'Mahsulot qo‘shish/tahrirlash, narxlar' },
  { key: 'products.photo', group: 'Katalog', label: 'Mahsulot suratini qo‘shish' },
  { key: 'products.import', group: 'Katalog', label: 'Excel import' },
  // Sotuv
  { key: 'pos.sell', group: 'Sotuv', label: 'Kassada sotish' },
  { key: 'pos.discount', group: 'Sotuv', label: 'Chegirma berish (rol limiti bilan)' },
  { key: 'pos.price_edit', group: 'Sotuv', label: 'Narxni qo‘lda o‘zgartirish' },
  { key: 'pos.below_cost', group: 'Sotuv', label: 'Tannarxdan past sotish' },
  { key: 'pos.credit', group: 'Sotuv', label: 'Qarzga sotish' },
  { key: 'pos.return', group: 'Sotuv', label: 'Vozvrat (qaytarib olish)' },
  { key: 'sales.orders', group: 'Sotuv', label: 'Ulgurji buyurtma (band qilish)' },
  { key: 'sales.view_all', group: 'Sotuv', label: 'Barcha sotuvlarni ko‘rish' },
  { key: 'shifts.manage', group: 'Sotuv', label: 'Smena ochish/yopish' },
  // Pul
  { key: 'parties.view', group: 'Kontragentlar', label: 'Xaridor/yetkazib beruvchini ko‘rish' },
  {
    key: 'parties.manage',
    group: 'Kontragentlar',
    label: 'Xaridor/yetkazib beruvchini boshqarish',
  },
  { key: 'cash.view', group: 'Pul', label: 'Kassa va to‘lovlarni ko‘rish' },
  { key: 'cash.manage', group: 'Pul', label: 'To‘lov, xarajat, inkasatsiya' },
  { key: 'reports.view', group: 'Hisobot', label: 'Hisobotlar' },
  { key: 'reports.profit', group: 'Hisobot', label: 'Foyda hisobotlari' },
  // Boshqaruv
  { key: 'users.manage', group: 'Boshqaruv', label: 'Xodimlar va rollar' },
  { key: 'devices.manage', group: 'Boshqaruv', label: 'Qurilmalar va printerlar' },
  { key: 'settings.manage', group: 'Boshqaruv', label: 'Kompaniya sozlamalari' },
  { key: 'period.close', group: 'Boshqaruv', label: 'Davrni yopish' },
] as const;

export type Permission = (typeof PERMISSIONS)[number]['key'];
export const PERMISSION_KEYS: readonly Permission[] = PERMISSIONS.map((p) => p.key);
const KEYSET = new Set<string>(PERMISSION_KEYS);

export function isPermission(k: string): k is Permission {
  return KEYSET.has(k);
}

const ALL = [...PERMISSION_KEYS];
const without = (...xs: Permission[]) => ALL.filter((p) => !xs.includes(p));

const STOREKEEPER: Permission[] = [
  'dashboard.view',
  'stock.view',
  'docs.view',
  'docs.receipt',
  'docs.issue',
  'docs.transfer',
  'docs.return_out',
  'docs.count',
  'docs.opening',
  'products.view',
  // Kirimda mahsulotni suratga olib qo'yish — omborchining kundalik ishi.
  'products.photo',
  'parties.view',
];
const CASHIER: Permission[] = [
  'dashboard.view',
  'stock.view',
  'products.view',
  'parties.view',
  'pos.sell',
  'pos.discount',
  'pos.return',
  'shifts.manage',
];

export type SystemRole = {
  code: string;
  name: string;
  description: string;
  permissions: readonly Permission[];
  max_discount_pct: number;
};

/** Tizim rollari. Kod = control-plane rolidagi "warehouse_" dan keyingi qism (5 tasi). */
export const SYSTEM_ROLES: readonly SystemRole[] = [
  {
    code: 'owner',
    name: 'Ega',
    description: 'Hamma narsa',
    permissions: ALL,
    max_discount_pct: 100,
  },
  {
    code: 'admin',
    name: 'Administrator',
    description: 'Hamma narsa (egalikni o‘tkazishdan tashqari)',
    permissions: ALL,
    max_discount_pct: 100,
  },
  {
    code: 'manager',
    name: 'Menejer',
    description: 'Savdo, ombor, pul va hisobotlar; xodim/sozlama/davr yopishsiz',
    permissions: without('users.manage', 'settings.manage', 'period.close'),
    max_discount_pct: 30,
  },
  {
    code: 'operator',
    name: 'Operator',
    description: 'Omborchi + kassir',
    permissions: [...new Set<Permission>([...STOREKEEPER, ...CASHIER])],
    max_discount_pct: 5,
  },
  {
    code: 'storekeeper',
    name: 'Omborchi',
    description: 'Kirim, chiqim, ko‘chirish, inventarizatsiya',
    permissions: STOREKEEPER,
    max_discount_pct: 0,
  },
  {
    code: 'cashier',
    name: 'Kassir',
    description: 'Kassada sotish, vozvrat, smena',
    permissions: CASHIER,
    max_discount_pct: 5,
  },
  {
    code: 'accountant',
    name: 'Buxgalter',
    description: 'Pul, kontragentlar, hisobotlar (sotuvsiz)',
    permissions: [
      'dashboard.view',
      'audit.view',
      'stock.view',
      'stock.value',
      'docs.view',
      'products.view',
      'parties.view',
      'parties.manage',
      'cash.view',
      'cash.manage',
      'reports.view',
      'reports.profit',
    ],
    max_discount_pct: 0,
  },
  {
    code: 'viewer',
    name: 'Kuzatuvchi',
    description: 'Faqat ko‘rish',
    permissions: [
      'dashboard.view',
      'stock.view',
      'docs.view',
      'products.view',
      'parties.view',
      'reports.view',
    ],
    max_discount_pct: 0,
  },
];

export const SYSTEM_ROLE_BY_CODE = new Map(SYSTEM_ROLES.map((r) => [r.code, r]));

/** Control-plane roli (warehouse_manager) → tizim roli kodi (manager). */
export function controlRoleToCode(controlRole: string): string {
  const code = controlRole.replace(/^warehouse_/, '');
  return SYSTEM_ROLE_BY_CODE.has(code) ? code : 'viewer';
}

/** Tenant roli → control-plane a'zoligiga yoziladigan (5 tadan biri) rol. */
export function codeToControlRole(code: string): string {
  if (['owner', 'admin', 'manager', 'operator', 'viewer'].includes(code))
    return `warehouse_${code}`;
  if (code === 'accountant') return 'warehouse_manager';
  return 'warehouse_operator';
}

export type RoleRow = {
  id: string;
  code: string;
  name: string;
  is_system: boolean;
  permissions: string[] | null;
  max_discount_pct: string | number | null;
};

export type ResolvedAccess = {
  roleCode: string;
  roleName: string;
  permissions: Permission[];
  maxDiscountPct: number;
  isOwner: boolean;
};

/**
 * Samarali ruxsatlar. Ega — har doim hammasi. Xodimga rol biriktirilgan bo'lsa
 * (tizim yoki maxsus) — shu rol; aks holda control-plane rolidan.
 */
export function resolveAccess(controlRole: string, assigned: RoleRow | null): ResolvedAccess {
  if (controlRole === 'warehouse_owner') {
    return {
      roleCode: 'owner',
      roleName: 'Ega',
      permissions: [...ALL],
      maxDiscountPct: 100,
      isOwner: true,
    };
  }
  if (assigned) {
    const sys = assigned.is_system ? SYSTEM_ROLE_BY_CODE.get(assigned.code) : undefined;
    if (sys) {
      return {
        roleCode: sys.code,
        roleName: assigned.name || sys.name,
        permissions: [...sys.permissions],
        maxDiscountPct: sys.max_discount_pct,
        isOwner: false,
      };
    }
    if (!assigned.is_system) {
      return {
        roleCode: assigned.code,
        roleName: assigned.name,
        permissions: (assigned.permissions ?? []).filter(isPermission),
        maxDiscountPct: clampPct(Number(assigned.max_discount_pct ?? 0)),
        isOwner: false,
      };
    }
  }
  const sys = SYSTEM_ROLE_BY_CODE.get(controlRoleToCode(controlRole))!;
  return {
    roleCode: sys.code,
    roleName: sys.name,
    permissions: [...sys.permissions],
    maxDiscountPct: sys.max_discount_pct,
    isOwner: false,
  };
}

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

/** Hujjat turi → kerakli ruxsat. */
export const DOC_PERMISSION: Record<string, Permission> = {
  receipt: 'docs.receipt',
  issue: 'docs.issue',
  transfer: 'docs.transfer',
  return_out: 'docs.return_out',
  count: 'docs.count',
  opening: 'docs.opening',
  sale: 'sales.orders',
  return_in: 'pos.return',
};
