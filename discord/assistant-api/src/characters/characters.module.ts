import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GuildsModule } from '../guilds/guilds.module';
import { McpToolRegistryModule } from '../mcp/mcp-tool-registry';
import { CharacterActionsService } from './character-actions.service';
import { CharacterBioController } from './character-bio.controller';
import { CharacterBioService } from './character-bio.service';
import { CharacterNotesController } from './character-notes.controller';
import { CharacterNotesService } from './character-notes.service';
import { CharacterShortLinksService } from './character-short-links.service';
import { GuildAttributesController } from './guild-attributes.controller';
import { GuildAttributesService } from './guild-attributes.service';
import { CharactersAdminController } from './characters-admin.controller';
import { CharactersCommand } from './characters.command';
import { CharactersMcpTools } from './characters-mcp-tools';
import { CharactersService } from './characters.service';

@Module({
  imports: [AuthModule, GuildsModule, McpToolRegistryModule],
  controllers: [
    CharactersAdminController,
    CharacterBioController,
    CharacterNotesController,
    GuildAttributesController,
  ],
  providers: [
    CharactersService,
    CharacterActionsService,
    CharactersMcpTools,
    CharactersCommand,
    CharacterBioService,
    CharacterNotesService,
    CharacterShortLinksService,
    GuildAttributesService,
  ],
  // CharactersService for "Verify with Battle.net" (src/battlenet), which marks a character
  // verified, and both for Discord's "Add a character" when signing up (src/signup). Short links
  // for main.ts, which redirects them before the website's pages.
  exports: [CharactersService, CharacterShortLinksService, GuildAttributesService],
})
export class CharactersModule {}
