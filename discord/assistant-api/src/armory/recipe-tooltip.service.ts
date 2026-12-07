import { BadGatewayException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CacheService } from '../cache/cache.service';
import { PrismaService } from '../database/prisma.service';
import { armoryNamespaceFor, getGame } from '../game/games';
import { QUALITIES, tooltipLines, type TooltipLine } from './armory-equipment';
import { ArmoryError, ArmoryService } from './armory.service';
import { parseWowheadRecipe, plainText, recipeLines } from './recipe-tooltip';

/** A recipe's tooltip: its name in its item's quality, and its lines. */
export interface RecipeTooltipDto {
  name: string;
  /** The quality of the item it makes (`common` when it makes none, or for an enchantment). */
  quality: string;
  lines: TooltipLine[];
}

const WOWHEAD_TOOLTIP = (path: string, kind: 'spell' | 'item', id: number) =>
  `https://nether.wowhead.com/${path}/tooltip/${kind}/${id}`;
const REQUEST_TIMEOUT_MS = 8000;
/** A recipe and its item don't change between patches: kept a week. */
const TOOLTIP_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Recipes' tooltips, for a character's professions or a guild's: what the recipe makes (its stats from Blizzard's
 * game data, in the gear's tooltip format) and what it takes (its reagents and tools, from
 * Wowhead's tooltip for the recipe's spell, since Blizzard's API doesn't key recipes by spell).
 * Each is cached a week, so hovering a list asks once.
 */
@Injectable()
export class RecipeTooltipService {
  private readonly logger = new Logger(RecipeTooltipService.name);

  constructor(
    private readonly armory: ArmoryService,
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  /** For tests: how Wowhead is asked. */
  fetcher: typeof fetch = (input, init) => fetch(input, init);

  /** A recipe in a character's game version and region. */
  async forCharacter(
    characterId: string,
    kind: 'spell' | 'item',
    id: number,
  ): Promise<RecipeTooltipDto> {
    const character = await this.prisma.character.findUnique({
      where: { id: characterId },
      select: { gameVersion: true, region: true },
    });
    if (!character) throw new NotFoundException('Character not found');
    return this.forGame(character, kind, id);
  }

  /** A recipe in a guild's game version and region (its Professions page). */
  async forGuild(guildId: string, kind: 'spell' | 'item', id: number): Promise<RecipeTooltipDto> {
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: { gameVersion: true, region: true },
    });
    if (!guild) throw new NotFoundException('Guild not found');
    return this.forGame(guild, kind, id);
  }

  private async forGame(
    game: { gameVersion: string; region: string },
    kind: 'spell' | 'item',
    id: number,
  ): Promise<RecipeTooltipDto> {
    const path = getGame(game.gameVersion)?.wowheadPath ?? 'classic';
    const namespace = armoryNamespaceFor(game.gameVersion, game.region);
    return this.cache.getOrLoad<RecipeTooltipDto>(
      `recipe-tooltip:${path}:${namespace ?? '-'}:${kind}:${id}`,
      TOOLTIP_TTL_MS,
      async () => {
        const wowhead = await this.wowhead(path, kind, id);
        if (kind === 'item') {
          const item = await this.itemOf(namespace, game.region, id);
          return {
            name: item?.name?.trim() || wowhead.name,
            quality: qualityOf(item?.quality?.type) ?? wowhead.quality,
            lines: item ? tooltipLines(item) : [],
          };
        }
        const recipe = parseWowheadRecipe(wowhead.html);
        const item = recipe.creates
          ? await this.itemOf(namespace, game.region, recipe.creates.id)
          : null;
        return {
          name: wowhead.name,
          quality: recipe.creates?.quality ?? 'common',
          lines: recipeLines(wowhead.name, recipe, item ? tooltipLines(item) : []),
        };
      },
    );
  }

  /** Wowhead's tooltip: the name, its quality and its HTML. A 404 is "not found". */
  private async wowhead(
    path: string,
    kind: 'spell' | 'item',
    id: number,
  ): Promise<{ name: string; quality: string; html: string }> {
    let response: Response;
    try {
      response = await this.fetcher(WOWHEAD_TOOLTIP(path, kind, id), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn(`Wowhead's ${kind} ${id} tooltip: ${String(error)}`);
      throw new BadGatewayException('Wowhead didn’t answer.');
    }
    if (response.status === 404) throw new NotFoundException('Wowhead has no such recipe.');
    if (!response.ok) throw new BadGatewayException(`Wowhead answered ${response.status}.`);
    const body = (await response.json()) as {
      name?: unknown;
      quality?: unknown;
      tooltip?: unknown;
    };
    const name = typeof body.name === 'string' ? plainText(body.name) : '';
    if (!name) throw new NotFoundException('Wowhead has no such recipe.');
    return {
      name,
      quality: typeof body.quality === 'number' ? (QUALITIES[body.quality] ?? 'common') : 'common',
      html: typeof body.tooltip === 'string' ? body.tooltip : '',
    };
  }

  /** The item from Blizzard's game data; null without an armory or when it doesn't have it. */
  private async itemOf(namespace: string | null, region: string, itemId: number) {
    if (!namespace || !this.armory.configured) return null;
    try {
      return await this.armory.item({ namespace, region }, itemId);
    } catch (error) {
      if (error instanceof ArmoryError && error.failure !== 'unavailable') return null;
      throw new BadGatewayException('The armory didn’t answer.');
    }
  }
}

const qualityOf = (type: string | undefined): string | undefined => {
  const quality = type?.toLowerCase();
  return quality && QUALITIES.includes(quality) ? quality : undefined;
};
