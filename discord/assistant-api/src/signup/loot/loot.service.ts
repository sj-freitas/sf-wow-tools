import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SignupLootSheet, SignupRaid } from '@prisma/client';
import { timezoneOfRegion } from '../../config/regions';
import { PrismaService } from '../../database/prisma.service';
import { DiscordBotService } from '../../discord/discord-bot.service';
import { isDiscordError, UNKNOWN_MESSAGE } from '../../discord/discord-errors';
import { getGame } from '../../game/games';
import { gameRaidOf } from '../raids';
import { GUILD_SELECT, SignupEventsService, type SignupGuild } from '../signup-events.service';
import {
  hasReserved,
  linkTextOf,
  lockoutLabel,
  lockoutResetOf,
  lockoutStartOf,
  LOOT_SYSTEMS,
  lootGroupConfigOf,
  lootSystemRaids,
  mustReserve,
  renderReminder,
  softresRaidOf,
  type LockoutReset,
  type LootGroupConfig,
  type LootSystemId,
} from './loot-rules';
import { SoftresClient, softresAdminUrl, softresUrl, type SoftresReserve } from './softres-client';

const MINUTE = 60_000;
/** A sheet softres.it refused is tried again after this long. */
const RETRY_MS = 5 * MINUTE;

/** A Loot System plugin, as the website's forms read it. */
export interface LootGroupDto extends LootGroupConfig {
  id: string;
  name: string;
  /** Paused: it makes no sheets or reminders until resumed. */
  enabled: boolean;
}

/** A loot system a Loot System plugin can use (`LOOT_SYSTEMS`). */
export interface LootSystemDto {
  id: LootSystemId;
  /** "softres.it". */
  name: string;
  /** "Soft-reserve on softres.it". */
  label: string;
  /** The raids of the guild's game version it has. */
  raids: string[];
}

/** A Loot System's newest sheet for a raid. */
export interface LootSheetDto {
  /** The Loot System plugin it belongs to. */
  pluginId: string;
  raidName: string;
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

/** What the website's event and Loot System forms read (`GET …/signup/loot`). */
export interface LootDto {
  /** The guild's Loot System plugins, oldest first: what an event can use. */
  groups: LootGroupDto[];
  /** The loot systems a Loot System can use (only softres.it so far). */
  systems: LootSystemDto[];
  /** When the raids' lockouts reset in the guild's region (server time). */
  lockoutReset: LockoutReset;
  /** Each Loot System's newest sheet per raid. */
  sheets: LootSheetDto[];
}

/** A Loot System plugin the worker works for. */
interface LootGroup extends LootGroupConfig {
  id: string;
  name: string;
}

/** What a sheet and its reminder are for: a raid of an event. */
interface LootRaid {
  eventId: string;
  /** Its `SignupRaid`, for one after the event's first; null for the first, the event itself. */
  raidId: string | null;
}

/** The loot fields a raid has, wherever it keeps them: its event's row or its own. */
type LootFields = Partial<
  Pick<
    SignupRaid,
    'lootSheetId' | 'lootReminderMessageId' | 'lootReminderContent' | 'lootReminderFinal'
  >
>;

/** Each raid of an event as loaded: the event itself, then each `SignupRaid`, with their `T`. */
const lootRaidsOf = <E extends { id: string }, R extends { id: string }>(
  event: E & { raids?: readonly R[] },
): (LootRaid & { row: E | R })[] => [
  { eventId: event.id, raidId: null, row: event },
  ...(event.raids ?? []).map((raid) => ({ eventId: event.id, raidId: raid.id, row: raid })),
];

/**
 * The loot system (Loot System plugins, each a group of soft-reserves with its own settings):
 * what the website's forms read, and the worker's part, each minute for every guild with a Loot
 * System on:
 *
 * 0. keeps each sheet's link text in step with its Loot System (the posts show it);
 * 1. links each upcoming event that uses a Loot System to that plugin's sheet for its raid's
 *    lockout (one per plugin, raid and lockout, shared by its events), which closes
 *    `closeMinutes` before the first of them;
 * 2. makes the sheets on softres.it that aren't made yet (it locks itself at the closing time);
 * 3. once a sheet closes, shows it on its events' posts;
 * 4. `remindMinutes` before each event, replies to its sign-up post mentioning who still has to
 *    reserve, and keeps that reply up to date as they do, until the sheet closes.
 *
 * On an event with several raids (`raids.ts`), each raid that uses a Loot System has its own sheet
 * and its own reminder. All of them close before the event starts: that is the only time it has.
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

  // ---- the website ----

  /** The guild's Loot System plugins, oldest first. */
  async groups(guildId: string): Promise<LootGroupDto[]> {
    const plugins = await this.prisma.guildPlugin.findMany({
      where: { guildId, kind: 'LOOT_SYSTEM' },
      select: { id: true, name: true, enabled: true, config: true },
      orderBy: { createdAt: 'asc' },
    });
    return plugins.map((plugin) => ({
      id: plugin.id,
      name: plugin.name,
      enabled: plugin.enabled,
      ...lootGroupConfigOf(plugin.config),
    }));
  }

  /**
   * The guild's Loot Systems, the loot systems they can use with the raids each has, the region's
   * lockout reset, and each Loot System's newest sheet per raid (the manage link for Officers).
   */
  async info(guildId: string, officer: boolean): Promise<LootDto> {
    const guild = await this.findGuild(guildId);
    const zone = timezoneOfRegion(guild.region);
    const [groups, sheets] = await Promise.all([
      this.groups(guildId),
      this.prisma.signupLootSheet.findMany({
        where: { guildId },
        orderBy: { lockoutStartsAt: 'desc' },
        distinct: ['raidName', 'pluginId'],
      }),
    ]);
    const now = new Date();
    return {
      groups,
      systems: (Object.keys(LOOT_SYSTEMS) as LootSystemId[]).map((id) => ({
        id,
        ...LOOT_SYSTEMS[id],
        raids: lootSystemRaids(id, guild.gameVersion),
      })),
      lockoutReset: lockoutResetOf(guild.region),
      // A removed Loot System's sheets stay in the table, unshown.
      sheets: sheets
        .filter((sheet) => groups.some((group) => group.id === sheet.pluginId))
        .map((sheet) => ({
          pluginId: sheet.pluginId,
          raidName: sheet.raidName,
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
        })),
    };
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
    // Events whose sign-up posts need drawing again (a link appeared or changed, it closed).
    const touched = new Set<string>();
    await this.syncLinkTexts(groups, touched);
    await this.linkEvents(guild, zone, groups, lockoutResetOf(guild.region), now, touched);
    await this.makeSheets(guild, zone, groups, now, touched);
    await this.closeSheets(guildId, zone, groups, now, touched);
    await this.remind(guildId, groups, now);
    for (const eventId of touched) this.events.refresh(eventId);
    await Promise.all([...touched].map((eventId) => this.events.settled(eventId)));
  }

  /**
   * Step 0: a Loot System renamed, or its link text changed: its sheets take the new text, and the
   * posts of their events still open show it.
   */
  private async syncLinkTexts(groups: Map<string, LootGroup>, touched: Set<string>) {
    for (const group of groups.values()) {
      const linkText = linkTextOf(group, group.name);
      const stale = await this.prisma.signupLootSheet.findMany({
        where: { pluginId: group.id, linkText: { not: linkText } },
        select: { id: true },
      });
      if (stale.length === 0) continue;
      const ids = stale.map((sheet) => sheet.id);
      await this.prisma.signupLootSheet.updateMany({
        where: { id: { in: ids } },
        data: { linkText },
      });
      await this.touchEventsOf(ids, touched);
    }
  }

  /** The events not archived that show any of these sheets, on any of their raids. */
  private async touchEventsOf(sheetIds: string[], touched: Set<string>): Promise<void> {
    const shown = { lootSheetId: { in: sheetIds } };
    for (const { id } of await this.prisma.signupEvent.findMany({
      where: { archivedAt: null, OR: [shown, { raids: { some: shown } }] },
      select: { id: true },
    })) {
      touched.add(id);
    }
  }

  /** Changes a raid's loot fields: the event's own for its first raid, its row's for the others. */
  private async save({ eventId, raidId }: LootRaid, data: LootFields): Promise<void> {
    if (raidId === null) {
      await this.prisma.signupEvent.update({ where: { id: eventId }, data });
    } else {
      await this.prisma.signupRaid.update({ where: { id: raidId }, data });
    }
  }

  /**
   * Step 1: each raid of the upcoming events that uses a Loot System gets that plugin's sheet for
   * its lockout (the region's weekly reset).
   */
  private async linkEvents(
    guild: SignupGuild,
    zone: string,
    groups: Map<string, LootGroup>,
    reset: LockoutReset,
    now: Date,
    touched: Set<string>,
  ): Promise<void> {
    const raids = getGame(guild.gameVersion)?.raids;
    const uses = { lootPluginId: { in: [...groups.keys()] } };
    const events = await this.prisma.signupEvent.findMany({
      where: {
        guildId: guild.id,
        kind: 'CHARACTERS',
        archivedAt: null,
        publishAt: null,
        startsAt: { gt: now },
        OR: [uses, { raids: { some: uses } }],
      },
      select: {
        id: true,
        title: true,
        location: true,
        startsAt: true,
        lootPluginId: true,
        lootSheet: true,
        raids: {
          select: { id: true, number: true, location: true, lootPluginId: true, lootSheet: true },
          orderBy: { number: 'asc' },
        },
      },
      orderBy: { startsAt: 'asc' },
    });
    const lootRaids = events.flatMap((event) =>
      lootRaidsOf(event).map((lootRaid) => ({ ...lootRaid, event })),
    );
    for (const { event, row, ...lootRaid } of lootRaids) {
      const group = groups.get(row.lootPluginId ?? '');
      if (!group) continue;
      const raid = gameRaidOf(raids, {
        title: event.title,
        location: row.location,
        raids: event.raids,
      });
      if (!raid || !lootSystemRaids(group.lootSystem, guild.gameVersion).includes(raid.name)) {
        // Not a raid its loot system has (any more): a sheet still open stops showing on it.
        if (row.lootSheet && !row.lootSheet.closedShown) {
          await this.save(lootRaid, { lootSheetId: null });
          touched.add(event.id);
        }
        continue;
      }
      const lockoutStartsAt = lockoutStartOf(event.startsAt, reset.weekday, reset.time, zone);
      const closesAt = new Date(event.startsAt.getTime() - group.closeMinutes * MINUTE);
      let sheet = row.lootSheet;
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
            system: group.lootSystem,
            softReserves: group.softReserves,
            linkText: linkTextOf(group, group.name),
            closesAt,
          },
          update: {},
        });
        await this.save(lootRaid, { lootSheetId: sheet.id });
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
    await this.touchEventsOf([sheet.id], touched);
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
        await this.touchEventsOf([sheet.id], touched);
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
    });
    for (const sheet of closing) {
      // Claimed by flipping the flag, so two workers never both do it.
      const { count } = await this.prisma.signupLootSheet.updateMany({
        where: { id: sheet.id, closedShown: false },
        data: { closedShown: true },
      });
      if (count === 0 || !sheet.externalId) continue;
      await this.touchEventsOf([sheet.id], touched);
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
   * reserve (edits never ping), and a last time when the sheet closes. One per raid with a sheet,
   * on an event with several.
   */
  private async remind(guildId: string, groups: Map<string, LootGroup>, now: Date): Promise<void> {
    // The raids whose reminder is still to post or to keep up to date.
    const open = {
      lootPluginId: { in: [...groups.keys()] },
      lootReminderFinal: false,
      lootSheet: { externalId: { not: null } },
    };
    const events = await this.prisma.signupEvent.findMany({
      where: {
        guildId,
        archivedAt: null,
        messageId: { not: null },
        OR: [open, { raids: { some: open } }],
      },
      include: {
        lootSheet: true,
        raids: {
          include: { lootSheet: true, places: { select: { entryId: true, groupNumber: true } } },
          orderBy: { number: 'asc' },
        },
        entries: {
          select: {
            id: true,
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
    // Two raids of an event with the same sheet (the same place twice): one reminder.
    const reminded = new Set<string>();
    const lootRaids = events.flatMap((event) =>
      lootRaidsOf(event).map((lootRaid) => ({ ...lootRaid, event })),
    );
    for (const { event, row, ...lootRaid } of lootRaids) {
      const sheet = row.lootSheet;
      if (row.lootReminderFinal || !sheet?.externalId || !groups.has(row.lootPluginId ?? '')) {
        continue;
      }
      if (reminded.has(`${event.id}:${sheet.id}`)) continue;
      reminded.add(`${event.id}:${sheet.id}`);
      const closed = sheet.closedShown || sheet.closesAt <= now;
      const group = groups.get(sheet.pluginId);
      if (!row.lootReminderMessageId) {
        if (closed || !group || event.startsAt <= now) continue;
        if (now.getTime() < event.startsAt.getTime() - group.remindMinutes * MINUTE) continue;
      }
      const externalId = sheet.externalId;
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
      // Who is in this raid's groups: on the sign-up for the first one, in its places for another.
      const places =
        'places' in row
          ? new Map(row.places.map((place) => [place.entryId, place.groupNumber]))
          : null;
      const people = event.entries.filter((entry) =>
        mustReserve({
          ...entry,
          groupNumber: places ? (places.get(entry.id) ?? null) : entry.groupNumber,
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
        linkText: sheet.linkText || group?.name || '',
        softReserves: sheet.softReserves,
        closesAt: sheet.closesAt,
        closed,
        missing,
      });
      if (!row.lootReminderMessageId) {
        await this.postReminder(event, lootRaid, content, missing.length, sheet.pluginId);
      } else if (content !== row.lootReminderContent) {
        try {
          await this.discord.editRichMessage(event.channelId, row.lootReminderMessageId, {
            content,
          });
          await this.save(lootRaid, { lootReminderContent: content });
        } catch (error) {
          if (!isDiscordError(error, UNKNOWN_MESSAGE)) throw error;
          // Deleted in Discord: it isn't posted again.
          await this.save(lootRaid, { lootReminderFinal: true });
          continue;
        }
      }
      if (closed) await this.save(lootRaid, { lootReminderFinal: true });
    }
  }

  private async postReminder(
    event: { title: string; channelId: string; messageId: string | null },
    lootRaid: LootRaid,
    content: string,
    missing: number,
    pluginId: string,
  ): Promise<void> {
    // Claimed first (an empty text), so two workers never both post it.
    const unclaimed = { lootReminderMessageId: null, lootReminderContent: null };
    const claimed = { lootReminderContent: '' };
    const { count } =
      lootRaid.raidId === null
        ? await this.prisma.signupEvent.updateMany({
            where: { id: lootRaid.eventId, ...unclaimed },
            data: claimed,
          })
        : await this.prisma.signupRaid.updateMany({
            where: { id: lootRaid.raidId, ...unclaimed },
            data: claimed,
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
      await this.save(lootRaid, {
        lootReminderMessageId: messageId,
        lootReminderContent: content,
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
      await this.save(lootRaid, { lootReminderContent: null });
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
