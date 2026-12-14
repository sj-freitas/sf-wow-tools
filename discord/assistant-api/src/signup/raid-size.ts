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

/**
 * How many of the setup's groups make the raid: as many as hold its size, from group 1 (a 20-man
 * raid's groups 1–4, in groups of 5). Anyone in a later group is a standby, out of the raid: the
 * setup's Autosort neither counts, moves nor assigns them, and the raid's scripts don't see them.
 * Groups without a size limit: all of them.
 */
export const raidGroupCount = (
  raidSize: number,
  layout: { groupCount: number; groupSize: number | null },
): number =>
  layout.groupSize === null
    ? layout.groupCount
    : Math.min(layout.groupCount, Math.ceil(raidSize / layout.groupSize));
