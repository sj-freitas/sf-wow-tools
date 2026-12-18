import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SignupLootSheet, SignupLootSystem, SignupRaidConfig } from '@prisma/client';
import { timezoneOfRegion } from '../../config/regions';
import { PrismaService } from '../../database/prisma.service';
import { DiscordBotService } from '../../discord/discord-bot.service';
import { isDiscordError, UNKNOWN_MESSAGE } from '../../discord/discord-errors';
import { getGame } from '../../game/games';
import { raidOf } from '../../game/raid-scripts/raid-assignments';
import { GUILD_SELECT, SignupEventsService, type SignupGuild } from '../signup-events.service';
import { parseTimeOfDay } from '../signup-time';
import {
  DEFAULT_RAID_CONFIG,
  hasReserved,
  lockoutLabel,
  lockoutStartOf,
  LOOT_LIMITS,
  mustReserve,
  renderReminder,
  softresRaidOf,
} from './loot-rules';
import { SoftresClient, softresAdminUrl, softresUrl, type SoftresReserve } from './softres-client';

const MINUTE = 60_000;
/** A sheet softres.it refused is tried again after this long. */
const RETRY_MS = 5 * MINUTE;

/** A raid's settings on the Raid Instance Config tab. */
export interface RaidLootConfigDto {
  raidName: string;
  /** softres.it knows the raid, so it can have soft-reserves. */
  softresSupported: boolean;
  lootSystem: SignupLootSystem;
  softReserves: number;
  closeMinutes: number;
  remindMinutes: number;
  resetWeekday: number;
  resetTime: string;
  /** Its newest sheet (the lockout of its latest raid), if one was made. */
  latestSheet: LootSheetDto | null;
}

export interface LootSheetDto {
  /** The lockout's first day, "Wed 23 Dec". */
  lockout: string;
  /** The sheet on softres.it; null until it is made. */
  url: string | null;
  /** The page that manages it (Officers only). */
  adminUrl: string | null;
  softReserves: number;
  closesAt: string;
  closed: boolean;
  /** Why softres.it hasn't made it yet. */
  error: string | null;
}

/** What the Raid Instance Config tab and the event forms read. */
export interface RaidConfigsDto {
  /** The guild has the Loot System plugin on: nothing happens without it. */
  pluginOn: boolean;
  canEdit: boolean;
  raids: RaidLootConfigDto[];
}

/**
 * The loot system (the Loot System plugin): each raid's settings (the Raid Instance Config tab),
 * and the worker's part, each minute for every guild with the plugin on:
 *
 * 1. links each upcoming event with "Soft-reserve" ticked to its raid's sheet for the lockout
 *    (one per raid and lockout, shared by its events), which closes `closeMinutes` before the
 *    first of them;
 * 2. makes the sheets on softres.it that aren't made yet (it locks itself at the closing time);
 * 3. once a sheet closes, shows it on its events' posts;
 * 4. `remindMinutes` before each event, replies to its sign-up post mentioning who still has to
 *    reserve, and keeps that reply up to date as they do, until the sheet closes.
 *
 * What it does is logged as the plugin's runs.
 */
@Injectable()
export class LootService {
  private readonly logger = new Logger(LootService.name);
  private readonly ownerDiscordId: string;
  /** softres.it (replaced in tests). */
  softres = new SoftresClient();

  constructor(
    private readonly prisma: PrismaService,
    private readonly discord: DiscordBotService,
    private readonly events: SignupEventsService,
    config: ConfigService,
  ) {
    // The sheets' owner on softres.it: the bot's own Discord account.
    this.ownerDiscordId = config.get<string>('DISCORD_APPLICATION_ID') ?? '';
  }

  // ---- Raid Instance Config ----

  async pluginOn(guildId: string): Promise<boolean> {
    return (
      (await this.prisma.guildPlugin.count({
        where: { guildId, kind: 'LOOT_SYSTEM', enabled: true },
      })) > 0
    );
  }

  /** Every raid of the guild's game version, with its settings (or the defaults) and newest sheet. */
  async raidConfigs(guildId: string, officer: boolean): Promise<RaidConfigsDto> {
    const guild = await this.findGuild(guildId);
    const zone = timezoneOfRegion(guild.region);
    const raids = getGame(guild.gameVersion)?.raids ?? [];
    const [rows, sheets, pluginOn] = await Promise.all([
      this.prisma.signupRaidConfig.findMany({ where: { guildId } }),
      this.prisma.signupLootSheet.findMany({
        where: { guildId },
        orderBy: { lockoutStartsAt: 'desc' },
        distinct: ['raidName'],
      }),
      this.pluginOn(guildId),
    ]);
    const now = new Date();
    return {
      pluginOn,
      canEdit: officer,
      raids: raids.map((raid) => {
        const row = rows.find((r) => r.raidName === raid.name);
        const sheet = sheets.find((s) => s.raidName === raid.name);
        return {
          raidName: raid.name,
          softresSupported: softresRaidOf(guild.gameVersion, raid.name) !== null,
          lootSystem: row?.lootSystem ?? DEFAULT_RAID_CONFIG.lootSystem,
          softReserves: row?.softReserves ?? DEFAULT_RAID_CONFIG.softReserves,
          closeMinutes: row?.closeMinutes ?? DEFAULT_RAID_CONFIG.closeMinutes,
          remindMinutes: row?.remindMinutes ?? DEFAULT_RAID_CONFIG.remindMinutes,
          resetWeekday: row?.resetWeekday ?? DEFAULT_RAID_CONFIG.resetWeekday,
          resetTime: row?.resetTime ?? DEFAULT_RAID_CONFIG.resetTime,
          latestSheet: sheet
            ? {
                lockout: lockoutLabel(sheet.lockoutStartsAt, zone),
                url: sheet.externalId ? softresUrl(sheet.externalId) : null,
                adminUrl:
                  officer && sheet.externalId && sheet.adminToken
                    ? softresAdminUrl(sheet.externalId, sheet.adminToken)
                    : null,
                softReserves: sheet.softReserves,
                closesAt: sheet.closesAt.toISOString(),
                closed: sheet.closedShown || sheet.closesAt <= now,
                error: sheet.error,
              }
            : null,
        };
      }),
    };
  }

  /**
   * Saves a raid's settings (Officers). They apply to the sheets made from then on; a sheet
   * already made keeps its soft-reserves and closing time.
   */
  async saveRaidConfig(guildId: string, raidName: string, body: Record<string, unknown>) {
    const guild = await this.findGuild(guildId);
    const raid = (getGame(guild.gameVersion)?.raids ?? []).find((r) => r.name === raidName);
    if (!raid) throw new BadRequestException('That raid is not one of the game version’s.');
    const lootSystem = body.lootSystem;
    if (lootSystem !== 'NONE' && lootSystem !== 'SOFTRES') {
      throw new BadRequestException('Pick a loot system.');
    }
    if (lootSystem === 'SOFTRES' && !softresRaidOf(guild.gameVersion, raid.name)) {
      throw new BadRequestException(`softres.it doesn’t have ${raid.name}.`);
    }
    const whole = (value: unknown, label: string, limits: { min: number; max: number }) => {
      const number = typeof value === 'string' ? Number(value) : value;
      if (
        typeof number !== 'number' ||
        !Number.isInteger(number) ||
        number < limits.min ||
        number > limits.max
      ) {
        throw new BadRequestException(`${label} goes from ${limits.min} to ${limits.max}.`);
      }
      return number;
    };
    const softReserves = whole(body.softReserves, 'Soft-reserves', LOOT_LIMITS.softReserves);
    const closeMinutes = whole(body.closeMinutes, 'Closing', LOOT_LIMITS.closeMinutes);
    const remindMinutes = whole(body.remindMinutes, 'The reminder', LOOT_LIMITS.remindMinutes);
    const resetWeekday = whole(body.resetWeekday, 'The reset day', { min: 1, max: 7 });
    const time = typeof body.resetTime === 'string' ? parseTimeOfDay(body.resetTime) : null;
    if (!time) throw new BadRequestException('Write the reset time as HH:mm, for example 05:00.');
    const resetTime = `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;
    const data = {
      lootSystem,
      softReserves,
      closeMinutes,
      remindMinutes,
      resetWeekday,
      resetTime,
    } satisfies Partial<SignupRaidConfig>;
    await this.prisma.signupRaidConfig.upsert({
      where: { guildId_raidName: { guildId, raidName: raid.name } },
      create: { guildId, raidName: raid.name, ...data },
      update: data,
    });
  }

  // ---- the worker ----

  /** One pass over every guild with the Loot System plugin on. Never throws. */
  async tick(now: Date = new Date()): Promise<void> {
    let plugins: { id: string; guildId: string }[];
    try {
      plugins = await this.prisma.guildPlugin.findMany({
        where: { kind: 'LOOT_SYSTEM', enabled: true },
        select: { id: true, guildId: true },
        orderBy: { createdAt: 'asc' },
      });
    } catch (error) {
      this.logger.warn(`Loot tick failed: ${String(error)}`);
      return;
    }
    // One plugin per guild does the work (and gets the log), should there be two.
    const byGuild = new Map<string, string>();
    for (const plugin of plugins)
      if (!byGuild.has(plugin.guildId)) byGuild.set(plugin.guildId, plugin.id);
    for (const [guildId, pluginId] of byGuild) {
      try {
        await this.tickGuild(guildId, pluginId, now);
      } catch (error) {
        this.logger.warn(`Loot tick of guild ${guildId} failed: ${String(error)}`);
      }
    }
  }

  async tickGuild(guildId: string, pluginId: string, now: Date): Promise<void> {
    const guild = await this.findGuild(guildId);
    const zone = timezoneOfRegion(guild.region);
    const configs = new Map(
      (
        await this.prisma.signupRaidConfig.findMany({ where: { guildId, lootSystem: 'SOFTRES' } })
      ).map((config) => [config.raidName, config]),
    );
    // Events whose sign-up posts need drawing again (a link appeared, it closed).
    const touched = new Set<string>();
    await this.linkEvents(guild, zone, configs, now, touched, pluginId);
    await this.makeSheets(guild, zone, now, touched, pluginId);
    await this.closeSheets(guildId, zone, now, touched, pluginId);
    await this.remind(guildId, configs, now, pluginId);
    for (const eventId of touched) this.events.refresh(eventId);
    await Promise.all([...touched].map((eventId) => this.events.settled(eventId)));
  }

  /** Step 1: each upcoming event with "Soft-reserve" ticked gets its raid's sheet for the lockout. */
  private async linkEvents(
    guild: SignupGuild,
    zone: string,
    configs: Map<string, SignupRaidConfig>,
    now: Date,
    touched: Set<string>,
    pluginId: string,
  ): Promise<void> {
    const raids = getGame(guild.gameVersion)?.raids;
    const events = await this.prisma.signupEvent.findMany({
      where: {
        guildId: guild.id,
        lootEnabled: true,
        kind: 'CHARACTERS',
        archivedAt: null,
        publishAt: null,
        startsAt: { gt: now },
      },
      select: { id: true, title: true, location: true, startsAt: true, lootSheet: true },
      orderBy: { startsAt: 'asc' },
    });
    for (const event of events) {
      const raid = raidOf(raids, event.location, event.title);
      const config = raid ? configs.get(raid.name) : undefined;
      if (!raid || !config || !softresRaidOf(guild.gameVersion, raid.name)) {
        // Its raid has no loot system (any more): a sheet still open stops showing on it.
        if (event.lootSheet && !event.lootSheet.closedShown) {
          await this.prisma.signupEvent.update({
            where: { id: event.id },
            data: { lootSheetId: null },
          });
          touched.add(event.id);
        }
        continue;
      }
      const lockoutStartsAt = lockoutStartOf(
        event.startsAt,
        config.resetWeekday,
        config.resetTime,
        zone,
      );
      const closesAt = new Date(event.startsAt.getTime() - config.closeMinutes * MINUTE);
      let sheet = event.lootSheet;
      if (
        !sheet ||
        sheet.raidName !== raid.name ||
        sheet.lockoutStartsAt.getTime() !== lockoutStartsAt.getTime()
      ) {
        sheet = await this.prisma.signupLootSheet.upsert({
          where: {
            guildId_raidName_lockoutStartsAt: {
              guildId: guild.id,
              raidName: raid.name,
              lockoutStartsAt,
            },
          },
          create: {
            guildId: guild.id,
            raidName: raid.name,
            lockoutStartsAt,
            system: 'SOFTRES',
            softReserves: config.softReserves,
            closesAt,
          },
          update: {},
        });
        await this.prisma.signupEvent.update({
          where: { id: event.id },
          data: { lootSheetId: sheet.id },
        });
        touched.add(event.id);
      }
      // A raid of the lockout earlier than the sheet's closing time: it closes before that one.
      if (!sheet.closedShown && sheet.closesAt > now && closesAt < sheet.closesAt) {
        await this.moveClosing(sheet, closesAt, zone, touched, pluginId);
      }
    }
  }

  private async moveClosing(
    sheet: SignupLootSheet,
    closesAt: Date,
    zone: string,
    touched: Set<string>,
    pluginId: string,
  ): Promise<void> {
    const started = Date.now();
    await this.prisma.signupLootSheet.update({ where: { id: sheet.id }, data: { closesAt } });
    for (const { id } of await this.prisma.signupEvent.findMany({
      where: { lootSheetId: sheet.id },
      select: { id: true },
    })) {
      touched.add(id);
    }
    if (!sheet.externalId || !sheet.adminToken) return;
    try {
      await this.softres.setCloseTime(sheet.externalId, sheet.adminToken, closesAt);
    } catch (error) {
      // The posts and the reminder still close on time; only softres.it locks it later.
      await this.log(
        pluginId,
        started,
        `Could not move the ${sheet.raidName} sheet’s closing time (lockout of ${lockoutLabel(sheet.lockoutStartsAt, zone)}) on softres.it.`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  /** Step 2: the sheets softres.it hasn't made yet. */
  private async makeSheets(
    guild: SignupGuild,
    zone: string,
    now: Date,
    touched: Set<string>,
    pluginId: string,
  ): Promise<void> {
    const pending = await this.prisma.signupLootSheet.findMany({
      where: { guildId: guild.id, externalId: null, closesAt: { gt: now } },
      include: { events: { select: { id: true } } },
    });
    for (const sheet of pending) {
      if (sheet.error && sheet.updatedAt.getTime() > now.getTime() - RETRY_MS) continue;
      const softres = softresRaidOf(guild.gameVersion, sheet.raidName);
      if (!softres) continue;
      const lockout = lockoutLabel(sheet.lockoutStartsAt, zone);
      const started = Date.now();
      try {
        const made = await this.softres.create({
          ...softres,
          faction: guild.faction === 'HORDE' ? 'horde' : 'alliance',
          reserves: sheet.softReserves,
          closesAt: sheet.closesAt,
          ownerDiscordId: this.ownerDiscordId,
          note: `${guild.name} · ${sheet.raidName} · lockout of ${lockout}`,
        });
        const { count } = await this.prisma.signupLootSheet.updateMany({
          where: { id: sheet.id, externalId: null },
          data: { externalId: made.id, adminToken: made.adminToken, error: null },
        });
        if (count === 0) continue;
        for (const event of sheet.events) touched.add(event.id);
        await this.log(
          pluginId,
          started,
          `Made the ${sheet.raidName} soft-reserve sheet for the lockout of ${lockout}: ${softresUrl(made.id)}`,
        );
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        // Saved every time (so it waits RETRY_MS again); logged when the reason is new.
        await this.prisma.signupLootSheet.update({
          where: { id: sheet.id },
          data: { error: reason, updatedAt: now },
        });
        if (reason !== sheet.error) {
          await this.log(
            pluginId,
            started,
            `Could not make the ${sheet.raidName} soft-reserve sheet (lockout of ${lockout}); trying again in 5 minutes.`,
            reason,
          );
        }
      }
    }
  }

  /** Step 3: sheets whose closing time has come show as closed on their events' posts. */
  private async closeSheets(
    guildId: string,
    zone: string,
    now: Date,
    touched: Set<string>,
    pluginId: string,
  ): Promise<void> {
    const closing = await this.prisma.signupLootSheet.findMany({
      where: { guildId, closedShown: false, closesAt: { lte: now } },
      include: { events: { select: { id: true } } },
    });
    for (const sheet of closing) {
      // Claimed by flipping the flag, so two workers never both do it.
      const { count } = await this.prisma.signupLootSheet.updateMany({
        where: { id: sheet.id, closedShown: false },
        data: { closedShown: true },
      });
      if (count === 0 || !sheet.externalId) continue;
      for (const event of sheet.events) touched.add(event.id);
      await this.log(
        pluginId,
        Date.now(),
        `Closed the ${sheet.raidName} soft-reserves (lockout of ${lockoutLabel(sheet.lockoutStartsAt, zone)}).`,
      );
    }
  }

  /**
   * Step 4: the reminder replying to each event's sign-up post, from `remindMinutes` before it
   * until its sheet closes: posted once (mentioning who hasn't reserved), then edited as people
   * reserve (edits never ping), and a last time when the sheet closes.
   */
  private async remind(
    guildId: string,
    configs: Map<string, SignupRaidConfig>,
    now: Date,
    pluginId: string,
  ): Promise<void> {
    const events = await this.prisma.signupEvent.findMany({
      where: {
        guildId,
        lootEnabled: true,
        archivedAt: null,
        messageId: { not: null },
        lootReminderFinal: false,
        lootSheet: { externalId: { not: null } },
        OR: [{ lootReminderMessageId: { not: null } }, { startsAt: { gt: now } }],
      },
      include: {
        lootSheet: true,
        entries: {
          select: {
            discordUserId: true,
            status: true,
            groupNumber: true,
            character: { select: { firstName: true, lastName: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    // Each sheet is read once per pass.
    const reserves = new Map<string, Promise<SoftresReserve[] | null>>();
    for (const event of events) {
      const sheet = event.lootSheet!;
      const closed = sheet.closedShown || sheet.closesAt <= now;
      if (!event.lootReminderMessageId) {
        const config = configs.get(sheet.raidName);
        if (closed || !config) continue;
        if (now.getTime() < event.startsAt.getTime() - config.remindMinutes * MINUTE) continue;
      }
      const externalId = sheet.externalId!;
      if (!reserves.has(externalId)) {
        reserves.set(
          externalId,
          this.softres.get(externalId, now).then(
            (raid) => raid.reserves,
            (error: unknown) => {
              this.logger.warn(`Could not read softres.it sheet ${externalId}: ${String(error)}`);
              return null;
            },
          ),
        );
      }
      const reserved = await reserves.get(externalId);
      // softres.it didn't answer: try again next minute (a closed sheet keeps its last text).
      if (!reserved) continue;
      const people = event.entries.filter((entry) =>
        mustReserve({
          ...entry,
          characterName: entry.character
            ? `${entry.character.firstName} ${entry.character.lastName}`.trim()
            : null,
        }),
      );
      const names = await this.characterNames(
        guildId,
        people.map((person) => person.discordUserId),
      );
      const missing = people
        .filter((person) => {
          const own = person.character
            ? [`${person.character.firstName} ${person.character.lastName}`.trim()]
            : [];
          return !hasReserved(
            {
              discordUserId: person.discordUserId,
              names: [...own, ...(names.get(person.discordUserId) ?? [])],
            },
            reserved,
          );
        })
        .map((person) => person.discordUserId);
      const content = renderReminder({
        raidName: sheet.raidName,
        url: softresUrl(externalId),
        softReserves: sheet.softReserves,
        closesAt: sheet.closesAt,
        closed,
        missing,
      });
      if (!event.lootReminderMessageId) {
        await this.postReminder(event, content, missing.length, pluginId);
      } else if (content !== event.lootReminderContent) {
        try {
          await this.discord.editRichMessage(event.channelId, event.lootReminderMessageId, {
            content,
          });
          await this.prisma.signupEvent.update({
            where: { id: event.id },
            data: { lootReminderContent: content },
          });
        } catch (error) {
          if (!isDiscordError(error, UNKNOWN_MESSAGE)) throw error;
          // Deleted in Discord: it isn't posted again.
          await this.prisma.signupEvent.update({
            where: { id: event.id },
            data: { lootReminderFinal: true },
          });
          continue;
        }
      }
      if (closed) {
        await this.prisma.signupEvent.update({
          where: { id: event.id },
          data: { lootReminderFinal: true },
        });
      }
    }
  }

  private async postReminder(
    event: { id: string; title: string; channelId: string; messageId: string | null },
    content: string,
    missing: number,
    pluginId: string,
  ): Promise<void> {
    // Claimed first (an empty text), so two workers never both post it.
    const { count } = await this.prisma.signupEvent.updateMany({
      where: { id: event.id, lootReminderMessageId: null, lootReminderContent: null },
      data: { lootReminderContent: '' },
    });
    if (count === 0) return;
    const started = Date.now();
    try {
      const messageId = await this.discord.sendRichMessage(event.channelId, {
        content,
        mention: true,
        replyTo: event.messageId ?? undefined,
        suppressEmbeds: true,
      });
      await this.prisma.signupEvent.update({
        where: { id: event.id },
        data: { lootReminderMessageId: messageId, lootReminderContent: content },
      });
      await this.log(
        pluginId,
        started,
        missing > 0
          ? `Reminded ${missing === 1 ? '1 person' : `${missing} people`} to soft-reserve for “${event.title}”.`
          : `Everyone coming to “${event.title}” has soft-reserved.`,
      );
    } catch (error) {
      // Not posted: tried again next minute.
      await this.prisma.signupEvent.update({
        where: { id: event.id },
        data: { lootReminderContent: null },
      });
      await this.log(
        pluginId,
        started,
        `Could not post the soft-reserve reminder for “${event.title}”.`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  /** Every character of these people in the guild, by Discord id ("Shivan Darkwhisp"). */
  private async characterNames(
    guildId: string,
    discordUserIds: readonly string[],
  ): Promise<Map<string, string[]>> {
    const names = new Map<string, string[]>();
    if (discordUserIds.length === 0) return names;
    const characters = await this.prisma.character.findMany({
      where: {
        player: { discordUserId: { in: [...discordUserIds] } },
        guilds: { some: { guildId } },
      },
      select: { firstName: true, lastName: true, player: { select: { discordUserId: true } } },
    });
    for (const character of characters) {
      const id = character.player?.discordUserId;
      if (!id) continue;
      names.set(id, [
        ...(names.get(id) ?? []),
        `${character.firstName} ${character.lastName}`.trim(),
      ]);
    }
    return names;
  }

  private async findGuild(guildId: string): Promise<SignupGuild> {
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: GUILD_SELECT,
    });
    if (!guild) throw new BadRequestException('Unknown guild.');
    return guild;
  }

  /** Logs what it did as one of the plugin's runs, as the Plugins tab shows them. */
  private async log(
    pluginId: string,
    startedAt: number,
    result: string,
    error: string | null = null,
  ): Promise<void> {
    const status = error ? 'FAILED' : 'SUCCESS';
    try {
      await this.prisma.pluginRun.create({
        data: {
          pluginId,
          startedAt: new Date(startedAt),
          finishedAt: new Date(),
          status,
          result,
          error,
        },
      });
      await this.prisma.guildPlugin.update({
        where: { id: pluginId },
        data: {
          lastRunAt: new Date(startedAt),
          lastStatus: status,
          lastError: error,
          lastResult: result,
        },
      });
    } catch (caught) {
      // Removed meanwhile, most likely.
      this.logger.warn(`Could not log a run of plugin ${pluginId}: ${String(caught)}`);
    }
  }
}
