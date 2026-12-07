import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ArmoryEquipmentService, type CharacterEquipmentDto } from './armory-equipment.service';
import { RecipeTooltipService, type RecipeTooltipDto } from './recipe-tooltip.service';

/**
 * A character's gear on its own page, and its recipes' tooltips: anyone, logged in or not, like
 * the rest of the page.
 */
@Controller('characters')
export class CharacterEquipmentController {
  constructor(
    private readonly equipment: ArmoryEquipmentService,
    private readonly recipes: RecipeTooltipService,
  ) {}

  @Get(':characterId/equipment')
  find(@Param('characterId', ParseUUIDPipe) characterId: string): Promise<CharacterEquipmentDto> {
    return this.equipment.forCharacter(characterId);
  }

  /** One of its recipes (`spell`, or `item` when the game only gave the item made). */
  @Get(':characterId/recipes/:kind/:id')
  recipe(
    @Param('characterId', ParseUUIDPipe) characterId: string,
    @Param('kind') kind: string,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<RecipeTooltipDto> {
    if ((kind !== 'spell' && kind !== 'item') || id <= 0) {
      throw new BadRequestException('A recipe is a spell or an item, by its id.');
    }
    return this.recipes.forCharacter(characterId, kind, id);
  }
}
