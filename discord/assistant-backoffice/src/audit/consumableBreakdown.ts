import type { ConsumableKind, PullSummary, RaiderAudit, RaiderPullAudit } from './auditApi';

/** The three things a pull is scored on. */
export type SlotKey = 'elixir' | 'food' | 'weapon';

/** A pull a raider was at, named the way the drill-down lists it. */
export interface PullRef {
  /** Its place in `RaidAuditReport.pulls`. */
  pull: number;
  boss: string;
  /** Which try at that boss, from 1. */
  attempt: number;
  kill: boolean | null;
}

/** One of the three scored slots, over the night. */
export interface ConsumableSlot {
  key: SlotKey;
  label: string;
  /** How many of their pulls had it. */
  had: number;
  /** How many pulls they were there for. */
  total: number;
  percent: number;
  points: number;
  max: number;
  /** The pulls it was missing at altogether — the answer to "which fights". */
  missing: PullRef[];
  /**
   * The pulls where it was there but earned less than it could: one elixir where two score.
   * Food and weapon oil are a point or nothing, so this is only ever the elixir slot.
   */
  short: PullRef[];
  /** True only when every pull earned full marks, which is what the tick beside it means. */
  full: boolean;
}

/** Something that was up at the pull, and how many pulls it was up for. */
export interface HadTally {
  item: string;
  kind: ConsumableKind | 'food';
  pulls: number;
}

/** Something drunk during a fight, and how often. */
export interface UsedTally {
  item: string;
  kind: ConsumableKind;
  /** How many times in all, across the night. */
  times: number;
  /** How many separate pulls they used it on. */
  pulls: number;
}

/** One raider's consumables over the night, cut the other way: by consumable, not by pull. */
export interface ConsumableBreakdown {
  slots: ConsumableSlot[];
  /** Everything they had up, most-used first. */
  had: HadTally[];
  /** Everything they drank mid-fight, most-used first. */
  used: UsedTally[];
  /** Pulls where they had nothing up at all. */
  empty: PullRef[];
}

const LABELS: Record<SlotKey, string> = {
  elixir: 'Flask or elixirs',
  food: 'Food buff',
  weapon: 'Weapon oil or stone',
};

/** How many of the elixir slot's two points a pull earned. A flask fills both. */
export const elixirPointsOf = (pull: RaiderPullAudit): number =>
  pull.consumables.flask ? 2 : Math.min(pull.consumables.elixirs.length, 2);

/**
 * What a pull dropped points on, in the fewest words that still say which.
 *
 * Without this a row reads "2/4" beside two ticks and a cross, and the arithmetic looks wrong:
 * the elixir slot is worth two, so one elixir is a tick that only earned half.
 */
export function pointsLost(pull: RaiderPullAudit): string[] {
  const lost: string[] = [];
  const elixir = elixirPointsOf(pull);
  if (elixir === 0) lost.push('no flask or elixir');
  else if (elixir < 2) lost.push('only one elixir');
  if (!pull.consumables.fed) lost.push('no food');
  if (pull.consumables.weapon === null) lost.push('no weapon oil');
  return lost;
}

const has: Record<SlotKey, (pull: RaiderPullAudit) => boolean> = {
  elixir: (pull) => pull.consumables.flask !== null || pull.consumables.elixirs.length > 0,
  food: (pull) => pull.consumables.fed,
  weapon: (pull) => pull.consumables.weapon !== null,
};

const points: Record<SlotKey, (pull: RaiderPullAudit) => number> = {
  elixir: elixirPointsOf,
  food: (pull) => (pull.consumables.fed ? 1 : 0),
  weapon: (pull) => (pull.consumables.weapon === null ? 0 : 1),
};

const MAX_PER_PULL: Record<SlotKey, number> = { elixir: 2, food: 1, weapon: 1 };

const percentOf = (part: number, whole: number): number =>
  whole === 0 ? 0 : Math.round((part / whole) * 100);

/**
 * One raider's night by consumable rather than by pull, so a score can be read as "the flask was
 * there for eleven of fourteen, and these are the three it was not".
 *
 * `pulls` is the night's own pull list, which is what turns a pull's number into a boss's name.
 */
export function consumableBreakdown(
  raider: RaiderAudit,
  pulls: readonly PullSummary[],
): ConsumableBreakdown {
  const refOf = (pull: RaiderPullAudit): PullRef => {
    const boss = pulls[pull.pull];
    return {
      pull: pull.pull,
      boss: boss?.name ?? 'Unknown boss',
      attempt: boss?.attempt ?? 1,
      kill: boss?.kill ?? null,
    };
  };

  const total = raider.perPull.length;
  const slots: ConsumableSlot[] = (Object.keys(LABELS) as SlotKey[]).map((key) => {
    const present = raider.perPull.filter((pull) => has[key](pull));
    return {
      key,
      label: LABELS[key],
      had: present.length,
      total,
      percent: percentOf(present.length, total),
      points: raider.perPull.reduce((sum, pull) => sum + points[key](pull), 0),
      max: total * MAX_PER_PULL[key],
      missing: raider.perPull.filter((pull) => !has[key](pull)).map(refOf),
      // Present, but not for full marks. A raider on one elixir has it at every pull and still
      // earns half, so a tick beside "14 of 14" would be a lie.
      short: raider.perPull
        .filter((pull) => has[key](pull) && points[key](pull) < MAX_PER_PULL[key])
        .map(refOf),
      full: total > 0 && raider.perPull.every((pull) => points[key](pull) === MAX_PER_PULL[key]),
    };
  });

  // Counting by name, so "Flask of Supreme Power at 14 of 14" reads back without the pull list.
  const had = new Map<string, HadTally>();
  const count = (item: string, kind: HadTally['kind']) => {
    const found = had.get(item);
    if (found) found.pulls += 1;
    else had.set(item, { item, kind, pulls: 1 });
  };
  for (const pull of raider.perPull) {
    if (pull.consumables.flask) count(pull.consumables.flask, 'flask');
    for (const elixir of pull.consumables.elixirs) count(elixir, 'elixir');
    if (pull.consumables.weapon) count(pull.consumables.weapon, 'weapon');
    for (const other of pull.consumables.others) count(other, 'other');
    if (pull.consumables.fed) count('Well Fed', 'food');
  }

  const used = new Map<string, UsedTally>();
  for (const pull of raider.perPull) {
    for (const use of pull.used) {
      const found = used.get(use.item);
      if (found) {
        found.times += use.times;
        found.pulls += 1;
      } else used.set(use.item, { item: use.item, kind: use.kind, times: use.times, pulls: 1 });
    }
  }

  const empty = raider.perPull
    .filter(
      (pull) =>
        !has.elixir(pull) &&
        !has.food(pull) &&
        !has.weapon(pull) &&
        pull.consumables.others.length === 0,
    )
    .map(refOf);

  return {
    slots,
    had: [...had.values()].sort((a, b) => b.pulls - a.pulls || a.item.localeCompare(b.item)),
    used: [...used.values()].sort((a, b) => b.times - a.times || a.item.localeCompare(b.item)),
    empty,
  };
}
