import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { McpToolRegistryModule } from '../mcp/mcp-tool-registry';
import { ArmoryCoreModule } from './armory-core.module';
import { ArmoryEquipmentService } from './armory-equipment.service';
import { ArmoryLookupService } from './armory-lookup.service';
import { ArmoryMcpTools } from './armory-mcp-tools';
import { ArmoryRosterService } from './armory-roster.service';
import { ArmoryController } from './armory.controller';
import { CharacterEquipmentController } from './character-equipment.controller';
import { GuildRecipeTooltipController } from './guild-recipe-tooltip.controller';
import { RecipeTooltipService } from './recipe-tooltip.service';

@Module({
  imports: [AuthModule, ArmoryCoreModule, McpToolRegistryModule],
  controllers: [ArmoryController, CharacterEquipmentController, GuildRecipeTooltipController],
  providers: [
    ArmoryLookupService,
    ArmoryRosterService,
    ArmoryMcpTools,
    ArmoryEquipmentService,
    RecipeTooltipService,
  ],
  // ArmoryLookupService for Discord's "Add a character" when signing up (src/signup), and both for
  // guild applications (src/applications).
  exports: [ArmoryCoreModule, ArmoryEquipmentService, ArmoryLookupService],
})
export class ArmoryModule {}
