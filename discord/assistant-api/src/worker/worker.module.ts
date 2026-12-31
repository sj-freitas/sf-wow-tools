import { Module } from '@nestjs/common';
import { ApplicationsCoreModule } from '../applications/applications-core.module';
import { ArmoryCoreModule } from '../armory/armory-core.module';
import { HoneypotCoreModule } from '../honeypot/honeypot-core.module';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { PluginsCoreModule } from '../plugins/plugins-core.module';
import { ProfessionsCoreModule } from '../professions/professions-core.module';
import { SignupCoreModule } from '../signup/signup-core.module';
import { TasksCoreModule } from '../tasks/tasks-core.module';
import { WorkerService } from './worker.service';

@Module({
  imports: [
    TasksCoreModule,
    HoneypotCoreModule,
    SignupCoreModule,
    PluginsCoreModule,
    ProfessionsCoreModule,
    MaintenanceModule,
    ArmoryCoreModule,
    ApplicationsCoreModule,
  ],
  providers: [WorkerService],
  exports: [WorkerService],
})
export class WorkerModule {}
