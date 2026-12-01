import { describe, expect, it } from 'vitest';

import {
  addMonthsIso,
  comparisonRange,
  currentCycleToDate,
  cycleRange,
  fmtIsoRange,
  presetToRange,
} from './period';

describe('presetToRange', () => {
  const today = '2026-12-02';
  it('kunlik / haftalik / oylik', () => {
    expect(presetToRange('today', today)).toEqual({ from: today, to: today });
    expect(presetToRange('yesterday', today)).toEqual({ from: '2026-12-01', to: '2026-12-01' });
    expect(presetToRange('week', today)).toEqual({ from: '2026-11-26', to: today });
    expect(presetToRange('month', today)).toEqual({ from: '2026-12-01', to: today });
    expect(presetToRange('prev_month', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetToRange('year', today)).toEqual({ from: '2026-01-01', to: today });
  });

  it('moliyaviy oy: yopilgan va joriy', () => {
    expect(presetToRange('cycle', today, 10)).toEqual({ from: '2026-10-11', to: '2026-11-10' });
    expect(presetToRange('cycle_current', today, 10)).toEqual({ from: '2026-11-11', to: today });
    // Yopish kunining o'zida joriy sikl shu kun bilan tugaydi.
    expect(currentCycleToDate(10, '2026-12-10')).toEqual({ from: '2026-11-11', to: '2026-12-10' });
    expect(currentCycleToDate(10, '2026-12-11')).toEqual({ from: '2026-12-11', to: '2026-12-11' });
  });
});

describe('comparisonRange', () => {
  it('bitta kun ↔ o‘tgan haftaning shu kuni', () => {
    expect(comparisonRange({ from: '2026-12-02', to: '2026-12-02' }, 'today')).toEqual({
      from: '2026-11-25',
      to: '2026-11-25',
    });
  });

  it('7 kun ↔ oldingi 7 kun', () => {
    expect(comparisonRange({ from: '2026-11-26', to: '2026-12-02' }, 'week')).toEqual({
      from: '2026-11-19',
      to: '2026-11-25',
    });
  });

  it('shu oy ↔ o‘tgan oyning xuddi shu kunlari (ilgari 29–30.11 edi)', () => {
    expect(comparisonRange({ from: '2026-12-01', to: '2026-12-02' }, 'month')).toEqual({
      from: '2026-11-01',
      to: '2026-11-02',
    });
    // 31-mart → fevral oxiri.
    expect(comparisonRange({ from: '2026-03-01', to: '2026-03-31' }, 'month')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
  });

  it('to‘liq oy ↔ to‘liq o‘tgan oy', () => {
    expect(comparisonRange({ from: '2026-11-01', to: '2026-11-30' }, 'prev_month')).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
    });
  });

  it('joriy moliyaviy oy ↔ o‘tgan siklning shuncha kuni', () => {
    expect(comparisonRange({ from: '2026-11-11', to: '2026-12-02' }, 'cycle_current', 10)).toEqual({
      from: '2026-10-11',
      to: '2026-11-01',
    });
  });

  it('yopilgan moliyaviy oy ↔ undan oldingi sikl (kun soni emas, sikl)', () => {
    const c = cycleRange(10, '2026-12-02');
    expect(c).toEqual({ from: '2026-10-11', to: '2026-11-10' });
    expect(comparisonRange(c, 'cycle', 10)).toEqual({ from: '2026-09-11', to: '2026-10-10' });
    // Yopish kuni 28: fevral bilan chegarada.
    expect(comparisonRange({ from: '2026-03-01', to: '2026-03-28' }, 'cycle', 28)).toEqual({
      from: '2026-01-29',
      to: '2026-02-28',
    });
  });

  it('yil boshidan ↔ o‘tgan yilning shu sanalari', () => {
    expect(comparisonRange({ from: '2026-01-01', to: '2026-12-02' }, 'year')).toEqual({
      from: '2025-01-01',
      to: '2025-12-02',
    });
  });

  it('preset berilmasa sanalardan taxmin qilinadi', () => {
    expect(comparisonRange({ from: '2026-12-01', to: '2026-12-02' })).toEqual({
      from: '2026-11-01',
      to: '2026-11-02',
    });
    expect(comparisonRange({ from: '2026-11-05', to: '2026-11-14' })).toEqual({
      from: '2026-10-26',
      to: '2026-11-04',
    });
  });
});

describe('formatlash', () => {
  it('addMonthsIso oy oxirini qisadi', () => {
    expect(addMonthsIso('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonthsIso('2024-03-31', -1)).toBe('2024-02-29');
  });
  it('fmtIsoRange', () => {
    expect(fmtIsoRange({ from: '2026-11-01', to: '2026-11-30' })).toBe('01.11 — 30.11.2026');
    expect(fmtIsoRange({ from: '2026-12-02', to: '2026-12-02' })).toBe('02.12.2026');
    expect(fmtIsoRange({ from: '2025-12-11', to: '2026-01-10' })).toBe('11.12.2025 — 10.01.2026');
  });
});
