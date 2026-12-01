import { Module } from '@nestjs/common';

import { SupabaseService } from '../../common/services/supabase.service';

import { PatientsController } from './patients.controller';
import { PatientsService } from './patients.service';
import { PatientRegistryService } from './patient-registry.service';
import { PatientAppAccessService } from './patient-app-access.service';
import { PatientMergeService } from './patient-merge.service';

@Module({
  controllers: [PatientsController],
  providers: [
    PatientsService,
    PatientRegistryService,
    PatientAppAccessService,
    PatientMergeService,
    SupabaseService,
  ],
})
export class PatientsModule {}
