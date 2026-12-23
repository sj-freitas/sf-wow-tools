import { request } from '../api';
import type { Role } from '../types';

/** The raid kit audit (API: src/audit). Enchants so far; consumables from a raid log will join it. */

/** What the audit made of one slot. `none`: nothing there to enchant, so it is not counted. */
export type EnchantVerdict = 'good' | 'enchanted' | 'bare' | 'none';

export interface EnchantSlotResult {
  slot: string;
  slotName: string;
  item: { id: number; name: string; quality: string } | null;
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

export interface GuildEnchantAudit {
  takenAt: string;
  slots: { slot: string; slotName: string }[];
  /** Worst first. */
  characters: CharacterEnchantAudit[];
  points: number;
  max: number;
  percent: number;
  enchanted: number;
  counted: number;
  unknown: number;
  /** Characters a hidden attribute keeps out of the figures and the report. */
  hiddenCount: number;
  /** The report as Discord messages, each within Discord's 2000-character limit. */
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
