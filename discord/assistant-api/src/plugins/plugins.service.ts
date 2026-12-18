import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { GuildPlugin, PluginRun, Prisma, TaskRunStatus } from '@prisma/client';
import { DEFAULT_REGION, timezoneOfRegion } from '../config/regions';
import { resolveTimezone, SERVER_TIME } from '../config/timezones';
import { PrismaService } from '../database/prisma.service';
import { DiscordBotService } from '../discord/discord-bot.service';
import {
  describeSchedule,
  instantFromLocal,
  nextOccurrence,
  validateSchedule,
  type Schedule,
} from '../tasks/schedule';
import { PluginKindRegistry, type PluginContext, type PluginKindDef } from './plugin-kinds';

/** Plugins repeat; posts are the only things that run once. */
export type PluginScheduleKind = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'HOURLY' | 'EVERY_5_MINUTES';
const SCHEDULE_KINDS: readonly PluginScheduleKind[] = ['DAILY', 'WEEKLY', 'MONTHLY'];
const SCHEDULE_WORDS: Record<PluginScheduleKind, string> = {
  DAILY: 'daily',
  WEEKLY: 'weekly',
  MONTHLY: 'monthly',
  HOURLY: 'every hour',
  EVERY_5_MINUTES: 'every 5 minutes',
};
/** Kinds that run at no particular time of day: the stored time is a placeholder. */
const INTERVALS: readonly PluginScheduleKind[] = ['HOURLY', 'EVERY_5_MINUTES'];

export interface PluginKindDto {
  kind: string;
  label: string;
  description: string;
  /** It acts as things happen in Discord, not on a schedule. */
  live: boolean;
}

export interface PluginRunDto {
  id: string;
  startedAt: string;
  status: TaskRunStatus;
  result: string | null;
  error: string | null;
}

export interface PluginDto {
  id: string;
  kind: string;
  kindLabel: string;
  name: string;
  enabled: boolean;
  /** It acts as things happen in Discord: no schedule, next run or "Run now". */
  live: boolean;
  /** A live plugin: what keeps it from working right now ("Discord doesn't let the bot read…"). */
  notice: string | null;
  schedule: {
    kind: PluginScheduleKind;
    timeOfDay: string;
    weekday: number | null;
    dayOfMonth: number | null;
  };
  /** e.g. "Every day at 02:00". */
  scheduleText: string;
  /** The schedule's timezone: `ST` (the guild's server time) or a zone. */
  timezone: string;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: TaskRunStatus | null;
  lastError: string | null;
  lastResult: string | null;
  /** The kind's settings, e.g. a clean-up's server and channel. */
  config: Record<string, unknown>;
  recentRuns: PluginRunDto[];
}

export interface PluginInput {
  kind?: unknown;
  name?: unknown;
  enabled?: unknown;
  scheduleKind?: unknown;
  timeOfDay?: unknown;
  weekday?: unknown;
  dayOfMonth?: unknown;
  config?: unknown;
  /** Must be true to create a plugin: they delete things on their own, on a schedule. */
  confirm?: unknown;
  /**
   * Creating only: when it first runs, instead of at its schedule's next occurrence: `now`
   * (within the minute) or a wall-clock "yyyy-MM-ddTHH:mm" in the plugin's timezone.
   */
  firstRun?: unknown;
  /** The schedule's timezone: `ST` (server time, the default), `UTC`, an IANA zone or an offset. */
  timezone?: unknown;
}

/** What a live kind stores as its schedule: it has none (see `PluginKindDef.live`). */
const LIVE_SCHEDULE: Schedule = {
  kind: 'DAILY',
  timeOfDay: '00:00',
  weekday: null,
  dayOfMonth: null,
};

/** How many recent runs a plugin comes with: its Log in the Plugins tab. */
const RECENT_RUNS = 20;
const MAX_NAME = 80;

/** Plugins of a guild, for the backoffice's Plugins tab (Officers only). */
@Injectable()
export class PluginsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bot: DiscordBotService,
    private readonly registry: PluginKindRegistry,
  ) {}

  kinds(): PluginKindDto[] {
    return this.registry
      .all()
      .map(({ kind, label, description, live }) => ({ kind, label, description, live: !!live }));
  }

  /** The code of a kind of plugin; undefined for one whose feature was taken out. */
  kind(kind: string): PluginKindDef | undefined {
    return this.registry.get(kind);
  }

  async list(guildId: string): Promise<PluginDto[]> {
    const serverZone = await this.timezoneOf(guildId);
    const plugins = await this.prisma.guildPlugin.findMany({
      where: { guildId },
      orderBy: { createdAt: 'asc' },
      include: { runs: { orderBy: { startedAt: 'desc' }, take: RECENT_RUNS } },
    });
    const notices = await this.notices(plugins);
    return plugins.map((plugin) =>
      this.toDto(plugin, plugin.runs, serverZone, notices.get(plugin.kind)),
    );
  }

  /** One plugin, as the Plugins tab shows it. */
  async get(pluginId: string): Promise<PluginDto> {
    const plugin = await this.prisma.guildPlugin.findUnique({
      where: { id: pluginId },
      include: { runs: { orderBy: { startedAt: 'desc' }, take: RECENT_RUNS } },
    });
    if (!plugin) throw new NotFoundException('Plugin not found');
    const notices = await this.notices([plugin]);
    return this.toDto(
      plugin,
      plugin.runs,
      await this.timezoneOf(plugin.guildId),
      notices.get(plugin.kind),
    );
  }

  /** What keeps each live kind among `plugins` from working, asked once per kind. */
  private async notices(plugins: readonly GuildPlugin[]): Promise<Map<string, string | null>> {
    const notices = new Map<string, string | null>();
    for (const kind of new Set(plugins.map((plugin) => plugin.kind))) {
      const notice = this.registry.get(kind)?.notice;
      if (!notice) continue;
      notices.set(kind, await notice().catch(() => null));
    }
    return notices;
  }

  async create(guildId: string, userId: string, input: PluginInput): Promise<PluginDto> {
    const def = this.registry.get(String(input.kind));
    if (!def) throw new BadRequestException('Pick a kind of plugin.');
    if (input.confirm !== true) {
      throw new BadRequestException(
        def.live
          ? 'Confirm adding this plugin: it acts on its own, as messages arrive.'
          : 'Confirm adding this plugin: it acts on its own, on a schedule.',
      );
    }
    const serverZone = await this.timezoneOf(guildId);
    // A live kind has no schedule or timezone: a placeholder, and no next run.
    const ownZone = def.live ? null : this.parseTimezone(input.timezone);
    const timezone = this.zone(ownZone, serverZone);
    const schedule = def.live ? LIVE_SCHEDULE : this.parseSchedule(input, def);
    const config = await def.parseConfig(input.config, await this.context(guildId));
    const plugin = await this.prisma.guildPlugin.create({
      data: {
        guildId,
        kind: def.kind,
        name: this.parseName(input.name, def.label),
        enabled: input.enabled !== false,
        scheduleKind: schedule.kind,
        timeOfDay: schedule.timeOfDay!,
        weekday: schedule.weekday ?? null,
        dayOfMonth: schedule.dayOfMonth ?? null,
        timezone: ownZone,
        nextRunAt: def.live ? null : this.parseFirstRun(input.firstRun, schedule, timezone),
        config: config as Prisma.InputJsonValue,
        createdById: userId,
      },
    });
    def.onChange?.();
    return this.toDto(plugin, [], serverZone, (await this.notices([plugin])).get(plugin.kind));
  }

  /** Changes what is given: the name, the schedule, the settings, or pauses/resumes it. */
  async update(pluginId: string, input: PluginInput): Promise<PluginDto> {
    const plugin = await this.find(pluginId);
    const def = this.registry.get(plugin.kind);
    if (!def) throw new BadRequestException('This kind of plugin is no longer available.');
    const serverZone = await this.timezoneOf(plugin.guildId);
    // A live kind has no schedule to change.
    const timezoneChanged = input.timezone !== undefined && !def.live;
    const ownZone = timezoneChanged ? this.parseTimezone(input.timezone) : plugin.timezone;
    const timezone = this.zone(ownZone, serverZone);
    const data: Prisma.GuildPluginUpdateInput = {};
    if (timezoneChanged) data.timezone = ownZone;
    if (input.name !== undefined) data.name = this.parseName(input.name, def.label);
    if (input.config !== undefined) {
      const config = await def.parseConfig(input.config, {
        ...(await this.context(plugin.guildId)),
        pluginId: plugin.id,
      });
      data.config = config as Prisma.InputJsonValue;
      // Somewhere else now: an unfinished clean-up's place means nothing there.
      data.state = {};
    }
    const scheduleChanged =
      !def.live && (input.scheduleKind !== undefined || input.timeOfDay !== undefined);
    const schedule = scheduleChanged
      ? this.parseSchedule(
          {
            scheduleKind: input.scheduleKind ?? plugin.scheduleKind,
            timeOfDay: input.timeOfDay ?? plugin.timeOfDay,
            weekday: input.weekday ?? plugin.weekday,
            dayOfMonth: input.dayOfMonth ?? plugin.dayOfMonth,
          },
          def,
        )
      : this.scheduleOf(plugin);
    if (scheduleChanged) {
      data.scheduleKind = schedule.kind;
      data.timeOfDay = schedule.timeOfDay!;
      data.weekday = schedule.weekday ?? null;
      data.dayOfMonth = schedule.dayOfMonth ?? null;
    }
    if (input.enabled !== undefined) data.enabled = input.enabled === true;
    // Resumed or rescheduled: the next run is the next occurrence from now.
    if (
      !def.live &&
      (scheduleChanged || timezoneChanged || (input.enabled === true && !plugin.enabled))
    ) {
      data.nextRunAt = nextOccurrence(schedule, timezone, new Date());
    }
    const updated = await this.prisma.guildPlugin.update({
      where: { id: pluginId },
      data,
      include: { runs: { orderBy: { startedAt: 'desc' }, take: RECENT_RUNS } },
    });
    def.onChange?.();
    return this.toDto(
      updated,
      updated.runs,
      serverZone,
      (await this.notices([updated])).get(updated.kind),
    );
  }

  /** Runs it within the minute; its schedule carries on as before. */
  async runNow(pluginId: string): Promise<void> {
    const plugin = await this.find(pluginId);
    const def = this.registry.get(plugin.kind);
    if (def?.live) {
      throw new BadRequestException(
        `A ${def.label} acts as messages arrive: there is nothing to run.`,
      );
    }
    if (!plugin.enabled) throw new BadRequestException('Resume the plugin first.');
    const onRunNow = def?.onRunNow;
    await this.prisma.guildPlugin.update({
      where: { id: pluginId },
      data: {
        nextRunAt: new Date(),
        ...(onRunNow
          ? { state: onRunNow(plugin.state as Record<string, unknown>) as Prisma.InputJsonValue }
          : {}),
      },
    });
  }

  async remove(pluginId: string): Promise<void> {
    const plugin = await this.find(pluginId);
    await this.prisma.guildPlugin.delete({ where: { id: pluginId } });
    this.registry.get(plugin.kind)?.onChange?.();
  }

  async guildIdOf(pluginId: string): Promise<string> {
    return (await this.find(pluginId)).guildId;
  }

  async context(guildId: string): Promise<PluginContext> {
    const servers = await this.prisma.discordServer.findMany({
      where: { guildId },
      select: { discordId: true },
    });
    return { bot: this.bot, guildId, serverIds: servers.map((s) => s.discordId), clock: Date.now };
  }

  scheduleOf(plugin: GuildPlugin): Schedule {
    return {
      kind: plugin.scheduleKind,
      timeOfDay: plugin.timeOfDay,
      weekday: plugin.weekday,
      dayOfMonth: plugin.dayOfMonth,
    };
  }

  /** The zone a plugin's schedule is read in: its own, else the guild's server time. */
  async zoneOf(plugin: Pick<GuildPlugin, 'guildId' | 'timezone'>): Promise<string> {
    return this.zone(plugin.timezone, await this.timezoneOf(plugin.guildId));
  }

  private zone(own: string | null, serverZone: string): string {
    return (own && resolveTimezone(own, serverZone)) || serverZone;
  }

  /** What is stored: null for server time, else the zone as resolveTimezone spells it. */
  private parseTimezone(value: unknown): string | null {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text === '' || text.toUpperCase() === SERVER_TIME) return null;
    const zone = resolveTimezone(text, 'UTC');
    if (!zone) throw new BadRequestException('Unknown timezone.');
    return zone;
  }

  async timezoneOf(guildId: string): Promise<string> {
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: { region: true },
    });
    if (!guild) throw new NotFoundException('Guild not found');
    return timezoneOfRegion(guild.region ?? DEFAULT_REGION);
  }

  private parseSchedule(input: PluginInput, def: PluginKindDef): Schedule {
    const kind = input.scheduleKind as PluginScheduleKind;
    const allowed = def.scheduleKinds ?? SCHEDULE_KINDS;
    if (!allowed.includes(kind)) {
      const words = allowed.map((k) => SCHEDULE_WORDS[k]);
      throw new BadRequestException(
        allowed.length === 1
          ? `A ${def.label} runs ${words[0]}.`
          : `Pick how often: ${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}.`,
      );
    }
    const schedule: Schedule = {
      kind,
      timeOfDay: INTERVALS.includes(kind)
        ? '00:00'
        : typeof input.timeOfDay === 'string'
          ? input.timeOfDay
          : null,
      weekday: kind === 'WEEKLY' ? Number(input.weekday) : null,
      dayOfMonth: kind === 'MONTHLY' ? Number(input.dayOfMonth) : null,
    };
    const problems = validateSchedule(schedule);
    if (problems.length > 0) throw new BadRequestException(problems.join(' '));
    return schedule;
  }

  /** A new plugin's first run: now, a time picked in its timezone, or its schedule's. */
  private parseFirstRun(value: unknown, schedule: Schedule, timezone: string): Date | null {
    const now = new Date();
    if (value === undefined || value === null || value === '') {
      return nextOccurrence(schedule, timezone, now);
    }
    if (value === 'now') return now;
    const at = typeof value === 'string' ? instantFromLocal(value, timezone) : null;
    if (!at) throw new BadRequestException('Pick the date and time of the first run.');
    if (at <= now) throw new BadRequestException('Pick a first run in the future.');
    return at;
  }

  private parseName(value: unknown, fallback: string): string {
    const name = typeof value === 'string' ? value.trim() : '';
    if (name.length > MAX_NAME) {
      throw new BadRequestException(`The name can have at most ${MAX_NAME} characters.`);
    }
    return name || fallback;
  }

  private async find(pluginId: string): Promise<GuildPlugin> {
    const plugin = await this.prisma.guildPlugin.findUnique({ where: { id: pluginId } });
    if (!plugin) throw new NotFoundException('Plugin not found');
    return plugin;
  }

  private toDto(
    plugin: GuildPlugin,
    runs: PluginRun[],
    serverZone: string,
    notice: string | null = null,
  ): PluginDto {
    const schedule = this.scheduleOf(plugin);
    const timezone = this.zone(plugin.timezone, serverZone);
    const def = this.registry.get(plugin.kind);
    const live = !!def?.live;
    return {
      id: plugin.id,
      kind: plugin.kind,
      kindLabel: def?.label ?? plugin.kind,
      name: plugin.name,
      enabled: plugin.enabled,
      live,
      notice: live && plugin.enabled ? notice : null,
      schedule: {
        kind: plugin.scheduleKind as PluginScheduleKind,
        timeOfDay: plugin.timeOfDay,
        weekday: plugin.weekday,
        dayOfMonth: plugin.dayOfMonth,
      },
      scheduleText: live
        ? (def?.liveText ?? 'As messages arrive')
        : describeSchedule(schedule, timezone),
      timezone: plugin.timezone ?? SERVER_TIME,
      nextRunAt: plugin.enabled && !live ? (plugin.nextRunAt?.toISOString() ?? null) : null,
      lastRunAt: plugin.lastRunAt?.toISOString() ?? null,
      lastStatus: plugin.lastStatus,
      lastError: plugin.lastError,
      lastResult: plugin.lastResult,
      config: plugin.config as Record<string, unknown>,
      recentRuns: runs.map((run) => ({
        id: run.id,
        startedAt: run.startedAt.toISOString(),
        status: run.status,
        result: run.result,
        error: run.error,
      })),
    };
  }
}
