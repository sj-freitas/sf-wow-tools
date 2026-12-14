import type { GameConfig } from '../types';
import type { Entry } from './signupApi';

/**
 * The Pally Power config the setup carries (the API's signup-blessings.ts): which blessing each
 * paladin gives each class, and the players who get something else. By sign-up id, so it survives
 * a character being renamed or swapped. Raid Sort's export writes it into the setup and its Send
 * Blessings hands it to the PallyPower addon.
 */
export const BLESSINGS = ['wisdom', 'might', 'kings', 'salvation', 'light', 'sanctuary'] as const;
export type Blessing = (typeof BLESSINGS)[number];

/** The classes a blessing can be set for: PallyPower's own columns. */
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
  /** A player (by sign-up id) getting something else than their class does. */
  players: Record<string, Blessing>;
}

/** By the paladin's sign-up id. */
export type Blessings = Record<string, PaladinBlessings>;

/** A blessing as it is written for people, from the name the setup and the addon use. */
export const BLESSING_LABEL: Record<Blessing, string> = {
  wisdom: 'Wisdom',
  might: 'Might',
  kings: 'Kings',
  salvation: 'Salvation',
  light: 'Light',
  sanctuary: 'Sanctuary',
};

/**
 * The class as Pally Power names its columns ("Paladin" -> "PALADIN"), or null for a class it has
 * no column for (every class of these games has one, so this is only a guard).
 */
export function blessingClassOf(characterClass: string | null): BlessingClass | null {
  const name = characterClass?.toUpperCase();
  return name && (BLESSING_CLASSES as readonly string[]).includes(name)
    ? (name as BlessingClass)
    : null;
}

/**
 * The blessings a guild's version has, in its own order: its config's `paladinBlessings`, or all of
 * them for a version that doesn't say (Forever has no Salvation, so it lists the rest). `set` is a
 * blessing already chosen, kept in the list even if the version no longer has it, so a config set
 * before it changed still shows what it says.
 */
export function blessingsOf(
  games: readonly GameConfig[],
  gameVersion: string,
  set?: Blessing | '',
): Blessing[] {
  // The version's own config (`gameOf`, inlined: this file stays free of React, as the addon
  // export imports it too and its test runs outside the app).
  const allowed = games.find((game) => game.gameVersion === gameVersion)?.paladinBlessings;
  if (!allowed) return [...BLESSINGS];
  return BLESSINGS.filter((blessing) => allowed.includes(blessing) || blessing === set);
}

/** Whose blessings there are to set: only a paladin gives them. */
export const isPaladin = (entry: Entry): boolean =>
  blessingClassOf(entry.characterClass) === 'PALADIN';
