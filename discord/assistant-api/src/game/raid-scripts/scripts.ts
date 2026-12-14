import type { Role } from '@prisma/client';
import { MARKERS, type AssignmentLine } from '../../signup/assignment-lines';

/**
 * The base scripts: what a raid's config can have the setup's Autosort assign for a boss (or the
 * whole raid), by name and with options (`ScriptUse`). A raid's file lists them as data
 * (`src/game/<version>/raids/`); the code that runs each is here. Each takes the players in the
 * groups and gives assignment lines, plus notes for what it couldn't do ("Nobody to tank …").
 * The README beside this file says how to add one.
 *
 * A script only sees plain data and gives plain data back, so a guild's own scripts, kept in the
 * database and run in a sandbox, can follow the same contract later.
 */

export const CURE_TYPES = ['curse', 'poison', 'disease', 'magic'] as const;
export type CureType = (typeof CURE_TYPES)[number];

/** Which classes remove each kind of debuff: the version's config, `cures`. */
export type Cures = Partial<Record<CureType, readonly string[]>>;

const ROLES: readonly Role[] = ['TANK', 'HEALER', 'MELEE_DPS', 'RANGED_DPS'];

/** Someone in the raid's groups, as a script sees them. */
export interface RaidPlayer {
  entryId: string;
  /** Their character's name ("Shivan Darkwhisp"), or their Discord name without one. */
  name: string;
  characterClass: string | null;
  /** What they signed up as. */
  role: Role | null;
  /** Every role their character plays: who could switch (a flex). */
  characterRoles: readonly Role[];
  /** 1 to 8. */
  group: number;
  slot: number;
}

export interface ScriptContext {
  /** In group and slot order. */
  players: readonly RaidPlayer[];
  cures: Cures;
}

export interface ScriptOutput {
  lines: AssignmentLine[];
  /** What it couldn't do, as a sentence each: "Nobody to tank Mave Whisperwind." */
  notes: string[];
}

/** A base script used in a raid's config: its name and its options. `title` replaces its own. */
export type ScriptUse = { title?: string } & (
  | {
      /** A tank for each target, each target with a raid marker (Skull, Cross, …), in order. */
      script: 'tanks';
      targets: readonly string[];
    }
  | {
      /** The first two tanks: one tanks, the other taunts after each `on`. */
      script: 'tank-swap';
      on: string;
    }
  | {
      /** The players who can remove `type`, healers first, each given some of the groups. */
      script: 'cures';
      type: CureType;
      /** What it is called in the fight: "Tortured Mind". */
      debuff?: string;
    }
  | {
      /** `count` players (1 by default) of `roles` (DPS by default, ranged first) do `task`. */
      script: 'task';
      task: string;
      count?: number;
      roles?: readonly Role[];
    }
);
export type ScriptName = ScriptUse['script'];

interface BaseScript<U extends ScriptUse> {
  /** The options it takes, besides `script` and `title`. */
  options: readonly string[];
  /** Its part of the assignment's title: "Tanks". */
  title: (use: U) => string;
  /** What is wrong with its options. */
  problems: (use: Record<string, unknown>) => string[];
  run: (use: U, context: ScriptContext) => ScriptOutput;
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

const MAX_TASK = 150;

/** "Ann", "Ann and Bo", "Ann, Bo and Cy". */
const listed = (names: readonly string[]): string =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** "group 3", "groups 1–2", "groups 1, 3". */
export const groupsText = (groups: readonly number[]): string => {
  if (groups.length === 1) return `group ${groups[0]}`;
  const consecutive = groups.every((group, i) => i === 0 || group === groups[i - 1] + 1);
  return consecutive
    ? `groups ${groups[0]}–${groups[groups.length - 1]}`
    : `groups ${groups.join(', ')}`;
};

/** The tanks, then who could switch to tank (not a healer): whose character plays it. */
const tanksOf = (players: readonly RaidPlayer[]) => [
  ...players.filter((player) => player.role === 'TANK').map((player) => ({ player, flex: false })),
  ...players
    .filter(
      (player) =>
        player.role !== 'TANK' &&
        player.role !== 'HEALER' &&
        player.characterRoles.includes('TANK'),
    )
    .map((player) => ({ player, flex: true })),
];

const flexNote = (name: string, what: string) => `${name} ${what} as a flex (signed up as DPS).`;

const tanks: BaseScript<Extract<ScriptUse, { script: 'tanks' }>> = {
  options: ['targets'],
  title: () => 'Tanks',
  problems: ({ targets }) =>
    !Array.isArray(targets) || targets.length === 0 || !targets.every(text)
      ? ['targets must be a list of what to tank']
      : targets.length > MARKERS.length
        ? [`targets can be at most ${MARKERS.length}, one per raid marker`]
        : [],
  run: ({ targets }, { players }) => {
    const available = tanksOf(players);
    const lines: AssignmentLine[] = [];
    const notes: string[] = [];
    const untanked: string[] = [];
    targets.forEach((target, i) => {
      const tank = available[i];
      if (!tank) {
        untanked.push(target);
        return;
      }
      lines.push({
        entryIds: [tank.player.entryId],
        task: `tanks ${target}`,
        target: { kind: 'marker', marker: MARKERS[i] },
      });
      if (tank.flex) notes.push(flexNote(tank.player.name, `tanks ${target}`));
    });
    if (untanked.length > 0) notes.push(`Nobody to tank ${listed(untanked)}.`);
    return { lines, notes };
  },
};

const tankSwap: BaseScript<Extract<ScriptUse, { script: 'tank-swap' }>> = {
  options: ['on'],
  title: () => 'Tank swap',
  problems: ({ on }) => (text(on) ? [] : ['on must say what the tanks swap on']),
  run: ({ on }, { players }) => {
    const [first, second] = tanksOf(players);
    if (!first) return { lines: [], notes: [`Nobody to tank (they swap on ${on}).`] };
    const lines: AssignmentLine[] = [
      { entryIds: [first.player.entryId], task: 'tanks first', target: null },
    ];
    const notes = first.flex ? [flexNote(first.player.name, 'tanks')] : [];
    if (!second) {
      notes.push(`Only one tank: nobody to take over after ${on}.`);
      return { lines, notes };
    }
    lines.push({
      entryIds: [second.player.entryId],
      task: `taunts after each ${on}`,
      target: null,
    });
    if (second.flex) notes.push(flexNote(second.player.name, 'taunts'));
    return { lines, notes };
  },
};

const CURE_WORDS: Record<CureType, { title: string; plural: string }> = {
  curse: { title: 'Curses', plural: 'curses' },
  poison: { title: 'Poisons', plural: 'poisons' },
  disease: { title: 'Diseases', plural: 'diseases' },
  magic: { title: 'Magic', plural: 'magic' },
};

/** At most this many players share the groups for one kind of debuff. */
const MAX_CURERS = 4;

const cures: BaseScript<Extract<ScriptUse, { script: 'cures' }>> = {
  options: ['type', 'debuff'],
  title: ({ type }) => CURE_WORDS[type].title,
  problems: ({ type, debuff }) => [
    ...((CURE_TYPES as readonly unknown[]).includes(type)
      ? []
      : [`type must be one of ${CURE_TYPES.join(', ')}`]),
    ...(debuff === undefined || text(debuff) ? [] : ['debuff must be its name']),
  ],
  run: ({ type, debuff }, { players, cures: byType }) => {
    const what = debuff ? `${debuff} (${type})` : CURE_WORDS[type].plural;
    const classes = byType[type] ?? [];
    // Healers first, as they are watching everyone's health anyway; never the tanks.
    const able = players.filter(
      (player) =>
        player.role !== 'TANK' &&
        player.characterClass !== null &&
        classes.includes(player.characterClass),
    );
    const curers = [
      ...able.filter((player) => player.role === 'HEALER'),
      ...able.filter((player) => player.role !== 'HEALER'),
    ];
    const groups = [...new Set(players.map((player) => player.group))].sort((a, b) => a - b);
    const count = Math.min(curers.length, groups.length, MAX_CURERS);
    if (count === 0) return { lines: [], notes: [`Nobody in the groups removes ${what}.`] };
    // The groups in even runs: 4 groups and 3 curers is 1–2, 3, 4.
    const lines: AssignmentLine[] = [];
    let next = 0;
    for (let i = 0; i < count; i++) {
      const size = Math.floor(groups.length / count) + (i < groups.length % count ? 1 : 0);
      const share = groups.slice(next, next + size);
      next += size;
      lines.push({
        entryIds: [curers[i].entryId],
        task: `removes ${what} from ${groupsText(share)}`,
        target: null,
      });
    }
    return { lines, notes: [] };
  },
};

const DPS_FIRST: readonly Role[] = ['RANGED_DPS', 'MELEE_DPS'];
const MAX_COUNT = 10;

const task: BaseScript<Extract<ScriptUse, { script: 'task' }>> = {
  options: ['task', 'count', 'roles'],
  title: () => 'Jobs',
  problems: ({ task: what, count, roles }) => [
    ...(text(what) && what.length <= MAX_TASK
      ? []
      : [`task must say what to do, in at most ${MAX_TASK} characters`]),
    ...(count === undefined ||
    (typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= MAX_COUNT)
      ? []
      : [`count must be a whole number from 1 to ${MAX_COUNT}`]),
    ...(roles === undefined ||
    (Array.isArray(roles) &&
      roles.length > 0 &&
      roles.every((role) => ROLES.includes(role as Role)))
      ? []
      : [`roles must be a list of ${ROLES.join(', ')}`]),
  ],
  run: ({ task: what, count = 1, roles = DPS_FIRST }, { players }) => {
    const picked = roles
      .flatMap((role) => players.filter((player) => player.role === role))
      .slice(0, count);
    if (picked.length === 0) return { lines: [], notes: [`Nobody to ${what}.`] };
    return {
      lines: [{ entryIds: picked.map((player) => player.entryId), task: what, target: null }],
      notes: picked.length < count ? [`Only ${picked.length} of ${count} to ${what}.`] : [],
    };
  },
};

const BASE_SCRIPTS: { [N in ScriptName]: BaseScript<Extract<ScriptUse, { script: N }>> } = {
  tanks,
  'tank-swap': tankSwap,
  cures,
  task,
};

export const SCRIPT_NAMES = Object.keys(BASE_SCRIPTS) as ScriptName[];

/** What is wrong with a script's use in a raid's config: its name, then its options. */
export function scriptUseProblems(value: unknown): string[] {
  if (!value || typeof value !== 'object')
    return ['an assignment must be a script and its options'];
  const use = value as Record<string, unknown>;
  const script = BASE_SCRIPTS[use.script as ScriptName] as BaseScript<ScriptUse> | undefined;
  if (!script) return [`script must be one of ${SCRIPT_NAMES.join(', ')}`];
  const unknown = Object.keys(use).filter(
    (key) => key !== 'script' && key !== 'title' && !script.options.includes(key),
  );
  return [
    ...unknown.map((key) => `${String(use.script)} has no option "${key}"`),
    ...(use.title === undefined || text(use.title) ? [] : ['title must be a name']),
    ...script.problems(use),
  ];
}

/** Runs one script of a raid's config. */
export function runScript(use: ScriptUse, context: ScriptContext): ScriptOutput {
  const script = BASE_SCRIPTS[use.script] as BaseScript<ScriptUse>;
  return script.run(use, context);
}

/** Its part of the assignment's title: its `title`, else the script's own ("Tanks"). */
export function scriptTitle(use: ScriptUse): string {
  const script = BASE_SCRIPTS[use.script] as BaseScript<ScriptUse>;
  return use.title?.trim() || script.title(use);
}
