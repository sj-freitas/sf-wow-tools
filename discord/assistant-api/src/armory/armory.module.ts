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
import { RecipeTooltipService } from './recipe-tooltip.service';

@Module({
  imports: [AuthModule, ArmoryCoreModule, McpToolRegistryModule],
  controllers: [ArmoryController, CharacterEquipmentController],
  providers: [
    ArmoryLookupService,
    ArmoryRosterService,
    ArmoryMcpTools,
    ArmoryEquipmentService,
    RecipeTooltipService,
  ],
  exports: [ArmoryCoreModule],
})
export class ArmoryModule {}
