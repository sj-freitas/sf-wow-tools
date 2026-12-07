import { BadGatewayException, Injectable, NotFoundException } from '@nestjs/common';
import { CacheService } from '../cache/cache.service';
import { PrismaService } from '../database/prisma.service';
import { armoryNamespaceFor, getGame } from '../game/games';
import type { CharacterMediaDto, EquippedItemDto } from './armory-equipment';
import { statGroups, type StatGroupDto } from './armory-statistics';
import { ArmoryError, ArmoryService } from './armory.service';

/** An equipped item on the character's page: its tooltip, its icon and its Wowhead page. */
export type CharacterItemDto = EquippedItemDto & {
  /** Blizzard's icon; null when the armory gave none. */
  icon: string | null;
  /** The item on Wowhead, in its version's data (`https://www.wowhead.com/forever/item=226869`). */
  link: string;
};

/**
 * What a character is wearing, its stats and its pictures, for its page. `stats` is null when the
 * armory gave the gear but not the stats, and `media`'s pictures null when it didn't give those. `no-armory`: its version has no armory (or it isn't set up on this
 * server), so the page shows nothing. `not-found`: the armory doesn't know it (new, renamed, or not
 * played since it reached the armory).
 */
export type CharacterEquipmentDto =
  | {
      status: 'ok';
      items: CharacterItemDto[];
      stats: StatGroupDto[] | null;
      media: CharacterMediaDto;
    }
  | { status: 'not-found' }
  | { status: 'no-armory' };

/** How long a character's gear is kept before the armory is asked again. */
const EQUIPMENT_TTL_MS = 10 * 60 * 1000;
/** An item's icon doesn't change: kept a month. */
const ICON_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * A character's gear from Blizzard's armory, for anyone who opens its page (logged in or not).
 * Each character's answer is cached a few minutes and each item's icon a month, so a page opened
 * often (or by a crawler) asks Blizzard once in a while, not on every view.
 */
@Injectable()
export class ArmoryEquipmentService {
  constructor(
    private readonly armory: ArmoryService,
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  async forCharacter(characterId: string): Promise<CharacterEquipmentDto> {
    const character = await this.prisma.character.findUnique({
      where: { id: characterId },
      select: { gameVersion: true, region: true, firstName: true, lastName: true, level: true },
    });
    if (!character) throw new NotFoundException('Character not found');
    const game = getGame(character.gameVersion);
    const namespace = armoryNamespaceFor(character.gameVersion, character.region);
    if (!namespace || game?.armoryPending || !this.armory.configured)
      return { status: 'no-armory' };

    const query = {
      namespace,
      region: character.region,
      name: character.firstName,
      lastName: character.lastName,
    };
    const wowheadPath = game?.wowheadPath ?? 'classic';
    try {
      return await this.cache.getOrLoad<CharacterEquipmentDto>(
        // v2: with `media`; an answer cached before it had none.
        `armory:equipment:v2:${characterId}`,
        EQUIPMENT_TTL_MS,
        async () => {
          try {
            const [items, statistics, media] = await Promise.all([
              this.armory.equipment(query),
              // The stats and pictures are extra: without them the gear is still shown.
              this.armory.statistics(query).catch(() => null),
              this.armory.characterMedia(query).catch(() => null),
            ]);
            const icons = await Promise.all(items.map((item) => this.iconOf(query, item.id)));
            const hasShield = items.some((item) => item.inventoryType === 'SHIELD');
            return {
              status: 'ok',
              items: items.map((item, index) => ({
                ...item,
                icon: icons[index],
                link: `https://www.wowhead.com/${wowheadPath}/item=${item.id}`,
              })),
              stats: statistics
                ? statGroups(statistics, { level: character.level, hasShield })
                : null,
              media: media ?? { portrait: null, render: null },
            };
          } catch (error) {
            // Not in the armory: kept like an answer, so it isn't asked again on every view.
            if (error instanceof ArmoryError && error.failure === 'not-found') {
              return { status: 'not-found' };
            }
            throw error;
          }
        },
      );
    } catch (error) {
      if (error instanceof ArmoryError) {
        if (error.failure === 'not-configured') return { status: 'no-armory' };
        throw new BadGatewayException(error.message);
      }
      throw error;
    }
  }

  /** The item's icon, cached; a missing one is asked again next time (it may be a hiccup). */
  private async iconOf(
    query: { region: string; namespace: string },
    itemId: number,
  ): Promise<string | null> {
    const key = `armory:item-icon:${query.namespace}:${itemId}`;
    const cached = await this.cache.get<string>(key);
    if (cached) return cached;
    const icon = await this.armory.itemIcon(query, itemId);
    if (icon) await this.cache.set(key, icon, ICON_TTL_MS);
    return icon;
  }
}
