/**
 * How many people an event is for: 5 (a dungeon), 10, 20 or 40. The raid setup always shows its 8
 * groups; the size is what the setup's Autosort fills them up to (the tanks, healers and DPS that
 * size wants: the backoffice's raidCompositionRules.ts). A members event has no use for it.
 */
export const RAID_SIZES = [5, 10, 20, 40] as const;
export type RaidSize = (typeof RAID_SIZES)[number];

/** What an event that never picked one is for: the most the 8 groups of 5 hold, as before sizes. */
export const DEFAULT_RAID_SIZE: RaidSize = 40;

export const isRaidSize = (value: unknown): value is RaidSize =>
  typeof value === 'number' && (RAID_SIZES as readonly number[]).includes(value);

/**
 * A raid size from a form or a tool: a number or its text ("20"). Undefined when left out;
 * the problem, as a sentence, when it is none of the sizes.
 */
export function parseRaidSize(value: unknown): RaidSize | undefined | string {
  if (value === undefined || value === null || value === '') return undefined;
  const size = typeof value === 'string' ? Number(value) : value;
  return isRaidSize(size) ? size : `The raid size is one of ${RAID_SIZES.join(', ')}.`;
}
