import { Module } from '@nestjs/common';
import { ArmorySnapshotService } from './armory-snapshot.service';
import { ArmorySyncService } from './armory-sync.service';
import { ArmoryService } from './armory.service';

/** The armory itself and its background sync, for the API and the worker alike. */
@Module({
  providers: [ArmoryService, ArmorySnapshotService, ArmorySyncService],
  exports: [ArmoryService, ArmorySnapshotService, ArmorySyncService],
})
export class ArmoryCoreModule {}
