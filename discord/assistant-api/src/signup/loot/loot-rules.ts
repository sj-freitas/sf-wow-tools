import type { SignupStatus } from '@prisma/client';
import { DateTime, type WeekdayNumbers } from 'luxon';
import { DEFAULT_REGION, isRegion, type RegionId } from '../../config/regions';
import { discordTimestamp } from '../signup-time';
import type { SoftresReserve } from './softres-client';

/**
 * The loot system's rules, as plain functions (no I/O): which raids softres.it knows, the raid's
 * lockout an event is in, who has to soft-reserve, who has, and the reminder's text.
 */

/**
 * softres.it's edition and instance ids for each game version's raids, by the raid's name in the
 * game config (`src/game/<version>/raids/`). From `GET https://softres.it/api/instances`
 * (2026-12-18): Forever's Hyjal Summit is its own raid there (68), not TBC's (31). A raid missing
 * here can't have soft-reserves.
 */
export const SOFTRES_RAIDS: Readonly<
  Record<string, { edition: string; instances: Readonly<Record<string, number>> }>
> = {
  Forever: {
    edition: 'forever',
    instances: { 'Barrow Deeps': 66, "Onyxia's Lair": 67, 'Hyjal Summit': 68 },
  },
};

/** softres.it's edition and instance for a raid of a game version; null when it has none. */
export function softresRaidOf(
  gameVersion: string,
  raidName: string,
): { edition: string; instanceId: number } | null {
  const version = SOFTRES_RAIDS[gameVersion];
  const instanceId = version?.instances[raidName];
  return version && instanceId !== undefined ? { edition: version.edition, instanceId } : null;
}

/**
 * The loot systems a Loot System plugin can use, and what the website calls them. Only softres.it
 * so far: the bot makes its sheets (`softres-client.ts`) for the raids `SOFTRES_RAIDS` has.
 */
export const LOOT_SYSTEMS = {
  SOFTRES: { name: 'softres.it', label: 'Soft-reserve on softres.it' },
} as const;

export type LootSystemId = keyof typeof LOOT_SYSTEMS;

export const isLootSystem = (value: unknown): value is LootSystemId =>
  typeof value === 'string' && Object.hasOwn(LOOT_SYSTEMS, value);

/** The raids (by the game config's name) a loot system has for a game version. */
export function lootSystemRaids(system: LootSystemId, gameVersion: string): string[] {
  switch (system) {
    case 'SOFTRES':
      return Object.keys(SOFTRES_RAIDS[gameVersion]?.instances ?? {});
  }
}

/** Limits of a Loot System plugin's settings. */
export const LOOT_LIMITS = {
  softReserves: { min: 1, max: 10 },
  /** Minutes before the raid; a day at most. */
  closeMinutes: { min: 0, max: 24 * 60 },
  remindMinutes: { min: 1, max: 24 * 60 },
  /** The link's text on the posts. */
  linkText: { max: 80 },
} as const;

/** When the raids' lockouts reset each week: an ISO weekday (1-7) and "HH:mm", server time. */
export interface LockoutReset {
  weekday: number;
  time: string;
}

/**
 * When raid lockouts reset, per region, in its server time (`regions.ts`'s timezone). Fixed, not a
 * setting: every raid of the region resets then. EU: Wednesday 05:00 (Sérgio, 2026-12-18). US:
 * Tuesday 08:00 Pacific, Blizzard's usual US reset, not checked on Forever. A region added to
 * `regions.ts` needs its reset here (the type asks for it).
 */
export const LOCKOUT_RESETS: Readonly<Record<RegionId, LockoutReset>> = {
  EU: { weekday: 3, time: '05:00' },
  US: { weekday: 2, time: '08:00' },
};

/** The lockout reset of a guild's region (an unknown one: the default region's). */
export const lockoutResetOf = (region: string): LockoutReset =>
  LOCKOUT_RESETS[isRegion(region) ? region : DEFAULT_REGION];

/**
 * A Loot System plugin's config: a group of soft-reserves with its own settings (Sérgio,
 * 2026-12-18: a main raid on Wednesday and Sunday, an alt raid on Tuesday in the same instance,
 * each with its own sheet). Which raids use it is picked on each raid, of an event or of a
 * Recurring Event (Sérgio, 2026-12-31: "different loot systems per raid"); it used to list the
 * Recurring Events it covered (`recurringEventIds`, still in the config of one not saved since).
 */
export interface LootGroupConfig {
  /** Which loot system (`LOOT_SYSTEMS`): only softres.it so far. */
  lootSystem: LootSystemId;
  /**
   * The link's text on its events' posts, after the Master Looter icon: "[Main raid](sheet)".
   * Empty: the plugin's name.
   */
  linkText: string;
  /** Per character. */
  softReserves: number;
  /** The sheet closes this many minutes before the first of its raids in the lockout. */
  closeMinutes: number;
  /** This many minutes before each raid, a reply to its post mentions who hasn't reserved. */
  remindMinutes: number;
}

/** What a new Loot System starts with. */
export const DEFAULT_LOOT_GROUP: LootGroupConfig = {
  lootSystem: 'SOFTRES',
  linkText: '',
  softReserves: 1,
  closeMinutes: 5,
  remindMinutes: 60,
};

/** The text of a Loot System's link on the posts: its link text, or its name. */
export const linkTextOf = (config: Pick<LootGroupConfig, 'linkText'>, name: string): string =>
  config.linkText.trim() || name;

/** A link's text for Discord markdown: square brackets would end it early; empty: `fallback`. */
export const linkLabel = (text: string, fallback: string): string =>
  text.replace(/[[\]]/g, '').trim() || fallback;

/**
 * A raid's own link to its loot ("Add Loot URL", Sérgio, 2027-01-01), instead of a Loot System: an
 * existing softres.it sheet, or any page for now. The post links it; the bot doesn't close it or
 * remind anyone, as it does for the sheets it makes.
 */
export interface LootLink {
  url: string;
  /** The link's text on the post; empty: the site's name (`lootLinkText`). */
  text: string;
}

/** Discord's limit for a link button's URL. */
const MAX_LOOT_URL = 512;

/**
 * A raid's loot link, from a form: `{ url, text? }`. Undefined when left out, null for none; the
 * problem, as a sentence, when something is wrong. Any http(s) URL will do, "https://" may be left
 * out. A softres.it manage link loses its admin token: everyone who sees the post would get it.
 */
export function parseLootLink(value: unknown): LootLink | null | undefined | string {
  if (value === undefined || value === null) return value;
  const link = value as Record<string, unknown>;
  const typed = typeof link.url === 'string' ? link.url.trim() : '';
  if (typed === '') return 'Write the loot URL, for example https://softres.it/raid/abc123.';
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
  } catch {
    return NOT_A_LOOT_URL;
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) {
    return NOT_A_LOOT_URL;
  }
  if (siteOf(url) === LOOT_SYSTEMS.SOFTRES.name) url.searchParams.delete('adminToken');
  // Round brackets would end the link early in Discord's markdown.
  const href = url.href.replace(/\(/g, '%28').replace(/\)/g, '%29');
  if (href.length > MAX_LOOT_URL) {
    return `The loot URL can be at most ${MAX_LOOT_URL} characters.`;
  }
  const text = typeof link.text === 'string' ? link.text.trim() : '';
  if (text.length > LOOT_LIMITS.linkText.max) {
    return `The link text can be at most ${LOOT_LIMITS.linkText.max} characters.`;
  }
  return { url: href, text };
}

const NOT_A_LOOT_URL =
  'That loot URL doesn’t look right: write it in full, for example https://softres.it/raid/abc123.';

/** A URL's site, as people call it: "softres.it". */
const siteOf = (url: URL): string => url.hostname.replace(/^www\./, '');

/** A loot link's text on the post: the one it was given, or its site's name. */
export const lootLinkText = (link: LootLink): string => link.text || siteOf(new URL(link.url));

/** A stored config read back (already checked when saved): anything missing is the default's. */
export function lootGroupConfigOf(config: unknown): LootGroupConfig {
  const value = (config ?? {}) as Partial<Record<keyof LootGroupConfig, unknown>>;
  const whole = (raw: unknown, fallback: number) =>
    typeof raw === 'number' && Number.isInteger(raw) ? raw : fallback;
  return {
    lootSystem: isLootSystem(value.lootSystem) ? value.lootSystem : DEFAULT_LOOT_GROUP.lootSystem,
    linkText: typeof value.linkText === 'string' ? value.linkText : '',
    softReserves: whole(value.softReserves, DEFAULT_LOOT_GROUP.softReserves),
    closeMinutes: whole(value.closeMinutes, DEFAULT_LOOT_GROUP.closeMinutes),
    remindMinutes: whole(value.remindMinutes, DEFAULT_LOOT_GROUP.remindMinutes),
  };
}

/**
 * When the lockout `at` falls in began: the last weekly reset (ISO `weekday` 1-7 at "HH:mm" in
 * `zone`) at or before it. A Loot System's events of a raid in one lockout share its sheet.
 */
export function lockoutStartOf(at: Date, weekday: number, time: string, zone: string): Date {
  const [hour, minute] = time.split(':').map(Number);
  const local = DateTime.fromJSDate(at, { zone });
  let reset = local.set({
    weekday: weekday as WeekdayNumbers,
    hour,
    minute,
    second: 0,
    millisecond: 0,
  });
  if (reset > local) reset = reset.minus({ weeks: 1 });
  return reset.toJSDate();
}

/** "Wed 23 Dec", the lockout's first day, for the sheet's note and the plugin's log. */
export const lockoutLabel = (start: Date, zone: string): string =>
  DateTime.fromJSDate(start, { zone }).toFormat('ccc d LLL');

/** A sign-up, as far as reminding goes. */
export interface LootEntry {
  discordUserId: string;
  status: SignupStatus;
  /** In a team's groups (null: the bench). */
  groupNumber: number | null;
  /** The character signed up with ("Shivan Darkwhisp"); null for none. */
  characterName: string | null;
}

/**
 * Who has to soft-reserve: everyone signed up, in the groups or on the bench, and the late and
 * tentative too once they are in a team's groups (Sérgio, 2026-12-18: "Include late too if they
 * are part of the selected team just in case"). Never the absent.
 */
export const mustReserve = (entry: LootEntry): boolean =>
  entry.status === 'AVAILABLE' || (entry.status !== 'ABSENT' && entry.groupNumber !== null);

/**
 * A character name as softres.it's are compared: case, accents, spaces and punctuation don't
 * count, so "Shivan Darkwhisp" and "shivandarkwhisp" are the same. The first name alone is not
 * a character on Forever, so it never matches the full name.
 */
export const nameKey = (name: string): string =>
  name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Whether a person has soft-reserved: a reserve made with their Discord account, or under the
 * name of one of their characters (`names`: the one they signed up with and the others they have).
 */
export function hasReserved(
  person: { discordUserId: string; names: readonly string[] },
  reserves: readonly SoftresReserve[],
): boolean {
  const keys = new Set(person.names.map(nameKey).filter((key) => key !== ''));
  return reserves.some(
    (reserve) =>
      (reserve.discordId !== null && reserve.discordId === person.discordUserId) ||
      (reserve.name !== '' && keys.has(nameKey(reserve.name))),
  );
}

/** What the reminder replying to the sign-up post says. */
export interface ReminderView {
  raidName: string;
  url: string;
  /** The link's text: its Loot System's link text, or its name. */
  linkText: string;
  softReserves: number;
  closesAt: Date;
  closed: boolean;
  /** Discord ids of who still has to reserve, in sign-up order. */
  missing: readonly string[];
}

/** Discord refuses longer messages. */
const MAX_CONTENT = 2000;

/**
 * The reminder: who still has to soft-reserve, as Discord mentions (they are pinged when it is
 * first posted; edits never ping), or that everyone has. Once the sheet closes, the last version
 * says so and who didn't make it. Its title is a heading, and the sheet's link is named after its
 * Loot System, as on the post (Sérgio, 2026-12-18):
 *
 *   ## Soft-reserves for Hyjal Summit
 *   [Main raid](…) · 3 per character · closes in 55 minutes
 *   Still to reserve (2): @Tearyn @Merric
 */
export function renderReminder(view: ReminderView): string {
  const title = `## Soft-reserves for ${view.raidName}`;
  const link = `[${linkLabel(view.linkText, 'Soft-reserve')}](${view.url})`;
  const mentions = (ids: readonly string[]) => {
    const parts: string[] = [];
    let length = 0;
    for (const [index, id] of ids.entries()) {
      const mention = `<@${id}>`;
      const more = ` +${ids.length - index} more`;
      if (length + mention.length + 1 + more.length > MAX_CONTENT - 300) {
        parts.push(more.trim());
        break;
      }
      parts.push(mention);
      length += mention.length + 1;
    }
    return parts.join(' ');
  };
  if (view.closed) {
    const result =
      view.missing.length === 0
        ? 'Everyone reserved. ✅'
        : `Didn't reserve (${view.missing.length}): ${mentions(view.missing)}`;
    return `${title}\n${link} · closed\n${result}`;
  }
  const header = `${title}\n${link} · ${view.softReserves} per character · closes ${discordTimestamp(view.closesAt, 'R')}`;
  return view.missing.length === 0
    ? `${header}\nAll soft-reserves are in, thank you! ✅`
    : `${header}\nStill to reserve (${view.missing.length}): ${mentions(view.missing)}`;
}
