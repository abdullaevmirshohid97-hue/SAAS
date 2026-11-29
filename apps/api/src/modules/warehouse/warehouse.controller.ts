import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { WarehouseMembershipGuard, type WarehouseRequest } from './warehouse-membership.guard';
import { WarehouseDataService } from './warehouse-data.service';
import { hasWarehouseRole, MovementSchema, type WarehouseRole } from './warehouse-ops';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_SLUG_PATTERN } from './warehouse-utils';

const CreateWarehouseSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    slug: z.string().trim().min(1).max(60).regex(WAREHOUSE_SLUG_PATTERN),
    // Egasi: CLARY akkaunti ID si YOKI email (super admin uchun qulay).
    owner_user_id: z.string().uuid().optional(),
    owner_email: z.string().trim().email().optional(),
    plan_code: z.string().trim().min(1).max(40).optional(),
  })
  .refine((v) => !!v.owner_user_id || !!v.owner_email, {
    message: 'Egasining email yoki ID si kerak',
    path: ['owner_email'],
  });

/** Super Admin — `sklad.clary.uz/api/v1/admin/warehouses` (admin.clary.uz chaqiradi). */
@ApiTags('warehouse-admin')
@Controller({ path: 'admin/warehouses', version: '1' })
@UseGuards(SuperAdminGuard)
export class WarehouseAdminController {
  constructor(private readonly warehouse: WarehouseService) {}

  @Get()
  list() {
    return this.warehouse.listTenants();
  }

  @Post(':id/retry')
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.warehouse.retryProvisioning(id);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.warehouse.getTenant(id);
  }

  @Post()
  async create(@CurrentUser() user: { userId: string | null }, @Body() body: unknown) {
    if (!user.userId) throw new ForbiddenException('Authenticated Super Admin required');
    const input = CreateWarehouseSchema.parse(body);
    const ownerId = await this.warehouse.resolveOwnerId(input);
    return this.warehouse.createTenant(
      { name: input.name, slug: input.slug, owner_user_id: ownerId, plan_code: input.plan_code },
      user.userId,
    );
  }
}

/** sklad.clary.uz — kirgan foydalanuvchining kompaniyalari (tanlash ekrani). */
@ApiTags('warehouse')
@Controller({ path: 'sklad', version: '1' })
export class SkladAccountController {
  constructor(private readonly warehouse: WarehouseService) {}

  @Get('companies')
  companies(@CurrentUser() user: { userId: string | null }) {
    if (!user.userId) throw new ForbiddenException();
    return this.warehouse.listMyCompanies(user.userId);
  }
}

/** Kompaniya xodimlari — `<slug>.sklad.clary.uz/api/v1/warehouse/*`. */
@ApiTags('warehouse')
@Controller({ path: 'warehouse', version: '1' })
@UseGuards(WarehouseMembershipGuard)
export class WarehouseController {
  constructor(private readonly data: WarehouseDataService) {}

  @Get('context')
  context(@Req() req: WarehouseRequest) {
    const resolved = req.warehouse!;
    return { tenant: resolved.tenant, role: resolved.membership.role };
  }

  // --- C3 MVP: kompaniya ishi. Rol: ko'ruvchi < operator < menejer < admin < ega.
  private need(req: WarehouseRequest, min: WarehouseRole) {
    const role = req.warehouse!.membership.role;
    if (!hasWarehouseRole(role, min)) {
      throw new ForbiddenException({
        error: 'WAREHOUSE_ROLE',
        message: `Bu amal uchun huquq yetarli emas (kerak: ${min.replace('warehouse_', '')})`,
      });
    }
    return req.warehouse!.tenant.id;
  }

  @Get('products')
  products(@Req() req: WarehouseRequest, @Query('q') q?: string) {
    return this.data.listProducts(this.need(req, 'warehouse_viewer'), q);
  }

  @Post('products')
  createProduct(
    @Req() req: WarehouseRequest,
    @CurrentUser() u: { userId: string | null },
    @Body() body: unknown,
  ) {
    return this.data.createProduct(this.need(req, 'warehouse_manager'), u.userId!, body);
  }

  @Patch('products/:id')
  updateProduct(
    @Req() req: WarehouseRequest,
    @CurrentUser() u: { userId: string | null },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.data.updateProduct(this.need(req, 'warehouse_manager'), u.userId!, id, body);
  }

  @Get('warehouses')
  warehouses(@Req() req: WarehouseRequest) {
    return this.data.listWarehouses(this.need(req, 'warehouse_viewer'));
  }

  @Post('warehouses')
  createWarehouse(
    @Req() req: WarehouseRequest,
    @CurrentUser() u: { userId: string | null },
    @Body() body: unknown,
  ) {
    return this.data.createWarehouse(this.need(req, 'warehouse_admin'), u.userId!, body);
  }

  @Get('stock')
  stock(@Req() req: WarehouseRequest, @Query('warehouse_id') warehouseId?: string) {
    const wid = warehouseId && /^[0-9a-f-]{36}$/i.test(warehouseId) ? warehouseId : undefined;
    return this.data.balances(this.need(req, 'warehouse_viewer'), wid);
  }

  @Get('movements')
  movements(@Req() req: WarehouseRequest, @Query('limit') limit?: string) {
    return this.data.movements(this.need(req, 'warehouse_viewer'), Number(limit) || 200);
  }

  @Post('movements')
  createMovement(
    @Req() req: WarehouseRequest,
    @CurrentUser() u: { userId: string | null },
    @Body() body: unknown,
  ) {
    const m = MovementSchema.parse(body);
    // Tuzatish (inventarizatsiya) — menejer; kirim/chiqim/ko'chirish — operator.
    const min: WarehouseRole = m.kind.startsWith('adjustment')
      ? 'warehouse_manager'
      : 'warehouse_operator';
    return this.data.createMovement(this.need(req, min), u.userId!, m);
  }

  @Post('sales')
  createSale(
    @Req() req: WarehouseRequest,
    @CurrentUser() u: { userId: string | null },
    @Body() body: unknown,
  ) {
    return this.data.createSale(this.need(req, 'warehouse_operator'), u.userId!, body);
  }
}
