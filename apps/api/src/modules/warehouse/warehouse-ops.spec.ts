import { describe, expect, it } from 'vitest';

import {
  hasWarehouseRole,
  insufficientLines,
  ledgerRowsFor,
  movementSign,
  MovementSchema,
  saleNumber,
} from './warehouse-ops';

const W1 = '11111111-1111-1111-1111-111111111111';
const W2 = '22222222-2222-2222-2222-222222222222';
const P1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const P2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

describe('Sklad rollari', () => {
  it('daraja: ko‘ruvchi < operator < menejer < admin < ega', () => {
    expect(hasWarehouseRole('warehouse_owner', 'warehouse_admin')).toBe(true);
    expect(hasWarehouseRole('warehouse_operator', 'warehouse_operator')).toBe(true);
    expect(hasWarehouseRole('warehouse_operator', 'warehouse_manager')).toBe(false);
    expect(hasWarehouseRole('warehouse_viewer', 'warehouse_operator')).toBe(false);
    expect(hasWarehouseRole('clinic_admin', 'warehouse_viewer')).toBe(false);
  });
});

describe('harakatlar', () => {
  it('ishora: kirim +, chiqim −', () => {
    expect(movementSign('receipt')).toBe(1);
    expect(movementSign('transfer_in')).toBe(1);
    expect(movementSign('adjustment_in')).toBe(1);
    expect(movementSign('issue')).toBe(-1);
    expect(movementSign('sale')).toBe(-1);
    expect(movementSign('transfer_out')).toBe(-1);
  });

  it('ko‘chirish — chiqim + kirim, qabul qiluvchi ombor shart', () => {
    const m = MovementSchema.parse({
      kind: 'transfer',
      warehouse_id: W1,
      to_warehouse_id: W2,
      lines: [{ product_id: P1, quantity: 3 }],
    });
    expect(ledgerRowsFor(m)).toEqual([
      {
        warehouse_id: W1,
        product_id: P1,
        movement_type: 'transfer_out',
        quantity: 3,
        unit_cost: 0,
      },
      { warehouse_id: W2, product_id: P1, movement_type: 'transfer_in', quantity: 3, unit_cost: 0 },
    ]);
    expect(
      MovementSchema.safeParse({
        kind: 'transfer',
        warehouse_id: W1,
        lines: [{ product_id: P1, quantity: 1 }],
      }).success,
    ).toBe(false);
    expect(
      MovementSchema.safeParse({
        kind: 'transfer',
        warehouse_id: W1,
        to_warehouse_id: W1,
        lines: [{ product_id: P1, quantity: 1 }],
      }).success,
    ).toBe(false);
  });

  it('bir mahsulot bir hujjatda ikki marta — rad', () => {
    expect(
      MovementSchema.safeParse({
        kind: 'receipt',
        warehouse_id: W1,
        lines: [
          { product_id: P1, quantity: 1 },
          { product_id: P1, quantity: 2 },
        ],
      }).success,
    ).toBe(false);
  });

  it('chiqim qoldiqdan oshsa — qaysi mahsulot va qancha', () => {
    const rows = [
      { warehouse_id: W1, product_id: P1, movement_type: 'issue', quantity: 5 },
      { warehouse_id: W1, product_id: P2, movement_type: 'issue', quantity: 1 },
      { warehouse_id: W2, product_id: P1, movement_type: 'receipt', quantity: 100 },
    ];
    const have = new Map([
      [`${W1}:${P1}`, 4],
      [`${W1}:${P2}`, 1],
    ]);
    expect(insufficientLines(rows, have)).toEqual([
      { product_id: P1, warehouse_id: W1, need: 5, have: 4 },
    ]);
  });
});

describe('sotuv raqami', () => {
  it('S-YYMMDD-XXXXX', () => {
    expect(saleNumber(new Date('2026-11-29T10:00:00Z'), 0)).toBe('S-261129-00000');
    expect(saleNumber(new Date('2026-11-29T10:00:00Z'), 0.5)).toMatch(/^S-261129-[0-9A-Z]{5}$/);
  });
});
