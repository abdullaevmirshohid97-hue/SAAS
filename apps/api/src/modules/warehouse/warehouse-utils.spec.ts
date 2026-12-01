import { describe, expect, it } from 'vitest';

import {
  isWarehouseBaseHost,
  quotePostgresIdentifier,
  skladCorsOrigin,
  expandLocationRange,
  markingKey,
  warehouseCodeFromName,
  warehouseDatabaseNames,
  warehouseHostname,
} from './warehouse-utils';

function allowed(check: ReturnType<typeof skladCorsOrigin>, origin: string | undefined) {
  let result: boolean | undefined;
  check(origin, (_err, allow) => {
    result = allow;
  });
  return result;
}

describe('Sklad asosiy domeni', () => {
  it('faqat asosiy domen (va lokal) — kompaniya subdomeni emas', () => {
    expect(isWarehouseBaseHost('sklad.clary.uz', 'sklad.clary.uz')).toBe(true);
    expect(isWarehouseBaseHost('SKLAD.clary.uz:443', 'sklad.clary.uz')).toBe(true);
    expect(isWarehouseBaseHost('localhost', 'sklad.clary.uz')).toBe(true);
    expect(isWarehouseBaseHost('acme.sklad.clary.uz', 'sklad.clary.uz')).toBe(false);
    expect(isWarehouseBaseHost('sklad.clary.uz.evil.com', 'sklad.clary.uz')).toBe(false);
    expect(isWarehouseBaseHost('', 'sklad.clary.uz')).toBe(false);
  });
});

describe('Sklad CORS', () => {
  const prod = skladCorsOrigin('sklad.clary.uz', '', true);

  it('allows Super Admin, the base domain and tenant subdomains', () => {
    expect(allowed(prod, 'https://admin.clary.uz')).toBe(true);
    expect(allowed(prod, 'https://sklad.clary.uz')).toBe(true);
    expect(allowed(prod, 'https://company-01.sklad.clary.uz')).toBe(true);
    expect(allowed(prod, undefined)).toBe(true);
  });

  it('rejects look-alike domains (dots are escaped)', () => {
    expect(allowed(prod, 'https://a-skladxclary.uz')).toBe(false);
    expect(allowed(prod, 'https://company.skladxclary.uz')).toBe(false);
    expect(allowed(prod, 'https://company.sklad.clary.uz.evil.com')).toBe(false);
    expect(allowed(prod, 'http://company.sklad.clary.uz')).toBe(false);
    expect(allowed(prod, 'https://a.b.sklad.clary.uz')).toBe(false);
  });

  it('allows localhost only outside production, and extra origins from env', () => {
    expect(allowed(prod, 'http://localhost:5180')).toBe(false);
    expect(allowed(skladCorsOrigin('sklad.clary.uz', '', false), 'http://localhost:5180')).toBe(
      true,
    );
    const extra = skladCorsOrigin('sklad.clary.uz', 'https://x.example, https://y.example', true);
    expect(allowed(extra, 'https://y.example')).toBe(true);
  });
});

describe('warehouse tenant utilities', () => {
  it('builds a tenant hostname under the configured warehouse base domain', () => {
    expect(warehouseHostname('company-01', 'sklad.clary.uz')).toBe('company-01.sklad.clary.uz');
  });

  it('rejects malformed slugs and hostnames', () => {
    expect(() => warehouseHostname('../clinic', 'sklad.clary.uz')).toThrow();
    expect(() => warehouseHostname('admin', 'sklad.clary.uz')).toThrow();
    expect(() => warehouseHostname('company', 'not a domain')).toThrow();
  });

  it('generates deterministic database identifiers from a tenant UUID', () => {
    expect(warehouseDatabaseNames('12345678-1234-1234-1234-123456789abc')).toEqual({
      databaseName: 'clary_wh_12345678123412341234123456789abc',
      databaseRole: 'clary_role_12345678123412341234123456789abc',
    });
  });

  it('quotes PostgreSQL identifiers safely', () => {
    expect(quotePostgresIdentifier('tenant"name')).toBe('"tenant""name"');
    expect(() => quotePostgresIdentifier('bad\0name')).toThrow();
  });
});

describe('provisioning queue policy', () => {
  it('backoff ikki baravar oshadi va 15 daqiqadan oshmaydi', async () => {
    const { provisioningBackoffMs } = await import('./warehouse-utils');
    expect(provisioningBackoffMs(1)).toBe(15_000);
    expect(provisioningBackoffMs(2)).toBe(30_000);
    expect(provisioningBackoffMs(3)).toBe(60_000);
    expect(provisioningBackoffMs(20)).toBe(15 * 60_000);
    expect(provisioningBackoffMs(0)).toBe(15_000);
  });

  it('oxirgi urinishgacha PENDING, keyin FAILED', async () => {
    const { provisioningFailureState, WAREHOUSE_MAX_ATTEMPTS } = await import('./warehouse-utils');
    expect(provisioningFailureState(1)).toBe('PENDING');
    expect(provisioningFailureState(WAREHOUSE_MAX_ATTEMPTS - 1)).toBe('PENDING');
    expect(provisioningFailureState(WAREHOUSE_MAX_ATTEMPTS)).toBe('FAILED');
  });

  it('log matnidan ulanish satri va parol olib tashlanadi', async () => {
    const { redactInfraError } = await import('./warehouse-utils');
    const msg = redactInfraError(
      new Error(
        "connect failed postgresql://clary_role_x:S3cr3t@db.internal:5432/x; ALTER ROLE r PASSWORD 'abc' password=hunter2",
      ),
    );
    expect(msg).not.toContain('S3cr3t');
    expect(msg).not.toContain('abc');
    expect(msg).not.toContain('hunter2');
    expect(msg).toContain('[redacted]');
  });
});

describe('Sklad 2.2 yordamchilari', () => {
  const GS = '\u001d';
  it('markingKey: DataMatrix → GTIN+seriya kaliti (GS bilan ham, GS siz ham)', () => {
    const crypto = `91EE10${GS}92${'A'.repeat(44)}`;
    const withGs = `010478008747003821SERIAL0000001${GS}${crypto}`;
    const k = markingKey(withGs)!;
    expect(k.code).toBe('010478008747003821SERIAL0000001');
    expect(k.gtin).toBe('04780087470038');
    expect(k.serial).toBe('SERIAL0000001');
    // GS'siz kelgan o'sha kod — bir xil kalit (kripto qismi kalitga kirmaydi)
    const noGs = `010478008747003821SERIAL000000191EE1092${'A'.repeat(44)}`;
    expect(markingKey(noGs)!.code).toBe('010478008747003821SERIAL0000001');
    // oddiy EAN — markirovka emas
    expect(markingKey('4780087470038')).toBeNull();
    expect(markingKey('123')).toBeNull();
  });

  it('warehouseCodeFromName: lotin/kirill, belgilar', () => {
    expect(warehouseCodeFromName('Asosiy ombor')).toBe('ASOSIY-OMBOR');
    expect(warehouseCodeFromName("Do'kon №2")).toBe('DOKON-2');
    expect(warehouseCodeFromName('Склад Чиланзар')).toBe('SKLAD-CHILANZAR');
    expect(warehouseCodeFromName('   ')).toBe('OMBOR');
  });

  it('expandLocationRange: A1-A3, nol bilan, diapazonsiz', () => {
    expect(expandLocationRange('A1-A3')).toEqual(['A1', 'A2', 'A3']);
    expect(expandLocationRange('b01-b03')).toEqual(['B01', 'B02', 'B03']);
    expect(expandLocationRange('C-1 – 2')).toEqual(['C-1', 'C-2']);
    expect(expandLocationRange('Muzlatkich')).toEqual(['MUZLATKICH']);
    expect(expandLocationRange('A1-A900')).toEqual([]);
  });
});
