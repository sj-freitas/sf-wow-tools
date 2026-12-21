import type { SignupAssignmentScope } from '@prisma/client';
import { MAX_LINES, type AssignmentLine, type Marker } from '../../signup/assignment-lines';
import { raidKey, type BossConfig, type RaidConfig } from '../game-config';
import {
  runScript,
  scriptTitle,
  spotTask,
  type PlannedMap,
  type RaidPlayer,
  type RaidRules,
  type ScriptLine,
  type ScriptUse,
} from './scripts';

/**
 * A raid's assignments, worked out from its config (`src/game/<version>/raids/`): one for the raid
 * when it lists `assignments` of its own, and one per boss that does (only those its `assign`
 * lists, in that order, when it has one), each joining what its scripts give. The setup's
 * Autosort writes them as assignments it owns, under these keys.
 */

/** Every key here starts with this, so the ones a raid wrote before can be found and replaced. */
export const RAID_ASSIGNMENT_PREFIX = 'raid/';

const slug = (name: string): string => raidKey(name).replace(/ /g, '-');

export interface PlannedAssignment {
  /** `SignupAssignment.pluginKey`: "raid/hyjal-summit/council-of-thorns". */
  key: string;
  scope: Extract<SignupAssignmentScope, 'RAID' | 'BOSS'>;
  /** The raid's or the boss's name. */
  scopeLabel: string;
  /** Its scripts' titles: "Interrupts, curses". */
  title: string;
  /** The boss's raid marker, after its name in the raid warning; null for none. */
  marker: Marker | null;
  /** The way it is fought, when the boss has more than one; null when it hasn't. */
  strategy: string | null;
  lines: AssignmentLine[];
  /**
   * Pictures to draw under it in Discord (the `map` script): the version's map with a name on
   * each spot. Drawn by `map-drawing.ts` when the assignment is written, never here — a script
   * and this plan are plain data.
   */
  maps: PlannedMap[];
}

export interface RaidPlan {
  /** Only those with at least one line. */
  assignments: PlannedAssignment[];
  /** What a script couldn't do, after its boss's name: "Kathris the Haunted: Nobody to …". */
  notes: string[];
}

/**
 * The raid the texts name, the first text that names one winning (the event's location, then its
 * name): a raid's name or alias as whole words, ignoring case and punctuation (`raidKey`). Within
 * a text, the longest name wins. The backoffice's `signup/raids.ts` reads them the same way.
 */
export function raidOf(
  raids: readonly RaidConfig[] | undefined,
  ...texts: readonly string[]
): RaidConfig | null {
  for (const text of texts) {
    const padded = ` ${raidKey(text)} `;
    let best: { raid: RaidConfig; length: number } | null = null;
    for (const raid of raids ?? []) {
      for (const word of [raid.name, ...(raid.aliases ?? [])]) {
        const key = raidKey(word);
        if (key !== '' && padded.includes(` ${key} `) && (!best || key.length > best.length)) {
          best = { raid, length: key.length };
        }
      }
    }
    if (best) return best.raid;
  }
  return null;
}

/**
 * The bosses Autosort assigns, in the order their assignments are posted: those the raid's
 * `assign` names, in its order (Sérgio, 2026-12-16: "for now let's only include assignments for
 * (in order) …"), else every boss, in the file's order.
 */
export function bossesToAssign(raid: RaidConfig): NonNullable<RaidConfig['bosses']> {
  const bosses = raid.bosses ?? [];
  if (!raid.assign) return bosses;
  return raid.assign.flatMap((name) => {
    const boss = bosses.find((candidate) => raidKey(candidate.name) === raidKey(name));
    return boss ? [boss] : [];
  });
}

/**
 * "Dispel Magic (Lunar and Umbral Fire)": a line's job with its qualifier (the debuff), only where
 * the boss has two jobs of that name. Otherwise just the job: "Dispel Curse".
 */
function named(lines: readonly ScriptLine[]): AssignmentLine[] {
  const count = new Map<string, number>();
  for (const line of lines) count.set(line.task, (count.get(line.task) ?? 0) + 1);
  return lines.map(({ qualifier, ...line }) =>
    qualifier && (count.get(line.task) ?? 0) > 1
      ? { ...line, task: `${line.task} (${qualifier})` }
      : line,
  );
}

/**
 * The ways a raid's boss can be fought, by name, the default first; empty when it has only one
 * (Sérgio, 2026-12-21: the Council with four tanks or with three).
 */
export function strategiesOf(raid: RaidConfig, bossName: string): string[] {
  return (bossOf(raid, bossName)?.strategies ?? []).map((strategy) => strategy.name);
}

/** The boss of a raid, by name as an event writes it. */
const bossOf = (raid: RaidConfig, bossName: string) =>
  (raid.bosses ?? []).find((candidate) => raidKey(candidate.name) === raidKey(bossName));

/**
 * What Autosort runs for a boss: the chosen strategy's assignments (its first when `strategy`
 * names none of them), then the boss's own, which every way of fighting it has in common.
 */
export function bossUses(boss: BossConfig, strategy?: string | null): readonly ScriptUse[] {
  const strategies = boss.strategies ?? [];
  const chosen =
    strategies.find((candidate) => sameStrategy(candidate.name, strategy)) ?? strategies[0];
  return [...(chosen?.assignments ?? []), ...(boss.assignments ?? [])];
}

/** Strategy names are matched the way people type them: case and spacing aside. */
export const sameStrategy = (a: string, b: string | null | undefined): boolean =>
  b !== null && b !== undefined && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The strategy a boss is fought with when nobody has chosen one; null when it has only one way. */
export const defaultStrategy = (raid: RaidConfig, bossName: string): string | null =>
  bossOf(raid, bossName)?.strategies?.[0]?.name ?? null;

/** The `map` assignments a boss has, if the raid has that boss. */
const mapsOf = (raid: RaidConfig, bossName: string, strategy?: string | null) => {
  const boss = bossOf(raid, bossName);
  return (boss ? bossUses(boss, strategy) : []).filter(
    (use): use is Extract<ScriptUse, { script: 'map' }> => use.script === 'map',
  );
};

/** Whether this raid's boss has a picture at all: whether Redraw is worth offering. */
export const bossHasMap = (raid: RaidConfig, bossName: string, strategy?: string | null): boolean =>
  mapsOf(raid, bossName, strategy).length > 0;

/**
 * The pictures a boss wants, with the names on each spot taken from `namesOn` rather than from
 * the groups: the Redraw on an assignment, which reads its own lines, so a tank swapped there by
 * hand is the one drawn. `namesOn` is asked by the spot's **task** ("Tank Baelin Ashleaf", "Heal
 * Baelin Ashleaf"), which is what its line says. A spot it has nobody for is left off.
 */
export function mapsFromNames(
  raid: RaidConfig,
  bossName: string,
  namesOn: (task: string) => readonly string[],
  strategy?: string | null,
): PlannedMap[] {
  return mapsOf(raid, bossName, strategy)
    .map((use) => ({
      image: use.image,
      ...(use.size === undefined ? {} : { size: use.size }),
      ...(use.ink === undefined ? {} : { ink: use.ink }),
      spots: use.spots.flatMap((spot) => {
        const names = namesOn(spotTask(spot));
        return names.length > 0
          ? [
              {
                x: spot.x,
                y: spot.y,
                names: [...names],
                ...(spot.align ? { align: spot.align } : {}),
                ...(spot.room ? { room: spot.room } : {}),
              },
            ]
          : [];
      }),
    }))
    .filter((map) => map.spots.length > 0);
}

/**
 * Runs the raid's scripts on who is in the groups (in group and slot order), with the version's
 * rules on who removes and interrupts what (`rules`: its `cures`, `cureTotems`, `interrupts`).
 * Within a boss, its scripts run in order, and each picks whoever the earlier ones named last.
 */
export function planRaidAssignments(
  raid: RaidConfig,
  players: readonly RaidPlayer[],
  rules: RaidRules = {},
  /**
   * The way each boss is to be fought, by its name: what an officer picked on its assignment
   * before (`strategiesOf`). A boss missing from it, or named a way it hasn't, is fought the
   * default way.
   */
  chosen: ReadonlyMap<string, string> = new Map(),
): RaidPlan {
  const parts: {
    key: string;
    scope: PlannedAssignment['scope'];
    label: string;
    marker: Marker | null;
    uses: readonly ScriptUse[];
    strategy: string | null;
  }[] = [
    {
      key: `${RAID_ASSIGNMENT_PREFIX}${slug(raid.name)}`,
      scope: 'RAID',
      label: raid.name,
      marker: null,
      uses: raid.assignments ?? [],
      strategy: null,
    },
    ...bossesToAssign(raid).map((boss) => {
      const wanted = chosen.get(raidKey(boss.name));
      const strategies = boss.strategies ?? [];
      const strategy =
        strategies.find((candidate) => sameStrategy(candidate.name, wanted)) ?? strategies[0];
      return {
        key: `${RAID_ASSIGNMENT_PREFIX}${slug(raid.name)}/${slug(boss.name)}`,
        scope: 'BOSS' as const,
        label: boss.name,
        marker: boss.marker ?? null,
        uses: bossUses(boss, strategy?.name),
        strategy: strategy?.name ?? null,
      };
    }),
  ];
  const assignments: PlannedAssignment[] = [];
  const notes: string[] = [];
  for (const part of parts) {
    if (part.uses.length === 0) continue;
    const lines: ScriptLine[] = [];
    const maps: PlannedMap[] = [];
    const titles: string[] = [];
    // Whoever an earlier script named is picked last by the next: one job each, where possible.
    const taken = new Set<string>();
    for (const use of part.uses) {
      const output = runScript(use, { ...rules, players, taken });
      // A place is not a job: whoever only stands somewhere is still free for the next script.
      const shared = new Set(output.shared ?? []);
      for (const line of output.lines) {
        line.entryIds.forEach((id) => {
          if (!shared.has(id)) taken.add(id);
        });
      }
      maps.push(...(output.maps ?? []));
      if (output.lines.length > 0) {
        lines.push(...output.lines);
        const title = scriptTitle(use);
        if (!titles.includes(title)) titles.push(title);
      }
      notes.push(...output.notes.map((note) => `${part.label}: ${note}`));
    }
    if (lines.length === 0 && maps.length === 0) continue;
    if (lines.length > MAX_LINES)
      notes.push(`${part.label}: only the first ${MAX_LINES} lines fit.`);
    assignments.push({
      key: part.key,
      scope: part.scope,
      scopeLabel: part.label,
      // "Interrupts, curses": the first as it is, the rest in lower case.
      title: titles.map((title, i) => (i === 0 ? title : title.toLowerCase())).join(', '),
      marker: part.marker,
      strategy: part.strategy,
      lines: named(lines.slice(0, MAX_LINES)),
      maps,
    });
  }
  return { assignments, notes };
}
