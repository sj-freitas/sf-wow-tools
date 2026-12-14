import { PALADIN_BLESSINGS, type PaladinBlessing } from '../game/game-config';

/**
 * The Pally Power config an event's setup carries: which blessing each paladin gives each class,
 * and the players who get something else instead. Raid Sort's export writes it into the setup and
 * its Send Blessings hands it to the PallyPower addon (addons/Raidsort/README.md).
 *
 * Kept by sign-up id, not by character name, so renaming a character or swapping which one someone
 * brings doesn't strand it. A sign-up that is gone is dropped when the config is read, so removing
 * someone never has to rewrite it.
 */

/** Pally Power's blessings, as a setup names them. Which ones a version has is its own config. */
export const BLESSINGS = PALADIN_BLESSINGS;
export type Blessing = PaladinBlessing;

/** The classes a blessing can be set for (PallyPower's columns). */
export const BLESSING_CLASSES = [
  'WARRIOR',
  'ROGUE',
  'PRIEST',
  'DRUID',
  'PALADIN',
  'HUNTER',
  'MAGE',
  'WARLOCK',
  'SHAMAN',
] as const;
export type BlessingClass = (typeof BLESSING_CLASSES)[number];

export interface PaladinBlessings {
  /** The blessing each class gets from this paladin; a class left out gets none. */
  classes: Partial<Record<BlessingClass, Blessing>>;
  /** One player (by sign-up id) getting something else than their class does. */
  players: Record<string, Blessing>;
}

/** By the paladin's sign-up id. */
export type Blessings = Record<string, PaladinBlessings>;

const isBlessing = (value: unknown): value is Blessing =>
  typeof value === 'string' && (BLESSINGS as readonly string[]).includes(value);
const isClass = (value: string): value is BlessingClass =>
  (BLESSING_CLASSES as readonly string[]).includes(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What was sent, as a message can show it (anything but a plain value is not worth printing). */
const shown = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : 'That';

/** Nothing set: stored as null, so an event without a config carries no JSON at all. */
export const isEmpty = (blessings: Blessings): boolean =>
  Object.values(blessings).every(
    (paladin) =>
      Object.keys(paladin.classes).length === 0 && Object.keys(paladin.players).length === 0,
  );

/**
 * Reads a config sent by the backoffice. Every id has to be a sign-up of this event, every class
 * and blessing one of the names above; a paladin with nothing set is left out. Returns the config
 * to store, or what to tell the organiser.
 */
export function readBlessings(
  value: unknown,
  entryIds: ReadonlySet<string>,
): { blessings: Blessings } | { problem: string } {
  if (!isRecord(value)) return { problem: 'The blessings must be a table of paladins.' };
  const blessings: Blessings = {};
  for (const [paladinId, raw] of Object.entries(value)) {
    if (!entryIds.has(paladinId)) {
      return { problem: 'A paladin with blessings is no longer signed up. Reload the page.' };
    }
    if (!isRecord(raw)) return { problem: 'Each paladin’s blessings are a table.' };
    const paladin: PaladinBlessings = { classes: {}, players: {} };
    if (raw.classes !== undefined) {
      if (!isRecord(raw.classes)) return { problem: 'A paladin’s classes are a table.' };
      for (const [className, blessing] of Object.entries(raw.classes)) {
        if (blessing === null || blessing === undefined || blessing === '') continue;
        if (!isClass(className)) return { problem: `${className} isn’t a class.` };
        if (!isBlessing(blessing)) return { problem: `${shown(blessing)} isn’t a blessing.` };
        paladin.classes[className] = blessing;
      }
    }
    if (raw.players !== undefined) {
      if (!isRecord(raw.players)) return { problem: 'A paladin’s players are a table.' };
      for (const [entryId, blessing] of Object.entries(raw.players)) {
        if (blessing === null || blessing === undefined || blessing === '') continue;
        if (!entryIds.has(entryId)) {
          return { problem: 'Someone with a blessing is no longer signed up. Reload the page.' };
        }
        if (!isBlessing(blessing)) return { problem: `${shown(blessing)} isn’t a blessing.` };
        paladin.players[entryId] = blessing;
      }
    }
    if (Object.keys(paladin.classes).length > 0 || Object.keys(paladin.players).length > 0) {
      blessings[paladinId] = paladin;
    }
  }
  return { blessings };
}

/**
 * The config as stored, with anything that no longer makes sense dropped: a paladin or player
 * whose sign-up is gone, and a class or blessing the config was written with before (none have
 * changed yet). Anything unreadable reads as no config at all.
 */
export function storedBlessings(value: unknown, entryIds: ReadonlySet<string>): Blessings {
  if (!isRecord(value)) return {};
  const blessings: Blessings = {};
  for (const [paladinId, raw] of Object.entries(value)) {
    if (!entryIds.has(paladinId) || !isRecord(raw)) continue;
    const paladin: PaladinBlessings = { classes: {}, players: {} };
    if (isRecord(raw.classes)) {
      for (const [className, blessing] of Object.entries(raw.classes)) {
        if (isClass(className) && isBlessing(blessing)) paladin.classes[className] = blessing;
      }
    }
    if (isRecord(raw.players)) {
      for (const [entryId, blessing] of Object.entries(raw.players)) {
        if (entryIds.has(entryId) && isBlessing(blessing)) paladin.players[entryId] = blessing;
      }
    }
    if (Object.keys(paladin.classes).length > 0 || Object.keys(paladin.players).length > 0) {
      blessings[paladinId] = paladin;
    }
  }
  return blessings;
}
