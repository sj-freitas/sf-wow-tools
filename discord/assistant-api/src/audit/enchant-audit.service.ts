import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Role } from '@prisma/client';
import { ArmoryError, ArmoryService } from '../armory/armory.service';
import { CacheService } from '../cache/cache.service';
import { siteOrigin } from '../config/site-origin';
import { DiscordBotService } from '../discord/discord-bot.service';
import { describeDiscordError } from '../discord/discord-errors';
import { guildPath } from '../guilds/guild-path';
import { messageUrl, parseSnowflake } from '../tasks/post-task';
import { GuildAccessService } from '../auth/guild-access.service';
import { playableMainSpec, rolesInGuild } from '../characters/role-labels';
import { PrismaService } from '../database/prisma.service';
import { armoryNamespaceFor, getGame } from '../game/games';
import { type AuditUser, auditViewerOf, mustBeOfficer, viewerOwns } from './audit-viewer';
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
  /**
   * The guild's attributes on it, by name ("Main", "PuG"), so the page can filter by them the way
   * the roster does.
   */
  attributes: string[];
  /**
   * It carries an attribute the guild marked hidden ("PuG", "Alt", "Social"). The page leaves it
   * out until that attribute is picked, as the roster does, and the Discord report never counts it.
   */
  hidden: boolean;
  /** The score, or null when the armory doesn't know this character (new, renamed, not played). */
  score: EnchantScore | null;
}

/** The roster's own figures. Officers': a raider's own view of their characters carries none. */
export interface EnchantAuditTotalsDto {
  /** Points earned over the most they could be, and how that reads as a percentage. */
  points: number;
  max: number;
  percent: number;
  /** Slots enchanted, over the slots that were counted. */
  enchanted: number;
  counted: number;
  /** Characters the armory had nothing for, so they are in `characters` without a score. */
  unknown: number;
  /**
   * Characters left out of the figures and the report because a hidden attribute is on them. They
   * are still in `characters`, so picking that attribute on the page brings them back.
   */
  hiddenCount: number;
}

export interface GuildEnchantAuditDto {
  /** When this was put together; each character's gear is the armory's latest. */
  takenAt: string;
  /** The slots the version expects enchanted, in order, so the page can head its columns. */
  slots: { slot: string; slotName: string }[];
  /**
   * Worst score first: the report is for finding who to talk to. A raider who is not an Officer
   * gets their own characters here and nobody else's.
   */
  characters: CharacterEnchantAuditDto[];
  /** The whole roster's figures (Officers), or null in a raider's own view. */
  totals: EnchantAuditTotalsDto | null;
  /**
   * The report as Discord messages, ready to put in a channel for the officers: grouped by band,
   * worst first, split at line ends so nobody's line is cut in half (`enchant-message.ts`). The
   * Audit tab shows these as a preview; nothing is posted anywhere by asking for the report.
   * Empty in a raider's own view: posting the roster's report is an Officer's to do.
   */
  message: string[];
}

/** Where the report was put, so the page can link to it. */
export interface PostedEnchantAuditDto {
  /** One per message, in order, as `https://discord.com/channels/…`. */
  urls: string[];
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
 * `src/game/<version>/enchants.ts`). An Officer sees the whole roster and can post the report; any
 * other member of the guild sees their own characters' scores, and no figure about the rest.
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
    private readonly bot: DiscordBotService,
  ) {}

  /**
   * The audit, as much of it as the user may see. The roster is read and scored once either way:
   * the armory is Blizzard's and a cold report is a request per character, so the whole guild's
   * report is what is cached and a raider's own view is cut out of it.
   */
  async forGuild(user: AuditUser, guildId: string): Promise<GuildEnchantAuditDto> {
    const viewer = await auditViewerOf(
      { guildAccess: this.guildAccess, prisma: this.prisma },
      user,
      guildId,
      'see the enchant audit',
    );
    const audit = await this.cache.getOrLoad(`audit:enchants:${guildId}`, AUDIT_TTL_MS, () =>
      this.build(guildId),
    );
    if (viewer.officer) return audit;
    return {
      takenAt: audit.takenAt,
      slots: audit.slots,
      characters: audit.characters.filter((entry) => viewerOwns(viewer, entry.characterId)),
      totals: null,
      message: [],
    };
  }

  /**
   * Puts the report in a channel of one of the guild's servers (Officers). Each message is sent in
   * order, so a long report reads top to bottom. Link previews are suppressed: the report links to
   * the Audit tab and a card under every message would bury it.
   *
   * Posting is always someone pressing the button in the backoffice — nothing posts the report on a
   * schedule, and asking for the report never sends anything.
   */
  async postToChannel(
    user: AuditUser,
    guildId: string,
    where: { serverId: unknown; channelId: unknown },
  ): Promise<PostedEnchantAuditDto> {
    await mustBeOfficer(
      { guildAccess: this.guildAccess },
      user.id,
      guildId,
      'post the enchant audit',
    );
    const serverId = parseSnowflake(where.serverId, 'The server');
    const channelId = parseSnowflake(where.channelId, 'The channel');
    const servers = await this.prisma.discordServer.findMany({
      where: { guildId },
      select: { discordId: true },
    });
    if (!servers.some((server) => server.discordId === serverId)) {
      throw new BadRequestException('That server is not part of this guild.');
    }
    let channels;
    try {
      channels = await this.bot.listTextChannels(serverId);
    } catch (error) {
      throw new BadGatewayException(
        `Could not read the server's channels: ${describeDiscordError(error)}`,
      );
    }
    if (!channels.some((channel) => channel.id === channelId)) {
      throw new BadRequestException('That channel is not a text channel of the chosen server.');
    }

    // The report as it stands, cache and all: what was previewed is what gets posted.
    const audit = await this.forGuild(user, guildId);
    if (audit.message.length === 0) {
      throw new BadRequestException('There is nothing to report yet.');
    }
    const urls: string[] = [];
    for (const part of audit.message) {
      try {
        const messageId = await this.bot.postMessage(channelId, part, { suppressEmbeds: true });
        urls.push(messageUrl(serverId, channelId, messageId));
      } catch (error) {
        // Say how far it got: the messages already in the channel are not taken back.
        const posted =
          urls.length > 0 ? ` ${urls.length} of ${audit.message.length} were posted.` : '';
        throw new BadGatewayException(
          `Could not post the report: ${describeDiscordError(error)}.${posted}`,
        );
      }
    }
    return { urls };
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
            attributes: {
              where: { attribute: { guildId } },
              select: { attribute: { select: { name: true, hidden: true } } },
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
        const attributes = character.attributes.map((link) => link.attribute);
        return {
          characterId: character.id,
          firstName: character.firstName,
          lastName: character.lastName,
          class: character.class,
          level: character.level,
          attributes: attributes.map((attribute) => attribute.name),
          hidden: attributes.some((attribute) => attribute.hidden),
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

    // The figures and the report are about the guild proper: a character carrying a hidden
    // attribute ("PuG", "Alt", "Social") is left out of both, the way the roster leaves it off.
    // It stays in `characters`, so picking that attribute on the page brings it back.
    const counted = characters.filter((entry) => !entry.hidden);
    const scored = counted.flatMap((entry) => (entry.score ? [entry.score] : []));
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
      unknown: counted.length - scored.length,
      hiddenCount: characters.length - counted.length,
    };
    // The Audit tab itself opens the raid audit now, so the link goes straight to this one.
    const auditUrl = `${siteOrigin(this.config)}/${guildPath(guild)}/audit/enchants`;
    const { takenAt, slots, characters: all, ...totals } = summary;
    return {
      takenAt,
      slots,
      characters: all,
      totals,
      message: enchantAuditMessages({ ...summary, characters: counted }, auditUrl),
    };
  }
}
