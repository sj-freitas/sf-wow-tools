import { BadRequestException, Injectable, type OnModuleInit } from '@nestjs/common';
import type { SignupEventKind } from '@prisma/client';
import { DateTime } from 'luxon';
import { timezoneOfRegion } from '../config/regions';
import { PrismaService } from '../database/prisma.service';
import { cleanChannel } from '../moderation/channel-cleaner';
import { parseGuildChannel } from '../plugins/plugin-channel';
import { PluginKindRegistry, type PluginKindDef } from '../plugins/plugin-kinds';
import { nextOccurrence } from '../tasks/schedule';
import { isEventKind } from './event-kinds';
import { DEFAULT_RAID_SIZE, parseRaidSize, type RaidSize } from './raid-size';
import { NAME_EVERY_RAID, parseRaids, parseTeams, type RaidInput } from './raids';
import { parseCriteria } from './signup-criteria';
import { SignupEventsService } from './signup-events.service';
import { MAX_DESCRIPTION_LENGTH, MAX_LOCATION_LENGTH, MAX_TITLE_LENGTH } from './signup-rules';
import { parseInviteTime, parseTimeOfDay, resolveTimezone, SERVER_TIME } from './signup-time';

/** The event a Recurring Event plugin posts each time, and where. */
export interface RecurringEventConfig {
  serverId: string;
  channelId: string;
  kind: SignupEventKind;
  title: string;
  description: string;
  location: string;
  /** When the event itself starts: the next one of this ISO weekday (1-7) and "HH:mm". */
  weekday: number;
  time: string;
  /**
   * When raid invites start, "HH:mm" in the same timezone as the event — the day before it when
   * that would be later than its time (invites at 23:45 for a raid at 00:30), exactly as a single
   * event's invite time works. '' (or missing, on a plugin saved before this) = no invite time.
   */
  inviteTime?: string;
  /** `ST` (the guild's server time, following its region) or an IANA zone / offset. */
  timezone: string;
  /**
   * Who may sign up to each event it posts (signup-criteria.ts): a minimum character level, the
   * guild flags one of which the character needs, and those it must have none of (missing on a
   * plugin saved before flags could be left out: none). Null and empty = anyone, as before.
   */
  minLevel: number | null;
  allowedAttributeIds: string[];
  excludedAttributeIds?: string[];
  /** How many people each event is for (raid-size.ts); 40 for a plugin saved before sizes. */
  raidSize?: RaidSize;
  /** How many teams each event is split into from the start (teams.ts); 1 when missing. */
  teams?: number;
  /**
   * The Loot System plugin its events use (loot/), or null for none. A Loot System used to list
   * the Recurring Events it covered; the migration that brought `raids` moved it here.
   */
  lootPluginId?: string | null;
  /**
   * The raids after the first, for a night with several (raids.ts): Barrow Deeps in two teams
   * after Onyxia with everyone. The first one's place, size, teams and Loot System are the ones
   * above. Missing: none.
   */
  raids?: Omit<RaidInput, 'raid'>[];
}

/** Between runs: where an unfinished clearing of the channel carries on, and its counts. */
interface RecurringEventState {
  cursor?: string;
  deletedSoFar?: number;
  archivedSoFar?: number;
  lastEventId?: string;
}

const plural = (count: number) => `${count} event${count === 1 ? '' : 's'}`;
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Recurring Event, a plugin kind of event sign-ups: each time it runs (e.g. every Wednesday at
 * 23:00) it archives the events still open in its channel, deletes every other message there
 * (pinned ones too) and posts the next event (e.g. next Wednesday's
 * raid at 20:00) from its saved form. Its first run (right after it is added, or at
 * a time picked for it: the plugins' `firstRun`) only posts. Editing the plugin changes the events it posts
 * from then on, never the one already posted; pausing it stops both the archiving and the posting.
 * Registered from here, not in `src/plugins`, so sign-ups stay removable on their own.
 */
@Injectable()
export class RecurringEventPlugin implements OnModuleInit {
  constructor(
    private readonly registry: PluginKindRegistry,
    private readonly events: SignupEventsService,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.registry.add(this.def);
  }

  readonly def: PluginKindDef<RecurringEventConfig> = {
    kind: 'RECURRING_EVENT',
    label: 'Recurring Event',
    description:
      'Posts the same sign-up event every week (e.g. a raid night), first archiving the previous one and deleting every other message of its channel, pinned ones too.',
    scheduleKinds: ['WEEKLY'],

    parseConfig: async (input, context) => {
      const config = (input ?? {}) as Record<string, unknown>;
      const { serverId, channelId } = await parseGuildChannel(config, context);
      const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
      const title = text(config.title);
      if (!title) throw new BadRequestException('Give the event a name.');
      if (title.length > MAX_TITLE_LENGTH) {
        throw new BadRequestException(`The name can be at most ${MAX_TITLE_LENGTH} characters.`);
      }
      const description = text(config.description);
      if (description.length > MAX_DESCRIPTION_LENGTH) {
        throw new BadRequestException(
          `The description can be at most ${MAX_DESCRIPTION_LENGTH} characters.`,
        );
      }
      const location = text(config.location);
      if (location.length > MAX_LOCATION_LENGTH) {
        throw new BadRequestException(
          `The location can be at most ${MAX_LOCATION_LENGTH} characters.`,
        );
      }
      const weekday = Number(config.weekday);
      if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
        throw new BadRequestException('Pick the day of the week the event is on.');
      }
      const time = text(config.time);
      if (!parseTimeOfDay(time)) {
        throw new BadRequestException('Write the event’s time as HH:mm, for example 20:00.');
      }
      const inviteTime = text(config.inviteTime);
      if (inviteTime && !parseTimeOfDay(inviteTime)) {
        throw new BadRequestException('Write the invite time as HH:mm, for example 19:45.');
      }
      const timezone = text(config.timezone) || SERVER_TIME;
      if (!resolveTimezone(timezone, 'UTC')) throw new BadRequestException('Unknown timezone.');
      // The events it posts carry these; a flag deleted later just drops out when they are read.
      const criteria = parseCriteria(config, await this.events.criteriaFlags(context.guildId));
      const raidSize = parseRaidSize(config.raidSize);
      if (typeof raidSize === 'string') throw new BadRequestException(raidSize);
      const teams = parseTeams(config.teams);
      if (typeof teams === 'string') throw new BadRequestException(teams);
      const kind = isEventKind(config.kind) ? config.kind : 'CHARACTERS';
      const parsed = parseRaids(config.raids);
      if (typeof parsed === 'string') throw new BadRequestException(parsed);
      // A members event has no raids to have more of.
      const raids = (kind === 'CHARACTERS' ? (parsed ?? []) : []).map(
        ({ location: place, raidSize: size, teams: split, lootPluginId: loot }) => ({
          location: place,
          raidSize: size,
          teams: split,
          lootPluginId: loot,
        }),
      );
      if (raids.length > 0 && !location) throw new BadRequestException(NAME_EVERY_RAID);
      const lootPluginId = text(config.lootPluginId) || null;
      await this.events.assertLootPlugins(context.guildId, [
        lootPluginId,
        ...raids.map((raid) => raid.lootPluginId),
      ]);
      return {
        serverId,
        channelId,
        kind,
        title,
        description,
        location,
        weekday,
        time,
        inviteTime,
        timezone,
        minLevel: criteria.minLevel,
        allowedAttributeIds: [...criteria.allowedAttributeIds],
        excludedAttributeIds: [...criteria.excludedAttributeIds],
        raidSize: raidSize ?? DEFAULT_RAID_SIZE,
        teams: teams ?? 1,
        lootPluginId,
        raids,
      };
    },

    run: async (plugin, context, deadline) => {
      const config = plugin.config;
      const state = plugin.state as RecurringEventState;
      const guild = await this.events.findGuild(plugin.guildId);
      const serverZone = timezoneOfRegion(guild.region);
      const zone = resolveTimezone(config.timezone, serverZone) ?? serverZone;
      const now = new Date(context.clock());

      // The first post (when the plugin is added, or at the time picked for it) archives and
      // deletes nothing; from then on each run empties the channel and posts the next event.
      const firstPost =
        (await this.prisma.pluginRun.count({
          where: { pluginId: plugin.id, status: 'SUCCESS' },
        })) === 0;
      const open = firstPost
        ? []
        : await this.prisma.signupEvent.findMany({
            where: { guildId: plugin.guildId, channelId: config.channelId, archivedAt: null },
            select: { id: true },
          });
      for (const event of open) await this.events.archive(event.id);
      const archivedSoFar = (state.archivedSoFar ?? 0) + open.length;

      // Then every message of the channel, pinned and bots' ones too (Channel Clean Up's code, set
      // to keep nothing). A big channel takes a few runs a minute apart; the event is posted after.
      let deleted = state.deletedSoFar ?? 0;
      if (!firstPost) {
        const cleaned = await cleanChannel(
          context.bot,
          config.channelId,
          { keepBotMessages: false, keepPinned: false, before: state.cursor, deadline },
          context.clock,
        );
        deleted += cleaned.deleted;
        if (!cleaned.done) {
          return {
            result: `Deleting the channel's messages (${deleted} so far); posting after.`,
            state: { cursor: cleaned.cursor, deletedSoFar: deleted, archivedSoFar },
            more: true,
          };
        }
      }

      const startsAt = nextOccurrence(
        { kind: 'WEEKLY', weekday: config.weekday, timeOfDay: config.time },
        zone,
        now,
      )!;
      // When invites start this week, from the time in the form: on the event's day, or the day
      // before when that would be after it starts. A time that does not exist that day (the clocks
      // change that night) leaves this event without one rather than stopping the post.
      const invites = config.inviteTime ? parseInviteTime(startsAt, config.inviteTime, zone) : null;
      const invitesAt = typeof invites === 'string' ? null : invites;
      const loot = await this.lootSystemsOf(plugin.guildId);
      const event = await this.events.create(
        guild,
        await this.ownerOf(plugin.createdById, plugin.name),
        {
          kind: config.kind,
          title: config.title,
          description: config.description,
          location: config.location,
          startsAt,
          invitesAt,
          timezone: zone,
          criteria: {
            minLevel: config.minLevel ?? null,
            allowedAttributeIds: config.allowedAttributeIds ?? [],
            excludedAttributeIds: config.excludedAttributeIds ?? [],
          },
          raidSize: config.raidSize ?? DEFAULT_RAID_SIZE,
          teams: config.teams ?? 1,
          lootPluginId: loot(config.lootPluginId),
          raids: (config.raids ?? []).map((raid) => ({
            ...raid,
            lootPluginId: loot(raid.lootPluginId),
          })),
        },
        { serverId: config.serverId, channelId: config.channelId },
      );
      const when = DateTime.fromJSDate(startsAt, { zone }).toFormat('ccc d LLL, HH:mm');
      const cleared = [
        archivedSoFar > 0 ? `archived ${plural(archivedSoFar)}` : '',
        deleted > 0 ? `deleted ${deleted} message${deleted === 1 ? '' : 's'}` : '',
      ].filter(Boolean);
      const invitesFrom = invitesAt
        ? `, invites from ${DateTime.fromJSDate(invitesAt, { zone }).toFormat('HH:mm')}`
        : '';
      const posted = `“${event.title}” for ${when}${invitesFrom}.`;
      const said =
        cleared.length > 0
          ? `${capitalize(cleared.join(', '))}; posted ${posted}`
          : `Posted ${posted}`;
      return {
        result: typeof invites === 'string' ? `${said} No invite time: ${invites}` : said,
        state: { lastEventId: event.id },
      };
    },
  };

  /**
   * Which Loot System a raid's events use: the one picked for it, or null once that one was
   * removed (the event is posted all the same). A paused one counts: it carries on once resumed.
   */
  private async lootSystemsOf(
    guildId: string,
  ): Promise<(pluginId: string | null | undefined) => string | null> {
    const lootSystems = await this.prisma.guildPlugin.findMany({
      where: { guildId, kind: 'LOOT_SYSTEM' },
      select: { id: true },
    });
    return (pluginId) => lootSystems.find((loot) => loot.id === pluginId)?.id ?? null;
  }

  /**
   * The events it posts belong to the Officer who added the plugin (they and Officers manage
   * them); if that account is gone, to no one in particular, so only Officers do.
   */
  private async ownerOf(
    userId: string | null,
    fallbackName: string,
  ): Promise<{ discordId: string; name: string }> {
    const user = userId
      ? await this.prisma.user.findUnique({
          where: { id: userId },
          select: { discordId: true, username: true, displayName: true },
        })
      : null;
    return user
      ? { discordId: user.discordId, name: user.displayName ?? user.username }
      : { discordId: '0', name: fallbackName };
  }
}
