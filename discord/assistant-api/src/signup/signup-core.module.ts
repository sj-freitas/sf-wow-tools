import { Module } from '@nestjs/common';
import { PluginsCoreModule } from '../plugins/plugins-core.module';
import { LootSystemPlugin } from './loot/loot-system.plugin';
import { LootService } from './loot/loot.service';
import { RecurringEventPlugin } from './recurring-event.plugin';
import { SignupEventsService } from './signup-events.service';
import { SignupSchedulerService } from './signup-scheduler.service';

/**
 * What the background worker needs of event sign-ups: only the database and the bot. It also adds
 * the Recurring Event and Loot System plugin kinds, so both the API (Plugins tab) and the worker
 * (runs) know them.
 */
@Module({
  imports: [PluginsCoreModule],
  providers: [
    SignupEventsService,
    SignupSchedulerService,
    RecurringEventPlugin,
    LootService,
    LootSystemPlugin,
  ],
  exports: [SignupEventsService, SignupSchedulerService, LootService],
})
export class SignupCoreModule {}
