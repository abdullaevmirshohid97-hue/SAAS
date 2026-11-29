import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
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
