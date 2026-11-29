import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { getContext } from '../../common/context/request-context';
import { WarehouseService } from './warehouse.service';

export type WarehouseRequestContext = Awaited<
  ReturnType<WarehouseService['tenantContextFromRequest']>
>;
export type WarehouseRequest = Request & { warehouse?: WarehouseRequestContext };

/** Asosiy domenda (sklad.clary.uz) kompaniya shu sarlavhada keladi (slug). */
export const TENANT_HEADER = 'x-sklad-tenant';

/**
 * Kompaniya → foydalanuvchi a'zoligi. Kompaniya ikki yo'l bilan aniqlanadi:
 *   • subdomen (Host): <slug>.sklad.clary.uz;
 *   • asosiy domen (sklad.clary.uz) + `X-Sklad-Tenant: <slug>` — har kompaniyaga
 *     alohida DNS/sertifikat kerak bo'lmasin (ahost.uz wildcard'ni qabul qilmaydi).
 * Ikkalasida ham a'zolik serverda tekshiriladi — sarlavhani soxtalashtirish
 * begona kompaniyani ochmaydi. Natija so'rovga yoziladi (controller qayta so'ramaydi).
 */
@Injectable()
export class WarehouseMembershipGuard implements CanActivate {
  constructor(private readonly warehouse: WarehouseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<WarehouseRequest>();
    const raw = request.headers[TENANT_HEADER];
    const slug = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase() || null;
    request.warehouse = await this.warehouse.tenantContextFromRequest(
      request.hostname,
      getContext().userId,
      slug,
    );
    return true;
  }
}
