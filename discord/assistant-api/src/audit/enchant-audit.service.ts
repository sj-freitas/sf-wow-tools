import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Role } from '@prisma/client';
import { ArmoryError, ArmoryService } from '../armory/armory.service';
import { CacheService } from '../cache/cache.service';
import { siteOrigin } from '../config/site-origin';
import { guildPath } from '../guilds/guild-path';
import { canManageAllCharacters } from '../auth/access-rules';
import { GuildAccessService } from '../auth/guild-access.service';
import { playableMainSpec, rolesInGuild } from '../characters/role-labels';
import { PrismaService } from '../database/prisma.service';
import { armoryNamespaceFor, getGame } from '../game/games';
import { enchantAuditMessages } from './enchant-message';
import { scoreEnchants, type EnchantScore } from './enchant-score';

/** One character on the roster, with what the audit made of its gear. */
export interface CharacterEnchantAuditDto {
  characterId: string;
  firstName: string;
  lastName: string;
  class: string;
  level: number;
  /** The main spec it plays in this guild (`character_guild_memberships.main_spec`), or null. */
  mainSpec: Role | null;
  /** Who plays it, as the roster shows them; null for an unclaimed character. */
  player: { discordUserId: string; username: string | null; displayName: string | null } | null;
  /** The score, or null when the armory doesn't know this character (new, renamed, not played). */
  score: EnchantScore | null;
}

export interface GuildEnchantAuditDto {
  /** When this was put together; each character's gear is the armory's latest. */
  takenAt: string;
  /** The slots the version expects enchanted, in order, so the page can head its columns. */
  slots: { slot: string; slotName: string }[];
  /** Worst score first: the report is for finding who to talk to. */
  characters: CharacterEnchantAuditDto[];
  /** The roster's own figures: points earned over the most they could be, and slots enchanted. */
  points: number;
  max: number;
  percent: number;
  enchanted: number;
  counted: number;
  /** Characters the armory had nothing for, so they are in `characters` without a score. */
  unknown: number;
  /**
   * The report as Discord messages, ready to put in a channel for the officers: grouped by band,
   * worst first, split at line ends so nobody's line is cut in half (`enchant-message.ts`). The
   * Audit tab shows these as a preview; nothing is posted anywhere by asking for the report.
   */
  message: string[];
}

/**
 * How long a guild's audit is kept before the armory is asked again. A cold report is one request
 * per character, so without this every refresh would ask Blizzard for the whole roster.
 */
const AUDIT_TTL_MS = 10 * 60 * 1000;

/**
 * How many characters are asked for at once. The armory is Blizzard's and the roster is dozens of
 * characters: all at once risks being rate-limited, one at a time takes most of a minute.
 */
const AT_ONCE = 6;

/** `items.map(each)`, at most `AT_ONCE` of them running at a time, keeping the order. */
async function mapAtOnce<T, R>(items: readonly T[], each: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      results[index] = await each(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker));
  return results;
}

/** A slot's name as the armory writes it, for a column heading ("MAIN_HAND" -> "Main Hand"). */
const slotLabel = (slot: string): string =>
  slot
    .split('_')
    .map((word) => word[0] + word.slice(1).toLowerCase())
    .join(' ');

/**
 * "Who turned up properly enchanted": every character on a guild's roster scored against the slots
 * its version expects enchanted (`GameConfig.enchants`, one file per version in
 * `src/game/<version>/enchants.ts`). Officers only — it is a report about people.
 *
 * The gear is whatever the armory has now, which is a character's last logout, not the raid. Judging
 * the gear as it was on a given night needs the dated gear snapshots, which are not on `main` yet.
 */
@Injectable()
export class EnchantAuditService {
  constructor(
    private readonly armory: ArmoryService,
    private readonly guildAccess: GuildAccessService,
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly config: ConfigService,
  ) {}

  async forGuild(userId: string, guildId: string): Promise<GuildEnchantAuditDto> {
    const access = await this.guildAccess.find(userId, guildId);
    if (!access || !canManageAllCharacters(access)) {
      throw new ForbiddenException('Only Officers can see the enchant audit');
    }
    return this.cache.getOrLoad(`audit:enchants:${guildId}`, AUDIT_TTL_MS, () =>
      this.build(guildId),
    );
  }

  private async build(guildId: string): Promise<GuildEnchantAuditDto> {
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: { gameVersion: true, region: true, realm: true, name: true },
    });
    if (!guild) throw new NotFoundException('Guild not found');

    const game = getGame(guild.gameVersion);
    const expected = game?.enchants;
    if (!expected || expected.length === 0) {
      throw new ServiceUnavailableException(
        `There is no list of expected enchants for ${guild.gameVersion} yet.`,
      );
    }
    const namespace = armoryNamespaceFor(guild.gameVersion, guild.region);
    if (!namespace || game?.armoryPending || !this.armory.configured) {
      throw new ServiceUnavailableException(`There is no armory for ${guild.gameVersion} yet.`);
    }

    const memberships = await this.prisma.characterGuildMembership.findMany({
      where: { guildId },
      select: {
        roles: true,
        mainSpec: true,
        character: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            class: true,
            level: true,
            roles: true,
            player: {
              select: { discordUserId: true, discordUsername: true, discordDisplayName: true },
            },
          },
        },
      },
    });

    const characters = await mapAtOnce(
      memberships,
      async (membership): Promise<CharacterEnchantAuditDto> => {
        const character = membership.character;
        const roles = rolesInGuild(character.roles, membership.roles);
        let score: EnchantScore | null = null;
        try {
          const items = await this.armory.equipment({
            namespace,
            region: guild.region,
            name: character.firstName,
            lastName: character.lastName,
          });
          score = scoreEnchants(items, expected);
        } catch (error) {
          // A character the armory doesn't know is normal (new, renamed, not played since). It is
          // still listed, without a score, so nobody quietly disappears from the report.
          if (!(error instanceof ArmoryError)) throw error;
        }
        return {
          characterId: character.id,
          firstName: character.firstName,
          lastName: character.lastName,
          class: character.class,
          level: character.level,
          mainSpec: playableMainSpec(roles, membership.mainSpec),
          player: character.player && {
            discordUserId: character.player.discordUserId,
            username: character.player.discordUsername,
            displayName: character.player.discordDisplayName,
          },
          score,
        };
      },
    );

    // Worst first; a character with no score last, since there is nothing to ask them about yet.
    characters.sort(
      (a, b) =>
        Number(a.score === null) - Number(b.score === null) ||
        (a.score?.percent ?? 0) - (b.score?.percent ?? 0) ||
        a.firstName.localeCompare(b.firstName),
    );

    const scored = characters.flatMap((entry) => (entry.score ? [entry.score] : []));
    const sum = (pick: (score: EnchantScore) => number) =>
      scored.reduce((total, score) => total + pick(score), 0);
    const points = sum((score) => score.points);
    const max = sum((score) => score.max);
    const summary = {
      takenAt: new Date().toISOString(),
      slots: expected.map((slot) => ({ slot: slot.slot, slotName: slotLabel(slot.slot) })),
      characters,
      points,
      max,
      percent: max === 0 ? 0 : Math.round((100 * points) / max),
      enchanted: sum((score) => score.enchanted),
      counted: sum((score) => score.counted),
      unknown: characters.length - scored.length,
    };
    const auditUrl = `${siteOrigin(this.config)}/${guildPath(guild)}/audit`;
    return { ...summary, message: enchantAuditMessages(summary, auditUrl) };
  }
}
