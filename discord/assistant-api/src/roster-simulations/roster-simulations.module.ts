import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { RosterSimulationsController } from './roster-simulations.controller';
import { RosterSimulationsService } from './roster-simulations.service';

/**
 * Roster Simulator: raid setups with nobody signing up, shown among the guild's plugins. It keeps
 * its own data and API, like Honeypot, so the plugin kinds (which are scheduled jobs) don't list
 * it and the backoffice needs no new navigation for it.
 */
@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [RosterSimulationsController],
  providers: [RosterSimulationsService],
  exports: [RosterSimulationsService],
})
export class RosterSimulationsModule {}
