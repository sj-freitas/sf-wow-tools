import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { RecipeTooltipService, type RecipeTooltipDto } from './recipe-tooltip.service';

/**
 * A recipe's tooltip on a guild's Professions page (logged in, like the page). Its data is the game's
 * and Wowhead's, nothing of the guild's but its game version and region.
 */
@Controller('guilds/:guildId')
@UseGuards(AuthGuard)
export class GuildRecipeTooltipController {
  constructor(private readonly recipes: RecipeTooltipService) {}

  /** A recipe (`spell`, or `item` when the game only gave the item made). */
  @Get('recipes/:kind/:id')
  recipe(
    @Param('guildId', ParseUUIDPipe) guildId: string,
    @Param('kind') kind: string,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<RecipeTooltipDto> {
    if ((kind !== 'spell' && kind !== 'item') || id <= 0) {
      throw new BadRequestException('A recipe is a spell or an item, by its id.');
    }
    return this.recipes.forGuild(guildId, kind, id);
  }
}
