import type { Blessings } from './blessings';
import { request } from '../api';
import type { Role } from '../types';

/** Event sign-ups (API: /api/guilds/:guildId/signup/...). */

export type SignupStatus = 'AVAILABLE' | 'LATE' | 'TENTATIVE' | 'ABSENT';
/** What people sign up with: a character and role, or themselves. */
export type EventKind = 'CHARACTERS' | 'MEMBERS';

/** What a kind of event has, from the API's config (event-kinds.ts). */
export interface EventLayout {
  label: string;
  usesCharacters: boolean;
  hasAssignments: boolean;
  /** Leader, assists and master looter in the setup (not on members events). */
  hasRaidRoles: boolean;
  /** This event's: as many groups of 5 as its raid size takes (4 for 20), in each team. */
  groupCount: number;
  /** Places per group; null = no limit. */
  groupSize: number | null;
  /** "Group" (Group 1, …), or the single group's name ("Invited"). */
  groupName: string;
  /** The setup tab: "Raid setup", "Invited". */
  setupTitle: string;
}

/**
 * Who may sign up to an event (the API's signup-criteria.ts), each part optional. A null level and
 * empty flag lists mean anyone, as every event behaved before this existed. `allowedFlags` (one of
 * which a character needs) and `excludedFlags` (none of which it may have) are the chosen flags as
 * the guild has them now, and `summary` is the whole thing in one phrase ("Main or Switcher, not
 * PuG, level 60 or higher"), empty when nothing is asked for.
 */
export interface EventCriteria {
  minLevel: number | null;
  allowedAttributeIds: string[];
  allowedFlags: { id: string; name: string }[];
  excludedAttributeIds: string[];
  excludedFlags: { id: string; name: string }[];
  summary: string;
}

export const EVENT_KIND_LABELS: Record<EventKind, string> = {
  CHARACTERS: 'Characters',
  MEMBERS: 'Members',
};
export type LockMode = 'AUTO' | 'LOCKED' | 'UNLOCKED';
export type AssignmentScope = 'GLOBAL' | 'RAID' | 'BOSS';
export type Marker =
  'SKULL' | 'CROSS' | 'SQUARE' | 'MOON' | 'TRIANGLE' | 'DIAMOND' | 'CIRCLE' | 'STAR';

export interface SignupSettings {
  /** Where events go unless an Officer picks another channel; `name` for those who can't list channels. */
  channel: { serverId: string; channelId: string; name: string | null } | null;
  eventCreatorRole: { id: string; name: string } | null;
  /** Guild-Assistants and Officers change the settings. */
  canConfigure: boolean;
  canCreate: boolean;
  isOfficer: boolean;
}

export interface EventSummary {
  id: string;
  title: string;
  startsAt: string;
  timezone: string;
  closed: boolean;
  /** When it was archived; null for an event that isn't. */
  archivedAt: string | null;
  /** Scheduled: when its post goes out (only organisers see these); null once posted. */
  publishAt: string | null;
  /** The sign-up post's Discord id, kept after it is archived; null until first posted. */
  discordPostId: string | null;
  /** The viewer may delete it (its creator, or an Officer). */
  canManage: boolean;
  kind: EventKind;
  location: string;
  createdByName: string;
  counts: Record<SignupStatus, number>;
  myStatus: SignupStatus | null;
}

export interface Entry {
  id: string;
  discordUserId: string;
  discordName: string;
  characterId: string | null;
  characterName: string | null;
  /** For the link to the character's page: `Name-Lastname` (or `Name`). */
  characterPath: string | null;
  characterClass: string | null;
  /** Its character's page in Blizzard's armory ("Check armory"); null without one. */
  armoryLink: string | null;
  role: Role | null;
  /** The roles its character plays, which the raid setup can switch it to; empty when unknown (any). */
  characterRoles: Role[];
  status: SignupStatus;
  /** Only for organisers and the person themselves (null otherwise). */
  note: string | null;
  groupNumber: number | null;
  groupSlot: number | null;
  /** Whose groups those are, when the event is split into teams; 1 otherwise and on the bench. */
  team: number;
  /** Has raid assist (shown in the setup). */
  assist: boolean;
  /**
   * Why its character doesn't meet the event's criteria as they are now; null when it does, or
   * when the event asks for nothing. Officers can sign up a character that doesn't, so this is
   * what the warning triangle on the sign-up shows.
   */
  criteriaReason: string | null;
  /** When they first answered: sign-ups are numbered in this order, as in Discord. */
  createdAt: string;
  updatedAt: string;
}

export interface CharacterOption {
  id: string;
  name: string;
  class: string;
  roles: Role[];
  level: number;
  inGuild: boolean;
  /** Why it doesn't meet the event's criteria; null when it does, or when there are none. */
  criteriaReason: string | null;
}

export type AssignmentTarget =
  { kind: 'marker'; marker: Marker } | { kind: 'player'; entryId: string } | null;

/** "Dispel Curse: Dat Otus, Kumen Lunaris": the task names the job, then who does it. */
export interface AssignmentLine {
  entryIds: string[];
  task: string;
  target: AssignmentTarget;
  /**
   * Said in Discord only, and left out of the raid warnings in game (`raidWarning.ts`) and of
   * what Raid Sort exports. Autosort marks the lines of a boss whose assignment carries a
   * picture: the map under the post already says who tanks what.
   */
  discordOnly?: boolean;
  /**
   * How a line reads in Discord since 2026-12-21 (the API's `renderLines`): the `###` heading it
   * sits under, the bold subject of the sentence it belongs to ("Baelin"), how it reads inside
   * that sentence ("tanked by"), and the raid markers in front of the subject. Lines next to
   * each other with the same category and subject are one sentence. Without them a line reads as
   * it always did, "**Task:** @a @b".
   */
  category?: string;
  subject?: string;
  verb?: string;
  markers?: Marker[];
  /**
   * The mobs those raid markers go on **in game** ("Baelin Ashleaf"): Raid Sort puts them on when
   * the assignment's message is posted, so the raid sees the same marker on the boss as on the
   * fight's map (Sérgio, 2026-12-21).
   */
  marks?: { name: string; marker: Marker }[];
}

export interface Assignment {
  id: string;
  /** Which of the event's raids it is for; 1 when it has one. */
  raid: number;
  /** The team it is for, when the event is split into teams; 1 otherwise. */
  team: number;
  scope: AssignmentScope;
  scopeLabel: string;
  title: string;
  lines: AssignmentLine[];
  /** Markdown said only in Discord, under the lines (how, where to stand); '' for none. */
  notes: string;
  /** Whether its Discord post pings the players it tags. */
  mentions: boolean;
  /** The raid marker after its name in the raid warning ("[Totems] {square}"); null for none. */
  marker: Marker | null;
  imageIds: string[];
  /**
   * Whether this boss has a map Autosort can draw (the raid's config), so the assignment offers
   * **Redraw map**: the fight's picture, drawn again from the assignment's own lines.
   */
  canRedrawMap: boolean;
  /**
   * The ways its boss can be fought, when the raid's config gives more than one ("4 tanks",
   * "3 tanks" on the Council of Thorns), and the one it is written for. Empty for every other
   * assignment.
   */
  strategies: string[];
  strategy: string | null;
  /** Its message in Discord; null when not posted. */
  postUrl: string | null;
  pluginKey: string | null;
  editedManually: boolean;
}

export interface SignupEvent {
  id: string;
  kind: EventKind;
  layout: EventLayout;
  title: string;
  description: string;
  /** Where: a dungeon or raid, or any place; empty when not given. */
  location: string;
  startsAt: string;
  /** The zone the time was entered in, and the guild's server time. */
  timezone: string;
  serverTimezone: string;
  /** The date and time in `timezone`, for the edit form. */
  local: { date: string; time: string };
  /** When raid invites start (GuildAssistant RaidSort's Auto-Invite); null for none. */
  invitesAt: string | null;
  /** The same as HH:mm in `timezone`, for the edit form. */
  inviteTime: string | null;
  lockMode: LockMode;
  /** Who may sign up: nothing asked for = anyone. */
  criteria: EventCriteria;
  /**
   * How many people it is for: 5, 10, 20 or 40 (raidComposition.ts). The setup has as many groups
   * as that takes (`layout.groupCount`), in each team; Autosort fills them with the tanks, healers
   * and DPS the size wants.
   */
  raidSize: RaidSize;
  /** The Loot System plugin whose soft-reserves it uses; null for none. */
  lootPluginId: string | null;
  /** That Loot System's sheet for its raid's lockout, once the bot made it, or its own link. */
  loot: EventLoot | null;
  closed: boolean;
  /** Archived (read-only, not in Discord) since then; null for an event that isn't. */
  archivedAt: string | null;
  /** The sign-up post's Discord id, kept after it is archived; null until first posted. */
  discordPostId: string | null;
  /** Scheduled: when its post goes out; null once posted (or posted at once). */
  publishAt: string | null;
  /** The same in the event's timezone, for the edit form. */
  publishLocal: { date: string; time: string } | null;
  /** Why the last attempt to post it failed (it's tried again each minute). */
  publishError: string | null;
  createdByName: string;
  createdByDiscordId: string;
  isOwner: boolean;
  channel: { serverId: string; channelId: string };
  postUrl: string | null;
  setupPostUrl: string | null;
  setupMentions: boolean;
  /** The setup post also lists the bench (Characters events; never pinged). */
  setupShowsBench: boolean;
  /** Raid roles shown in the setup: the leader (its creator unless changed) and master looter. */
  leaderDiscordUserId: string;
  masterLooterDiscordUserId: string | null;
  /**
   * Every team, in order: one unless the event was split ("Split this event"), each with its own
   * groups, setup post, raid roles and assignments; the sign-ups and the bench are shared. Team
   * 1's are also the fields above.
   */
  teams: Team[];
  /** The setup's Pally Power config, by sign-up id; empty when it has none. */
  blessings: Blessings;
  /**
   * Every raid it has, in the order they are run in: one unless it has several (eventRaids.ts).
   * The place, size, layout, loot, teams, Pally Power and sign-ups' places in this event are the
   * first one's; `eventOfRaid` gives it as another sees it.
   */
  raids: EventRaid[];
  /** Manage: edit, lock, delete, anyone's sign-up. Organise: setup, assignments, reminders. */
  permissions: {
    canManage: boolean;
    canOrganize: boolean;
    /** Officers change or remove anyone's sign-up; everyone else only their own. */
    isOfficer: boolean;
  };
  entries: Entry[];
  mine: Entry | null;
  myCharacters: CharacterOption[];
  assignments: Assignment[];
}

/** One of an event's raids (the API's raids.ts), with what is its own. */
export interface EventRaid {
  /** Its number: 1 is the first. */
  raid: number;
  /** What it is called, "Barrow Deeps"; '' when it is the event's only one. */
  name: string;
  location: string;
  raidSize: RaidSize;
  layout: EventLayout;
  lootPluginId: string | null;
  /** Its own link to its loot ("Add Loot URL"), instead of a Loot System; null for none. */
  lootLink: LootLink | null;
  loot: EventLoot | null;
  teams: Team[];
  blessings: Blessings;
  /** Who is in its groups; everyone else is on its bench. */
  places: { entryId: string; team: number; group: number; slot: number | null }[];
}

export interface EventForm {
  title: string;
  description: string;
  /** Optional. */
  location?: string;
  /** YYYY-MM-DD and HH:mm in `timezone` (`ST` for server time). */
  date: string;
  time: string;
  timezone: string;
  /** HH:mm when raid invites start, on the event's day (the day before if later); '' for none. */
  inviteTime?: string;
  /** Officers only, when creating; left out = the guild's event channel. */
  channel?: { serverId: string; channelId: string };
  /** Only when creating (it can't change later); left out = characters. */
  type?: EventKind;
  /**
   * Schedule the post (same timezone as the event): YYYY-MM-DD and HH:mm. Left out = post at once.
   * When editing, only for an event that is still scheduled.
   */
  publishDate?: string;
  publishTime?: string;
  /**
   * Who may sign up: the lowest character level ('' for any), the guild flags a character needs
   * one of (empty for any) and those it must have none of (empty for none). Left out altogether
   * leaves the event's criteria unchanged.
   */
  minLevel?: number | '';
  allowedAttributeIds?: string[];
  excludedAttributeIds?: string[];
  /** How many people it is for; left out = 40 when creating, unchanged when editing. */
  raidSize?: RaidSize;
  /** A Loot System plugin's id, or null for none; left out = none when creating, unchanged when editing. */
  lootPluginId?: string | null;
  /** Its own link to its loot, instead of a Loot System; null for none. */
  lootLink?: LootLink | null;
  /** How many teams the (first) raid starts with, only when creating; left out = 1. */
  teams?: number;
  /**
   * The raids after the first (whose place, size, teams and Loot System are the ones above): those
   * the event has already by their `raid` number, new ones without. Left out = unchanged; one that
   * is missing from the list is removed.
   */
  raids?: {
    raid?: number;
    location: string;
    raidSize: RaidSize;
    teams: number;
    lootPluginId: string | null;
    lootLink?: LootLink | null;
  }[];
}

/** A raid's own link to its loot, such as an existing softres.it sheet (lootLink.ts). */
export interface LootLink {
  url: string;
  /** Its text on the post; '' = the site's name. */
  text: string;
}

/**
 * An event's loot (the API's loot/loot-view.ts): its Loot System's soft-reserve sheet, or its own
 * link, which has only the URL and its text.
 */
export interface EventLoot {
  raidName: string | null;
  /** The sheet on softres.it, or its own link. */
  url: string;
  /** The link's text on the post: its Loot System's link text, or its name; or its own. */
  linkText: string;
  softReserves: number | null;
  closesAt: string | null;
  closed: boolean;
}

/** The loot systems a Loot System plugin can use (the API's loot-rules.ts `LOOT_SYSTEMS`). */
export type LootSystemId = 'SOFTRES';

/**
 * A Loot System plugin (the API's loot/loot.service.ts): a group with its own loot system and
 * settings. Each raid of an event uses one, or none.
 */
export interface LootGroup {
  id: string;
  name: string;
  /** Paused: it makes no sheets or reminders until resumed. */
  enabled: boolean;
  lootSystem: LootSystemId;
  /** The link's text on its events' posts; empty: its name. */
  linkText: string;
  /** Per character. */
  softReserves: number;
  /** The sheet closes this many minutes before the first of its raids in the lockout. */
  closeMinutes: number;
  /** This many minutes before each raid, a reply to its post mentions who hasn't reserved. */
  remindMinutes: number;
}

/** A loot system a Loot System can use, and the raids it has. */
export interface LootSystemInfo {
  id: LootSystemId;
  /** "softres.it". */
  name: string;
  /** "Soft-reserve on softres.it". */
  label: string;
  /** The raids of the guild's game version it has, as the game config writes them. */
  raids: string[];
}

/** A Loot System's newest sheet for a raid. */
export interface LootSheet {
  /** The Loot System plugin it belongs to. */
  pluginId: string;
  raidName: string;
  /** The lockout's first day, "Wed 23 Dec". */
  lockout: string;
  url: string | null;
  /** Manages the sheet on softres.it (Officers only). */
  adminUrl: string | null;
  softReserves: number;
  closesAt: string;
  closed: boolean;
  /** Why softres.it hasn't made it yet. */
  error: string | null;
}

/** The guild's loot, as the event and Loot System forms read it (the API's `LootDto`). */
export interface LootInfo {
  /** The guild's Loot Systems, oldest first. */
  groups: LootGroup[];
  systems: LootSystemInfo[];
  /** When the raids' lockouts reset in the guild's region: ISO weekday (1-7), "HH:mm" server time. */
  lockoutReset: { weekday: number; time: string };
  sheets: LootSheet[];
}

/** The sizes an event can be for: a dungeon, and the three raid sizes. */
export const RAID_SIZES = [5, 10, 20, 40] as const;
export type RaidSize = (typeof RAID_SIZES)[number];

export interface SignupInput {
  /** Absent may leave it out. */
  characterId?: string;
  role?: Role;
  status: SignupStatus;
  note?: string;
}

export interface MissingPerson {
  discordUserId: string;
  name: string;
  /** Their characters in the guild, if any. */
  characters: string[];
  /**
   * Those that may sign up to the event: that meet its criteria (one of its flags, such as Main,
   * and its level); all of them when it asks for neither. Empty on a members event.
   */
  eligible: string[];
  /** Holds the guild's Raider role (a Discord rank): the filter on a members event. */
  isRaider: boolean;
  reminders: number;
  lastReminderAt: string | null;
  lastDelivered: boolean | null;
}

export interface Missing {
  source: 'servers' | 'known';
  hasRaiderRole: boolean;
  people: MissingPerson[];
}

export interface Placement {
  entryId: string;
  /** Whose groups, in a split event; 1 otherwise. */
  team: number;
  group: number | null;
  slot: number | null;
}

/** How many teams an event can be split into (the API's teams.ts). */
export const MAX_TEAMS = 4;

/** One team of a raid (the API's teams.ts): team 1 unless it was split. */
export interface Team {
  team: number;
  setupPostUrl: string | null;
  setupMentions: boolean;
  setupShowsBench: boolean;
  /** Team 1: its creator unless changed. A later team: null until someone is picked. */
  leaderDiscordUserId: string | null;
  masterLooterDiscordUserId: string | null;
}

export interface AssignmentInput {
  /** The raid and team it is for (kept as they are when editing). */
  raid?: number;
  team?: number;
  scope: AssignmentScope;
  scopeLabel: string;
  title: string;
  lines: AssignmentLine[];
  notes: string;
  mentions: boolean;
  marker: Marker | null;
  imageIds: string[];
}

const base = (guildId: string) => `/api/guilds/${guildId}/signup`;
const ev = (guildId: string, eventId: string) => `${base(guildId)}/events/${eventId}`;

export const fetchSignupSettings = (guildId: string): Promise<SignupSettings> =>
  request('GET', `${base(guildId)}/settings`);

/** The guild's Loot Systems and their sheets (anyone in the guild; manage links for Officers). */
export const fetchLoot = (guildId: string): Promise<LootInfo> =>
  request('GET', `${base(guildId)}/loot`);

export const saveSignupSettings = (
  guildId: string,
  patch: {
    channel?: { serverId: string; channelId: string } | null;
    eventCreatorRoleId?: string | null;
  },
): Promise<void> => request('PUT', `${base(guildId)}/settings`, patch);

export type EventsView = 'upcoming' | 'past' | 'archived';

/** Archived events can be narrowed by day (YYYY-MM-DD, both included) and by words in the name. */
export function fetchEvents(
  guildId: string,
  view: EventsView,
  filter: { from?: string; to?: string; q?: string } = {},
): Promise<EventSummary[]> {
  const params = new URLSearchParams({ view });
  if (filter.from) params.set('from', filter.from);
  if (filter.to) params.set('to', filter.to);
  if (filter.q?.trim()) params.set('q', filter.q.trim());
  return request('GET', `${base(guildId)}/events?${params.toString()}`);
}

export const createEvent = (guildId: string, form: EventForm): Promise<{ id: string }> =>
  request('POST', `${base(guildId)}/events`, form);

export const fetchEvent = (guildId: string, eventId: string): Promise<SignupEvent> =>
  request('GET', ev(guildId, eventId));

export const updateEvent = (guildId: string, eventId: string, form: EventForm): Promise<void> =>
  request('PUT', ev(guildId, eventId), form);

export const setEventLock = (guildId: string, eventId: string, mode: LockMode): Promise<void> =>
  request('PUT', `${ev(guildId, eventId)}/lock`, { mode });

export const deleteEvent = (guildId: string, eventId: string): Promise<void> =>
  request('DELETE', ev(guildId, eventId));

/** Removes the event's messages from Discord and keeps it, read-only, under Archived. */
export const archiveEvent = (guildId: string, eventId: string): Promise<void> =>
  request('POST', `${ev(guildId, eventId)}/archive`);

/** Posts a scheduled event now instead of at its time. */
export const publishEvent = (guildId: string, eventId: string): Promise<void> =>
  request('POST', `${ev(guildId, eventId)}/publish`);

/** Takes an archived event back out and posts it again. */
export const restoreEvent = (guildId: string, eventId: string): Promise<void> =>
  request('POST', `${ev(guildId, eventId)}/restore`);

export const saveMySignup = (guildId: string, eventId: string, input: SignupInput): Promise<void> =>
  request('PUT', `${ev(guildId, eventId)}/my-signup`, input);

export const withdrawMySignup = (guildId: string, eventId: string): Promise<void> =>
  request('DELETE', `${ev(guildId, eventId)}/my-signup`);

export const fetchCharacterOptions = (
  guildId: string,
  eventId: string,
  discordUserId: string,
): Promise<CharacterOption[]> =>
  request('GET', `${ev(guildId, eventId)}/people/${discordUserId}/characters`);

export const saveSomeonesSignup = (
  guildId: string,
  eventId: string,
  discordUserId: string,
  input: SignupInput & { name?: string },
): Promise<void> => request('PUT', `${ev(guildId, eventId)}/people/${discordUserId}`, input);

export const removeEntry = (guildId: string, eventId: string, entryId: string): Promise<void> =>
  request('DELETE', `${ev(guildId, eventId)}/entries/${entryId}`);

/** Organisers, from the raid setup: switches someone's role to another their character plays. */
export const setEntryRole = (
  guildId: string,
  eventId: string,
  entryId: string,
  role: Role,
): Promise<void> => request('PUT', `${ev(guildId, eventId)}/entries/${entryId}/role`, { role });

/**
 * The raid roles saved with the setup: team 1's leader and master looter (Discord accounts), the
 * later teams' (`teams`), assists, and the Pally Power config (left out = unchanged).
 */
export interface RaidRoles {
  leaderDiscordUserId: string;
  masterLooterDiscordUserId: string | null;
  teams?: {
    team: number;
    leaderDiscordUserId: string | null;
    masterLooterDiscordUserId: string | null;
  }[];
  assistEntryIds: string[];
  blessings?: Blessings;
}

/** Saves the setup of one of the event's raids (1 when it has one). */
export const saveSetup = (
  guildId: string,
  eventId: string,
  raid: number,
  placements: Placement[],
  /** Left out on members events, which have none. */
  roles?: RaidRoles,
): Promise<void> => request('PUT', `${ev(guildId, eventId)}/setup`, { raid, placements, ...roles });

/**
 * Posts a team's setup (or updates it): `mention` pings the players in its groups; `bench` lists
 * the bench too, never pinged.
 */
export const postSetup = (
  guildId: string,
  eventId: string,
  options: { mention: boolean; bench: boolean; raid: number; team: number },
): Promise<void> => request('POST', `${ev(guildId, eventId)}/setup/post`, options);

export const removeSetupPost = (
  guildId: string,
  eventId: string,
  raid: number,
  team: number,
): Promise<void> =>
  request('DELETE', `${ev(guildId, eventId)}/setup/post?raid=${raid}&team=${team}`);

/** "Split this event": adds a team to a raid, with its own groups, setup post and assignments. */
export const addTeam = (
  guildId: string,
  eventId: string,
  raid: number,
): Promise<{ team: number }> => request('POST', `${ev(guildId, eventId)}/teams`, { raid });

/** Removes a raid's last team: its players back to the bench, its post and assignments deleted. */
export const removeTeam = (
  guildId: string,
  eventId: string,
  raid: number,
  team: number,
): Promise<void> => request('DELETE', `${ev(guildId, eventId)}/teams/${team}?raid=${raid}`);

export const fetchMissing = (guildId: string, eventId: string): Promise<Missing> =>
  request('GET', `${ev(guildId, eventId)}/missing`);

/** The sign-ups of Officers (the guild's Officer role): the setup's Autosort picks them first. */
export const fetchOfficerEntries = (
  guildId: string,
  eventId: string,
): Promise<{ entryIds: string[] }> => request('GET', `${ev(guildId, eventId)}/officers`);

/** What running the event's raid's scripts did (the API's `RaidAssignmentsDto`). */
export interface RaidAssignmentsResult {
  /** The raid the location (or name) names; null when it names none the version knows. */
  raid: string | null;
  written: number;
  /** Those edited by hand, kept as they are: "Council of Thorns: Tanks, poisons". */
  kept: string[];
  removed: number;
  /** What the scripts couldn't do: "Kathris the Haunted: Only 1 of 2 to interrupt …". */
  notes: string[];
  /** The Totems assignment: how many raid totems have a shaman, and those nobody can drop. */
  totems: { assigned: number; missing: string[] } | null;
}

/**
 * The setup's Autosort's raid assignments: the API runs the scripts of the raid its location
 * names on `team`'s groups (with the roles just switched) and writes its Totems and one
 * assignment per boss, for that team. `replaceEdited`: those edited by hand too.
 */
export const runRaidAssignments = (
  guildId: string,
  eventId: string,
  input: {
    placements: (Placement & { role?: Role | null })[];
    replaceEdited: boolean;
    raid: number;
    team: number;
  },
): Promise<RaidAssignmentsResult> =>
  request('POST', `${ev(guildId, eventId)}/raid-assignments`, input);

export const sendReminder = (
  guildId: string,
  eventId: string,
  discordUserId: string,
): Promise<{ delivered: boolean; sentAt: string }> =>
  request('POST', `${ev(guildId, eventId)}/reminders`, { discordUserId });

export const createAssignment = (
  guildId: string,
  eventId: string,
  input: AssignmentInput,
): Promise<void> => request('POST', `${ev(guildId, eventId)}/assignments`, input);

export const updateAssignment = (
  guildId: string,
  eventId: string,
  assignmentId: string,
  input: AssignmentInput,
): Promise<void> => request('PUT', `${ev(guildId, eventId)}/assignments/${assignmentId}`, input);

export const deleteAssignment = (
  guildId: string,
  eventId: string,
  assignmentId: string,
): Promise<void> => request('DELETE', `${ev(guildId, eventId)}/assignments/${assignmentId}`);

/**
 * Draws the boss's map again from the assignment's own lines, so a tank swapped there by hand is
 * the one on the picture, and replaces the one drawn before (`canRedrawMap`).
 */
export const redrawAssignmentMap = (
  guildId: string,
  eventId: string,
  assignmentId: string,
): Promise<void> => request('POST', `${ev(guildId, eventId)}/assignments/${assignmentId}/map`);

/**
 * Writes a boss's assignment again, fought another way ("3 tanks" on the Council of Thorns):
 * Autosort's rules on the groups as they stand, and that way's own picture. Gives back what it
 * couldn't do, as Autosort's notes.
 */
export const setAssignmentStrategy = (
  guildId: string,
  eventId: string,
  assignmentId: string,
  strategy: string,
): Promise<{ notes: string[] }> =>
  request('POST', `${ev(guildId, eventId)}/assignments/${assignmentId}/strategy`, { strategy });

export const reorderAssignments = (
  guildId: string,
  eventId: string,
  ids: string[],
): Promise<void> => request('PUT', `${ev(guildId, eventId)}/assignment-order`, { ids });

/** Another event's assignments, as offered for copying. */
export interface AssignmentSource {
  id: string;
  title: string;
  startsAt: string;
  timezone: string;
  assignments: { id: string; title: string; scope: AssignmentScope; scopeLabel: string }[];
}

export const fetchAssignmentSources = (
  guildId: string,
  eventId: string,
): Promise<AssignmentSource[]> => request('GET', `${ev(guildId, eventId)}/assignment-sources`);

/**
 * Copies them into a raid's `team`. `dropped`: people in the copied lines who aren't signed up here, so
 * were left out.
 */
export const copyAssignments = (
  guildId: string,
  eventId: string,
  fromEventId: string,
  assignmentIds: string[],
  raid: number,
  team: number,
): Promise<{ copied: number; dropped: number }> =>
  request('POST', `${ev(guildId, eventId)}/assignment-copies`, {
    fromEventId,
    assignmentIds,
    raid,
    team,
  });

/** Posts a team's assignments that aren't in Discord. */
export const postAssignments = (
  guildId: string,
  eventId: string,
  raid: number,
  team: number,
): Promise<void> => request('POST', `${ev(guildId, eventId)}/assignment-posts`, { raid, team });

/** Deletes a team's assignment messages from Discord; the assignments stay. */
export const removeAssignmentPosts = (
  guildId: string,
  eventId: string,
  raid: number,
  team: number,
): Promise<void> =>
  request('DELETE', `${ev(guildId, eventId)}/assignment-posts?raid=${raid}&team=${team}`);

export function uploadAssignmentImage(
  guildId: string,
  eventId: string,
  file: File,
): Promise<{ id: string }> {
  const form = new FormData();
  form.append('image', file);
  return request('POST', `${ev(guildId, eventId)}/images`, form);
}

export const assignmentImageUrl = (guildId: string, eventId: string, imageId: string): string =>
  `${ev(guildId, eventId)}/images/${imageId}`;
