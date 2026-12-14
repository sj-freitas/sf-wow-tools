import type { GameConfig, RaidConfig } from '../types';

/**
 * Which of the version's raids an event is for. There is no raid field: the event's location is
 * free text ("Onyxia's Lair", "Ony", "Hyjal - first clear"), so it is read for a raid's name or
 * one of its aliases (the version's config, `raids`), and then the event's name. Whole words,
 * ignoring case, apostrophes and punctuation, as the API's `raidKey`.
 */

/** "Onyxia's Lair" and "onyxias-lair" are the same: lower case, no apostrophes, single spaces. */
export const raidKey = (text: string): string =>
  text
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Whether `words` appear in `text` as whole words, both read as `raidKey`. */
const mentions = (text: string, words: string): boolean => {
  const key = raidKey(words);
  return key !== '' && ` ${raidKey(text)} `.includes(` ${key} `);
};

/**
 * The raid the texts name, the first text that names one winning (give the location, then the
 * event's name); null when none does or the version lists no raids. Within a text, the raid whose
 * name or alias is longest wins, so "Onyxia's Lair" beats a raid called "Lair".
 */
export function raidOf(
  games: readonly GameConfig[],
  gameVersion: string,
  ...texts: readonly string[]
): RaidConfig | null {
  const raids = games.find((game) => game.gameVersion === gameVersion)?.raids ?? [];
  for (const text of texts) {
    let best: { raid: RaidConfig; length: number } | null = null;
    for (const raid of raids) {
      for (const word of [raid.name, ...(raid.aliases ?? [])]) {
        if (mentions(text, word) && (!best || raidKey(word).length > best.length)) {
          best = { raid, length: raidKey(word).length };
        }
      }
    }
    if (best) return best.raid;
  }
  return null;
}
