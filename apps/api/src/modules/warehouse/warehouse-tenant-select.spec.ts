import { describe, expect, it, vi } from 'vitest';

import { WarehouseMembershipGuard } from './warehouse-membership.guard';
import { WarehouseService } from './warehouse.service';

// So'rov konteksti (AsyncLocalStorage) — test uchun qat'iy foydalanuvchi (vi.mock yuqoriga ko'tariladi).
vi.mock('../../common/context/request-context', () => ({
  getContext: () => ({ userId: 'user-1' }),
}));

function fakeExecution(req: Record<string, unknown>) {
  return { switchToHttp: () => ({ getRequest: () => req }) } as never;
}

describe('Sklad: kompaniya tanlash (asosiy domen + X-Sklad-Tenant)', () => {
  it('guard sarlavhadagi slugni kichik harfda servisga uzatadi', async () => {
    const svc = {
      tenantContextFromRequest: vi.fn().mockResolvedValue({ tenant: {}, membership: {} }),
    };
    const guard = new WarehouseMembershipGuard(svc as never);
    const req = { hostname: 'sklad.clary.uz', headers: { 'x-sklad-tenant': ' ACME ' } };
    await expect(guard.canActivate(fakeExecution(req))).resolves.toBe(true);
    expect(svc.tenantContextFromRequest).toHaveBeenCalledWith('sklad.clary.uz', 'user-1', 'acme');
  });

  it('asosiy domenda slug bo‘yicha, subdomenda esa FAQAT Host bo‘yicha aniqlanadi', async () => {
    const svc = new WarehouseService({} as never);
    const bySlug = vi
      .spyOn(svc, 'resolveTenantBySlug')
      .mockResolvedValue({ id: 't-slug', name: 'A', slug: 'acme', status: 'ACTIVE' });
    const byHost = vi
      .spyOn(svc, 'resolveTenantByHost')
      .mockResolvedValue({ id: 't-host', name: 'B', slug: 'beta', status: 'ACTIVE' });
    const member = vi
      .spyOn(svc, 'assertMembership')
      .mockResolvedValue({ role: 'warehouse_owner', status: 'ACTIVE' });

    const a = await svc.tenantContextFromRequest('sklad.clary.uz', 'user-1', 'acme');
    expect(a.tenant.id).toBe('t-slug');
    expect(member).toHaveBeenLastCalledWith('t-slug', 'user-1');

    // Subdomenda sarlavha E'TIBORGA OLINMAYDI — boshqa kompaniyaga "sakrab" bo'lmaydi.
    const b = await svc.tenantContextFromRequest('beta.sklad.clary.uz', 'user-1', 'acme');
    expect(b.tenant.id).toBe('t-host');
    expect(bySlug).toHaveBeenCalledTimes(1);
    expect(byHost).toHaveBeenCalledTimes(1);
  });

  it('a’zolik tekshiruvi har doim bajariladi (sarlavha begona kompaniyani ochmaydi)', async () => {
    const svc = new WarehouseService({} as never);
    vi.spyOn(svc, 'resolveTenantBySlug').mockResolvedValue({
      id: 't-other',
      name: 'Other',
      slug: 'other',
      status: 'ACTIVE',
    });
    vi.spyOn(svc, 'assertMembership').mockRejectedValue(new Error('No active membership'));
    await expect(svc.tenantContextFromRequest('sklad.clary.uz', 'user-1', 'other')).rejects.toThrow(
      'No active membership',
    );
  });

  it('noto‘g‘ri slug — bazaga borilmaydi', async () => {
    const svc = new WarehouseService({
      admin: () => {
        throw new Error('bazaga bordi');
      },
    } as never);
    await expect(svc.resolveTenantBySlug('../clinic')).rejects.toThrow('not found');
  });
});
