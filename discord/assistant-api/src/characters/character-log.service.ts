import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { CharacterLogKind } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { describeChanges, type LoggedState, type LogLine } from './character-log';
import { formatCharacterName, type CharacterName } from './character-name';
import { rolesInGuild } from './role-labels';

/** How many entries the page gets: the latest. */
export const MAX_LOG_ENTRIES = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CharacterLogEntryDto {
  id: string;
  kind: CharacterLogKind;
  text: string;
  /** Who did it; null when Guild Assistant did it by itself. */
  byName: string | null;
  createdAt: string;
}

/**
 * The Officers' log of a character in a guild: when it came and went from the roster, and every
 * change people made to its name, class, player, roles, main spec, tags and Officer note there,
 * with who made it. Officers read it next to the Officer note; its player never does (the callers
 * check that).
 *
 * `track` wraps a change and records what it changed, so the services that make changes don't
 * describe them. What Guild Assistant refreshes by itself (the armory's level, class and race) is
 * not somebody's change and isn't logged. Recording never throws: a log that can't be written must
 * not stop the change it is about.
 */
@Injectable()
export class CharacterLogService {
  private readonly logger = new Logger(CharacterLogService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Runs `work`, then records what it changed about the character in the guild, as done by `by`
   * (null: Guild Assistant itself). `who` is its id, or its name on the guild's server for one that
   * may not exist yet. `becomes`: the id of the character it is afterwards, when `work` merges it
   * into another. A `work` that fails half way is recorded for what it did, then rethrown.
   */
  async track<T>(
    guildId: string,
    who: string | CharacterName,
    by: string | null,
    work: () => Promise<T>,
    { becomes }: { becomes?: string } = {},
  ): Promise<T> {
    const before = await this.quietly(() => this.read(guildId, who));
    try {
      return await work();
    } finally {
      // Undefined: the character couldn't be read before, so there is nothing to compare with.
      if (before !== undefined) {
        await this.quietly(async () => {
          const after = await this.read(guildId, becomes ?? before?.id ?? who);
          // Gone altogether (an unclaimed one no roster has any more): so is its log.
          if (after) {
            await this.write(
              guildId,
              after.id,
              describeChanges(before?.state ?? null, after.state),
              by,
            );
          }
        });
      }
    }
  }

  /** Records one thing that happened, in the words the page shows. */
  async record(
    guildId: string,
    characterId: string,
    line: LogLine,
    by: string | null,
  ): Promise<void> {
    await this.quietly(() => this.write(guildId, characterId, [line], by));
  }

  /** The latest entries about a character on the guild's roster, newest first. */
  async list(guildId: string, characterId: string): Promise<CharacterLogEntryDto[]> {
    const onRoster = UUID.test(characterId)
      ? await this.prisma.characterGuildMembership.findUnique({
          where: { characterId_guildId: { characterId, guildId } },
          select: { id: true },
        })
      : null;
    if (!onRoster) throw new NotFoundException('That character is not on the roster.');
    const entries = await this.prisma.characterLogEntry.findMany({
      where: { guildId, characterId },
      orderBy: { createdAt: 'desc' },
      take: MAX_LOG_ENTRIES,
    });
    return entries.map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      text: entry.text,
      byName: entry.byName,
      createdAt: entry.createdAt.toISOString(),
    }));
  }

  private async write(
    guildId: string,
    characterId: string,
    lines: LogLine[],
    by: string | null,
  ): Promise<void> {
    if (lines.length === 0) return;
    // A millisecond apart, so the lines of one change keep their order.
    const now = Date.now();
    await this.prisma.characterLogEntry.createMany({
      data: lines.map((line, index) => ({
        guildId,
        characterId,
        ...line,
        byName: by,
        createdAt: new Date(now - index),
      })),
    });
  }

  private async read(
    guildId: string,
    who: string | CharacterName,
  ): Promise<{ id: string; state: LoggedState } | null> {
    const where =
      typeof who !== 'string'
        ? await this.named(guildId, who)
        : UUID.test(who)
          ? { id: who }
          : null;
    if (!where) return null;
    const character = await this.prisma.character.findFirst({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        class: true,
        race: true,
        faction: true,
        roles: true,
        guilds: { where: { guildId }, select: { roles: true, mainSpec: true } },
        attributes: {
          where: { attribute: { guildId } },
          select: { attribute: { select: { name: true } } },
        },
        player: {
          select: {
            id: true,
            discordUserId: true,
            discordUsername: true,
            discordDisplayName: true,
          },
        },
      },
    });
    if (!character) return null;
    const [membership] = character.guilds;
    const { player } = character;
    return {
      id: character.id,
      state: {
        onRoster: membership !== undefined,
        name: formatCharacterName(character),
        class: character.class,
        race: character.race,
        faction: character.faction,
        roles: rolesInGuild(character.roles, membership?.roles),
        mainSpec: membership?.mainSpec ?? null,
        tags: character.attributes.map(({ attribute }) => attribute.name).sort(),
        player: player && {
          id: player.id,
          name: player.discordDisplayName ?? player.discordUsername ?? player.discordUserId,
        },
      },
    };
  }

  /** A name on the guild's server, where names are unique. */
  private async named(guildId: string, { firstName, lastName }: CharacterName) {
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: { gameVersion: true, region: true, realm: true },
    });
    return guild && { ...guild, firstName, lastName };
  }

  private async quietly<T>(work: () => Promise<T>): Promise<T | undefined> {
    try {
      return await work();
    } catch (error) {
      this.logger.warn(`Could not write the character log: ${String(error)}`);
      return undefined;
    }
  }
}

/** `CharacterLogService.track`, or just the work where there is no log (the specs without one). */
export const tracked = <T>(
  log: CharacterLogService | undefined,
  ...args: Parameters<typeof CharacterLogService.prototype.track<T>>
): Promise<T> => (log ? log.track(...args) : args[3]());
