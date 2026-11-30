import { Module } from '@nestjs/common';

import { SupabaseService } from '../../common/services/supabase.service';
import { WarehouseAccessService } from './warehouse-access';
import { WarehouseAdminService } from './warehouse-admin.service';
import { WarehouseApiController } from './warehouse-api.controller';
import { WarehouseCatalogService } from './warehouse-catalog.service';
import { WarehouseAdminController, SkladAccountController } from './warehouse.controller';
import { WarehouseTenantDb } from './warehouse-db';
import { WarehouseDigestWorker } from './warehouse-digest.worker';
import { WarehouseDocumentsService } from './warehouse-documents.service';
import { WarehouseMediaService } from './warehouse-media';
import { WarehouseMediaController } from './warehouse-media.controller';
import { WarehouseMembershipGuard } from './warehouse-membership.guard';
import { WarehouseMoneyService } from './warehouse-money.service';
import { WarehouseReportsService } from './warehouse-reports.service';
import { WarehouseSettingsService } from './warehouse-settings';
import { WarehouseService } from './warehouse.service';
import { WarehouseProvisioningWorker } from './warehouse.worker';

/**
 * CLARY Sklad moduli. FAQAT SkladAppModule (sklad-main.ts, alohida pm2 jarayoni)
 * import qiladi — CLARY Clinic AppModule'ga QO'SHILMAYDI.
 */
@Module({
  controllers: [
    WarehouseAdminController,
    SkladAccountController,
    WarehouseApiController,
    WarehouseMediaController,
  ],
  providers: [
    WarehouseMediaService,
    SupabaseService,
    WarehouseService,
    WarehouseTenantDb,
    WarehouseSettingsService,
    WarehouseAccessService,
    WarehouseDocumentsService,
    WarehouseCatalogService,
    WarehouseMoneyService,
    WarehouseReportsService,
    WarehouseAdminService,
    WarehouseMembershipGuard,
    WarehouseProvisioningWorker,
    WarehouseDigestWorker,
  ],
  exports: [WarehouseService],
})
export class WarehouseModule {}
