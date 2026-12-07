import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ArmoryEquipmentService, type CharacterEquipmentDto } from './armory-equipment.service';

/** A character's gear on its own page: anyone, logged in or not, like the rest of the page. */
@Controller('characters')
export class CharacterEquipmentController {
  constructor(private readonly equipment: ArmoryEquipmentService) {}

  @Get(':characterId/equipment')
  find(@Param('characterId', ParseUUIDPipe) characterId: string): Promise<CharacterEquipmentDto> {
    return this.equipment.forCharacter(characterId);
  }
}
