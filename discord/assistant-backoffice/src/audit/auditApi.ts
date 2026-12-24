import { request } from '../api';
import type { Role } from '../types';

/**
 * The raid kit audit (API: src/audit).
 *
 * An Officer is sent the whole of it. Anyone else in the guild is sent their own characters' rows
 * and nothing else: the figures that belong to the raid or the roster come back null, and the other
 * raiders are not in the reply at all, so a page never has them to show. Which is which is
 * `guild.isOfficer` on the page, and the API's own guard either way (`src/audit/audit-viewer.ts`).
 */

/** What the audit made of one slot. `none`: nothing there to enchant, so it is not counted. */
export type EnchantVerdict = 'good' | 'enchanted' | 'bare' | 'none';

export interface EnchantSlotResult {
  slot: string;
  slotName: string;
  /** The armory gives a name and a quality; a combat log gives an id and nothing else. */
  item: { id: number; name: string | null; quality: string | null } | null;
  enchant: string | null;
  verdict: EnchantVerdict;
  points: number;
  /** The most this slot could have earned: 2 where the version grades quality, 1 where it doesn't. */
  maxPoints: number;
}

export interface EnchantScore {
  slots: EnchantSlotResult[];
  points: number;
  max: number;
  percent: number;
  enchanted: number;
  counted: number;
}

export interface CharacterEnchantAudit {
  characterId: string;
  firstName: string;
  lastName: string;
  class: string;
  level: number;
  mainSpec: Role | null;
  player: { discordUserId: string; username: string | null; displayName: string | null } | null;
  /** The guild's attributes on it, by name ("Main", "PuG"). */
  attributes: string[];
  /** It carries an attribute the guild marked hidden: left out until that attribute is picked. */
  hidden: boolean;
  /** Null when the armory doesn't know the character (new, renamed, not played since). */
  score: EnchantScore | null;
}

/** The roster's own figures: an Officer's to see. */
export interface EnchantAuditTotals {
  points: number;
  max: number;
  percent: number;
  enchanted: number;
  counted: number;
  unknown: number;
  /** Characters a hidden attribute keeps out of the figures and the report. */
  hiddenCount: number;
}

export interface GuildEnchantAudit {
  takenAt: string;
  slots: { slot: string; slotName: string }[];
  /** Worst first. Your own characters when you are not an Officer. */
  characters: CharacterEnchantAudit[];
  /** The whole roster's figures (Officers), or null in your own view. */
  totals: EnchantAuditTotals | null;
  /**
   * The report as Discord messages, each within Discord's 2000-character limit. Empty in your own
   * view: posting the roster's report is an Officer's to do.
   */
  message: string[];
}

export const fetchEnchantAudit = (guildId: string): Promise<GuildEnchantAudit> =>
  request('GET', `/api/guilds/${guildId}/audit/enchants`);

/** Where the report was put, one link per message. */
export interface PostedEnchantAudit {
  urls: string[];
}

/**
 * Puts the report in a channel (Officers). Only called when someone presses "Post to Discord":
 * reading the report never posts anything.
 */
export const postEnchantAudit = (
  guildId: string,
  where: { serverId: string; channelId: string },
): Promise<PostedEnchantAudit> =>
  request('POST', `/api/guilds/${guildId}/audit/enchants/post`, where);

/* ---- The raid audit: one night's combat log, read (API: src/audit/combat-log) ---------------- */

/** What kind of consumable an item is, as the game groups them. */
export type ConsumableKind = 'potion' | 'elixir' | 'flask' | 'food' | 'weapon' | 'other';

/** What a raider had up when a boss was pulled. */
export interface PullConsumables {
  flask: string | null;
  elixirs: string[];
  fed: boolean;
  /** The oil, stone or poison on the main hand. */
  weapon: string | null;
  /** Consumables that count for nothing but are worth seeing (a Juju, a potion already up). */
  others: string[];
}

/** Something a raider drank during the pull. */
export interface PullUse {
  item: string;
  kind: ConsumableKind;
  times: number;
}

export interface RaiderPullAudit {
  /** Which pull, by its place in `RaidAuditReport.pulls`. */
  pull: number;
  consumables: PullConsumables;
  used: PullUse[];
  points: number;
  max: number;
}

export interface RaiderAudit {
  guid: string;
  /** The name as the log writes it, `First-Last-Realm-Region`. */
  logName: string | null;
  firstName: string | null;
  lastName: string | null;
  characterId: string | null;
  playerName: string | null;
  className: string | null;
  mainSpec: Role | null;
  roles: Role[];
  attributes: string[];
  /** The roster knows nobody by that name: a PuG, or a character not added yet. */
  unknown: boolean;
  hidden: boolean;
  pulls: number;
  perPull: RaiderPullAudit[];
  consumables: { points: number; max: number; percent: number };
  /** Null when the log carried no gear (advanced combat logging was off). */
  enchants: EnchantScore | null;
  /** The two scores together. */
  percent: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
}

export interface PullSummary {
  encounterId: number;
  name: string;
  /** Which try at that boss, from 1. */
  attempt: number;
  kill: boolean | null;
  startedAt: string;
  durationMs: number | null;
  raiders: number;
}

export interface RaidAuditReport {
  raid: string | null;
  startedAt: string | null;
  endedAt: string | null;
  size: number;
  bosses: number;
  kills: number;
  wipes: number;
  pulls: PullSummary[];
  /** Worst first; anyone the roster does not know is last. Your own characters when not an Officer. */
  raiders: RaiderAudit[];
  /** The raid's own figures (Officers), or null in your own view of the night. */
  totals: {
    points: number;
    max: number;
    percent: number;
    counted: number;
    hiddenCount: number;
  } | null;
  /** Anything about the log itself worth saying out loud; empty in your own view. */
  notes: string[];
}

/** One night in the list. */
export interface RaidAuditSummary {
  id: string;
  raidName: string | null;
  /** When the first boss was pulled, by the clock of whoever was logging (no timezone). */
  raidedAt: string;
  raidSize: number;
  bosses: number;
  kills: number;
  wipes: number;
  /** The raid's own figures, and the uploader's file: null in your own view of the night. */
  raiderCount: number | null;
  percent: number | null;
  fileName: string | null;
  uploadedAt: string;
}

export interface RaidAudit extends RaidAuditSummary {
  report: RaidAuditReport;
}

/** The nights that were audited: the guild's (Officers), or the ones you were at. */
export const fetchRaidAudits = (guildId: string): Promise<RaidAuditSummary[]> =>
  request('GET', `/api/guilds/${guildId}/audit/raids`);

export const fetchRaidAudit = (guildId: string, auditId: string): Promise<RaidAudit> =>
  request('GET', `/api/guilds/${guildId}/audit/raids/${auditId}`);

/**
 * Sends a night's log (Officers). `gzip` is the filtered slice gzipped and base64'd — see
 * `filterCombatLog.ts` for why the file itself cannot be sent.
 */
export const uploadRaidLog = (
  guildId: string,
  body: { fileName: string; gzip?: string; log?: string },
): Promise<RaidAudit> => request('POST', `/api/guilds/${guildId}/audit/raids`, body);

export const deleteRaidAudit = (guildId: string, auditId: string): Promise<void> =>
  request('DELETE', `/api/guilds/${guildId}/audit/raids/${auditId}`);

/** One night, as a trend lists it. */
export interface RaidTrendNight {
  id: string;
  raidName: string | null;
  raidedAt: string;
  bosses: number;
  kills: number;
  /** The raid's own figures, so null in your own view, as on a night in the list. */
  percent: number | null;
  raiderCount: number | null;
}

/** How one raider did on one of those nights. */
export interface RaidTrendPoint {
  /** The night, by its id. */
  night: string;
  percent: number;
  consumables: number;
  /** Null when that night's log carried no gear. */
  enchants: number | null;
  pulls: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
}

/** One raider across the nights. */
export interface RaidTrendRaider {
  /** The roster character where the name matched one, else the name the log gave them. */
  key: string;
  characterId: string | null;
  firstName: string | null;
  lastName: string | null;
  className: string | null;
  mainSpec: Role | null;
  attributes: string[];
  hidden: boolean;
  unknown: boolean;
  /** The nights they were logged at, oldest first. */
  points: RaidTrendPoint[];
  average: number;
  /** The latest night less the one before it; null until they have two. */
  change: number | null;
}

export interface RaidTrends {
  /** Oldest first, so a series reads the way time runs. */
  nights: RaidTrendNight[];
  /** Worst average first; anyone the roster does not know is last. */
  raiders: RaidTrendRaider[];
}

export const fetchRaidTrends = (guildId: string): Promise<RaidTrends> =>
  request('GET', `/api/guilds/${guildId}/audit/raids/trends`);
