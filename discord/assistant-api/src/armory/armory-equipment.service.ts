import { BadGatewayException, Injectable, NotFoundException } from '@nestjs/common';
import type { Role } from '@prisma/client';
import { CacheService } from '../cache/cache.service';
import { PrismaService } from '../database/prisma.service';
import { armoryNamespaceFor, getGame } from '../game/games';
import { parseEquipment, type CharacterMediaDto, type EquippedItemDto } from './armory-equipment';
import {
  ArmorySnapshotService,
  type ArmoryGearAnswer,
  type GearSnapshot,
} from './armory-snapshot.service';
import { statGroups, type StatGroupDto } from './armory-statistics';
import { ArmoryError, ArmoryService, type ArmoryQuery } from './armory.service';

/** An equipped item on the character's page: its tooltip, its icon and its Wowhead page. */
export type CharacterItemDto = EquippedItemDto & {
  /** Blizzard's icon; null when the armory gave none. */
  icon: string | null;
  /** The item on Wowhead, in its version's data (`https://www.wowhead.com/forever/item=226869`). */
  link: string;
};

/**
 * One of a character's specs, with the gear it was last seen wearing in it: a tab on its page.
 * `stats` is null when the armory gave the gear but not the stats.
 */
export interface CharacterSpecGearDto {
  /** The spec as the game's config names it ("Protection"); null when the armory gave no talents. */
  spec: string | null;
  role: Role | null;
  /** The spec was assumed, not read from talents (see `inferSpecs`). */
  guessed: boolean;
  items: CharacterItemDto[];
  stats: StatGroupDto[] | null;
  /** When this gear was first seen in this spec, and when it was last confirmed still worn. */
  takenAt: string;
  lastSeenAt: string;
}

/**
 * What a character is wearing, its stats and its pictures, for its page.
 *
 * `specs` is one entry per spec the character has been snapshotted in, newest first: the first is
 * what it is wearing now, the rest are the last gear seen in its other specs (a Paladin that tanked
 * last month and heals now has both). `media`'s pictures are null when the armory didn't give them.
 * `no-armory`: its version has no armory (or it isn't set up on this server), so the page shows
 * nothing. `not-found`: the armory doesn't know it (new, renamed, or not played since it reached
 * the armory).
 */
export type CharacterEquipmentDto =
  | {
      status: 'ok';
      specs: CharacterSpecGearDto[];
      media: CharacterMediaDto;
    }
  | { status: 'not-found' }
  | { status: 'no-armory' };

/** How long a character's gear is kept before the armory is asked again. */
const EQUIPMENT_TTL_MS = 10 * 60 * 1000;
// v3: `specs`, a tab per snapshotted spec, in place of one `items`/`stats` pair.
const equipmentKey = (characterId: string) => `armory:equipment:v3:${characterId}`;
/** An item's icon doesn't change: kept a month. */
const ICON_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * A character's gear from Blizzard's armory, for anyone who opens its page (logged in or not).
 * Each character's answer is cached a few minutes and each item's icon a month, so a page opened
 * often (or by a crawler) asks Blizzard once in a while, not on every view.
 *
 * A view also keeps what it read as a gear snapshot (`ArmorySnapshotService`), so the history is as
 * current as the page is and not only as current as the background sync; the page's tabs are then
 * read back from the snapshots, which is what lets a character show the gear of a spec it is not in
 * right now.
 */
@Injectable()
export class ArmoryEquipmentService {
  constructor(
    private readonly armory: ArmoryService,
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly snapshots: ArmorySnapshotService,
  ) {}

  /** What it wears now, however recently its page was opened: it may have just changed its gear. */
  async fresh(characterId: string): Promise<CharacterEquipmentDto> {
    await this.cache.delete(equipmentKey(characterId));
    return this.forCharacter(characterId);
  }

  async forCharacter(characterId: string): Promise<CharacterEquipmentDto> {
    const character = await this.prisma.character.findUnique({
      where: { id: characterId },
      select: {
        id: true,
        gameVersion: true,
        region: true,
        firstName: true,
        lastName: true,
        level: true,
        class: true,
      },
    });
    if (!character) throw new NotFoundException('Character not found');
    const game = getGame(character.gameVersion);
    const namespace = armoryNamespaceFor(character.gameVersion, character.region);
    if (!namespace || game?.armoryPending || !this.armory.configured)
      return { status: 'no-armory' };

    const query: ArmoryQuery = {
      namespace,
      region: character.region,
      name: character.firstName,
      lastName: character.lastName,
    };
    const wowheadPath = game?.wowheadPath ?? 'classic';
    try {
      return await this.cache.getOrLoad<CharacterEquipmentDto>(
        equipmentKey(characterId),
        EQUIPMENT_TTL_MS,
        async () => {
          try {
            const [equipment, statistics, media, talents] = await Promise.all([
              this.armory.equipmentResponse(query),
              // The stats, pictures and talents are extra: without them the gear is still shown.
              this.armory.statistics(query).catch(() => null),
              this.armory.characterMedia(query).catch(() => null),
              this.armory.talentBuilds(query).catch(() => null),
            ]);
            const answer: ArmoryGearAnswer = { equipment, statistics, talents };
            // Keep it, then read the tabs back: the gear just read is the newest of them.
            await this.snapshots.record(character, answer);
            const snapshots = await this.snapshots.latestPerSpec(characterId);
            return {
              status: 'ok',
              specs: await Promise.all(
                (snapshots.length > 0 ? snapshots : [onlyWhatWasRead(answer)]).map((snapshot) =>
                  this.specGearOf(snapshot, { query, wowheadPath, level: character.level }),
                ),
              ),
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

  /** One snapshot as a tab: its gear with icons and Wowhead links, and its stats as the sheet. */
  private async specGearOf(
    snapshot: GearSnapshot,
    page: { query: ArmoryQuery; wowheadPath: string; level: number },
  ): Promise<CharacterSpecGearDto> {
    const items = parseEquipment(snapshot.equipment);
    const icons = await Promise.all(items.map((item) => this.iconOf(page.query, item.id)));
    const hasShield = items.some((item) => item.inventoryType === 'SHIELD');
    return {
      spec: snapshot.spec,
      role: snapshot.specRole,
      guessed: snapshot.specs?.main?.guessed ?? snapshot.spec === null,
      items: items.map((item, index) => ({
        ...item,
        icon: icons[index],
        link: `https://www.wowhead.com/${page.wowheadPath}/item=${item.id}`,
      })),
      stats: snapshot.statistics
        ? statGroups(snapshot.statistics, { level: page.level, hasShield })
        : null,
      takenAt: snapshot.takenAt.toISOString(),
      lastSeenAt: snapshot.lastSeenAt.toISOString(),
    };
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

/**
 * The answer just read, as one unsaved snapshot: what the page shows when keeping it didn't work
 * (the database is down, say). Dated now, because that is when it was read.
 */
function onlyWhatWasRead(answer: ArmoryGearAnswer): GearSnapshot {
  const now = new Date();
  return {
    id: '',
    spec: null,
    specRole: null,
    specs: null,
    equipment: answer.equipment,
    statistics: answer.statistics,
    defense: null,
    health: null,
    armor: null,
    takenAt: now,
    lastSeenAt: now,
  };
}
