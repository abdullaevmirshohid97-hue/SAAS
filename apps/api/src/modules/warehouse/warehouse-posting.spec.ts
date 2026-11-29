import { describe, expect, it } from 'vitest';

import { CheckoutInput, DocumentInput, ProductPatch } from './warehouse-inputs';
import {
  agingBuckets,
  allocateFefo,
  applyMovement,
  classifyAbc,
  classifyXyz,
  distributeExtraCost,
  docTotals,
  formatDocNumber,
  movementSign,
  nameSimilarity,
  receiptUnitCost,
  settle,
  suggestReorder,
  tashkentToday,
} from './warehouse-posting';
import {
  controlRoleToCode,
  codeToControlRole,
  PERMISSION_KEYS,
  resolveAccess,
} from './warehouse-rbac';
import { SettingsPatchSchema, settingsFrom } from './warehouse-settings';

const U = '11111111-1111-4111-8111-111111111111';

describe('o‘rtacha tannarx (trigger formulasi)', () => {
  it('kirim: og‘irlikdagi o‘rtacha', () => {
    let s = { qty: 0, avg: 0 };
    s = applyMovement(s, 'receipt', 10, 100);
    s = applyMovement(s, 'receipt', 30, 200);
    expect(s).toEqual({ qty: 40, avg: 175 });
  });
  it('chiqim o‘rtachada — o‘rtacha o‘zgarmaydi; storno kirimni o‘z narxida olib tashlaydi', () => {
    let s = { qty: 40, avg: 175 };
    s = applyMovement(s, 'sale', 5, 175);
    expect(s).toEqual({ qty: 35, avg: 175 });
    s = applyMovement({ qty: 40, avg: 175 }, 'reversal_out', 30, 200);
    expect(s).toEqual({ qty: 10, avg: 100 });
  });
  it('manfiy qoldiq — xato; nolga tushsa o‘rtacha saqlanadi', () => {
    expect(() => applyMovement({ qty: 1, avg: 5 }, 'issue', 2, 5)).toThrow('INSUFFICIENT_STOCK');
    expect(applyMovement({ qty: 2, avg: 5 }, 'issue', 2, 5)).toEqual({ qty: 0, avg: 5 });
  });
  it('ishora', () => {
    expect(movementSign('reversal_in')).toBe(1);
    expect(movementSign('reversal_out')).toBe(-1);
    expect(movementSign('adjustment_out')).toBe(-1);
  });
});

describe('FEFO', () => {
  const lots = [
    { lot_id: 'late', qty: 5, expiry_date: '2030-01-01' },
    { lot_id: 'soon', qty: 3, expiry_date: '2027-01-01' },
    { lot_id: 'none', qty: 2, expiry_date: null },
    { lot_id: 'old', qty: 4, expiry_date: '2020-01-01' },
  ];
  it('muddati yaqini birinchi, muddati o‘tgan o‘tkazib yuboriladi', () => {
    const r = allocateFefo(lots, 9, { today: '2026-11-30' });
    expect(r.alloc).toEqual([
      { lot_id: 'soon', qty: 3 },
      { lot_id: 'late', qty: 5 },
      { lot_id: 'none', qty: 1 },
    ]);
    expect(r.short).toBe(0);
    expect(r.expiredSkipped).toBe(4);
  });
  it('hisobdan chiqarishda muddati o‘tgan ham olinadi', () => {
    const r = allocateFefo(lots, 4, { today: '2026-11-30', allowExpired: true });
    expect(r.alloc).toEqual([{ lot_id: 'old', qty: 4 }]);
  });
  it('yetmasa — short', () => {
    expect(allocateFefo(lots, 100, { today: '2026-11-30' }).short).toBe(90);
  });
});

describe('summalar va to‘lov', () => {
  it('hujjat jami chegirma bilan', () => {
    expect(
      docTotals([
        { quantity: 3, price: 250, discount: 50 },
        { quantity: 1, price: 0.1 },
      ]),
    ).toEqual({
      subtotal: 750.1,
      discount_total: 50,
      total: 700.1,
    });
  });
  it('qo‘shimcha xarajat taqsimoti — jami aynan teng', () => {
    const r = distributeExtraCost([100, 200, 300], 100);
    expect(r.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
    expect(r).toEqual([16.67, 33.33, 50]);
  });
  it('kirim birlik tannarxi: kurs + transport', () => {
    expect(receiptUnitCost(10, 2, 0, 12800, 1000)).toBe(25700);
  });
  it('qaytim faqat naqddan; karta ortiqcha — xato', () => {
    expect(settle(950, [{ amount: 1000, cash: true }])).toEqual({ paid: 950, change: 50, debt: 0 });
    expect(settle(950, [{ amount: 500, cash: false }])).toEqual({
      paid: 500,
      change: 0,
      debt: 450,
    });
    expect(() => settle(100, [{ amount: 150, cash: false }])).toThrow();
    expect(
      settle(100, [
        { amount: 60, cash: false },
        { amount: 50, cash: true },
      ]),
    ).toEqual({
      paid: 100,
      change: 10,
      debt: 0,
    });
  });
  it('hujjat raqami', () => {
    expect(formatDocNumber('KR', 2026, 42)).toBe('KR-2026-000042');
  });
});

describe('qarz yoshi (FIFO)', () => {
  it('to‘lov eng eski qarzni yopadi', () => {
    const r = agingBuckets(
      [
        { date: '2026-07-01', amount: 100 },
        { date: '2026-11-25', amount: 50 },
        { date: '2026-11-26', amount: -80 },
      ],
      '2026-11-30',
    );
    expect(r).toMatchObject({ balance: 70, current: 50, d90: 20 });
  });
  it('oldindan to‘lov — manfiy qoldiq', () => {
    expect(agingBuckets([{ date: '2026-11-01', amount: -30 }], '2026-11-30').balance).toBe(-30);
  });
});

describe('aqlli qatlam', () => {
  it('min-max', () => {
    expect(
      suggestReorder({ available: 4, avgDaily: 0, leadDays: 7, safetyDays: 3, min: 5, max: 20 }),
    ).toMatchObject({
      reorder: true,
      qty: 16,
    });
  });
  it('ROP: kunlik sotuvdan', () => {
    const r = suggestReorder({ available: 20, avgDaily: 3, leadDays: 7, safetyDays: 3 });
    expect(r.rop).toBe(30);
    expect(r.qty).toBe(40);
    expect(
      suggestReorder({ available: 100, avgDaily: 3, leadDays: 7, safetyDays: 3 }).reorder,
    ).toBe(false);
  });
  it('ABC va XYZ', () => {
    const abc = classifyAbc([
      { id: 'a', value: 800 },
      { id: 'b', value: 150 },
      { id: 'c', value: 50 },
      { id: 'z', value: 0 },
    ]);
    expect([abc.get('a'), abc.get('b'), abc.get('c'), abc.get('z')]).toEqual(['A', 'B', 'C', 'C']);
    expect(classifyXyz([10, 10, 11, 9])).toBe('X');
    expect(classifyXyz([0, 0, 30, 0])).toBe('Z');
  });
  it('o‘xshash nom', () => {
    expect(nameSimilarity('Shakar 1 kg', 'shakar 1kg')).toBeGreaterThan(0.6);
    expect(nameSimilarity('Shakar', 'Guruch')).toBeLessThan(0.3);
  });
  it('Toshkent sanasi', () => {
    expect(tashkentToday(new Date('2026-11-30T20:00:00Z'))).toBe('2026-12-01');
  });
});

describe('RBAC', () => {
  it('ega — hamma ruxsat, rol berilgan bo‘lsa ham', () => {
    const r = resolveAccess('warehouse_owner', {
      id: U,
      code: 'cashier',
      name: 'K',
      is_system: true,
      permissions: [],
      max_discount_pct: 0,
    });
    expect(r.permissions.length).toBe(PERMISSION_KEYS.length);
    expect(r.isOwner).toBe(true);
  });
  it('maxsus rol — faqat ma’lum ruxsatlar', () => {
    const r = resolveAccess('warehouse_operator', {
      id: U,
      code: 'x',
      name: 'X',
      is_system: false,
      permissions: ['pos.sell', 'nomaʼlum.ruxsat'],
      max_discount_pct: '7.5',
    });
    expect(r.permissions).toEqual(['pos.sell']);
    expect(r.maxDiscountPct).toBe(7.5);
  });
  it('rol berilmagan — control-plane rolidan', () => {
    expect(resolveAccess('warehouse_viewer', null).permissions).not.toContain('pos.sell');
    expect(resolveAccess('warehouse_operator', null).permissions).toContain('pos.sell');
    expect(controlRoleToCode('nomaʼlum')).toBe('viewer');
    expect(codeToControlRole('cashier')).toBe('warehouse_operator');
  });
});

describe('kirish ma’lumotlari', () => {
  it('ko‘chirish — qabul qiluvchi ombor shart va boshqa bo‘lsin', () => {
    expect(
      DocumentInput.safeParse({
        doc_type: 'transfer',
        warehouse_id: U,
        lines: [{ product_id: U, quantity: 1 }],
      }).success,
    ).toBe(false);
    expect(
      DocumentInput.safeParse({
        doc_type: 'transfer',
        warehouse_id: U,
        to_warehouse_id: U,
        lines: [{ product_id: U, quantity: 1 }],
      }).success,
    ).toBe(false);
  });
  it('inventarizatsiyada 0 miqdor mumkin, boshqa hujjatda — yo‘q', () => {
    expect(
      DocumentInput.safeParse({
        doc_type: 'count',
        warehouse_id: U,
        lines: [{ product_id: U, quantity: 0 }],
      }).success,
    ).toBe(true);
    expect(
      DocumentInput.safeParse({
        doc_type: 'issue',
        warehouse_id: U,
        lines: [{ product_id: U, quantity: 0 }],
      }).success,
    ).toBe(false);
  });
  it('USD hujjatda kurs shart', () => {
    expect(
      DocumentInput.safeParse({
        doc_type: 'receipt',
        currency: 'USD',
        warehouse_id: U,
        lines: [{ product_id: U, quantity: 1 }],
      }).success,
    ).toBe(false);
  });
  it('PATCH narxni 0 qilib yubormaydi (standart qiymat yo‘q)', () => {
    expect(ProductPatch.parse({ name: 'A' })).toEqual({ name: 'A' });
    expect(SettingsPatchSchema.parse({ vat_rate: 15 })).toEqual({ vat_rate: 15 });
  });
  it('sozlama buzilgan maydonni e’tiborsiz qoldiradi', () => {
    const s = settingsFrom({ vat_rate: 'xato', usd_rate: 12900 });
    expect(s.vat_rate).toBe(12);
    expect(s.usd_rate).toBe(12900);
  });
  it('POS: bo‘sh savat — rad', () => {
    expect(
      CheckoutInput.safeParse({ idempotency_key: 'abcdefgh', warehouse_id: U, lines: [] }).success,
    ).toBe(false);
  });
});
