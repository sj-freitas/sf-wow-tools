import { request } from '../api';

/** Plugins (API: /api/guilds/:guildId/plugins, /api/plugins/:id). */

export type PluginKind =
  | 'CHANNEL_CLEANUP'
  | 'RECURRING_EVENT'
  | 'PROFESSIONS_POST'
  | 'PROFESSION_LISTENER'
  | 'LOOT_SYSTEM';
/** HOURLY (on the hour) and EVERY_5_MINUTES: for plugins whose runs are cheap checks. */
export type PluginScheduleKind = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'HOURLY' | 'EVERY_5_MINUTES';
export type PluginRunStatus = 'SUCCESS' | 'FAILED' | 'MISSED';

/** A kind of plugin there is to add (the API's plugin-kinds.ts). */
export interface PluginKindInfo {
  kind: PluginKind;
  label: string;
  description: string;
  /** It acts as things happen in Discord (answers messages), not on a schedule. */
  live: boolean;
}

export interface PluginSchedule {
  kind: PluginScheduleKind;
  /** "HH:mm" in the guild's timezone. */
  timeOfDay: string;
  /** ISO weekday 1 (Monday) to 7, for WEEKLY. */
  weekday: number | null;
  /** 1-31 for MONTHLY; a shorter month runs on its last day. */
  dayOfMonth: number | null;
}

export interface ChannelCleanupConfig {
  serverId: string;
  channelId: string;
  keepBotMessages: boolean;
  /**
   * Keep pinned messages (on by default; missing on a plugin saved before this switch, which
   * keeps them). Off empties the channel completely, pins and all.
   */
  keepPinned?: boolean;
}

/** Recurring Event (event sign-ups' kind, its form is in ../signup): the event it posts. */
export interface RecurringEventConfig {
  serverId: string;
  channelId: string;
  kind: 'CHARACTERS' | 'MEMBERS';
  title: string;
  description: string;
  location: string;
  /** The event's day (ISO weekday 1-7) and "HH:mm": it starts on the next one after each run. */
  weekday: number;
  time: string;
  /**
   * When raid invites start, "HH:mm" in the event's timezone — the evening before when that is
   * later than the event's own time. '' or missing (a plugin saved before invite times) = none.
   */
  inviteTime?: string;
  /** `ST` (server time) or an IANA zone. */
  timezone: string;
  /**
   * Who may sign up to each event it posts (the API's signup-criteria.ts): the lowest character
   * level, the guild flags a character needs one of, and those it must have none of (missing on
   * a plugin saved before flags could be left out: none). Null and empty = anyone.
   */
  minLevel: number | null;
  allowedAttributeIds: string[];
  excludedAttributeIds?: string[];
  /** How many people each event is for (5, 10, 20 or 40); missing on a plugin saved before sizes = 40. */
  raidSize?: 5 | 10 | 20 | 40;
  /** How many teams each event is split into from the start; missing = 1. */
  teams?: number;
  /** The Loot System plugin its events use; null or missing = none. */
  lootPluginId?: string | null;
  /**
   * The raids after the first, for a night with several (the API's raids.ts): the first one's
   * place, size, teams and Loot System are the ones above. Missing = none.
   */
  raids?: {
    location: string;
    raidSize: 5 | 10 | 20 | 40;
    teams: number;
    lootPluginId: string | null;
  }[];
}

/** Whether a plugin is a Recurring Event one of whose raids uses this Loot System. */
export const usesLootSystem = (plugin: Plugin, lootPluginId: string): boolean =>
  plugin.kind === 'RECURRING_EVENT' &&
  [
    plugin.config.lootPluginId,
    ...(plugin.config.raids ?? []).map((raid) => raid.lootPluginId),
  ].some((id) => id === lootPluginId);

/** Professions List (professions' kind, its form is in ../professions): where it posts. */
export interface ProfessionsPostConfig {
  serverId: string;
  channelId: string;
}

/**
 * Guild Chat Profession Listener (professions' kind, its form is in ../professions): the channel it
 * reads, what makes a message a question, and how it answers (at least one of the two).
 */
export interface ProfessionListenerConfig {
  serverId: string;
  channelId: string;
  phrases: string[];
  sendDm: boolean;
  postInChannel: boolean;
}

/**
 * Loot System (event sign-ups' kind, its form is in ../signup): a group of raids with its own loot
 * system (soft-reserves on softres.it so far), settings and link text. Each raid of an event, or of
 * a Recurring Event, picks the one it uses.
 */
export interface LootSystemConfig {
  /** Which loot system: only softres.it so far. */
  lootSystem: 'SOFTRES';
  /** The link's text on the sign-up posts; empty: the plugin's name. */
  linkText: string;
  /** Per character, 1-10. */
  softReserves: number;
  /** Minutes before the first of its raids in the lockout, 0-1440. */
  closeMinutes: number;
  /** Minutes before each raid, 1-1440. */
  remindMinutes: number;
}

export interface PluginRun {
  id: string;
  startedAt: string;
  status: PluginRunStatus;
  result: string | null;
  error: string | null;
}

interface PluginBase {
  id: string;
  kindLabel: string;
  name: string;
  enabled: boolean;
  /** It acts as messages arrive: its schedule is a placeholder, no next run, no "Run now". */
  live: boolean;
  /** A live plugin: what keeps it from working right now (Discord refused to show it messages). */
  notice: string | null;
  schedule: PluginSchedule;
  /** e.g. "Every day at 02:00". */
  scheduleText: string;
  /** The schedule's timezone: `ST` (the guild's server time) or a zone. */
  timezone: string;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: PluginRunStatus | null;
  lastError: string | null;
  lastResult: string | null;
  recentRuns: PluginRun[];
}

export type Plugin = PluginBase &
  (
    | { kind: 'CHANNEL_CLEANUP'; config: ChannelCleanupConfig }
    | { kind: 'RECURRING_EVENT'; config: RecurringEventConfig }
    | { kind: 'PROFESSIONS_POST'; config: ProfessionsPostConfig }
    | { kind: 'PROFESSION_LISTENER'; config: ProfessionListenerConfig }
    | { kind: 'LOOT_SYSTEM'; config: LootSystemConfig }
  );

export interface PluginInput {
  kind?: PluginKind;
  name?: string;
  enabled?: boolean;
  scheduleKind?: PluginScheduleKind;
  timeOfDay?: string;
  weekday?: number | null;
  dayOfMonth?: number | null;
  config?:
    | ChannelCleanupConfig
    | RecurringEventConfig
    | ProfessionsPostConfig
    | ProfessionListenerConfig
    | LootSystemConfig;
  /** Required to create one: it acts on its own, on a schedule. */
  confirm?: boolean;
  /** Creating only: first run `now` or at "yyyy-MM-ddTHH:mm" (guild timezone); else its schedule's. */
  firstRun?: string;
  /** The schedule's (and `firstRun`'s) timezone: `ST` (server time), `UTC` or a zone. */
  timezone?: string;
}

export const fetchPluginKinds = (guildId: string): Promise<PluginKindInfo[]> =>
  request('GET', `/api/guilds/${guildId}/plugin-kinds`);

export const fetchPlugins = (guildId: string): Promise<Plugin[]> =>
  request('GET', `/api/guilds/${guildId}/plugins`);

export const createPlugin = (guildId: string, input: PluginInput): Promise<Plugin> =>
  request('POST', `/api/guilds/${guildId}/plugins`, input);

export const updatePlugin = (id: string, input: PluginInput): Promise<Plugin> =>
  request('PATCH', `/api/plugins/${id}`, input);

export const runPluginNow = (id: string): Promise<void> =>
  request('POST', `/api/plugins/${id}/run-now`);

export const deletePlugin = (id: string): Promise<void> => request('DELETE', `/api/plugins/${id}`);
