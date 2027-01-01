import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, SignupAssignment, SignupStatus } from '@prisma/client';
import { DateTime } from 'luxon';
import { formatCharacterName } from '../characters/character-name';
import type { RaidConfig } from '../game/game-config';
import { getGame } from '../game/games';
import { bossHasMap, strategiesOf } from '../game/raid-scripts/raid-assignments';
import { timezoneOfRegion } from '../config/regions';
import { PrismaService } from '../database/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { parseSnowflake } from '../tasks/post-task';
import { isMarker, readLines } from './assignment-lines';
import { storedBlessings } from './signup-blessings';
import { isEventKind, layoutOf } from './event-kinds';
import { SignupAccessService } from './signup-access.service';
import { SignupAssignmentsService } from './signup-assignments.service';
import { describeCriteria, parseCriteria, reasonFor, type Criteria } from './signup-criteria';
import { parseRaidSize } from './raid-size';
import { toEntryDto } from './signup-dto';
import { SignupEntriesService } from './signup-entries.service';
import {
  SignupEventsService,
  type EntryRow,
  type EventInput,
  type EventRow,
  type SignupGuild,
} from './signup-events.service';
import { messageUrl } from './signup-messages';
import {
  canCreateEvents,
  canManageEvent,
  canOrganizeEvent,
  canPostIn,
  isClosed,
  isScheduled,
  type Placement,
  type SignupViewer,
} from './signup-rules';
import { localParts, parseEventStart, parseInviteTime, resolveTimezone } from './signup-time';
import {
  eventOfRaid,
  FIRST_RAID,
  gameRaidOf,
  parseRaids,
  parseTeams,
  raidLabel,
  raidNumbers,
  raidsOf,
} from './raids';
import { teamsOf } from './teams';
import { parseLootLink } from './loot/loot-rules';
import { eventLootView, lootLinkOf } from './loot/loot-view';

/** An event's soft-reserve sheet, once made, or its own loot link, for its page (loot/loot-view.ts). */
const lootDto = (event: Parameters<typeof eventLootView>[0]) => {
  const loot = eventLootView(event);
  return loot ? { ...loot, closesAt: loot.closesAt?.toISOString() ?? null } : null;
};

/**
 * Every team of the event (of the raid it is seen as), in order (one unless it is split,
 * teams.ts): its setup post and raid roles. A later team's leader is null until someone is picked.
 */
const teamDtos = (event: EventRow) =>
  teamsOf(event).map((team) => ({
    team: team.number,
    setupPostUrl: team.setupMessageId
      ? messageUrl(event.serverId, event.channelId, team.setupMessageId)
      : null,
    setupMentions: team.setupMentions,
    setupShowsBench: team.setupShowsBench,
    leaderDiscordUserId: team.leaderDiscordUserId,
    masterLooterDiscordUserId: team.masterLooterDiscordUserId,
  }));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A logged-in user (backoffice or MCP). */
export interface SignupUser {
  id: string;
  discordId: string;
  displayName: string;
}

/** The fields of the event form, as sent (validated here). */
export type EventBody = Record<string, unknown>;

export interface EventListQuery {
  /** `upcoming` (default; soonest first), `past` (started, newest first) or `archived`. */
  view?: string;
  /** Archived only: the event's day in server time (YYYY-MM-DD), both included. */
  from?: string;
  to?: string;
  /** Archived only: words in the name, or its Discord post's id or link. */
  q?: string;
  /** An id or a message link: the event with that Discord post, in any view. */
  discordPostId?: string;
}

/**
 * A Discord post's id, from the id itself or a message link
 * (https://discord.com/channels/<server>/<channel>/<message>); null for anything else.
 */
export function discordPostIdOf(text: string | undefined): string | null {
  const value = (text ?? '').trim();
  if (/^\d{15,25}$/.test(value)) return value;
  return (
    /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/channels\/(?:\d+|@me)\/\d+\/(\d{15,25})\/?$/.exec(
      value,
    )?.[1] ?? null
  );
}

/**
 * Events as a logged-in user lists, reads and creates them: the backoffice (`SignupController`)
 * and the MCP tools (`SignupMcpTools`) both go through here, so who may do what (signup-rules.ts)
 * is checked the same way.
 */
@Injectable()
export class SignupUserEventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly access: SignupAccessService,
    private readonly events: SignupEventsService,
    private readonly entries: SignupEntriesService,
    private readonly assignments: SignupAssignmentsService,
  ) {}

  /** The guild and who the user is in it; throws unless they are in it. */
  async context(
    user: SignupUser,
    guildId: string,
  ): Promise<{ guild: SignupGuild; viewer: SignupViewer }> {
    if (!UUID.test(guildId)) throw new BadRequestException('Unknown guild.');
    const guild = await this.events.findGuild(guildId);
    const viewer = await this.access.forUser(user, guild);
    return { guild, viewer };
  }

  async list(user: SignupUser, guildId: string, query: EventListQuery = {}) {
    const { view, from, to, q, discordPostId } = query;
    const { guild, viewer } = await this.context(user, guildId);
    const now = new Date();
    let where: Prisma.SignupEventWhereInput;
    let orderBy: Prisma.SignupEventOrderByWithRelationInput;
    let take: number;
    const searchedPost = discordPostIdOf(q);
    if (discordPostId !== undefined) {
      const postId = discordPostIdOf(discordPostId);
      if (!postId) throw new BadRequestException('That is not a Discord post id or message link.');
      where = { guildId, discordPostId: postId };
      orderBy = { startsAt: 'desc' };
      take = 1;
    } else if (view === 'archived') {
      const zone = timezoneOfRegion(guild.region);
      const day = (value: string | undefined, end: boolean): Date | undefined => {
        if (!value) return undefined;
        const parsed = DateTime.fromISO(value, { zone });
        if (!parsed.isValid) throw new BadRequestException('Write dates as YYYY-MM-DD.');
        return (end ? parsed.endOf('day') : parsed.startOf('day')).toJSDate();
      };
      const after = day(from, false);
      const before = day(to, true);
      where = {
        guildId,
        archivedAt: { not: null },
        ...(after || before ? { startsAt: { gte: after, lte: before } } : {}),
        ...(searchedPost
          ? { discordPostId: searchedPost }
          : q?.trim()
            ? { title: { contains: q.trim(), mode: 'insensitive' } }
            : {}),
      };
      orderBy = { startsAt: 'desc' };
      take = 100;
    } else {
      const past = view === 'past';
      where = { guildId, archivedAt: null, startsAt: past ? { lte: now } : { gt: now } };
      orderBy = { startsAt: past ? 'desc' : 'asc' };
      take = past ? 30 : 100;
    }
    // Scheduled events are drafts: only organisers see them (Officers all of them, anyone else
    // only their own).
    if (!viewer.isOfficer) {
      where = {
        AND: [where, { OR: [{ publishAt: null }, { createdByDiscordId: viewer.discordId }] }],
      };
    }
    const events = await this.prisma.signupEvent.findMany({
      where,
      orderBy,
      take,
      include: {
        entries: { select: { status: true, discordUserId: true } },
        raids: { select: { number: true, location: true } },
      },
    });
    return events.map((event) => {
      const counts: Record<SignupStatus, number> = {
        AVAILABLE: 0,
        LATE: 0,
        TENTATIVE: 0,
        ABSENT: 0,
      };
      for (const entry of event.entries) counts[entry.status]++;
      return {
        id: event.id,
        title: event.title,
        startsAt: event.startsAt.toISOString(),
        timezone: event.timezone,
        closed: isClosed(event, now),
        archivedAt: event.archivedAt?.toISOString() ?? null,
        publishAt: event.publishAt?.toISOString() ?? null,
        discordPostId: event.discordPostId,
        // May delete it (the archived list's Delete button).
        canManage: canManageEvent(viewer, event),
        // Of an event with several raids, every one's ("Onyxia's Lair + Barrow Deeps").
        location:
          event.raids.length > 0
            ? raidNumbers(event)
                .map((number) => raidLabel(event, number))
                .join(' + ')
            : event.location,
        kind: event.kind,
        createdByName: event.createdByName,
        counts,
        myStatus:
          event.entries.find((entry) => entry.discordUserId === user.discordId)?.status ?? null,
      };
    });
  }

  /**
   * Officers and EventCreators. `body.channel` ({ serverId, channelId }) picks the channel, else
   * the guild's event channel; only Officers post elsewhere. `body.type`: CHARACTERS or MEMBERS.
   */
  async create(user: SignupUser, guildId: string, body: EventBody): Promise<{ id: string }> {
    const { guild, viewer } = await this.context(user, guildId);
    if (!canCreateEvents(viewer)) {
      throw new ForbiddenException('Only Officers and EventCreators can create events.');
    }
    const settings = await this.events.getSettings(guildId);
    const picked = body.channel as EventBody | undefined;
    const channel = picked
      ? {
          serverId: parseSnowflake(picked.serverId, 'The server'),
          channelId: parseSnowflake(picked.channelId, 'The channel'),
        }
      : settings.channelId && settings.channelServerId
        ? { serverId: settings.channelServerId, channelId: settings.channelId }
        : null;
    if (!channel) throw new BadRequestException('Pick a channel: the guild has no event channel.');
    if (!canPostIn(viewer, settings.channelId, channel.channelId)) {
      throw new ForbiddenException('Only Officers can post events outside the event channel.');
    }
    const event = await this.events.create(
      guild,
      { discordId: user.discordId, name: user.displayName },
      {
        ...(await this.eventInput(guild, body)),
        kind: isEventKind(body.type) ? body.type : 'CHARACTERS',
      },
      channel,
    );
    this.realtime.publish(guildId, 'signup');
    return { id: event.id };
  }

  /** An event with its sign-ups, setup and assignments, as the user may see it. */
  async get(user: SignupUser, guildId: string, eventId: string) {
    const { guild, viewer } = await this.context(user, guildId);
    if (!UUID.test(eventId)) throw new BadRequestException('Unknown event.');
    const event: EventRow = await this.events.load(guildId, eventId);
    const organizer = canOrganizeEvent(viewer, event);
    // A scheduled event is a draft only organisers see.
    if (isScheduled(event) && !organizer) throw new NotFoundException('Event not found');
    // The criteria as they are now, so a sign-up made before they changed is judged by them.
    const criteria = await this.events.criteriaFor(event);
    const [myCharacters, assignments] = await Promise.all([
      this.entries.characterOptions(guild, user.discordId, criteria),
      this.assignments.list(event.id),
    ]);
    const mine = event.entries.find((entry) => entry.discordUserId === user.discordId);
    const serverTime = timezoneOfRegion(guild.region);
    // Each of its raids (one unless it has several, raids.ts), as that one sees the event.
    const raids = raidsOf(event);
    // Which bosses have a picture Autosort can draw: those assignments offer Redraw.
    const gameRaids = new Map(
      raids.map((raid) => [raid.raid, gameRaidOf(getGame(guild.gameVersion)?.raids, raid)]),
    );
    return {
      id: event.id,
      kind: event.kind,
      // What this kind of event has: groups (as many as its raid size takes), assignments,
      // characters (event-kinds.ts).
      layout: layoutOf(event),
      title: event.title,
      description: event.description,
      location: event.location,
      startsAt: event.startsAt.toISOString(),
      timezone: event.timezone,
      serverTimezone: serverTime,
      local: localParts(event.startsAt, event.timezone),
      // When raid invites start (and the time in the event's timezone, for the edit form).
      invitesAt: event.invitesAt?.toISOString() ?? null,
      inviteTime: event.invitesAt ? localParts(event.invitesAt, event.timezone).time : null,
      lockMode: event.lockMode,
      // Who may sign up: the ids for the edit form, the flags' current names to show, and the
      // whole thing in one phrase (signup-criteria.ts). Empty / null = anyone, as before.
      criteria: {
        minLevel: criteria.minLevel,
        allowedAttributeIds: criteria.allowedFlags.map((flag) => flag.id),
        allowedFlags: criteria.allowedFlags.map((flag) => ({ id: flag.id, name: flag.name })),
        excludedAttributeIds: criteria.excludedFlags.map((flag) => flag.id),
        excludedFlags: criteria.excludedFlags.map((flag) => ({ id: flag.id, name: flag.name })),
        summary: describeCriteria(criteria),
      },
      // How many people it is for (raid-size.ts): what the setup's Autosort fills the groups up to.
      raidSize: event.raidSize,
      // Its Loot System plugin (loot/), and that one's sheet for the lockout once the worker made it.
      lootPluginId: event.lootPluginId,
      loot: lootDto(event),
      closed: isClosed(event),
      archivedAt: event.archivedAt?.toISOString() ?? null,
      // Scheduled: when the post goes out (and in the event's timezone, for the edit form), and
      // why the last attempt failed, if it did.
      publishAt: event.publishAt?.toISOString() ?? null,
      publishLocal: event.publishAt ? localParts(event.publishAt, event.timezone) : null,
      publishError: event.publishError,
      createdByName: event.createdByName,
      // For a link to their Discord profile.
      createdByDiscordId: event.createdByDiscordId,
      isOwner: event.createdByDiscordId === user.discordId,
      channel: { serverId: event.serverId, channelId: event.channelId },
      // The sign-up post's Discord id, kept after it is gone (null until first posted).
      discordPostId: event.discordPostId,
      postUrl: event.messageId
        ? messageUrl(event.serverId, event.channelId, event.messageId)
        : null,
      setupPostUrl: event.setupMessageId
        ? messageUrl(event.serverId, event.channelId, event.setupMessageId)
        : null,
      setupMentions: event.setupMentions,
      setupShowsBench: event.setupShowsBench,
      // Raid roles: the leader (its creator unless changed) and the master looter (or null).
      leaderDiscordUserId: event.leaderDiscordUserId ?? event.createdByDiscordId,
      masterLooterDiscordUserId: event.masterLooterDiscordUserId,
      // Its teams' setup posts and raid roles. The ones above are team 1's.
      teams: teamDtos(event),
      // The setup's Pally Power config, by sign-up (signup-blessings.ts); {} when it has none.
      blessings: storedBlessings(event.blessings, new Set(event.entries.map((entry) => entry.id))),
      // Every raid it has, in the order they are run in: one unless it has several. The place, size,
      // loot, teams, Pally Power and sign-ups' places above are the first one's; here are each
      // one's own. `name`: what it is called ('' when it is the only one).
      raids: raids.map((raid) => ({
        raid: raid.raid,
        name: raid.raidName,
        location: raid.location,
        raidSize: raid.raidSize,
        layout: layoutOf(raid),
        lootPluginId: raid.lootPluginId,
        // Its own link instead ("Add Loot URL"), as it was written: for the edit form.
        lootLink: lootLinkOf(raid),
        loot: lootDto(raid),
        teams: teamDtos(raid),
        blessings: storedBlessings(raid.blessings, new Set(raid.entries.map((entry) => entry.id))),
        // Who is in its groups; everyone else is on its bench.
        places: raid.entries.flatMap((entry) =>
          entry.groupNumber === null
            ? []
            : [
                {
                  entryId: entry.id,
                  team: entry.team,
                  group: entry.groupNumber,
                  slot: entry.groupSlot,
                },
              ],
        ),
      })),
      permissions: {
        canManage: canManageEvent(viewer, event),
        canOrganize: organizer,
        isOfficer: viewer.isOfficer,
      },
      entries: event.entries.map((entry) =>
        toEntryDto(
          entry,
          event.guildId,
          organizer || entry.discordUserId === user.discordId,
          entryReason(criteria, entry),
        ),
      ),
      mine: mine ? toEntryDto(mine, event.guildId, true, entryReason(criteria, mine)) : null,
      myCharacters,
      assignments: assignments.map((assignment) => ({
        id: assignment.id,
        // Which of the event's raids it is for; 1 when it has one.
        raid: assignment.raid,
        // The team it is for, in a split event; 1 otherwise.
        team: assignment.team,
        scope: assignment.scope,
        scopeLabel: assignment.scopeLabel,
        title: assignment.title,
        lines: readLines(assignment.lines),
        notes: assignment.notes,
        mentions: assignment.mentions,
        marker: isMarker(assignment.marker) ? assignment.marker : null,
        imageIds: assignment.images.map((image) => image.id),
        // Whether the fight's map can be drawn again from this assignment's own lines.
        canRedrawMap:
          assignment.scope === 'BOSS' && bossHasMapIn(gameRaids.get(assignment.raid), assignment),
        // The ways its boss can be fought and the one it is written for, when there is a choice
        // (the Council of Thorns with four tanks or with three); empty for every other
        // assignment.
        strategies: strategiesIn(gameRaids.get(assignment.raid), assignment),
        strategy: assignment.strategy,
        postUrl: assignment.messageId
          ? messageUrl(event.serverId, event.channelId, assignment.messageId)
          : null,
        pluginKey: assignment.pluginKey,
        editedManually: assignment.editedManually,
      })),
    };
  }

  /**
   * Saves one team's setup (team 1 unless the event is split) without posting anything:
   * `groups[i]` is group i + 1, its sign-up ids in place order, and everyone else who was in that
   * team goes to the bench; the other teams stay as they are (someone moved from one is taken out
   * of it). On an event with several raids it is `raid`'s, and the other raids stay as they are.
   * The raid roles stay as they are. Officers and the event's owner, as on the website.
   * Saving edits a setup already posted in Discord, so that is refused unless `updatePosted` is set.
   */
  async saveSetup(
    user: SignupUser,
    guildId: string,
    eventId: string,
    groups: readonly (readonly string[])[],
    updatePosted = false,
    team = 1,
    raid = FIRST_RAID,
  ) {
    const { viewer } = await this.context(user, guildId);
    if (!UUID.test(eventId)) throw new BadRequestException('Unknown event.');
    const event = eventOfRaid(await this.events.load(guildId, eventId), raid);
    if (event.archivedAt)
      throw new BadRequestException('This event is archived. Restore it first.');
    if (!canOrganizeEvent(viewer, event)) {
      throw new ForbiddenException('Only Officers and the event’s owner can do that.');
    }
    const setup = teamsOf(event).find((t) => t.number === team);
    if (!setup) {
      throw new BadRequestException(
        `This event has ${teamsOf(event).length} team(s): pick one of them.`,
      );
    }
    if (setup.setupMessageId && !updatePosted) {
      throw new BadRequestException(
        'This setup is posted in Discord, and saving would edit that message. Pass updatePostedSetup: true to do it anyway.',
      );
    }
    const placements: Placement[] = groups.flatMap((ids, index) =>
      ids.map((entryId, slot) => ({ entryId, team, group: index + 1, slot })),
    );
    // The other teams' places stay, without anyone now placed in this team.
    const moved = new Set(placements.map((placement) => placement.entryId));
    const others: Placement[] = event.entries
      .filter(
        (entry) =>
          entry.groupNumber !== null &&
          entry.team !== team &&
          entry.status !== 'ABSENT' &&
          !moved.has(entry.id),
      )
      .map((entry) => ({
        entryId: entry.id,
        team: entry.team,
        group: entry.groupNumber,
        slot: entry.groupSlot,
      }));
    await this.entries.savePlacements(event, [...others, ...placements]);
    // What was saved, by name: each group in place order, then the bench (absent left out).
    const byId = new Map(event.entries.map((entry) => [entry.id, entry]));
    const nameOf = (entryId: string) => {
      const entry = byId.get(entryId);
      return entry?.character ? formatCharacterName(entry.character) : (entry?.discordName ?? '');
    };
    const placed = new Set([...others, ...placements].map((placement) => placement.entryId));
    return {
      raid,
      team,
      groups: groups.map((ids, index) => ({ group: index + 1, names: ids.map(nameOf) })),
      bench: event.entries
        .filter((entry) => entry.status !== 'ABSENT' && !placed.has(entry.id))
        .map((entry) => nameOf(entry.id)),
      setupPostUrl: setup.setupMessageId
        ? messageUrl(event.serverId, event.channelId, setup.setupMessageId)
        : null,
    };
  }

  /**
   * Date, time and timezone (`ST` for server time) from the form, plus name, description, the
   * sign-up criteria (`minLevel`, `allowedAttributeIds` and `excludedAttributeIds`, checked
   * against the guild's flags), the raid size (`raidSize`), the number of `teams` it starts with
   * (only read when creating) and the raids after the first (`raids`, see `parseRaids`).
   */
  async eventInput(guild: SignupGuild, body: EventBody): Promise<EventInput> {
    const zone = resolveTimezone(
      typeof body.timezone === 'string' ? body.timezone : undefined,
      timezoneOfRegion(guild.region),
    );
    if (!zone) throw new BadRequestException('Unknown timezone.');
    const startsAt = parseEventStart(
      typeof body.date === 'string' ? body.date : '',
      typeof body.time === 'string' ? body.time : '',
      zone,
    );
    if (typeof startsAt === 'string') throw new BadRequestException(startsAt);
    // Scheduling: `publishDate` and `publishTime`, in the same timezone as the event.
    let publishAt: Date | undefined;
    if (typeof body.publishDate === 'string' && body.publishDate !== '') {
      const parsed = parseEventStart(
        body.publishDate,
        typeof body.publishTime === 'string' ? body.publishTime : '',
        zone,
      );
      if (typeof parsed === 'string') throw new BadRequestException(`Posting time: ${parsed}`);
      publishAt = parsed;
    }
    // `inviteTime` (HH:mm, the event's day): when raid invites start; '' for none.
    let invitesAt: Date | null | undefined;
    if (typeof body.inviteTime === 'string') {
      if (body.inviteTime.trim() === '') invitesAt = null;
      else {
        const parsed = parseInviteTime(startsAt, body.inviteTime, zone);
        if (typeof parsed === 'string') throw new BadRequestException(parsed);
        invitesAt = parsed;
      }
    }
    // Left out altogether: no criteria when creating, unchanged when editing.
    const criteria =
      body.minLevel === undefined &&
      body.allowedAttributeIds === undefined &&
      body.excludedAttributeIds === undefined
        ? undefined
        : parseCriteria(body, await this.events.criteriaFlags(guild.id));
    // `raidSize`: 5, 10, 20 or 40; left out, 40 when creating and unchanged when editing.
    const raidSize = parseRaidSize(body.raidSize);
    if (typeof raidSize === 'string') throw new BadRequestException(raidSize);
    const teams = parseTeams(body.teams);
    if (typeof teams === 'string') throw new BadRequestException(teams);
    const raids = parseRaids(body.raids);
    if (typeof raids === 'string') throw new BadRequestException(raids);
    // `lootPluginId`: a Loot System plugin's id, or null for none; left out, none when creating
    // and unchanged when editing. Checked against the guild's plugins when saved.
    const lootPluginId = body.lootPluginId;
    if (
      lootPluginId !== undefined &&
      lootPluginId !== null &&
      (typeof lootPluginId !== 'string' || !UUID.test(lootPluginId))
    ) {
      throw new BadRequestException('Pick one of the guild’s Loot Systems, or none.');
    }
    // `lootLink`: the raid's own link, `{ url, text }`. It and a Loot System take each other's place.
    const lootLink = parseLootLink(body.lootLink);
    if (typeof lootLink === 'string') throw new BadRequestException(lootLink);
    return {
      publishAt,
      invitesAt,
      criteria,
      raidSize,
      teams,
      raids,
      lootPluginId: lootLink ? null : lootPluginId,
      lootLink: lootLink === undefined && lootPluginId !== undefined ? null : lootLink,
      title: typeof body.title === 'string' ? body.title : '',
      description: typeof body.description === 'string' ? body.description : '',
      location: typeof body.location === 'string' ? body.location : '',
      startsAt,
      timezone: zone,
    };
  }
}

type BossAssignment = Pick<SignupAssignment, 'scope' | 'scopeLabel' | 'strategy'>;

const bossHasMapIn = (raid: RaidConfig | null | undefined, assignment: BossAssignment): boolean =>
  !!raid && bossHasMap(raid, assignment.scopeLabel, assignment.strategy);

const strategiesIn = (raid: RaidConfig | null | undefined, assignment: BossAssignment): string[] =>
  raid && assignment.scope === 'BOSS' ? strategiesOf(raid, assignment.scopeLabel) : [];

/** A sign-up's character against the criteria; null for one without a character (Absent). */
const entryReason = (criteria: Criteria, entry: EntryRow): string | null =>
  entry.character
    ? reasonFor(criteria, {
        level: entry.character.level,
        attributeIds: entry.character.attributes.map((held) => held.attributeId),
      })
    : null;
