import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma, Role, SignupEventKind, SignupLockMode } from '@prisma/client';
import { formatCharacterName } from '../characters/character-name';
import { rolesInGuild } from '../characters/role-labels';
import { PrismaService } from '../database/prisma.service';
import { DiscordBotService } from '../discord/discord-bot.service';
import { describeDiscordError, isDiscordError, UNKNOWN_MESSAGE } from '../discord/discord-errors';
import { ProblemsService } from '../problems/problems.service';
import { ClassEmojiService, emojiText } from '../discord/class-emojis.service';
import { EVENT_KINDS, layoutOf } from './event-kinds';
import {
  criteriaOf,
  type Criteria,
  type CriteriaFlag,
  type EventCriteria,
} from './signup-criteria';

/** Each role's icon file (`role-icons/<name>.png`). */
const ROLE_ICON_NAME: Record<Role, string> = {
  TANK: 'Tank',
  HEALER: 'Healer',
  MELEE_DPS: 'Melee',
  RANGED_DPS: 'Ranged',
};

/** A raid's own loot link (or none) as its row keeps it. */
const lootUrlFields = (link: LootLink | null | undefined) => ({
  lootUrl: link?.url ?? null,
  lootUrlText: link?.text ?? '',
});

/** A raid without a soft-reserve reminder: one can be posted again if it gets a Loot System. */
const NO_REMINDER = {
  lootReminderMessageId: null,
  lootReminderContent: null,
  lootReminderFinal: false,
} as const;

/** The sheet as the post shows it: with the server time its lock time is written in. */
const lootOf = (loot: EventLoot | null, zone: string): PostLoot | null => loot && { ...loot, zone };
import { timezoneOfRegion } from '../config/regions';
import { siteOrigin } from '../config/site-origin';
import { DEFAULT_RAID_SIZE, type RaidSize } from './raid-size';
import { addCharacterUrl, eventPageUrl } from './signup-links';
import {
  renderEventMessage,
  renderSetupMessage,
  type Look,
  type EntryView,
  type EventView,
  type PostLoot,
  type SetupPost,
} from './signup-messages';
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_LOCATION_LENGTH,
  MAX_TITLE_LENGTH,
  isClosed,
} from './signup-rules';
import {
  eventOfRaid,
  FIRST_RAID,
  hasSeveralRaids,
  NAME_EVERY_RAID,
  raidLabel,
  raidNumberOf,
  raidNumbers,
  raidsOf,
  type RaidInput,
} from './raids';
import { MAX_TEAMS, teamCount, teamLabel, teamsOf, type TeamSetup } from './teams';
import type { LootLink } from './loot/loot-rules';
import { eventLootView, type EventLoot } from './loot/loot-view';

/** The rows of a new raid's teams after the first. */
const newTeams = (raid: number, count: number): { raid: number; number: number }[] =>
  Array.from({ length: Math.max(0, count - 1) }, (_, index) => ({ raid, number: index + 2 }));

/** Whether an event of this kind has raids and teams to have more of (a members event hasn't). */
const layoutHasTeams = (kind: SignupEventKind = 'CHARACTERS'): boolean =>
  EVENT_KINDS[kind].hasRaidRoles;

/** What every sign-up feature needs to know about the guild. */
export const GUILD_SELECT = {
  id: true,
  name: true,
  gameVersion: true,
  region: true,
  realm: true,
  faction: true,
  officerRoleId: true,
  servers: { select: { discordId: true, isMain: true } },
} satisfies Prisma.GuildSelect;
export type SignupGuild = Prisma.GuildGetPayload<{ select: typeof GUILD_SELECT }>;

export const ENTRY_INCLUDE = {
  character: {
    select: {
      // For the armory snapshots the raid setup reads (`tankHealthOf`): how beefy a tank is.
      id: true,
      firstName: true,
      lastName: true,
      // Its server, for its armory page (`characterArmoryLink`).
      gameVersion: true,
      region: true,
      realm: true,
      class: true,
      // The roles it plays: what an organiser can switch its sign-up to in the raid setup. Its own
      // and every guild's, since a static include can't filter by the event's guild id:
      // `characterRolesInGuild` picks the event's out of them.
      roles: true,
      guilds: { select: { guildId: true, roles: true } },
      // For the event's sign-up criteria (signup-criteria.ts), judged as they are now.
      level: true,
      attributes: { select: { attributeId: true } },
    },
  },
} satisfies Prisma.SignupEntryInclude;
export type EntryRow = Prisma.SignupEntryGetPayload<{ include: typeof ENTRY_INCLUDE }>;

/**
 * The roles a sign-up's character plays in the event's guild (`rolesInGuild`): the roles that
 * guild gave it, or the character's own when it gave none. Empty without a character — then any
 * role goes, as when signing up.
 */
export const characterRolesInGuild = (character: EntryRow['character'], guildId: string): Role[] =>
  character
    ? rolesInGuild(
        character.roles,
        character.guilds.find((membership) => membership.guildId === guildId)?.roles,
      )
    : [];

export const EVENT_INCLUDE = {
  entries: { include: ENTRY_INCLUDE, orderBy: { createdAt: 'asc' } },
  // The teams after the first, when it is split (teams.ts), of every raid it has.
  teams: { orderBy: { number: 'asc' } },
  // The raids after the first, when it has several (raids.ts), and who is where in their groups.
  raids: { include: { lootSheet: true, places: true }, orderBy: { number: 'asc' } },
  // Its raid's soft-reserve sheet for the lockout, once the worker linked it (loot/).
  lootSheet: true,
} satisfies Prisma.SignupEventInclude;
/**
 * An event as loaded, or as one of its raids sees it (`eventOfRaid` in raids.ts): then `raid` is
 * which, and `raidName` what it is called ('' when the event has only that one).
 */
export type EventRow = Prisma.SignupEventGetPayload<{ include: typeof EVENT_INCLUDE }> & {
  raid?: number;
  raidName?: string;
};

export interface EventInput {
  /** Only read when creating: an event's kind never changes. Left out: characters. */
  kind?: SignupEventKind;
  /**
   * When to post it: left out (or a time already passed) posts it at once. Only for an event that
   * isn't posted yet: creating one, or changing a scheduled one's time.
   */
  publishAt?: Date;
  title: string;
  description: string;
  /** Where: a dungeon or raid, or any place. Optional (empty). */
  location?: string;
  startsAt: Date;
  timezone: string;
  /** When raid invites start (before `startsAt`); null for none. Left out: unchanged. */
  invitesAt?: Date | null;
  /**
   * Who may sign up (signup-criteria.ts). Left out: no criteria when creating, unchanged when
   * updating.
   */
  criteria?: EventCriteria;
  /**
   * How many people it is for (raid-size.ts): what the setup's Autosort fills the groups up to.
   * Left out: 40 when creating, unchanged when updating.
   */
  raidSize?: RaidSize;
  /**
   * The Loot System plugin whose soft-reserves it uses (loot/), null for none. Left out: none when
   * creating, unchanged when updating.
   */
  lootPluginId?: string | null;
  /**
   * Its own link to its loot ("Add Loot URL"), instead of a Loot System (never both); null for
   * none. Left out: none when creating, unchanged when updating.
   */
  lootLink?: LootLink | null;
  /** How many teams its first raid starts with (teams.ts). Only read when creating: 1 if left out. */
  teams?: number;
  /**
   * The raids after the first (raids.ts), whose place, size, Loot System and teams are the fields
   * above. Left out: none when creating, unchanged when updating.
   */
  raids?: readonly RaidInput[];
}

export interface EventChannel {
  serverId: string;
  channelId: string;
}

export const toEntryView = (entry: EntryRow): EntryView => ({
  id: entry.id,
  discordUserId: entry.discordUserId,
  discordName: entry.discordName,
  characterName: entry.character ? formatCharacterName(entry.character) : null,
  characterClass: entry.character?.class ?? null,
  role: entry.role,
  status: entry.status,
  groupNumber: entry.groupNumber,
  groupSlot: entry.groupSlot,
  team: entry.team,
  assist: entry.assist,
});

/** What a team's setup post and raid roles can change (the event's own fields are team 1's). */
type TeamData = Partial<
  Pick<
    TeamSetup,
    | 'setupMessageId'
    | 'setupMentions'
    | 'setupShowsBench'
    | 'leaderDiscordUserId'
    | 'masterLooterDiscordUserId'
  >
>;

/**
 * Events and their Discord posts: creating, editing, locking and deleting them, and keeping the
 * sign-up post and the raid setup post in step with the database. Needs only the database and the
 * bot, so the worker uses it too.
 */
@Injectable()
export class SignupEventsService {
  private readonly logger = new Logger(SignupEventsService.name);
  readonly origin: string;
  /** Per event: the refresh running now, and whether another one was asked for meanwhile. */
  private readonly refreshing = new Map<string, Promise<void>>();
  private readonly refreshAgain = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly discord: DiscordBotService,
    private readonly classEmojis: ClassEmojiService,
    config: ConfigService,
    // Guild problems: a scheduled post the bot can't make is reported to the officers, once.
    @Optional() private readonly problems?: ProblemsService,
  ) {
    this.origin = siteOrigin(config);
  }

  /** A scheduled event's post as a guild problem. */
  private problemOf(event: { id: string; guildId: string; title: string; channelId: string }) {
    return {
      guildId: event.guildId,
      source: 'EVENT' as const,
      id: event.id,
      label: event.title,
      channelId: event.channelId,
      use: 'post' as const,
    };
  }

  async findGuild(guildId: string): Promise<SignupGuild> {
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: GUILD_SELECT,
    });
    if (!guild) throw new NotFoundException('Guild not found');
    return guild;
  }

  findGuildOfServer(serverId: string): Promise<SignupGuild | null> {
    return this.prisma.guild.findFirst({
      where: { servers: { some: { discordId: serverId } } },
      select: GUILD_SELECT,
    });
  }

  async getSettings(guildId: string) {
    const settings = await this.prisma.signupSettings.findUnique({ where: { guildId } });
    return {
      channelServerId: settings?.channelServerId ?? null,
      channelId: settings?.channelId ?? null,
      eventCreatorRoleId: settings?.eventCreatorRoleId ?? null,
      eventCreatorRoleName: settings?.eventCreatorRoleName ?? null,
    };
  }

  /** An event's Loot System must be one of the guild's Loot System plugins (loot/). */
  async assertLootPlugin(guildId: string, pluginId: string): Promise<void> {
    const found = await this.prisma.guildPlugin.count({
      where: { id: pluginId, guildId, kind: 'LOOT_SYSTEM' },
    });
    if (found === 0) throw new BadRequestException('That Loot System is not one of the guild’s.');
  }

  /** The guild's flags (its attributes), in its own order: what the criteria are read against. */
  criteriaFlags(guildId: string): Promise<CriteriaFlag[]> {
    return this.prisma.guildAttribute.findMany({
      where: { guildId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
  }

  /**
   * The event's sign-up criteria as they are now: its stored ones read against the guild's flags,
   * so one the guild has since deleted drops out. The query is skipped when it names none.
   */
  async criteriaFor(event: {
    guildId: string;
    minLevel: number | null;
    allowedAttributeIds: string[];
    excludedAttributeIds: string[];
  }): Promise<Criteria> {
    const flags =
      event.allowedAttributeIds.length === 0 && event.excludedAttributeIds.length === 0
        ? []
        : await this.criteriaFlags(event.guildId);
    return criteriaOf(event, flags);
  }

  /** The event, with everyone's sign-up; 404 unless it is one of the guild's. */
  async load(guildId: string, eventId: string): Promise<EventRow> {
    const event = await this.prisma.signupEvent.findFirst({
      where: { id: eventId, guildId },
      include: EVENT_INCLUDE,
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  /**
   * Just enough to answer a button within Discord's 3 seconds, in one small query: whether the
   * event is open, and whether this person already signed up with a character.
   */
  async peek(
    eventId: string,
    discordUserId: string,
  ): Promise<{
    kind: SignupEventKind;
    lockMode: SignupLockMode;
    startsAt: Date;
    archivedAt: Date | null;
    hasCharacter: boolean;
  } | null> {
    const event = await this.prisma.signupEvent.findUnique({
      where: { id: eventId },
      select: {
        kind: true,
        lockMode: true,
        startsAt: true,
        archivedAt: true,
        entries: { where: { discordUserId }, select: { characterId: true } },
      },
    });
    if (!event) return null;
    return {
      kind: event.kind,
      lockMode: event.lockMode,
      startsAt: event.startsAt,
      archivedAt: event.archivedAt,
      hasCharacter: event.entries.some((entry) => entry.characterId !== null),
    };
  }

  /** `load`, addressed by the event alone (Discord buttons carry only its id). */
  async loadById(eventId: string): Promise<EventRow | null> {
    return this.prisma.signupEvent.findUnique({ where: { id: eventId }, include: EVENT_INCLUDE });
  }

  eventView(
    guild: SignupGuild,
    event: Pick<
      EventRow,
      | 'id'
      | 'title'
      | 'description'
      | 'location'
      | 'startsAt'
      | 'invitesAt'
      | 'lockMode'
      | 'archivedAt'
      | 'publishAt'
      | 'createdByName'
      | 'createdByDiscordId'
      | 'leaderDiscordUserId'
      | 'masterLooterDiscordUserId'
      | 'kind'
      | 'raidSize'
      | 'lootPluginId'
      | 'lootSheet'
      | 'lootUrl'
      | 'lootUrlText'
    > & { raids?: EventRow['raids']; raid?: number },
  ): EventView {
    const zone = timezoneOfRegion(guild.region);
    return {
      id: event.id,
      title: event.title,
      description: event.description,
      location: event.location,
      startsAt: event.startsAt,
      invitesAt: event.invitesAt,
      closed: isClosed(event),
      createdByName: event.createdByName,
      leaderDiscordUserId: event.leaderDiscordUserId ?? event.createdByDiscordId,
      masterLooterDiscordUserId: event.masterLooterDiscordUserId,
      // Its groups as the raid size has them (layoutOf).
      kind: layoutOf(event),
      eventUrl: eventPageUrl(this.origin, guild, event.id),
      addCharacterUrl: addCharacterUrl(this.origin, guild),
      // Its raid's soft-reserve sheet, once made (shown under the date, and as a link button),
      // with the server time its lock time is shown in.
      loot: lootOf(eventLootView(event), zone),
      // Several raids: each one's place and sheet, the first one's being the ones above. Seen as
      // one of them (its setup post), the event shows only that one's.
      ...(hasSeveralRaids(event) && event.raid === undefined
        ? {
            raids: raidNumbers(event).map((number) => {
              const raid = event.raids!.find((candidate) => candidate.number === number) ?? event;
              return {
                name: raidLabel(event, number),
                loot: lootOf(eventLootView(raid), zone),
              };
            }),
          }
        : {}),
    };
  }

  /**
   * The pictures the guild's posts use: class icons (or colour dots) and role and leader icons,
   * as Discord emojis of the bot; anything missing falls back to plain emoji.
   */
  async look(guild: Pick<SignupGuild, 'gameVersion'>): Promise<Look> {
    const [classOf, roleOf] = await Promise.all([
      this.classEmojis.forGame(guild.gameVersion),
      this.classEmojis.rolesFor(guild.gameVersion),
    ]);
    return {
      dot: (className) => emojiText(classOf(className)),
      role: (role) => emojiText(roleOf(ROLE_ICON_NAME[role])),
      leader: emojiText(roleOf('Leader')),
      assist: emojiText(roleOf('Assist')),
      masterLooter: emojiText(roleOf('MasterLooter')),
    };
  }

  /** Checks the title and description, trimmed; throws with what is wrong. */
  static validate(input: EventInput): EventInput {
    const title = input.title.trim();
    const description = input.description.trim();
    const location = (input.location ?? '').trim();
    if (location.length > MAX_LOCATION_LENGTH) {
      throw new BadRequestException(
        `The location can be at most ${MAX_LOCATION_LENGTH} characters.`,
      );
    }
    if (title === '') throw new BadRequestException('Give the event a name.');
    if (title.length > MAX_TITLE_LENGTH) {
      throw new BadRequestException(`The name can be at most ${MAX_TITLE_LENGTH} characters.`);
    }
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      throw new BadRequestException(
        `The description can be at most ${MAX_DESCRIPTION_LENGTH} characters.`,
      );
    }
    if (input.invitesAt && input.invitesAt >= input.startsAt) {
      throw new BadRequestException('Invites start before the event does.');
    }
    return { ...input, title, description, location };
  }

  /**
   * Creates the event and posts it. If Discord refuses the post (no access to the channel, ...)
   * nothing is kept and the reason is thrown. Who may post where is the caller's to check.
   */
  async create(
    guild: SignupGuild,
    creator: { discordId: string; name: string },
    input: EventInput,
    channel: EventChannel,
  ): Promise<EventRow> {
    const valid = SignupEventsService.validate(input);
    if (input.startsAt <= new Date()) {
      throw new BadRequestException('That time has already passed.');
    }
    if (!guild.servers.some((server) => server.discordId === channel.serverId)) {
      throw new BadRequestException('That channel is not in one of the guild’s servers.');
    }
    const scheduled = input.publishAt && input.publishAt > new Date() ? input.publishAt : null;
    if (scheduled && scheduled >= input.startsAt) {
      throw new BadRequestException('Post it before the event starts.');
    }
    const raids = this.laterRaids(input.kind ?? 'CHARACTERS', valid);
    await this.assertLootPlugins(guild.id, [
      valid.lootPluginId,
      ...raids.map((raid) => raid.lootPluginId),
    ]);
    const teams = [
      ...newTeams(FIRST_RAID, layoutHasTeams(input.kind) ? (valid.teams ?? 1) : 1),
      ...raids.flatMap((raid, index) => newTeams(FIRST_RAID + 1 + index, raid.teams)),
    ];
    const event = await this.prisma.signupEvent.create({
      data: {
        guildId: guild.id,
        kind: input.kind ?? 'CHARACTERS',
        publishAt: scheduled,
        title: valid.title,
        description: valid.description,
        location: valid.location ?? '',
        startsAt: valid.startsAt,
        invitesAt: valid.invitesAt ?? null,
        timezone: valid.timezone,
        serverId: channel.serverId,
        channelId: channel.channelId,
        createdByDiscordId: creator.discordId,
        createdByName: creator.name,
        minLevel: valid.criteria?.minLevel ?? null,
        allowedAttributeIds: [...(valid.criteria?.allowedAttributeIds ?? [])],
        excludedAttributeIds: [...(valid.criteria?.excludedAttributeIds ?? [])],
        raidSize: valid.raidSize ?? DEFAULT_RAID_SIZE,
        lootPluginId: valid.lootPluginId ?? null,
        ...lootUrlFields(valid.lootLink),
        ...(teams.length > 0 ? { teams: { create: teams } } : {}),
        ...(raids.length > 0
          ? {
              raids: {
                create: raids.map((raid, index) => ({
                  number: FIRST_RAID + 1 + index,
                  location: raid.location,
                  raidSize: raid.raidSize,
                  lootPluginId: raid.lootPluginId,
                  ...lootUrlFields(raid.lootLink),
                })),
              },
            }
          : {}),
      },
      include: EVENT_INCLUDE,
    });
    // Scheduled: saved as a draft; the worker posts it at `publishAt` (see publishDue).
    if (scheduled) return event;
    try {
      const messageId = await this.discord.sendRichMessage(
        channel.channelId,
        renderEventMessage(this.eventView(guild, event), [], await this.look(guild)),
      );
      return await this.prisma.signupEvent.update({
        where: { id: event.id },
        data: { messageId, discordPostId: messageId },
        include: EVENT_INCLUDE,
      });
    } catch (error) {
      await this.prisma.signupEvent.delete({ where: { id: event.id } });
      throw new BadRequestException(`Could not post the event: ${describeDiscordError(error)}`);
    }
  }

  /**
   * The raids after the first that an event of this kind can have: a members event has none (there
   * are no raids to split people over). Several raids are told apart by their places, so the first
   * needs one too.
   */
  private laterRaids(kind: SignupEventKind, input: EventInput): readonly RaidInput[] {
    const raids = layoutHasTeams(kind) ? (input.raids ?? []) : [];
    if (raids.length > 0 && !input.location) throw new BadRequestException(NAME_EVERY_RAID);
    return raids;
  }

  /** Throws unless each one given is a Loot System plugin of the guild. */
  async assertLootPlugins(
    guildId: string,
    pluginIds: readonly (string | null | undefined)[],
  ): Promise<void> {
    for (const id of new Set(pluginIds)) if (id) await this.assertLootPlugin(guildId, id);
  }

  async update(event: EventRow, input: EventInput): Promise<void> {
    const valid = SignupEventsService.validate(input);
    const raids = input.raids === undefined ? undefined : this.laterRaids(event.kind, valid);
    if (raids === undefined && event.raids.length > 0 && !valid.location) {
      throw new BadRequestException(NAME_EVERY_RAID);
    }
    if (raids?.some((raid) => raid.raid && !event.raids.some((r) => r.number === raid.raid))) {
      throw new BadRequestException('That raid is no longer in the event. Reload the page.');
    }
    // A scheduled event can move its posting time (still in the future, before it starts).
    let publishAt: Date | undefined;
    if (event.publishAt && input.publishAt) {
      if (input.publishAt <= new Date()) {
        throw new BadRequestException('Pick a posting time still to come, or use Post now.');
      }
      if (input.publishAt >= valid.startsAt) {
        throw new BadRequestException('Post it before the event starts.');
      }
      publishAt = input.publishAt;
    }
    const lootChanged =
      valid.lootPluginId !== undefined && valid.lootPluginId !== event.lootPluginId;
    await this.assertLootPlugins(event.guildId, [
      lootChanged ? valid.lootPluginId : null,
      // One a raid already had may be gone since: it stays as it is.
      ...(raids ?? [])
        .filter((raid) => {
          const before = event.raids.find((r) => r.number === raid.raid);
          return raid.lootPluginId !== before?.lootPluginId;
        })
        .map((raid) => raid.lootPluginId),
    ]);
    // It stops using a Loot System (none, or its own link instead): nothing would keep its
    // soft-reserve reminder up to date, and it links the old sheet, so it leaves Discord.
    const reminderGone = lootChanged && valid.lootPluginId === null;
    if (reminderGone && event.lootReminderMessageId) {
      await this.deleteQuietly(event.channelId, event.lootReminderMessageId);
    }
    await this.prisma.signupEvent.update({
      where: { id: event.id },
      data: {
        ...(publishAt ? { publishAt } : {}),
        title: valid.title,
        description: valid.description,
        location: valid.location ?? '',
        startsAt: valid.startsAt,
        ...(valid.invitesAt !== undefined ? { invitesAt: valid.invitesAt } : {}),
        timezone: valid.timezone,
        // Changing them re-judges the sign-ups already made (signup-criteria.ts).
        ...(valid.criteria
          ? {
              minLevel: valid.criteria.minLevel,
              allowedAttributeIds: [...valid.criteria.allowedAttributeIds],
              excludedAttributeIds: [...(valid.criteria.excludedAttributeIds ?? [])],
            }
          : {}),
        ...(valid.raidSize !== undefined ? { raidSize: valid.raidSize } : {}),
        // Another Loot System (or none): the worker links it to that one's sheet, if any.
        ...(lootChanged ? { lootPluginId: valid.lootPluginId, lootSheetId: null } : {}),
        ...(valid.lootLink !== undefined ? lootUrlFields(valid.lootLink) : {}),
        ...(reminderGone ? NO_REMINDER : {}),
        // Moved to later: the post opens again (AUTO) and the worker closes it at the new time.
        ...(valid.startsAt > new Date() ? { closedShown: false } : {}),
      },
    });
    // A smaller raid has fewer groups: anyone in a group it no longer has, in any team, goes to
    // the bench.
    if (valid.raidSize !== undefined && valid.raidSize !== event.raidSize) {
      const layout = layoutOf({ kind: event.kind, raidSize: valid.raidSize });
      if (layout.groupSize !== null) {
        await this.prisma.signupEntry.updateMany({
          where: { eventId: event.id, groupNumber: { gt: layout.groupCount } },
          data: { groupNumber: null, groupSlot: null, team: 1 },
        });
      }
    }
    if (raids) await this.updateRaids(event, raids);
    this.refresh(event.id);
  }

  /**
   * The raids after the first, as the form has them now: those it has already are changed, those it
   * hasn't are added after the last, and those left out go, with their setup and assignments.
   */
  private async updateRaids(event: EventRow, raids: readonly RaidInput[]): Promise<void> {
    for (const before of event.raids) {
      if (!raids.some((raid) => raid.raid === before.number)) {
        await this.removeRaid(event, before.number);
      }
    }
    let last = Math.max(FIRST_RAID, ...event.raids.map((raid) => raid.number));
    for (const raid of raids) {
      const before = event.raids.find((candidate) => candidate.number === raid.raid);
      const { location, raidSize, lootPluginId } = raid;
      if (!before) {
        const number = ++last;
        await this.prisma.$transaction([
          this.prisma.signupRaid.create({
            data: {
              eventId: event.id,
              number,
              location,
              raidSize,
              lootPluginId,
              ...lootUrlFields(raid.lootLink),
            },
          }),
          this.prisma.signupTeam.createMany({
            data: newTeams(number, raid.teams).map((team) => ({ eventId: event.id, ...team })),
          }),
        ]);
        continue;
      }
      const lootChanged = lootPluginId !== before.lootPluginId;
      const reminderGone = lootChanged && lootPluginId === null;
      if (reminderGone && before.lootReminderMessageId) {
        await this.deleteQuietly(event.channelId, before.lootReminderMessageId);
      }
      await this.prisma.signupRaid.update({
        where: { id: before.id },
        data: {
          location,
          raidSize,
          // Another Loot System (or none): the worker links it to that one's sheet, if any.
          ...(lootChanged ? { lootPluginId, lootSheetId: null } : {}),
          ...lootUrlFields(raid.lootLink),
          ...(reminderGone ? NO_REMINDER : {}),
        },
      });
      // Fewer groups: anyone in one it no longer has goes to its bench.
      if (raidSize < before.raidSize) {
        const { groupCount } = layoutOf({ kind: event.kind, raidSize });
        await this.prisma.signupRaidPlace.deleteMany({
          where: { raidId: before.id, groupNumber: { gt: groupCount } },
        });
      }
    }
  }

  /**
   * Takes a raid (never the first) out of the event: its setup posts, assignments and soft-reserve
   * reminder are deleted, in Discord too. The sign-ups stay, and its sheet stays on softres.it.
   */
  private async removeRaid(event: EventRow, number: number): Promise<void> {
    const raid = event.raids.find((candidate) => candidate.number === number);
    if (!raid) return;
    const assignments = await this.prisma.signupAssignment.findMany({
      where: { eventId: event.id, raid: number, messageId: { not: null } },
      select: { messageId: true },
    });
    const messageIds = [
      raid.setupMessageId,
      ...event.teams.filter((team) => team.raid === number).map((team) => team.setupMessageId),
      ...assignments.map((assignment) => assignment.messageId),
      raid.lootReminderMessageId,
    ].filter((id): id is string => id !== null);
    for (const messageId of messageIds) await this.deleteQuietly(event.channelId, messageId);
    await this.prisma.$transaction([
      this.prisma.signupAssignment.deleteMany({ where: { eventId: event.id, raid: number } }),
      this.prisma.signupTeam.deleteMany({ where: { eventId: event.id, raid: number } }),
      this.prisma.signupRaid.delete({ where: { id: raid.id } }),
    ]);
  }

  async setLockMode(eventId: string, lockMode: SignupLockMode): Promise<void> {
    await this.prisma.signupEvent.update({
      where: { id: eventId },
      data: { lockMode, closedShown: lockMode === 'AUTO' ? false : true },
    });
    this.refresh(eventId);
  }

  /**
   * Posts a scheduled event's sign-up post now (the worker at its time, or "Post now"). It stops
   * being scheduled, with any sign-ups organisers already added. If Discord refuses, it stays
   * scheduled with the reason in `publishError`, and the reason is thrown.
   */
  async publish(eventId: string): Promise<void> {
    const event = await this.prisma.signupEvent.findUniqueOrThrow({
      where: { id: eventId },
      include: { ...EVENT_INCLUDE, guild: { select: GUILD_SELECT } },
    });
    if (!event.publishAt || event.archivedAt) return;
    const live = { ...event, publishAt: null };
    let messageId: string;
    try {
      messageId = await this.discord.sendRichMessage(
        event.channelId,
        renderEventMessage(
          this.eventView(event.guild, live),
          event.entries.map(toEntryView),
          await this.look(event.guild),
        ),
      );
    } catch (error) {
      const reason = describeDiscordError(error);
      await this.prisma.signupEvent.update({
        where: { id: eventId },
        data: { publishError: reason },
      });
      await this.problems?.report(this.problemOf(event), error);
      throw new BadRequestException(`Could not post the event: ${reason}`);
    }
    await this.prisma.signupEvent.update({
      where: { id: eventId },
      data: { messageId, discordPostId: messageId, publishAt: null, publishError: null },
    });
    await this.problems?.clear(this.problemOf(event));
  }

  /**
   * The worker's part: posts every scheduled event whose time has come. Each is claimed first (its
   * time pushed a minute on), so two workers never post one twice; one that fails is tried again
   * next minute. Never throws.
   */
  async publishDue(now: Date = new Date()): Promise<void> {
    const due = await this.prisma.signupEvent.findMany({
      where: { publishAt: { lte: now }, archivedAt: null },
      select: { id: true, publishAt: true, title: true },
      take: 20,
    });
    for (const event of due) {
      const { count } = await this.prisma.signupEvent.updateMany({
        where: { id: event.id, publishAt: event.publishAt },
        data: { publishAt: new Date(now.getTime() + 60 * 1000) },
      });
      if (count === 0) continue;
      try {
        await this.publish(event.id);
        this.logger.log(`Posted the scheduled event “${event.title}”`);
      } catch (error) {
        this.logger.warn(`Could not post the scheduled event “${event.title}”: ${String(error)}`);
      }
    }
  }

  /**
   * Every message the bot has in Discord for the event: its post, each raid's and team's setup,
   * the assignments, the soft-reserve reminders.
   */
  private async messagesOf(event: {
    id: string;
    messageId: string | null;
    setupMessageId: string | null;
    lootReminderMessageId: string | null;
  }): Promise<string[]> {
    const [assignments, teams, raids] = await Promise.all([
      this.prisma.signupAssignment.findMany({
        where: { eventId: event.id, messageId: { not: null } },
        select: { messageId: true },
      }),
      this.prisma.signupTeam.findMany({
        where: { eventId: event.id, setupMessageId: { not: null } },
        select: { setupMessageId: true },
      }),
      this.prisma.signupRaid.findMany({
        where: { eventId: event.id },
        select: { setupMessageId: true, lootReminderMessageId: true },
      }),
    ]);
    return [
      event.messageId,
      event.setupMessageId,
      ...raids.map((raid) => raid.setupMessageId),
      ...teams.map((team) => team.setupMessageId),
      ...assignments.map((assignment) => assignment.messageId),
      event.lootReminderMessageId,
      ...raids.map((raid) => raid.lootReminderMessageId),
    ].filter((id): id is string => id !== null);
  }

  /** Deletes the event for good and, as far as Discord lets it, every message the bot posted. */
  async delete(event: EventRow): Promise<void> {
    const messageIds = await this.messagesOf(event);
    await this.prisma.signupEvent.delete({ where: { id: event.id } });
    for (const messageId of messageIds) {
      await this.deleteQuietly(event.channelId, messageId);
    }
  }

  /**
   * Archives the event: its messages leave Discord (post, setup, assignments) and it is kept,
   * read-only, with its sign-ups, setup and assignments, under Archived. Already archived: nothing.
   */
  async archive(eventId: string): Promise<void> {
    // Claimed by setting the date, so two callers (a click and the gateway) never both do it.
    const { count } = await this.prisma.signupEvent.updateMany({
      where: { id: eventId, archivedAt: null },
      data: { archivedAt: new Date() },
    });
    if (count === 0) return;
    const event = await this.prisma.signupEvent.findUniqueOrThrow({ where: { id: eventId } });
    for (const messageId of await this.messagesOf(event)) {
      await this.deleteQuietly(event.channelId, messageId);
    }
    await this.prisma.$transaction([
      this.prisma.signupEvent.update({
        where: { id: eventId },
        // Its soft-reserve reminder too: a restored event posts it again while the sheet is open.
        data: {
          messageId: null,
          setupMessageId: null,
          lootReminderMessageId: null,
          lootReminderContent: null,
        },
      }),
      this.prisma.signupRaid.updateMany({
        where: { eventId },
        data: { setupMessageId: null, lootReminderMessageId: null, lootReminderContent: null },
      }),
      this.prisma.signupTeam.updateMany({ where: { eventId }, data: { setupMessageId: null } }),
      this.prisma.signupAssignment.updateMany({ where: { eventId }, data: { messageId: null } }),
    ]);
  }

  /**
   * Someone deleted a message in Discord (seen by the worker's live connection). If it was an
   * event's sign-up post, the event is archived — its other messages go too. Never throws.
   */
  async onMessageDeleted(messageId: string): Promise<void> {
    try {
      const event = await this.prisma.signupEvent.findFirst({
        where: { messageId, archivedAt: null },
        select: { id: true, title: true },
      });
      if (!event) return;
      this.logger.log(`The post of “${event.title}” was deleted in Discord: archiving the event`);
      await this.archive(event.id);
    } catch (error) {
      this.logger.warn(`Archiving after a deleted post failed: ${String(error)}`);
    }
  }

  /** Takes the event out of the archive and posts it again (sign-ups as they were). */
  async restore(eventId: string): Promise<void> {
    const event = await this.prisma.signupEvent.update({
      where: { id: eventId },
      // Posted now, so no longer scheduled either.
      data: {
        archivedAt: null,
        messageId: null,
        closedShown: false,
        publishAt: null,
        publishError: null,
      },
      include: { ...EVENT_INCLUDE, guild: { select: GUILD_SELECT } },
    });
    try {
      const messageId = await this.discord.sendRichMessage(
        event.channelId,
        renderEventMessage(
          this.eventView(event.guild, event),
          event.entries.map(toEntryView),
          await this.look(event.guild),
        ),
      );
      await this.prisma.signupEvent.update({
        where: { id: eventId },
        data: { messageId, discordPostId: messageId },
      });
    } catch (error) {
      // Not in Discord, so back to the archive.
      await this.prisma.signupEvent.update({
        where: { id: eventId },
        data: { archivedAt: new Date() },
      });
      throw new BadRequestException(`Could not post the event: ${describeDiscordError(error)}`);
    }
  }

  /**
   * Brings the event's posts (sign-ups, and the raid setup if posted) up to date, in the
   * background. Calls while one runs are merged into one more run afterwards, so a burst of
   * sign-ups costs at most two edits and the last one always shows the latest state.
   */
  refresh(eventId: string): void {
    if (this.refreshing.has(eventId)) {
      this.refreshAgain.add(eventId);
      return;
    }
    const run = (async () => {
      do {
        this.refreshAgain.delete(eventId);
        try {
          await this.renderPosts(eventId);
        } catch (error) {
          this.logger.warn(`Updating the posts of event ${eventId} failed: ${String(error)}`);
        }
      } while (this.refreshAgain.has(eventId));
    })().finally(() => this.refreshing.delete(eventId));
    this.refreshing.set(eventId, run);
  }

  /** Waits for a background refresh of the event, if one is running (tests, the worker). */
  async settled(eventId: string): Promise<void> {
    await this.refreshing.get(eventId);
  }

  private async renderPosts(eventId: string): Promise<void> {
    const event = await this.prisma.signupEvent.findUnique({
      where: { id: eventId },
      include: { ...EVENT_INCLUDE, guild: { select: GUILD_SELECT } },
    });
    if (!event) return;
    const view = this.eventView(event.guild, event);
    const entries = event.entries.map(toEntryView);
    const look = await this.look(event.guild);
    if (event.messageId) {
      try {
        await this.discord.editRichMessage(
          event.channelId,
          event.messageId,
          renderEventMessage(view, entries, look),
        );
      } catch (error) {
        if (!isDiscordError(error, UNKNOWN_MESSAGE)) throw error;
        // Deleted in Discord (and the live connection didn't catch it): archive the event.
        await this.archive(eventId);
        return;
      }
    }
    // Each team's setup post that is in Discord, of every raid.
    for (const raid of raidsOf(event)) {
      const teams = teamsOf(raid);
      const raidView = this.eventView(event.guild, raid);
      const raidEntries = raid.entries.map(toEntryView);
      for (const team of teams) {
        if (!team.setupMessageId) continue;
        try {
          await this.discord.editRichMessage(
            event.channelId,
            team.setupMessageId,
            renderSetupMessage(
              this.teamView(raidView, team),
              raidEntries,
              { mention: team.setupMentions, bench: team.setupShowsBench },
              look,
              { number: team.number, count: teams.length, raid: raid.raidName },
            ),
          );
        } catch (error) {
          if (!isDiscordError(error, UNKNOWN_MESSAGE)) throw error;
          await this.updateTeam(raid, team.number, { setupMessageId: null });
        }
      }
    }
  }

  /** The event as a team's setup post shows it: that team's leader and master looter. */
  private teamView(view: EventView, team: TeamSetup) {
    return {
      ...view,
      leaderDiscordUserId: team.leaderDiscordUserId,
      masterLooterDiscordUserId: team.masterLooterDiscordUserId,
    };
  }

  /**
   * Changes a team's setup post or raid roles, in the raid the event is seen as: team 1's are the
   * event's own fields, or its raid's when that is a later one.
   */
  async updateTeam(
    event: { id: string; raid?: number },
    team: number,
    data: TeamData,
  ): Promise<void> {
    const eventId = event.id;
    const raid = raidNumberOf(event);
    if (team !== 1) {
      await this.prisma.signupTeam.update({
        where: { eventId_raid_number: { eventId, raid, number: team } },
        data,
      });
    } else if (raid === FIRST_RAID) {
      await this.prisma.signupEvent.update({ where: { id: eventId }, data });
    } else {
      await this.prisma.signupRaid.update({
        where: { eventId_number: { eventId, number: raid } },
        data,
      });
    }
  }

  /**
   * Puts someone in a place of the raid the event is seen as: on their sign-up for the first raid,
   * in `signup_raid_places` for a later one.
   */
  async place(
    event: EventRow,
    entryId: string,
    place: { team: number; groupNumber: number; groupSlot: number },
  ): Promise<void> {
    const raid = event.raids?.find((candidate) => candidate.number === event.raid);
    if (!raid) {
      await this.prisma.signupEntry.update({ where: { id: entryId }, data: place });
      return;
    }
    await this.prisma.signupRaidPlace.upsert({
      where: { raidId_entryId: { raidId: raid.id, entryId } },
      create: { raidId: raid.id, entryId, ...place },
      update: place,
    });
  }

  /**
   * "Split this event": adds a team after the last, empty, with its own groups (as many as the
   * raid size takes), setup post and raid roles; the sign-ups and the bench stay the event's. On
   * an event with several raids, a team of the one it is seen as. Returns its number.
   */
  async addTeam(event: EventRow): Promise<number> {
    const layout = layoutOf(event);
    if (!layout.hasRaidRoles || layout.groupSize === null) {
      throw new BadRequestException('Only a raid can be split into teams.');
    }
    const number = teamCount(event) + 1;
    if (number > MAX_TEAMS) {
      throw new BadRequestException(`An event can be split into ${MAX_TEAMS} teams at most.`);
    }
    try {
      await this.prisma.signupTeam.create({
        data: { eventId: event.id, raid: raidNumberOf(event), number },
      });
    } catch {
      // Someone else split it meanwhile (the number is unique per event).
      throw new BadRequestException('The teams changed meanwhile. Reload the page.');
    }
    // A posted setup now says it is Team 1's.
    this.refresh(event.id);
    return number;
  }

  /**
   * Removes the last team (never team 1) of the raid the event is seen as: its players go back to
   * the bench, and its setup post and its assignments are deleted, in Discord too.
   */
  async removeTeam(event: EventRow, team: number): Promise<void> {
    const count = teamCount(event);
    if (team < 2 || team !== count) {
      throw new BadRequestException(
        count === 1 ? 'This event isn’t split into teams.' : `Only ${teamLabel(count)} can go.`,
      );
    }
    const setup = teamsOf(event).find((t) => t.number === team);
    if (setup?.setupMessageId) await this.deleteQuietly(event.channelId, setup.setupMessageId);
    const raid = raidNumberOf(event);
    const assignments = await this.prisma.signupAssignment.findMany({
      where: { eventId: event.id, raid, team },
      select: { id: true, messageId: true },
    });
    for (const assignment of assignments) {
      if (assignment.messageId) await this.deleteQuietly(event.channelId, assignment.messageId);
    }
    await this.prisma.$transaction([
      raid === FIRST_RAID
        ? this.prisma.signupEntry.updateMany({
            where: { eventId: event.id, team },
            data: { groupNumber: null, groupSlot: null, team: 1 },
          })
        : this.prisma.signupRaidPlace.deleteMany({
            where: { raid: { eventId: event.id, number: raid }, team },
          }),
      this.prisma.signupAssignment.deleteMany({ where: { eventId: event.id, raid, team } }),
      this.prisma.signupTeam.deleteMany({ where: { eventId: event.id, raid, number: team } }),
    ]);
    // The other teams' posts no longer say "Team 1" once only one is left.
    this.refresh(event.id);
  }

  /**
   * Posts a team's raid setup (team 1's when the event isn't split) as its own message, replying
   * to the sign-up post; edits it if posted. `mention` pings the players in its groups; `bench`
   * lists the bench too (never pinged), which every team shares. `raid`: which raid's, on an event
   * with several.
   */
  async postSetup(
    eventId: string,
    { mention, bench = false }: SetupPost,
    team = 1,
    raid = FIRST_RAID,
  ): Promise<void> {
    const { guild, ...loaded } = await this.prisma.signupEvent.findUniqueOrThrow({
      where: { id: eventId },
      include: { ...EVENT_INCLUDE, guild: { select: GUILD_SELECT } },
    });
    const event = eventOfRaid(loaded, raid);
    const teams = teamsOf(event);
    const setup = teams.find((t) => t.number === team);
    if (!setup) throw new BadRequestException('That team no longer exists. Reload the page.');
    if (setup.setupMessageId) {
      await this.updateTeam(event, team, { setupMentions: mention, setupShowsBench: bench });
      this.refresh(eventId);
      return;
    }
    try {
      const message = renderSetupMessage(
        this.teamView(this.eventView(guild, event), setup),
        event.entries.map(toEntryView),
        { mention, bench },
        await this.look(guild),
        { number: team, count: teams.length, raid: event.raidName },
      );
      const setupMessageId = await this.discord.sendRichMessage(event.channelId, {
        ...message,
        replyTo: event.messageId ?? undefined,
      });
      await this.updateTeam(event, team, {
        setupMessageId,
        setupMentions: mention,
        setupShowsBench: bench,
      });
    } catch (error) {
      throw new BadRequestException(`Could not post the setup: ${describeDiscordError(error)}`);
    }
  }

  /** Deletes a team's setup post (team 1's when the event isn't split) from Discord. */
  async removeSetup(eventId: string, team = 1, raid = FIRST_RAID): Promise<void> {
    const event = eventOfRaid(
      await this.prisma.signupEvent.findUniqueOrThrow({
        where: { id: eventId },
        include: EVENT_INCLUDE,
      }),
      raid,
    );
    const setup = teamsOf(event).find((t) => t.number === team);
    if (!setup?.setupMessageId) return;
    await this.deleteQuietly(event.channelId, setup.setupMessageId);
    await this.updateTeam(event, team, { setupMessageId: null });
  }

  /** Deletes a message; one that is already gone is fine, other failures are only logged. */
  async deleteQuietly(channelId: string, messageId: string): Promise<void> {
    try {
      await this.discord.deleteMessage(channelId, messageId);
    } catch (error) {
      if (!isDiscordError(error, UNKNOWN_MESSAGE)) {
        this.logger.warn(`Could not delete message ${messageId}: ${describeDiscordError(error)}`);
      }
    }
  }
}
