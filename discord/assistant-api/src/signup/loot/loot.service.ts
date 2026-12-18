import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SignupLootSheet } from '@prisma/client';
import { timezoneOfRegion } from '../../config/regions';
import { PrismaService } from '../../database/prisma.service';
import { DiscordBotService } from '../../discord/discord-bot.service';
import { isDiscordError, UNKNOWN_MESSAGE } from '../../discord/discord-errors';
import { getGame } from '../../game/games';
import { raidOf } from '../../game/raid-scripts/raid-assignments';
import { GUILD_SELECT, SignupEventsService, type SignupGuild } from '../signup-events.service';
import { parseTimeOfDay } from '../signup-time';
import {
  DEFAULT_RESET,
  hasReserved,
  lockoutLabel,
  lockoutStartOf,
  lootGroupConfigOf,
  mustReserve,
  renderReminder,
  softresRaidOf,
  type LootGroupConfig,
} from './loot-rules';
import { SoftresClient, softresAdminUrl, softresUrl, type SoftresReserve } from './softres-client';

const MINUTE = 60_000;
/** A sheet softres.it refused is tried again after this long. */
const RETRY_MS = 5 * MINUTE;

/** A Loot System plugin, as the event form offers it and the worker reads it. */
export interface LootGroupDto extends Omit<LootGroupConfig, 'lootSystem'> {
  id: string;
  name: string;
  /** Paused: it makes no sheets or reminders until resumed. */
  enabled: boolean;
}

/** A raid's settings on the Raid Instance Config tab, and its newest sheets. */
export interface RaidLootConfigDto {
  raidName: string;
  /** softres.it knows the raid, so it can have soft-reserves. */
  softresSupported: boolean;
  resetWeekday: number;
  resetTime: string;
  /** Each Loot System's newest sheet for it (the lockout of its latest raid). */
  sheets: LootSheetDto[];
}

export interface LootSheetDto {
  /** The Loot System's name. */
  group: string;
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

/** What the Raid Instance Config tab and the event form read. */
export interface RaidConfigsDto {
  canEdit: boolean;
  /** The guild's Loot System plugins, oldest first: what an event can use. */
  groups: LootGroupDto[];
  raids: RaidLootConfigDto[];
}

/** A Loot System plugin the worker works for. */
interface LootGroup extends LootGroupConfig {
  id: string;
  name: string;
}

/**
 * The loot system (Loot System plugins, each a group of soft-reserves with its own settings): the
 * raids' lockout resets (the Raid Instance Config tab), and the worker's part, each minute for
 * every guild with a Loot System on:
 *
 * 1. links each upcoming event that uses a Loot System to that plugin's sheet for its raid's
 *    lockout (one per plugin, raid and lockout, shared by its events), which closes
 *    `closeMinutes` before the first of them;
 * 2. makes the sheets on softres.it that aren't made yet (it locks itself at the closing time);
 * 3. once a sheet closes, shows it on its events' posts;
 * 4. `remindMinutes` before each event, replies to its sign-up post mentioning who still has to
 *    reserve, and keeps that reply up to date as they do, until the sheet closes.
 *
 * What it does is logged as the runs of the plugin it does it for.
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

  /** The guild's Loot System plugins, oldest first. */
  async groups(guildId: string): Promise<LootGroupDto[]> {
    const plugins = await this.prisma.guildPlugin.findMany({
      where: { guildId, kind: 'LOOT_SYSTEM' },
      select: { id: true, name: true, enabled: true, config: true },
      orderBy: { createdAt: 'asc' },
    });
    return plugins.map((plugin) => {
      const { softReserves, closeMinutes, remindMinutes, recurringEventIds } = lootGroupConfigOf(
        plugin.config,
      );
      return {
        id: plugin.id,
        name: plugin.name,
        enabled: plugin.enabled,
        softReserves,
        closeMinutes,
        remindMinutes,
        recurringEventIds,
      };
    });
  }

  /**
   * Every raid of the guild's game version, with its lockout reset (or the default) and each Loot
   * System's newest sheet for it; and the Loot Systems, for the event form.
   */
  async raidConfigs(guildId: string, officer: boolean): Promise<RaidConfigsDto> {
    const guild = await this.findGuild(guildId);
    const zone = timezoneOfRegion(guild.region);
    const raids = getGame(guild.gameVersion)?.raids ?? [];
    const [rows, sheets, groups] = await Promise.all([
      this.prisma.signupRaidConfig.findMany({ where: { guildId } }),
      this.prisma.signupLootSheet.findMany({
        where: { guildId },
        orderBy: { lockoutStartsAt: 'desc' },
        distinct: ['raidName', 'pluginId'],
      }),
      this.groups(guildId),
    ]);
    const now = new Date();
    return {
      canEdit: officer,
      groups,
      raids: raids.map((raid) => {
        const row = rows.find((r) => r.raidName === raid.name);
        return {
          raidName: raid.name,
          softresSupported: softresRaidOf(guild.gameVersion, raid.name) !== null,
          resetWeekday: row?.resetWeekday ?? DEFAULT_RESET.resetWeekday,
          resetTime: row?.resetTime ?? DEFAULT_RESET.resetTime,
          // A removed Loot System's sheets stay in the table, unshown.
          sheets: groups.flatMap((group) => {
            const sheet = sheets.find((s) => s.raidName === raid.name && s.pluginId === group.id);
            return sheet
              ? [
                  {
                    group: group.name,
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
                  },
                ]
              : [];
          }),
        };
      }),
    };
  }

  /**
   * Saves when a raid's lockout resets (Officers). It applies to the sheets made from then on; a
   * sheet already made keeps its lockout.
   */
  async saveRaidConfig(guildId: string, raidName: string, body: Record<string, unknown>) {
    const guild = await this.findGuild(guildId);
    const raid = (getGame(guild.gameVersion)?.raids ?? []).find((r) => r.name === raidName);
    if (!raid) throw new BadRequestException('That raid is not one of the game version’s.');
    const weekday =
      typeof body.resetWeekday === 'string' ? Number(body.resetWeekday) : body.resetWeekday;
    if (typeof weekday !== 'number' || !Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
      throw new BadRequestException('Pick the day the lockout resets.');
    }
    const time = typeof body.resetTime === 'string' ? parseTimeOfDay(body.resetTime) : null;
    if (!time) throw new BadRequestException('Write the reset time as HH:mm, for example 05:00.');
    const resetTime = `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;
    const data = { resetWeekday: weekday, resetTime };
    await this.prisma.signupRaidConfig.upsert({
      where: { guildId_raidName: { guildId, raidName: raid.name } },
      create: { guildId, raidName: raid.name, ...data },
      update: data,
    });
  }

  // ---- the worker ----

  /** One pass over every guild with a Loot System on. Never throws. */
  async tick(now: Date = new Date()): Promise<void> {
    let plugins: { id: string; guildId: string; name: string; config: unknown }[];
    try {
      plugins = await this.prisma.guildPlugin.findMany({
        where: { kind: 'LOOT_SYSTEM', enabled: true },
        select: { id: true, guildId: true, name: true, config: true },
        orderBy: { createdAt: 'asc' },
      });
    } catch (error) {
      this.logger.warn(`Loot tick failed: ${String(error)}`);
      return;
    }
    const byGuild = new Map<string, Map<string, LootGroup>>();
    for (const plugin of plugins) {
      const groups = byGuild.get(plugin.guildId) ?? new Map<string, LootGroup>();
      groups.set(plugin.id, {
        id: plugin.id,
        name: plugin.name,
        ...lootGroupConfigOf(plugin.config),
      });
      byGuild.set(plugin.guildId, groups);
    }
    for (const [guildId, groups] of byGuild) {
      try {
        await this.tickGuild(guildId, groups, now);
      } catch (error) {
        this.logger.warn(`Loot tick of guild ${guildId} failed: ${String(error)}`);
      }
    }
  }

  /** One guild's pass, for its Loot Systems that are on (by plugin id). */
  async tickGuild(guildId: string, groups: Map<string, LootGroup>, now: Date): Promise<void> {
    const guild = await this.findGuild(guildId);
    const zone = timezoneOfRegion(guild.region);
    const resets = new Map(
      (await this.prisma.signupRaidConfig.findMany({ where: { guildId } })).map((config) => [
        config.raidName,
        config,
      ]),
    );
    // Events whose sign-up posts need drawing again (a link appeared, it closed).
    const touched = new Set<string>();
    await this.linkEvents(guild, zone, groups, resets, now, touched);
    await this.makeSheets(guild, zone, groups, now, touched);
    await this.closeSheets(guildId, zone, groups, now, touched);
    await this.remind(guildId, groups, now);
    for (const eventId of touched) this.events.refresh(eventId);
    await Promise.all([...touched].map((eventId) => this.events.settled(eventId)));
  }

  /**
   * Step 1: each upcoming event that uses a Loot System gets that plugin's sheet for its raid's
   * lockout.
   */
  private async linkEvents(
    guild: SignupGuild,
    zone: string,
    groups: Map<string, LootGroup>,
    resets: Map<string, { resetWeekday: number; resetTime: string }>,
    now: Date,
    touched: Set<string>,
  ): Promise<void> {
    const raids = getGame(guild.gameVersion)?.raids;
    const events = await this.prisma.signupEvent.findMany({
      where: {
        guildId: guild.id,
        lootPluginId: { in: [...groups.keys()] },
        kind: 'CHARACTERS',
        archivedAt: null,
        publishAt: null,
        startsAt: { gt: now },
      },
      select: {
        id: true,
        title: true,
        location: true,
        startsAt: true,
        lootPluginId: true,
        lootSheet: true,
      },
      orderBy: { startsAt: 'asc' },
    });
    for (const event of events) {
      const group = groups.get(event.lootPluginId!)!;
      const raid = raidOf(raids, event.location, event.title);
      if (!raid || !softresRaidOf(guild.gameVersion, raid.name)) {
        // Not a raid softres.it has (any more): a sheet still open stops showing on it.
        if (event.lootSheet && !event.lootSheet.closedShown) {
          await this.prisma.signupEvent.update({
            where: { id: event.id },
            data: { lootSheetId: null },
          });
          touched.add(event.id);
        }
        continue;
      }
      const reset = resets.get(raid.name) ?? DEFAULT_RESET;
      const lockoutStartsAt = lockoutStartOf(
        event.startsAt,
        reset.resetWeekday,
        reset.resetTime,
        zone,
      );
      const closesAt = new Date(event.startsAt.getTime() - group.closeMinutes * MINUTE);
      let sheet = event.lootSheet;
      if (
        !sheet ||
        sheet.pluginId !== group.id ||
        sheet.raidName !== raid.name ||
        sheet.lockoutStartsAt.getTime() !== lockoutStartsAt.getTime()
      ) {
        sheet = await this.prisma.signupLootSheet.upsert({
          where: {
            pluginId_raidName_lockoutStartsAt: {
              pluginId: group.id,
              raidName: raid.name,
              lockoutStartsAt,
            },
          },
          create: {
            guildId: guild.id,
            pluginId: group.id,
            raidName: raid.name,
            lockoutStartsAt,
            system: 'SOFTRES',
            softReserves: group.softReserves,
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
        await this.moveClosing(sheet, closesAt, zone, touched);
      }
    }
  }

  private async moveClosing(
    sheet: SignupLootSheet,
    closesAt: Date,
    zone: string,
    touched: Set<string>,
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
        sheet.pluginId,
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
    groups: Map<string, LootGroup>,
    now: Date,
    touched: Set<string>,
  ): Promise<void> {
    const pending = await this.prisma.signupLootSheet.findMany({
      where: {
        guildId: guild.id,
        pluginId: { in: [...groups.keys()] },
        externalId: null,
        closesAt: { gt: now },
      },
      include: { events: { select: { id: true } } },
    });
    for (const sheet of pending) {
      if (sheet.error && sheet.updatedAt.getTime() > now.getTime() - RETRY_MS) continue;
      const softres = softresRaidOf(guild.gameVersion, sheet.raidName);
      if (!softres) continue;
      const group = groups.get(sheet.pluginId)!;
      const lockout = lockoutLabel(sheet.lockoutStartsAt, zone);
      const started = Date.now();
      try {
        const made = await this.softres.create({
          ...softres,
          faction: guild.faction === 'HORDE' ? 'horde' : 'alliance',
          reserves: sheet.softReserves,
          closesAt: sheet.closesAt,
          ownerDiscordId: this.ownerDiscordId,
          note: `${guild.name} · ${group.name} · ${sheet.raidName} · lockout of ${lockout}`,
        });
        const { count } = await this.prisma.signupLootSheet.updateMany({
          where: { id: sheet.id, externalId: null },
          data: { externalId: made.id, adminToken: made.adminToken, error: null },
        });
        if (count === 0) continue;
        for (const event of sheet.events) touched.add(event.id);
        await this.log(
          sheet.pluginId,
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
            sheet.pluginId,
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
    groups: Map<string, LootGroup>,
    now: Date,
    touched: Set<string>,
  ): Promise<void> {
    const closing = await this.prisma.signupLootSheet.findMany({
      where: {
        guildId,
        pluginId: { in: [...groups.keys()] },
        closedShown: false,
        closesAt: { lte: now },
      },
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
        sheet.pluginId,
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
  private async remind(guildId: string, groups: Map<string, LootGroup>, now: Date): Promise<void> {
    const events = await this.prisma.signupEvent.findMany({
      where: {
        guildId,
        lootPluginId: { in: [...groups.keys()] },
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
      const group = groups.get(sheet.pluginId);
      if (!event.lootReminderMessageId) {
        if (closed || !group) continue;
        if (now.getTime() < event.startsAt.getTime() - group.remindMinutes * MINUTE) continue;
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
        await this.postReminder(event, content, missing.length, sheet.pluginId);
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
