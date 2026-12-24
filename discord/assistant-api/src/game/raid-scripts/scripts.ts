import type { Role } from '@prisma/client';
import {
  isMarker,
  type AssignmentLine,
  type AssignmentMark,
  type Marker,
} from '../../signup/assignment-lines';
// Types only, so a script still gives back nothing but plain data: how a name sits on a map.
import type { MapInk } from '../images/fight-map';
import type { TextAlign } from '../images/text';

/**
 * The base scripts: what a raid's config can have the setup's Autosort assign for a boss (or the
 * whole raid), by name and with options (`ScriptUse`). A raid's file lists them as data
 * (`src/game/<version>/raids/`); the code that runs each is here. Each takes the players in the
 * groups and gives assignment lines, plus notes for what it couldn't do ("Nobody to interrupt
 * …"). The README beside this file says how to add one. What each boss gets is Sérgio's: the
 * repo's forever-raid-bosses skill.
 *
 * A script only sees plain data and gives plain data back, so a guild's own scripts, kept in the
 * database and run in a sandbox, can follow the same contract later.
 */

export const CURE_TYPES = ['curse', 'poison', 'disease', 'magic'] as const;
export type CureType = (typeof CURE_TYPES)[number];

export const ROLES: readonly Role[] = ['TANK', 'HEALER', 'MELEE_DPS', 'RANGED_DPS'];

/**
 * Who is wanted for a kind of job: a class ("Mage"), or a class signed up as a role (a Boomkin is
 * a Druid as RANGED_DPS, a Resto druid a Druid as HEALER). Characters have no spec, so the role
 * they signed up as stands for it.
 */
/**
 * A kind of player, as a raid's config names one: a class on its own ("Rogue"), or any of a
 * class, the role they signed up as and a character attribute the guild gives ("Tranq Shot").
 * Only what is given has to match, so `{ role: 'HEALER' }` is any healer and `{}` is anyone.
 */
export type Who = string | { class?: string; role?: Role; attribute?: string };

/** Who removes each kind of debuff, best first: the version's config, `cures`. */
export type Cures = Partial<Record<CureType, readonly Who[]>>;

/**
 * A kind of debuff a totem removes for its group, before anyone casts: the version's config,
 * `cureTotems` (Forever: Poison Cleansing Totem, a shaman in every group).
 */
export type CureTotems = Partial<Record<CureType, { class: string; totem: string }>>;

/** What the version's config says about who does what, for the scripts. */
export interface RaidRules {
  cures?: Cures;
  cureTotems?: CureTotems;
  /** Who interrupts, best first. */
  interrupts?: readonly Who[];
}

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
  /** The guild's attributes on their character, by name ("Tranq Shot"); none without one. */
  attributes?: readonly string[];
  /**
   * The most health their character has been seen with in a tank spec, from the armory snapshots
   * (`tankHealthOf`): their best tanking set, unbuffed. Undefined when nothing is known of them —
   * no snapshot yet, or never seen tanking — and a spot that ranks by it then falls back to the
   * tank order, so an empty table changes nothing.
   */
  health?: number | null;
}

export interface ScriptContext extends RaidRules {
  /** In group and slot order. */
  players: readonly RaidPlayer[];
  /**
   * Who the boss's earlier scripts already named (entry ids): asked only when nobody else can, so
   * each player has one job where the raid has the people (Anara's "dedicated dispel for the
   * tanks").
   */
  taken?: ReadonlySet<string>;
}

/**
 * A line a script gives. Its task is the job's name ("Dispel Magic"); `qualifier` tells two jobs
 * of the same name on one boss apart ("Dispel Magic (Lunar and Umbral Fire)"), and is said only
 * then (`planRaidAssignments`).
 */
export interface ScriptLine extends AssignmentLine {
  qualifier?: string;
}

export interface ScriptOutput {
  lines: ScriptLine[];
  /** What it couldn't do, as a sentence each: "Nobody to interrupt Shriek." */
  notes: string[];
  /** Pictures to draw under the assignment in Discord (`map`), as plain data: see `PlannedMap`. */
  maps?: PlannedMap[];
  /**
   * Players this script named for a **place**, not a job (where the ranged stand): the boss's
   * later scripts may still ask them, so standing somewhere doesn't stop anyone decursing.
   */
  shared?: string[];
}

/**
 * A picture a script asks for: which of the version's maps, and the name to write on each spot.
 * Plain data, like everything a script gives back — the drawing is the API's
 * (`game/raid-scripts/map-drawing.ts`), so a guild's own script could ask for one from a sandbox
 * too.
 */
export interface PlannedMap {
  /** The file in the version's `maps/` folder: "council-of-thorns.png". */
  image: string;
  /** The em size of the names on it, in the map's own pixels; the drawing picks one if not. */
  size?: number;
  /** Which colour the names are written in: the picture decides (`ink` in the raid's config). */
  ink?: MapInk;
  spots: readonly PlannedMapSpot[];
}

export interface PlannedMapSpot {
  /** Where on the map, in its own pixels. */
  x: number;
  y: number;
  /** Whose names to write there, one under the other. */
  names: readonly string[];
  /** Whether `x` is the text's left edge, right edge or middle. */
  align?: TextAlign;
  /** How much room the names have before the next thing on the picture; wider ones shrink. */
  room?: number;
}

/**
 * A place on a fight's map, what is tanked there, and the raid marker that tags its tank.
 *
 * Since 2026-12-21 the base image carries the raid markers and the role icons already, so the
 * drawing writes nothing but the name: `align` and `room` say how it sits beside the art.
 */
export interface MapSpot {
  /** What is done there, and what the line's task says: "Baelin Ashleaf". */
  target: string;
  /** Where the names go, in the map's own pixels; `y` is the first one's baseline. */
  x: number;
  y: number;
  /** Whether `x` is the name's left edge, its right edge or its middle (left by default). */
  align?: TextAlign;
  /** How much room the name has, in pixels; a longer one is written smaller to fit. */
  room?: number;
  /** The raid marker for that spot. Markers otherwise tag bosses only. */
  marker?: Marker;
  /**
   * More markers in front of the sentence's subject, where one spot covers two bosses: the
   * Council fought with three tanks has one tank on Sendariel and Mave both.
   */
  markers?: readonly Marker[];
  /**
   * The **mobs this spot's markers go on in game**, by the name the game gives them ("Baelin
   * Ashleaf"), so Raid Sort can put them there when the assignment's button is pressed (Sérgio,
   * 2026-12-21). Written out rather than guessed from `target`, which is often a place.
   */
  marks?: readonly AssignmentMark[];
  /** The `###` heading its line sits under in Discord ("Tank assignments"). */
  category?: string;
  /** The bold subject of the sentence there ("Baelin"); `target` when left out. */
  subject?: string;
  /** How the line reads in that sentence: "tanked by". Without it the line stays plain. */
  verb?: string;
  /** What the line's task says in game and in the backoffice; "Tank <target>" when left out. */
  task?: string;
  /** How many names the spot takes, 1 by default (Minderel's three ranged a side). */
  count?: number;
  /**
   * Who stands there, best first. Left out, the spot is a **tank spot**: the tank spots of a map
   * are filled by the raid's tanks in the order they are written, then by DPS whose character
   * tanks.
   */
  want?: readonly Who[];
  /**
   * On a **tank spot**, which tank it would rather have, best first: Mave Whisperwind wants a
   * warrior, who can interrupt her Tranquility, and Elder Sendariel a druid, for the Treants
   * (Sérgio, 2026-12-21). The first tank still free that matches takes it; with none the spot
   * takes the next tank in order, as a spot with no preference does. Only the spots that say
   * nothing are left to take what remains, so write the preferences after the spot that wants
   * the raid's first tank.
   */
  prefer?: readonly Who[];
  /**
   * On a **tank spot**, take the tank with the most health of those still free, rather than the
   * next in order: Lady Starsong takes "the tank with the most HP that isn't the tankiest"
   * (Sérgio, 2026-12-24), so her spot is written straight after the one that takes the raid's
   * first tank. Health is the best a character has been seen with in a tank spec, unbuffed
   * (`RaidPlayer.health`). With nobody's health known the spot behaves as any other, and
   * `prefer` is what it falls back to.
   */
  mostHealth?: boolean;
  /**
   * A place, not a job: whoever is written here can still be given one on this boss. Where the
   * ranged stand is a place; tanking, healing and interrupting are jobs.
   */
  shared?: boolean;
  /**
   * Spots that **divide one pool of players between them**, named: Elder Minderel's ranged are
   * split between Star and Circle, so with four ranged they are two a side rather than four on
   * each. They are filled together, as evenly as the pool allows, the earlier spots first, and
   * each takes at most its own `count`. They should all want the same kind of player; the first
   * one's `want` is the one used.
   */
  split?: string;
}

/** A base script used in a raid's config: its name and its options. `title` replaces its own. */
export type ScriptUse = { title?: string } & (
  | {
      /**
       * A tank for each target, in order: the first is the main tank. No raid markers (Sérgio,
       * 2026-12-16: "Use target markers only for boss tagging").
       */
      script: 'tanks';
      targets: readonly string[];
    }
  | {
      /**
       * Where the groups stand: the odd groups on one side, the even on the other, each side with
       * its raid marker (Sérgio, 2026-12-18, Onyxia). A line per side, naming groups, not
       * players: "Groups 1, 3, 5, 7: left {star}".
       */
      script: 'sides';
      odd: Side;
      even: Side;
    }
  | {
      /** The first two tanks: one tanks, the other taunts after each `on`. */
      script: 'tank-swap';
      on: string;
    }
  | {
      /**
       * A line that says something instead of giving anyone a job: what a boss wants the raid to
       * run (Sérgio, 2026-12-21: "Resistance Reminder: Armor & Nature (totem and hunters)").
       * Nobody is named, so nobody is used up.
       */
      script: 'reminder';
      /** What it says: "Armor Aura, and Nature resistance from the totem and the hunters". */
      says: string;
      /** What it is about, in bold in front of it; "Resistances" by default. */
      about?: string;
      /** Say it in the raid warning too; Discord's alone by default. */
      inGame?: boolean;
    }
  | {
      /**
       * Who removes `type`: a totem in each group that has someone to drop it (`cureTotems`),
       * then, for the groups without, `count` (at most 3) of the version's `cures`: healers
       * first, then ranged DPS, melee DPS and tanks (`pickCurers`). No groups: they remove it from
       * whoever has it.
       */
      script: 'cures';
      type: CureType;
      /**
       * What it is called in the fight: "Tortured Mind". Said only to tell two of the boss's
       * dispels of one type apart ("Dispel Magic (Lunar and Umbral Fire)").
       */
      debuff?: string;
      /** How many remove it, 1 to 3 (2 by default): 1 for a dedicated dispeller. */
      count?: number;
      /**
       * This boss's own order, best first, in place of the version's list for that type
       * (Sylvestris and Elder Minderel want mages before druids, which the raid-wide order
       * doesn't; Sérgio, 2026-12-21). Picked by this list and then group order, so it is not
       * sorted by role first either, and no totem is dropped for it: these people do it.
       */
      who?: readonly Who[];
    }
  | {
      /**
       * The fight's map with a tank's name drawn on each spot, under the assignment in Discord
       * (Sérgio, 2026-12-20, for the Council of Thorns). A tank per spot, in the order they are
       * written, the first being the main tank; a spot can carry a raid marker, which is the one
       * place a marker tags a player and not a boss. Its lines are Discord's alone unless
       * `inGame` says otherwise: the picture says it, so the raid warning needn't.
       */
      script: 'map';
      /** The file in the version's `maps/` folder: "council-of-thorns.png". */
      image: string;
      /** Up to 8 places on it, each tanked by one tank. */
      spots: readonly MapSpot[];
      /** The em size of the names on the map, in its own pixels (28 by default). */
      size?: number;
      /** Light names for a dark picture (the default), dark for a light one (Minderel's snow). */
      ink?: MapInk;
      /**
       * Another picture for when a spot has nobody on it: the Council fought with three tanks has
       * one with a place for a fourth healer and one without (Sérgio, 2026-12-21, "difference is
       * number of healers in the raid"). `task` is that spot's own.
       */
      imageWithout?: { task: string; image: string };
      /** Say its lines in the raid warning too, not in Discord alone. */
      inGame?: boolean;
    }
  | {
      /** `count` players (1 by default) of the version's `interrupts`, best first. */
      script: 'interrupts';
      /** What they interrupt: "Kathris the Haunted". */
      target: string;
      count?: number;
    }
  | {
      /**
       * `count` players (1 by default) of `roles` (DPS by default, ranged first), and of
       * `classes` when given ("Hunter"), do `task`.
       */
      script: 'task';
      task: string;
      count?: number;
      roles?: readonly Role[];
      classes?: readonly string[];
      /** Whom they do it on: the main tank, the first tank (Onyxia's Fear Ward). */
      on?: 'main tank';
    }
);

/** A side of the room some groups stand on, and its raid marker: "left", STAR. */
export interface Side {
  side: string;
  marker: Marker;
}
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
const MAX_COUNT = 10;
/** At most this many targets for the tanks: one per raid group. */
const MAX_TARGETS = 8;
/** At most this many places on one picture: the Council's has ten, a tank or a job each. */
const MAX_SPOTS = 16;

const countProblems = (count: unknown): string[] =>
  count === undefined ||
  (typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= MAX_COUNT)
    ? []
    : [`count must be a whole number from 1 to ${MAX_COUNT}`];

const whoMatches = (who: Who, player: RaidPlayer): boolean =>
  typeof who === 'string'
    ? player.characterClass === who
    : (who.class === undefined || player.characterClass === who.class) &&
      (who.role === undefined || player.role === who.role) &&
      (who.attribute === undefined || hasAttribute(player, who.attribute));

/** Whether the guild gives this character that attribute, however it is capitalised. */
const hasAttribute = (player: RaidPlayer, attribute: string): boolean =>
  (player.attributes ?? []).some((given) => given.toLowerCase() === attribute.toLowerCase());

/**
 * The `count` players a map spot wants, by the first `want` entry each matches, then group
 * order. Never a tank unless a `want` asks for one: they are holding a boss. Anyone already
 * named on this boss comes only when nobody else would do.
 */
export function pickWanted(
  players: readonly RaidPlayer[],
  want: readonly Who[],
  count: number,
  taken: ReadonlySet<string> = new Set(),
): RaidPlayer[] {
  const wantsTanks = want.some((who) => typeof who !== 'string' && who.role === 'TANK');
  const rank = (player: RaidPlayer) => want.findIndex((entry) => whoMatches(entry, player));
  const ranked = players
    .map((player, i) => ({ player, i, rank: rank(player) }))
    .filter(({ player, rank }) => rank >= 0 && (wantsTanks || player.role !== 'TANK'))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(({ player }) => player);
  return freeFirst(ranked, taken).slice(0, count);
}

/**
 * The players `who` wants, best first: by the first entry each matches, then healers (they watch
 * everyone's health anyway), then group order. Never a tank: they are holding the boss. Anyone
 * `taken` (named for another job on the boss) only when nobody else would do. Who interrupts.
 */
export function pickBy(
  players: readonly RaidPlayer[],
  who: readonly Who[],
  taken: ReadonlySet<string> = new Set(),
): RaidPlayer[] {
  const rank = (player: RaidPlayer) => who.findIndex((entry) => whoMatches(entry, player));
  const ranked = players
    .map((player, i) => ({ player, i, rank: rank(player) }))
    .filter(({ player, rank }) => player.role !== 'TANK' && rank >= 0)
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(b.player.role === 'HEALER') - Number(a.player.role === 'HEALER') ||
        a.i - b.i,
    )
    .map(({ player }) => player);
  return freeFirst(ranked, taken);
}

/**
 * Who dispels, by role first (Sérgio, 2026-12-16: "Avoid assigning it to melee, always assign it
 * to a healer > ranged DPS > melee DPS > tanks"): healers, then ranged DPS, then melee DPS, then
 * tanks, and within a role, as `who` lists them (Boomkins and Resto druids before mages), then
 * group order. Anyone `taken` only when nobody else would do.
 */
export const CURER_ROLE_ORDER: readonly Role[] = ['HEALER', 'RANGED_DPS', 'MELEE_DPS', 'TANK'];

export function pickCurers(
  players: readonly RaidPlayer[],
  who: readonly Who[],
  taken: ReadonlySet<string> = new Set(),
): RaidPlayer[] {
  const rank = (player: RaidPlayer) => who.findIndex((entry) => whoMatches(entry, player));
  const roleRank = (player: RaidPlayer) => {
    const i = player.role ? CURER_ROLE_ORDER.indexOf(player.role) : -1;
    return i < 0 ? CURER_ROLE_ORDER.length : i;
  };
  const ranked = players
    .map((player, i) => ({ player, i, rank: rank(player), role: roleRank(player) }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.role - b.role || a.rank - b.rank || a.i - b.i)
    .map(({ player }) => player);
  return freeFirst(ranked, taken);
}

/** Those not `taken`, when there are any; else all of them (someone with two jobs beats nobody). */
const freeFirst = (players: RaidPlayer[], taken: ReadonlySet<string> = new Set()): RaidPlayer[] => {
  const free = players.filter((player) => !taken.has(player.entryId));
  return free.length > 0 ? free : players;
};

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
      : targets.length > MAX_TARGETS
        ? [`targets can be at most ${MAX_TARGETS}`]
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
      lines.push({ entryIds: [tank.player.entryId], task: `Tank ${target}`, target: null });
      if (tank.flex) notes.push(flexNote(tank.player.name, `tanks ${target}`));
    });
    if (untanked.length > 0) notes.push(`Nobody to tank ${listed(untanked)}.`);
    return { lines, notes };
  },
};

const reminder: BaseScript<Extract<ScriptUse, { script: 'reminder' }>> = {
  options: ['says', 'about', 'inGame'],
  title: () => 'Reminders',
  problems: ({ says, about, inGame }) => [
    ...(text(says) && says.length <= MAX_TASK ? [] : ['says must be what to remind the raid of']),
    ...(about === undefined || (text(about) && about.length <= MAX_TASK)
      ? []
      : ['about must be a few words']),
    ...(inGame === undefined || typeof inGame === 'boolean'
      ? []
      : ['inGame must be true or false']),
  ],
  run: ({ says, about = 'Resistances', inGame }) => ({
    lines: [
      {
        entryIds: [],
        task: `${about}: ${says}`,
        target: null,
        ...(inGame ? {} : { discordOnly: true as const }),
      },
    ],
    notes: [],
  }),
};

const tankSwap: BaseScript<Extract<ScriptUse, { script: 'tank-swap' }>> = {
  options: ['on'],
  title: () => 'Tank swap',
  problems: ({ on }) => (text(on) ? [] : ['on must say what the tanks swap on']),
  run: ({ on }, { players }) => {
    const [first, second] = tanksOf(players);
    if (!first) return { lines: [], notes: [`Nobody to tank (they swap on ${on}).`] };
    const lines: AssignmentLine[] = [
      { entryIds: [first.player.entryId], task: 'Tank first', target: null },
    ];
    const notes = first.flex ? [flexNote(first.player.name, 'tanks')] : [];
    if (!second) {
      notes.push(`Only one tank: nobody to take over after ${on}.`);
      return { lines, notes };
    }
    lines.push({
      entryIds: [second.player.entryId],
      task: `Taunt after each ${on}`,
      target: null,
    });
    if (second.flex) notes.push(flexNote(second.player.name, 'taunts'));
    return { lines, notes };
  },
};

/** The smallest and largest cap height a map's names may be drawn at, in the map's pixels. */
const MAP_SIZE = { min: 8, max: 120 } as const;
/** A map file has to look like one: a plain `.png` name in the version's own folder. */
const MAP_FILE = /^[\w-]+\.png$/;

const spotProblems = (value: unknown, i: number): string[] => {
  const spot = value as Partial<MapSpot> | null;
  const where = `spots[${i}]`;
  if (!spot || typeof spot !== 'object') return [`${where} must be a spot on the map`];
  const number = (at: unknown) => typeof at === 'number' && Number.isFinite(at) && at >= 0;
  return [
    ...(text(spot.target) && spot.target.length <= MAX_TASK
      ? []
      : [`${where}.target must say what is tanked there`]),
    ...(number(spot.x) && number(spot.y) ? [] : [`${where} must have x and y on the map`]),
    ...(spot.align === undefined || ALIGNMENTS.includes(spot.align)
      ? []
      : [`${where}.align must be left, right or center`]),
    ...(spot.room === undefined || (typeof spot.room === 'number' && spot.room > 0)
      ? []
      : [`${where}.room must be how many pixels the name has`]),
    ...(spot.marker === undefined || isMarker(spot.marker)
      ? []
      : [`${where}.marker must be a raid marker`]),
    ...(spot.markers === undefined ||
    (Array.isArray(spot.markers) && spot.markers.length > 0 && spot.markers.every(isMarker))
      ? []
      : [`${where}.markers must be a list of raid markers`]),
    ...(spot.marks === undefined ||
    (Array.isArray(spot.marks) &&
      spot.marks.length > 0 &&
      spot.marks.every(
        (mark) =>
          mark &&
          typeof mark === 'object' &&
          text((mark as AssignmentMark).name) &&
          isMarker((mark as AssignmentMark).marker),
      ))
      ? []
      : [`${where}.marks must be the mobs its markers go on, each a name and a marker`]),
    ...(['category', 'subject', 'verb', 'task'] as const).flatMap((name) =>
      spot[name] === undefined || (text(spot[name]) && spot[name].length <= MAX_TASK)
        ? []
        : [`${where}.${name} must be a few words`],
    ),
    ...countProblems(spot.count).map((problem) => `${where}.${problem}`),
    ...(spot.shared === undefined || typeof spot.shared === 'boolean'
      ? []
      : [`${where}.shared must be true or false`]),
    ...(spot.split === undefined || (text(spot.split) && spot.split.length <= MAX_TASK)
      ? []
      : [`${where}.split must name the pool the spots share`]),
    ...(spot.want === undefined ||
    (Array.isArray(spot.want) && spot.want.length > 0 && spot.want.every(isWho))
      ? []
      : [`${where}.want must be a list of classes, roles or attributes`]),
    ...(spot.prefer === undefined ||
    (Array.isArray(spot.prefer) && spot.prefer.length > 0 && spot.prefer.every(isWho))
      ? []
      : [`${where}.prefer must be a list of the tanks it would rather have`]),
    ...(spot.mostHealth === undefined || typeof spot.mostHealth === 'boolean'
      ? []
      : [`${where}.mostHealth must be true or false`]),
  ];
};

/** Whether a raid's config names a kind of player the way `Who` means it. */
const isWho = (value: unknown): boolean => {
  if (typeof value === 'string') return value.trim() !== '';
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const who = value as Record<string, unknown>;
  const keys = Object.keys(who);
  return (
    keys.length > 0 &&
    keys.every((key) => ['class', 'role', 'attribute'].includes(key)) &&
    (who.class === undefined || text(who.class)) &&
    (who.attribute === undefined || text(who.attribute)) &&
    (who.role === undefined || ROLES.includes(who.role as Role))
  );
};

/** The ways a name can sit beside the art at its spot. */
const ALIGNMENTS: readonly TextAlign[] = ['left', 'right', 'center'];
/** The colours a map's names can be written in. */
const INKS: readonly MapInk[] = ['light', 'dark'];

const map: BaseScript<Extract<ScriptUse, { script: 'map' }>> = {
  options: ['image', 'spots', 'size', 'ink', 'inGame', 'imageWithout'],
  title: () => 'Tanks',
  problems: ({ image, spots, size, ink, inGame, imageWithout }) => [
    ...(ink === undefined || INKS.includes(ink as MapInk) ? [] : ['ink must be light or dark']),
    ...(imageWithout === undefined ||
    (typeof imageWithout === 'object' &&
      text((imageWithout as { task?: unknown }).task) &&
      typeof (imageWithout as { image?: unknown }).image === 'string' &&
      MAP_FILE.test((imageWithout as { image: string }).image))
      ? []
      : ['imageWithout must be a spot’s task and another .png']),
    ...(typeof image === 'string' && MAP_FILE.test(image)
      ? []
      : ['image must be a .png in the version’s maps folder']),
    ...(Array.isArray(spots) && spots.length > 0 && spots.length <= MAX_SPOTS
      ? spots.flatMap((spot, i) => spotProblems(spot, i))
      : [`spots must be a list of 1 to ${MAX_SPOTS} places on the map`]),
    ...(size === undefined ||
    (typeof size === 'number' && size >= MAP_SIZE.min && size <= MAP_SIZE.max)
      ? []
      : [`size must be from ${MAP_SIZE.min} to ${MAP_SIZE.max}`]),
    ...(inGame === undefined || typeof inGame === 'boolean'
      ? []
      : ['inGame must be true or false']),
  ],
  run: ({ image, spots, size, ink, inGame, imageWithout }, { players, taken }) => {
    const availableTanks = tanksOf(players);
    const tanksTaken = new Set<string>();
    const lines: ScriptLine[] = [];
    const drawn: PlannedMapSpot[] = [];
    const notes: string[] = [];
    const untanked: string[] = [];
    const unfilled: string[] = [];
    // Nobody does two jobs on this picture while anyone else can do the second.
    const used = new Set(taken ?? []);
    const shared: string[] = [];
    // Nobody is written twice on one picture: the rule that someone with two jobs beats nobody
    // is for the boss's other scripts, not for a second place on the same map. Without this, a
    // raid with three healers would see its fourth healer's spot filled by one of the three.
    const onMap = new Set<string>();
    const pickedFor = splitPools(spots, players, used);

    for (const spot of spots) {
      const count = spot.count ?? 1;
      const picked: RaidPlayer[] = [];
      const share = pickedFor.get(spot);
      if (share) {
        picked.push(...share);
        if (picked.length === 0) unfilled.push(spotTask(spot));
      } else if (spot.want) {
        const free = players.filter((player) => !onMap.has(player.entryId));
        picked.push(...pickWanted(free, spot.want, count, used));
        if (picked.length === 0) unfilled.push(spotTask(spot));
      } else {
        // A tank spot: the raid's tanks in the order the spots are written, except that a spot
        // which says what it would rather have takes the first free tank that matches.
        for (let n = 0; n < count; n++) {
          const free = availableTanks.filter((tank) => !tanksTaken.has(tank.player.entryId));
          const tank = preferred(free, spot.prefer, spot.mostHealth);
          if (!tank) {
            untanked.push(spot.target);
            break;
          }
          tanksTaken.add(tank.player.entryId);
          picked.push(tank.player);
          if (tank.flex) notes.push(flexNote(tank.player.name, `tanks ${spot.target}`));
        }
      }
      if (picked.length === 0) continue;
      for (const player of picked) {
        used.add(player.entryId);
        onMap.add(player.entryId);
        if (spot.shared) shared.push(player.entryId);
      }
      lines.push({
        entryIds: picked.map((player) => player.entryId),
        task: spotTask(spot),
        target: spot.marker ? { kind: 'marker', marker: spot.marker } : null,
        ...(spot.category ? { category: spot.category } : {}),
        ...(spot.verb ? { subject: spot.subject ?? spot.target, verb: spot.verb } : {}),
        ...(spot.markers ? { markers: [...spot.markers] } : {}),
        ...(spot.marks ? { marks: spot.marks.map((mark) => ({ ...mark })) } : {}),
        ...(inGame ? {} : { discordOnly: true as const }),
      });
      drawn.push({
        x: spot.x,
        y: spot.y,
        names: picked.map((player) => player.name),
        ...(spot.align ? { align: spot.align } : {}),
        ...(spot.room ? { room: spot.room } : {}),
      });
    }
    if (untanked.length > 0) notes.push(`Nobody to tank ${listed([...new Set(untanked)])}.`);
    if (unfilled.length > 0) notes.push(`Nobody for ${listed(unfilled)}.`);
    // The other picture when the spot it names came out empty (one healer fewer).
    const filled = new Set(lines.map((line) => line.task));
    const picture = imageWithout && !filled.has(imageWithout.task) ? imageWithout.image : image;
    return {
      lines,
      notes,
      maps:
        drawn.length > 0 ? [{ image: picture, size, ...(ink ? { ink } : {}), spots: drawn }] : [],
      ...(shared.length > 0 ? { shared } : {}),
    };
  },
};

/**
 * The tank a spot takes of those still free: the beefiest where it asks for that and any of them
 * has a health, else the first it would rather have, else simply the first of them. Ties go to
 * whoever comes first in the tank order, which is how the spots that say nothing are filled.
 */
const preferred = <T extends { player: RaidPlayer }>(
  tanks: readonly T[],
  prefer: readonly Who[] | undefined,
  mostHealth = false,
): T | undefined => {
  if (mostHealth) {
    const known = tanks.filter((tank) => typeof tank.player.health === 'number');
    if (known.length > 0) {
      return known.reduce((best, tank) =>
        tank.player.health! > best.player.health! ? tank : best,
      );
    }
  }
  for (const who of prefer ?? []) {
    const found = tanks.find((tank) => whoMatches(who, tank.player));
    if (found) return found;
  }
  return tanks[0];
};

/**
 * The spots that share a pool (`split`), each with its share of it: one pick for the lot, dealt
 * out as evenly as the pool allows, the earlier spots taking the extra. So the ranged really are
 * split between Star and Circle instead of both sides naming everybody.
 */
function splitPools(
  spots: readonly MapSpot[],
  players: readonly RaidPlayer[],
  taken: ReadonlySet<string>,
): Map<MapSpot, RaidPlayer[]> {
  const pools = new Map<string, MapSpot[]>();
  for (const spot of spots) {
    if (spot.split) pools.set(spot.split, [...(pools.get(spot.split) ?? []), spot]);
  }
  const shares = new Map<MapSpot, RaidPlayer[]>();
  for (const sharing of pools.values()) {
    const total = sharing.reduce((sum, spot) => sum + (spot.count ?? 1), 0);
    const pool = pickWanted(players, sharing[0].want ?? [], total, taken);
    const each = Math.ceil(pool.length / sharing.length);
    let at = 0;
    for (const spot of sharing) {
      const take = Math.min(spot.count ?? 1, each);
      shares.set(spot, pool.slice(at, at + take));
      at += take;
    }
  }
  return shares;
}

/** What a spot's line says it is: its own words, or "Tank <what is tanked>". */
export const spotTask = (spot: Pick<MapSpot, 'task' | 'target'>): string =>
  spot.task ?? `Tank ${spot.target}`;

const sideProblems = (name: string, value: unknown): string[] => {
  const side = value as Partial<Side> | null;
  return side && typeof side === 'object' && text(side.side) && isMarker(side.marker)
    ? []
    : [`${name} must be a side and its raid marker: { side: 'left', marker: 'STAR' }`];
};

const sides: BaseScript<Extract<ScriptUse, { script: 'sides' }>> = {
  options: ['odd', 'even'],
  title: () => 'Sides',
  problems: ({ odd, even }) => [...sideProblems('odd', odd), ...sideProblems('even', even)],
  run: ({ odd, even }, { players }) => {
    const groups = [...new Set(players.map((player) => player.group))].sort((a, b) => a - b);
    const lines: AssignmentLine[] = [];
    for (const [side, parity] of [
      [odd, 1],
      [even, 0],
    ] as const) {
      const ours = groups.filter((group) => group % 2 === parity);
      if (ours.length === 0) continue;
      // Nobody named: the line says the groups, so it fits one raid warning.
      lines.push({
        entryIds: [],
        task: `G${groupsText(ours).slice(1)}: ${side.side.trim()}`,
        target: { kind: 'marker', marker: side.marker },
      });
    }
    return { lines, notes: [] };
  },
};

const CURE_WORDS: Record<CureType, { title: string; plural: string; job: string }> = {
  curse: { title: 'Curses', plural: 'curses', job: 'Dispel Curse' },
  poison: { title: 'Poisons', plural: 'poisons', job: 'Dispel Poison' },
  disease: { title: 'Diseases', plural: 'diseases', job: 'Dispel Disease' },
  magic: { title: 'Magic', plural: 'magic', job: 'Dispel Magic' },
};

/** At most this many remove one kind of debuff: dispels are instant, easy to share out. */
export const MAX_CURERS = 3;
/** Two per dispel job, unless the raid's file says (Sérgio, 2026-12-16). */
export const DEFAULT_CURERS = 2;

const cures: BaseScript<Extract<ScriptUse, { script: 'cures' }>> = {
  options: ['type', 'debuff', 'count', 'who'],
  title: ({ type }) => CURE_WORDS[type].title,
  problems: ({ type, debuff, count, who }) => [
    ...((CURE_TYPES as readonly unknown[]).includes(type)
      ? []
      : [`type must be one of ${CURE_TYPES.join(', ')}`]),
    ...(who === undefined || (Array.isArray(who) && who.length > 0 && who.every(isWho))
      ? []
      : ['who must be a list of classes, roles or attributes, best first']),
    ...(debuff === undefined || text(debuff) ? [] : ['debuff must be its name']),
    ...(count === undefined ||
    (typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= MAX_CURERS)
      ? []
      : [`count must be a whole number from 1 to ${MAX_CURERS}`]),
  ],
  run: (
    { type, debuff, count = DEFAULT_CURERS, who },
    { players, cures: byType = {}, cureTotems = {}, taken },
  ) => {
    // For the notes: "Mycosis (disease)", or "diseases".
    const what = debuff ? `${debuff} (${type})` : CURE_WORDS[type].plural;
    const qualifier = debuff?.trim() || undefined;
    const lines: ScriptLine[] = [];
    const notes: string[] = [];
    // A totem first, where the group has someone to drop it: the group's first of that class.
    // A boss that names its own people skips the totems: it is their job.
    const totem = who ? undefined : cureTotems[type];
    const droppers: RaidPlayer[] = [];
    if (totem) {
      const groups = [...new Set(players.map((player) => player.group))].sort((a, b) => a - b);
      const without: number[] = [];
      for (const group of groups) {
        const dropper = players.find(
          (player) => player.group === group && player.characterClass === totem.class,
        );
        if (dropper) droppers.push(dropper);
        else without.push(group);
      }
      if (droppers.length > 0) {
        lines.push({
          entryIds: droppers.map((player) => player.entryId),
          task: totem.totem,
          target: null,
          qualifier,
        });
      }
      if (without.length === 0) return { lines, notes };
      notes.push(`No ${totem.class} in ${groupsText(without)} for ${totem.totem}.`);
    }
    const free = players.filter((player) => !droppers.includes(player));
    const curers = who
      ? pickWanted(free, who, count, taken)
      : pickCurers(free, byType[type] ?? [], taken).slice(0, count);
    if (curers.length === 0) {
      notes.push(`Nobody in the groups removes ${what}.`);
      return { lines, notes };
    }
    lines.push({
      entryIds: curers.map((player) => player.entryId),
      task: CURE_WORDS[type].job,
      target: null,
      qualifier,
    });
    return { lines, notes };
  },
};

const interrupts: BaseScript<Extract<ScriptUse, { script: 'interrupts' }>> = {
  options: ['target', 'count'],
  title: () => 'Interrupts',
  problems: ({ target, count }) => [
    ...(text(target) && target.length <= MAX_TASK
      ? []
      : [`target must say what to interrupt, in at most ${MAX_TASK} characters`]),
    ...countProblems(count),
  ],
  run: ({ target, count = 1 }, { players, interrupts: who = [], taken }) => {
    const picked = pickBy(players, who, taken).slice(0, count);
    if (picked.length === 0) return { lines: [], notes: [`Nobody to interrupt ${target}.`] };
    return {
      lines: [
        {
          entryIds: picked.map((player) => player.entryId),
          task: `Interrupt (${target})`,
          target: null,
        },
      ],
      notes:
        picked.length < count ? [`Only ${picked.length} of ${count} to interrupt ${target}.`] : [],
    };
  },
};

const DPS_FIRST: readonly Role[] = ['RANGED_DPS', 'MELEE_DPS'];

const task: BaseScript<Extract<ScriptUse, { script: 'task' }>> = {
  options: ['task', 'count', 'roles', 'classes', 'on'],
  title: () => 'Jobs',
  problems: ({ task: what, count, roles, classes, on }) => [
    ...(text(what) && what.length <= MAX_TASK
      ? []
      : [`task must say what to do, in at most ${MAX_TASK} characters`]),
    ...countProblems(count),
    ...(roles === undefined ||
    (Array.isArray(roles) &&
      roles.length > 0 &&
      roles.every((role) => ROLES.includes(role as Role)))
      ? []
      : [`roles must be a list of ${ROLES.join(', ')}`]),
    ...(classes === undefined ||
    (Array.isArray(classes) && classes.length > 0 && classes.every(text))
      ? []
      : ['classes must be a list of classes']),
    ...(on === undefined || on === 'main tank' ? [] : ['on can only be "main tank"']),
  ],
  run: ({ task: what, count = 1, roles = DPS_FIRST, classes, on }, { players, taken }) => {
    const wanted = roles.flatMap((role) =>
      players.filter(
        (player) =>
          player.role === role &&
          (!classes || (player.characterClass !== null && classes.includes(player.characterClass))),
      ),
    );
    // Anyone with another job on the boss only when nobody else would do.
    const picked = freeFirst(wanted, taken).slice(0, count);
    if (picked.length === 0) return { lines: [], notes: [`Nobody to ${what}.`] };
    const notes = picked.length < count ? [`Only ${picked.length} of ${count} to ${what}.`] : [];
    // On the main tank: the first tank, as the tanks script and Raid Sort's main tanks count.
    const mainTank = on === 'main tank' ? tanksOf(players)[0]?.player : undefined;
    if (on === 'main tank' && !mainTank) notes.push(`No main tank to ${what} on.`);
    return {
      lines: [
        {
          entryIds: picked.map((player) => player.entryId),
          task: what,
          target: mainTank ? { kind: 'player', entryId: mainTank.entryId } : null,
        },
      ],
      notes,
    };
  },
};

const BASE_SCRIPTS: { [N in ScriptName]: BaseScript<Extract<ScriptUse, { script: N }>> } = {
  tanks,
  map,
  'tank-swap': tankSwap,
  sides,
  cures,
  interrupts,
  task,
  reminder,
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
    (key) => !['script', 'title'].includes(key) && !script.options.includes(key),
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
