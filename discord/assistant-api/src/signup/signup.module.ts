import { Module } from '@nestjs/common';
import { ArmoryModule } from '../armory/armory.module';
import { AuthModule } from '../auth/auth.module';
import { CharactersModule } from '../characters/characters.module';
import { SignupAccessService } from './signup-access.service';
import { SignupAssignmentsService } from './signup-assignments.service';
import { SignupCoreModule } from './signup-core.module';
import { SignupEntriesService } from './signup-entries.service';
import { SignupJoinService } from './signup-join.service';
import { SignupSignOffService } from './signup-sign-off.service';
import { SignupRemindersService } from './signup-reminders.service';
import { McpToolRegistryModule } from '../mcp/mcp-tool-registry';
import { PluginsCoreModule } from '../plugins/plugins-core.module';
import { SignupMcpTools } from './signup-mcp-tools';
import { SignupUserEventsService } from './signup-user-events.service';
import { SignupCommand } from './signup.command';
import { SignupController } from './signup.controller';
import { LootController } from './loot/loot.controller';

/**
 * Event sign-ups (like Raid-Helper): `/create-event` and the sign-up post's buttons in Discord,
 * and `/api/guilds/:guildId/signup/...` for the backoffice. Self-contained on purpose — its own
 * tables (prisma/signup.prisma), its own folder here and in the backoffice — so it can be taken
 * out on its own; see "Removing the sign-up feature" in the README.
 */
@Module({
  // Characters and the armory are for "Add a character" in Discord (SignupJoinService): sign-ups
  // use them, nothing there uses sign-ups, so the feature still comes out in one piece.
  imports: [
    AuthModule,
    SignupCoreModule,
    PluginsCoreModule,
    McpToolRegistryModule,
    CharactersModule,
    ArmoryModule,
  ],
  controllers: [SignupController, LootController],
  providers: [
    SignupAccessService,
    SignupEntriesService,
    SignupJoinService,
    SignupAssignmentsService,
    SignupSignOffService,
    SignupRemindersService,
    SignupCommand,
    SignupUserEventsService,
    SignupMcpTools,
  ],
})
export class SignupModule {}
