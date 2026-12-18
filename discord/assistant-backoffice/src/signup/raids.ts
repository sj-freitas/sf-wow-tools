import type { GameConfig, RaidConfig } from '../types';
import type { RaidAssignmentsResult } from './signupApi';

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

/**
 * Whether the raid splits by group, odd and even (a `sides` script among its assignments, Onyxia's):
 * Autosort then gives both sides as many of each role (`arrangeSides`).
 */
export const splitsBySides = (raid: RaidConfig | null): boolean =>
  raid !== null &&
  [
    ...(raid.assignments ?? []),
    ...(raid.bosses ?? []).flatMap((boss) => boss.assignments ?? []),
  ].some((use) => use.script === 'sides');

/**
 * Autosort's message about the Totems assignment (the API's `raid-scripts/totems.ts`): "Totems:
 * 3 of 3." or "Totems: 2 of 3, nobody for Nature Resistance Totem."; empty when the version has none.
 */
export function describeTotems(result: Pick<RaidAssignmentsResult, 'totems'>): string {
  const totems = result.totems;
  if (!totems) return '';
  const total = totems.assigned + totems.missing.length;
  if (totems.assigned === 0) return 'No shaman in the groups for the raid totems.';
  return totems.missing.length === 0
    ? `Totems: ${totems.assigned} of ${total}.`
    : `Totems: ${totems.assigned} of ${total}, nobody for ${totems.missing.join(', ')}.`;
}

/** How many of the scripts' notes Autosort's message shows; the rest are "…". */
const NOTES_SHOWN = 3;

/**
 * Autosort's message about the raid's assignments: "Hyjal Summit: 10 assignments written, 1 kept
 * as edited by hand. Kathris the Haunted: Only 1 of 2 to interrupt Shriek." Empty
 * without a raid.
 */
export function describeRaidAssignments(result: RaidAssignmentsResult): string {
  if (result.raid === null) return '';
  const counts = [
    `${result.written} assignment${result.written === 1 ? '' : 's'} written`,
    result.kept.length > 0 ? `${result.kept.length} kept as edited by hand` : '',
  ].filter(Boolean);
  const notes = result.notes.slice(0, NOTES_SHOWN).join(' ');
  const more = result.notes.length > NOTES_SHOWN ? ' …' : '';
  return `${result.raid}: ${counts.join(', ')}.${notes ? ` ${notes}${more}` : ''}`;
}
