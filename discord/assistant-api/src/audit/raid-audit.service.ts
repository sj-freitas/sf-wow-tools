import { gunzipSync } from 'node:zlib';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { canManageAllCharacters } from '../auth/access-rules';
import { GuildAccessService } from '../auth/guild-access.service';
import { playableMainSpec, rolesInGuild } from '../characters/role-labels';
import { PrismaService } from '../database/prisma.service';
import { getGame } from '../game/games';
import { parseCombatLog } from './combat-log/parse-combat-log';
import { type RaidAuditReport, type RaidRosterCharacter, scoreRaid } from './combat-log/score-raid';

/** One raid night in the list, without the report itself. */
export interface RaidAuditSummaryDto {
  id: string;
  raidName: string | null;
  /** When the first boss was pulled, by the clock of whoever was logging. */
  raidedAt: string;
  raidSize: number;
  bosses: number;
  kills: number;
  wipes: number;
  raiderCount: number;
  percent: number;
  fileName: string | null;
  uploadedAt: string;
}

/** One raid night in full. */
export interface RaidAuditDto extends RaidAuditSummaryDto {
  report: RaidAuditReport;
}

/** One night, as a trend lists it. */
export interface RaidTrendNightDto {
  id: string;
  raidName: string | null;
  raidedAt: string;
  bosses: number;
  kills: number;
  percent: number;
  raiderCount: number;
}

/** How one raider did on one of those nights. */
export interface RaidTrendPointDto {
  /** The night, by its id, so a point leads back to the report it came from. */
  night: string;
  percent: number;
  consumables: number;
  /** Null when that night's log carried no gear. */
  enchants: number | null;
  pulls: number;
  grade: string;
}

/** One raider across the nights. */
export interface RaidTrendRaiderDto {
  /**
   * What ties their nights together: the roster character where the name matched one, so a
   * rename does not split them in two, and the log's own name where it did not.
   */
  key: string;
  characterId: string | null;
  firstName: string | null;
  lastName: string | null;
  className: string | null;
  mainSpec: string | null;
  attributes: readonly string[];
  hidden: boolean;
  unknown: boolean;
  /** The nights they were logged at, oldest first. */
  points: RaidTrendPointDto[];
  /** Their mean score over those nights, as a whole percentage. */
  average: number;
  /** The latest night less the one before it, in points; null until they have two. */
  change: number | null;
}

export interface RaidTrendsDto {
  /** The nights the trend covers, oldest first, so a series reads the way time runs. */
  nights: RaidTrendNightDto[];
  /** Worst average first; anyone the roster does not know is last. */
  raiders: RaidTrendRaiderDto[];
}

/**
 * The most log a request may carry, uncompressed. The backoffice keeps only the lines the audit
 * reads (`LOG_EVENTS`), which took a 160 MB night of Hyjal down to 4 MB, and gzips what is left, so
 * this is several nights' worth of room. Anything larger is an unfiltered file, and the message
 * says so.
 */
const MAX_LOG_BYTES = 64 * 1024 * 1024;

/**
 * How many nights a trend looks back over. Each one carries its whole report, so this is a cap on
 * what one request reads, not on what is kept: nothing is ever deleted to make room.
 */
const MAX_TREND_NIGHTS = 20;

/**
 * The raid kit audit: what a night's combat log says about who turned up properly kitted.
 *
 * An officer uploads the log (the backoffice filters and gzips it first — the raw file is far too
 * big to send), the API reads it, scores it against the guild's roster and the version's
 * expectations, and keeps the report. The log itself is never stored: everything a page needs to
 * drill into a boss or a raider is in the report.
 *
 * Officers only, like the enchant audit beside it: it is a report about people.
 */
@Injectable()
export class RaidAuditService {
  private readonly logger = new Logger(RaidAuditService.name);

  constructor(
    private readonly guildAccess: GuildAccessService,
    private readonly prisma: PrismaService,
  ) {}

  /** The nights a guild has had audited, most recent first. */
  async list(userId: string, guildId: string): Promise<RaidAuditSummaryDto[]> {
    await this.mustBeOfficer(userId, guildId, 'see');
    const rows = await this.prisma.raidAudit.findMany({
      where: { guildId },
      orderBy: { raidedAt: 'desc' },
      select: {
        id: true,
        raidName: true,
        raidedAt: true,
        raidSize: true,
        bosses: true,
        kills: true,
        wipes: true,
        raiderCount: true,
        percent: true,
        fileName: true,
        createdAt: true,
      },
    });
    return rows.map((row) => this.summaryOf(row));
  }

  /** One night in full. */
  async get(userId: string, guildId: string, id: string): Promise<RaidAuditDto> {
    await this.mustBeOfficer(userId, guildId, 'see');
    const row = await this.prisma.raidAudit.findFirst({ where: { id, guildId } });
    if (!row) throw new NotFoundException('That raid audit does not exist.');
    return { ...this.summaryOf(row), report: row.report as unknown as RaidAuditReport };
  }

  /**
   * The last few nights side by side, so an officer can see who is slipping and who is picking up.
   *
   * This is what keeping every audit buys: it reads the stored reports, so a night that has been
   * uploaded once never needs its file again. Capped at `MAX_TREND_NIGHTS`.
   */
  async trends(userId: string, guildId: string): Promise<RaidTrendsDto> {
    await this.mustBeOfficer(userId, guildId, 'see');
    const rows = await this.prisma.raidAudit.findMany({
      where: { guildId },
      orderBy: { raidedAt: 'desc' },
      take: MAX_TREND_NIGHTS,
    });
    // Oldest first, so a series reads left to right and the newest point is the last one.
    const nights = rows.slice().reverse();

    const raiders = new Map<string, RaidTrendRaiderDto>();
    for (const night of nights) {
      const report = night.report as unknown as RaidAuditReport;
      for (const raider of report?.raiders ?? []) {
        const key = raider.characterId ?? raider.logName ?? raider.guid;
        const entry = raiders.get(key) ?? {
          key,
          characterId: raider.characterId,
          firstName: raider.firstName,
          lastName: raider.lastName,
          className: raider.className,
          mainSpec: raider.mainSpec,
          attributes: raider.attributes,
          hidden: raider.hidden,
          unknown: raider.unknown,
          points: [],
          average: 0,
          change: null,
        };
        // Who they are comes from the latest night they turn up in, since the roster may have
        // changed since the first: this loop runs oldest first, so later nights overwrite.
        entry.characterId = raider.characterId;
        entry.firstName = raider.firstName;
        entry.lastName = raider.lastName;
        entry.className = raider.className;
        entry.mainSpec = raider.mainSpec;
        entry.attributes = raider.attributes;
        entry.hidden = raider.hidden;
        entry.unknown = raider.unknown;
        entry.points.push({
          night: night.id,
          percent: raider.percent,
          consumables: raider.consumables.percent,
          enchants: raider.enchants?.percent ?? null,
          pulls: raider.pulls,
          grade: raider.grade,
        });
        raiders.set(key, entry);
      }
    }

    for (const entry of raiders.values()) {
      const sum = entry.points.reduce((total, point) => total + point.percent, 0);
      entry.average = entry.points.length === 0 ? 0 : Math.round(sum / entry.points.length);
      const last = entry.points[entry.points.length - 1];
      const before = entry.points[entry.points.length - 2];
      entry.change = last && before ? last.percent - before.percent : null;
    }

    const ordered = [...raiders.values()].sort((a, b) => {
      // Anyone the roster does not know goes last, as in a night's own report.
      if (a.unknown !== b.unknown) return a.unknown ? 1 : -1;
      if (a.average !== b.average) return a.average - b.average;
      return (a.firstName ?? a.key).localeCompare(b.firstName ?? b.key);
    });

    return {
      nights: nights.map((night) => ({
        id: night.id,
        raidName: night.raidName,
        raidedAt: night.raidedAt.toISOString(),
        bosses: night.bosses,
        kills: night.kills,
        percent: night.percent,
        raiderCount: night.raiderCount,
      })),
      raiders: ordered,
    };
  }

  /** Forgets one night. */
  async remove(userId: string, guildId: string, id: string): Promise<void> {
    await this.mustBeOfficer(userId, guildId, 'delete');
    const { count } = await this.prisma.raidAudit.deleteMany({ where: { id, guildId } });
    if (count === 0) throw new NotFoundException('That raid audit does not exist.');
  }

  /**
   * Reads a raid's combat log and keeps what it made of it. Uploading the same night again — the
   * same guild and the same first pull — replaces that night's report rather than adding a second.
   *
   * `log` is the text, or `gzip` is that text gzipped and base64'd, which is how the backoffice
   * sends it: a night's filtered slice is about 4 MB of text and 300 KB gzipped.
   */
  async upload(
    userId: string,
    guildId: string,
    body: { fileName?: unknown; log?: unknown; gzip?: unknown },
  ): Promise<RaidAuditDto> {
    await this.mustBeOfficer(userId, guildId, 'upload a log for');

    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: { gameVersion: true },
    });
    if (!guild) throw new NotFoundException('Guild not found');
    const game = getGame(guild.gameVersion);
    if (!game?.gameData) {
      throw new ServiceUnavailableException(
        `Raid logs cannot be read for ${guild.gameVersion} yet: its game data is not in the ` +
          'assistant. Only the enchant audit, which reads the armory, works for it.',
      );
    }

    const text = this.textOf(body);
    const parsed = parseCombatLog(text);
    if (parsed.version === 0 && parsed.pulls.length === 0) {
      throw new BadRequestException(
        'That does not look like a WoW combat log. Upload the WoWCombatLog-*.txt the game wrote ' +
          'into its Logs folder.',
      );
    }
    if (parsed.pulls.length === 0) {
      throw new BadRequestException(
        'That log has no boss fights in it. Combat logging has to be on before the first pull: ' +
          'type /combatlog in game, and again at the end of the raid.',
      );
    }

    const report = scoreRaid({
      log: parsed,
      gameData: game.gameData,
      enchants: game.enchants ?? [],
      raids: game.raids ?? [],
      roster: await this.rosterOf(guildId),
    });
    const raidedAt = new Date(report.startedAt ?? Date.now());
    const fileName = typeof body.fileName === 'string' ? body.fileName.slice(0, 200) : null;

    const data = {
      raidName: report.raid,
      raidedAt,
      raidSize: report.size,
      bosses: report.bosses,
      kills: report.kills,
      wipes: report.wipes,
      raiderCount: report.raiders.length,
      percent: report.totals.percent,
      report: report as unknown as Prisma.InputJsonValue,
      fileName,
      uploadedById: userId,
    };
    const row = await this.prisma.raidAudit.upsert({
      where: { guildId_raidedAt: { guildId, raidedAt } },
      create: { guildId, ...data },
      update: data,
    });
    this.logger.log(
      `Raid audit for guild ${guildId}: ${report.raid ?? 'unknown raid'}, ` +
        `${report.bosses} bosses, ${report.raiders.length} raiders, ${report.totals.percent}%`,
    );
    return { ...this.summaryOf(row), report };
  }

  /** The guild's characters, as the scoring needs them to recognise a name in a log. */
  private async rosterOf(guildId: string): Promise<RaidRosterCharacter[]> {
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
            roles: true,
            player: { select: { discordDisplayName: true, discordUsername: true } },
            attributes: {
              where: { attribute: { guildId } },
              select: { attribute: { select: { name: true, hidden: true } } },
            },
          },
        },
      },
    });
    return memberships.map((membership): RaidRosterCharacter => {
      const character = membership.character;
      const attributes = character.attributes.map((link) => link.attribute);
      return {
        id: character.id,
        firstName: character.firstName,
        lastName: character.lastName,
        className: character.class,
        mainSpec: playableMainSpec(
          rolesInGuild(character.roles, membership.roles),
          membership.mainSpec,
        ),
        roles: rolesInGuild(character.roles, membership.roles),
        playerName:
          character.player?.discordDisplayName ?? character.player?.discordUsername ?? null,
        attributes: attributes.map((attribute) => attribute.name),
        hidden: attributes.some((attribute) => attribute.hidden),
      };
    });
  }

  /** The log's text, from either the plain field or the gzipped one the backoffice sends. */
  private textOf(body: { log?: unknown; gzip?: unknown }): string {
    if (typeof body.gzip === 'string' && body.gzip !== '') {
      let unpacked: Buffer;
      try {
        unpacked = gunzipSync(Buffer.from(body.gzip, 'base64'));
      } catch {
        throw new BadRequestException('The uploaded log could not be unpacked. Try again.');
      }
      if (unpacked.byteLength > MAX_LOG_BYTES) throw this.tooBig();
      return unpacked.toString('utf8');
    }
    if (typeof body.log !== 'string' || body.log.trim() === '') {
      throw new BadRequestException('No log was uploaded.');
    }
    if (Buffer.byteLength(body.log) > MAX_LOG_BYTES) throw this.tooBig();
    return body.log;
  }

  private tooBig(): BadRequestException {
    return new BadRequestException(
      'That log is too large to read. Only the lines the audit needs should be sent, which is a ' +
        'few megabytes for a whole night — reload the page and try again.',
    );
  }

  private async mustBeOfficer(userId: string, guildId: string, what: string): Promise<void> {
    const access = await this.guildAccess.find(userId, guildId);
    if (!access || !canManageAllCharacters(access)) {
      throw new ForbiddenException(`Only Officers can ${what} raid audits`);
    }
  }

  private summaryOf(row: {
    id: string;
    raidName: string | null;
    raidedAt: Date;
    raidSize: number;
    bosses: number;
    kills: number;
    wipes: number;
    raiderCount: number;
    percent: number;
    fileName: string | null;
    createdAt: Date;
  }): RaidAuditSummaryDto {
    return {
      id: row.id,
      raidName: row.raidName,
      raidedAt: row.raidedAt.toISOString(),
      raidSize: row.raidSize,
      bosses: row.bosses,
      kills: row.kills,
      wipes: row.wipes,
      raiderCount: row.raiderCount,
      percent: row.percent,
      fileName: row.fileName,
      uploadedAt: row.createdAt.toISOString(),
    };
  }
}
