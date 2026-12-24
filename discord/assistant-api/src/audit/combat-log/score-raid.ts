/**
 * Turns a parsed combat log into the raid kit audit: who turned up, what they wore, what they had
 * up at each pull, and what they drank during it — scored, and tied back to the guild's roster.
 *
 * Nothing here talks to a database or the armory. It takes a parsed log, the version's game data
 * and a list of roster characters, and returns the report, so the whole of the scoring can be
 * tested against a log on its own.
 */

import {
  type ConsumableConfig,
  type EnchantSlotConfig,
  type GameDataConfig,
  raidKey,
  type RaidConfig,
} from '../../game/game-config';
import { type EnchantScore, type EnchantSlotInput, scoreEnchantSlots } from '../enchant-score';
import type { LoggedCombatant, LoggedPull, ParsedCombatLog } from './parse-combat-log';

/**
 * What a pull is worth, and the only place to change it.
 *
 * Sérgio asked for "the % of effort put into every player based on the consumes". These are the
 * four things a Forever raider brings, and what each is worth per pull:
 *
 *  - **`elixirSlot` (2)** — a flask earns both points on its own, because a flask is the better
 *   consumable and nobody should score worse for bringing one; without a flask it is one point per
 *   elixir, up to two. On Forever a flask and elixirs stack, and most of the raid runs both.
 *  - **`food` (1)** — any "Well Fed", or a drink the game classes as food (Rumsey Rum).
 *  - **`weapon` (1)** — an oil, a sharpening stone or a poison on the main hand.
 *
 * **Potions drunk during a fight are counted and listed, never scored.** A potion is situational:
 * scoring it would mark down a raider who did not need one and reward panic-potting.
 */
export const CONSUMABLE_POINTS = { elixirSlot: 2, food: 1, weapon: 1 } as const;

/** The most one pull can be worth. */
export const POINTS_PER_PULL =
  CONSUMABLE_POINTS.elixirSlot + CONSUMABLE_POINTS.food + CONSUMABLE_POINTS.weapon;

/** A character of the guild, as the audit needs it to recognise a name in a log. */
export interface RaidRosterCharacter {
  id: string;
  firstName: string;
  lastName: string | null;
  className: string | null;
  /** The main spec and roles the guild gave them, already resolved for this guild. */
  mainSpec: string | null;
  roles: readonly string[];
  /** Who plays them, as the roster shows it. */
  playerName: string | null;
  /** The guild attributes on them, and whether any of those is a hidden one (PuG, Alt). */
  attributes: readonly string[];
  hidden: boolean;
}

/** What a raider had up when a boss was pulled. */
export interface PullConsumables {
  /** The flask they were on, null without one. */
  flask: string | null;
  /** The elixirs they were on, named, in the order the game data lists them. */
  elixirs: string[];
  /** Whether they were fed. */
  fed: boolean;
  /** What was on the main hand — an oil, a stone, a poison — null without one. */
  weapon: string | null;
  /** Consumables that count for nothing but are worth seeing: a Juju, a world buff item. */
  others: string[];
}

/** Something a raider drank or used during the pull. */
export interface PullUse {
  item: string;
  kind: ConsumableConfig['kind'];
  times: number;
}

/** One raider at one pull. */
export interface RaiderPullAudit {
  /** Which pull, by its place in `RaidAuditReport.pulls`. */
  pull: number;
  consumables: PullConsumables;
  used: PullUse[];
  points: number;
  max: number;
}

/** One raider's night. */
export interface RaiderAudit {
  /** The GUID the log gave them, which is how pulls are tied together. */
  guid: string;
  /** The name as the log writes it: `First-Last-Realm-Region`. */
  logName: string | null;
  firstName: string | null;
  lastName: string | null;
  /** The roster character this is, when the name matched one. */
  characterId: string | null;
  playerName: string | null;
  className: string | null;
  mainSpec: string | null;
  roles: readonly string[];
  attributes: readonly string[];
  /** True when the name matched nobody on the roster — a PuG, or a character not added yet. */
  unknown: boolean;
  /** Whether a hidden attribute (PuG, Alt) keeps them out of the raid's totals. */
  hidden: boolean;
  /** How many of the night's pulls they were there for. */
  pulls: number;
  perPull: RaiderPullAudit[];
  /** The consumable score over every pull they were there for. */
  consumables: { points: number; max: number; percent: number };
  /**
   * Their enchants, as worn at the **first pull they were logged at** — what they turned up with.
   * Null when the log has no gear in it (advanced logging was off).
   */
  enchants: EnchantScore | null;
  /** The two scores together, as one number: the average of the consumable and enchant percents. */
  percent: number;
  /** `percent` as a letter, on the bands `GRADES` sets. */
  grade: Grade;
}

/** One pull of the night, as the report lists them. */
export interface PullSummary {
  encounterId: number;
  name: string;
  attempt: number;
  kill: boolean | null;
  startedAt: string;
  durationMs: number | null;
  raiders: number;
}

export interface RaidAuditReport {
  /** The raid the bosses belong to, when they matched one the version knows; else null. */
  raid: string | null;
  /** The clock the log was written by, as text, because a log carries no timezone. */
  startedAt: string | null;
  endedAt: string | null;
  size: number;
  bosses: number;
  kills: number;
  wipes: number;
  pulls: PullSummary[];
  raiders: RaiderAudit[];
  /** The raid's own consumable score: everyone counted, worst first. */
  totals: { points: number; max: number; percent: number; counted: number; hiddenCount: number };
  /** Anything about the log itself the report should say out loud. */
  notes: string[];
}

/** How a name out of a log is compared with the roster's: case and spacing never matter. */
const nameKey = (text: string): string => text.trim().toLowerCase();

/**
 * Splits the name a log writes. Forever writes `First-Last-Realm-Region`, and the first two parts
 * are the character's first and last name, which together are the roster's key. A realm whose name
 * holds a hyphen does not change that, because only the first two parts are taken.
 */
export function splitLogName(logName: string): { firstName: string; lastName: string | null } {
  const parts = logName.split('-');
  return { firstName: parts[0] ?? logName, lastName: parts[1] ?? null };
}

/** The raid whose bosses these are: the one most of the night's encounters belong to. */
function raidOf(names: readonly string[], raids: readonly RaidConfig[]): string | null {
  const keys = names.map(raidKey);
  let best: { name: string; hits: number } | null = null;
  for (const raid of raids) {
    // A log names a boss in full ("Bandalar, Summit Guardian") where the raid file may be short
    // ("Bandalar"), so a boss counts when either name contains the other.
    const hits = (raid.bosses ?? []).filter((boss) => {
      const boskey = raidKey(boss.name);
      return keys.some((key) => key.includes(boskey) || boskey.includes(key));
    }).length;
    if (hits > 0 && (!best || hits > best.hits)) best = { name: raid.name, hits };
  }
  return best?.name ?? null;
}

/** What a raider had up at a pull, read from the auras the log recorded. */
function consumablesOf(combatant: LoggedCombatant, gameData: GameDataConfig): PullConsumables {
  const flasks: string[] = [];
  const elixirs: string[] = [];
  const others: string[] = [];
  let fed = false;
  for (const aura of combatant.auras) {
    if (gameData.wellFed.has(aura)) {
      fed = true;
      continue;
    }
    const consumable = gameData.consumables[aura];
    if (!consumable) continue;
    switch (consumable.kind) {
      case 'flask':
        if (!flasks.includes(consumable.item)) flasks.push(consumable.item);
        break;
      case 'elixir':
        if (!elixirs.includes(consumable.item)) elixirs.push(consumable.item);
        break;
      case 'food':
        fed = true;
        break;
      // A potion's buff can still be up at the pull (a Stoneshield drunk before the countdown),
      // which is effort, but it is not one of the four things a pull is scored on.
      case 'potion':
      case 'weapon':
      case 'other':
        if (!others.includes(consumable.item)) others.push(consumable.item);
        break;
    }
  }
  const mainHand = combatant.items.find((item) => item.slot === 'MAIN_HAND');
  const temporary = mainHand?.temporaryEnchant;
  return {
    flask: flasks[0] ?? null,
    elixirs,
    fed,
    weapon: temporary ? (gameData.enchantNames[temporary] ?? `Enchant ${temporary}`) : null,
    others,
  };
}

/** The points a pull's consumables earn, on the scale `CONSUMABLE_POINTS` sets. */
function pointsOf(consumables: PullConsumables): number {
  const elixirSlot = consumables.flask
    ? CONSUMABLE_POINTS.elixirSlot
    : Math.min(consumables.elixirs.length, CONSUMABLE_POINTS.elixirSlot);
  return (
    elixirSlot +
    (consumables.fed ? CONSUMABLE_POINTS.food : 0) +
    (consumables.weapon ? CONSUMABLE_POINTS.weapon : 0)
  );
}

/** What a raider used during a pull, named, with repeats counted. */
function usedIn(pull: LoggedPull, guid: string, gameData: GameDataConfig): PullUse[] {
  const counts = new Map<string, PullUse>();
  for (const spell of pull.castsByGuid[guid] ?? []) {
    const consumable = gameData.consumables[spell];
    if (!consumable) continue;
    const existing = counts.get(consumable.item);
    if (existing) existing.times++;
    else counts.set(consumable.item, { item: consumable.item, kind: consumable.kind, times: 1 });
  }
  return [...counts.values()].sort((a, b) => b.times - a.times || a.item.localeCompare(b.item));
}

/**
 * The enchants a raider turned up with, read off a pull's gear.
 *
 * A log gives an item's id and the enchantment's id, never a name or what kind of item it is, so
 * the names come from the version's `enchantNames` and the one thing `inventoryTypes` is there for
 * — not marking down a caster whose off hand cannot be enchanted — is done with `heldInOffHand`
 * instead.
 */
function enchantsOf(
  combatant: LoggedCombatant,
  expected: readonly EnchantSlotConfig[],
  gameData: GameDataConfig,
): EnchantScore {
  const given = combatant.items.map((item): EnchantSlotInput => {
    const name = item.enchant === null ? null : gameData.enchantNames[item.enchant];
    return {
      slot: item.slot,
      slotName: item.slot
        .split('_')
        .map((word) => word[0] + word.slice(1).toLowerCase())
        .join(' '),
      item: item.itemId === 0 ? null : { id: item.itemId, name: null, quality: null },
      enchantable: item.itemId !== 0 && !gameData.heldInOffHand.has(item.itemId),
      // An enchantment the version's data does not name is still an enchantment: it earns the
      // point for being there, it just cannot be matched against the good list.
      enchant: item.enchant === null ? null : (name ?? `Enchant ${item.enchant}`),
    };
  });
  return scoreEnchantSlots(given, expected);
}

/** Rounds to a whole percent, 0 when there was nothing to count. */
const percentOf = (points: number, max: number): number =>
  max === 0 ? 0 : Math.round((100 * points) / max);

/**
 * The grade Sérgio asked for, from the two scores together. The bands are generous at the top on
 * purpose: a raider who brings a flask, elixirs, food and an oil to every pull and has their gear
 * enchanted is doing everything asked, and the enchant half is graded against the best enchants in
 * the game, which the guild's own post says it does not demand.
 */
export const GRADES = [
  { from: 85, grade: 'A' },
  { from: 70, grade: 'B' },
  { from: 55, grade: 'C' },
  { from: 40, grade: 'D' },
  { from: 0, grade: 'F' },
] as const;

export type Grade = (typeof GRADES)[number]['grade'];

/** The grade for a percentage. */
export const gradeOf = (percent: number): Grade =>
  (GRADES.find((band) => percent >= band.from) ?? GRADES[GRADES.length - 1]).grade;

export interface ScoreRaidOptions {
  log: ParsedCombatLog;
  gameData: GameDataConfig;
  /** What the version expects enchanted; an empty list leaves enchants out of the report. */
  enchants: readonly EnchantSlotConfig[];
  raids: readonly RaidConfig[];
  roster: readonly RaidRosterCharacter[];
}

/** Audits one raid night. */
export function scoreRaid({
  log,
  gameData,
  enchants,
  raids,
  roster,
}: ScoreRaidOptions): RaidAuditReport {
  const notes: string[] = [];
  if (!log.advanced) {
    notes.push(
      'This log was written without advanced combat logging, so it carries no gear and only the ' +
        'consumables could be read. Turn it on with /console advancedCombatLogging 1 before the raid.',
    );
  }
  if (log.pulls.length === 0) {
    notes.push('No boss was pulled in this log, so there is nothing to audit.');
  }

  const byName = new Map(
    roster.map((character) => [
      `${nameKey(character.firstName)}|${nameKey(character.lastName ?? '')}`,
      character,
    ]),
  );

  const pulls: PullSummary[] = log.pulls.map((pull) => ({
    encounterId: pull.encounterId,
    name: pull.name,
    attempt: pull.attempt,
    kill: pull.kill,
    startedAt: pull.startedAt.toISOString(),
    durationMs: pull.endedAt ? +pull.endedAt - +pull.startedAt : null,
    raiders: pull.combatants.length,
  }));

  // Everyone who was logged at any pull, in the order they first appeared.
  const guids: string[] = [];
  for (const pull of log.pulls) {
    for (const combatant of pull.combatants) {
      if (!guids.includes(combatant.guid)) guids.push(combatant.guid);
    }
  }

  const raiders = guids.map((guid): RaiderAudit => {
    const logName = log.names[guid] ?? null;
    const { firstName, lastName } = logName
      ? splitLogName(logName)
      : { firstName: null, lastName: null };
    const character =
      firstName === null
        ? undefined
        : byName.get(`${nameKey(firstName)}|${nameKey(lastName ?? '')}`);

    const perPull: RaiderPullAudit[] = [];
    let first: LoggedCombatant | null = null;
    log.pulls.forEach((pull, index) => {
      const combatant = pull.combatants.find((one) => one.guid === guid);
      if (!combatant) return;
      first ??= combatant;
      const consumables = consumablesOf(combatant, gameData);
      perPull.push({
        pull: index,
        consumables,
        used: usedIn(pull, guid, gameData),
        points: pointsOf(consumables),
        max: POINTS_PER_PULL,
      });
    });

    const points = perPull.reduce((total, pull) => total + pull.points, 0);
    const max = perPull.reduce((total, pull) => total + pull.max, 0);
    const enchantScore =
      first !== null && enchants.length > 0 && log.advanced
        ? enchantsOf(first, enchants, gameData)
        : null;
    const consumablePercent = percentOf(points, max);
    const percent = enchantScore
      ? Math.round((consumablePercent + enchantScore.percent) / 2)
      : consumablePercent;
    return {
      guid,
      logName,
      firstName,
      lastName,
      characterId: character?.id ?? null,
      playerName: character?.playerName ?? null,
      className: character?.className ?? null,
      mainSpec: character?.mainSpec ?? null,
      roles: character?.roles ?? [],
      attributes: character?.attributes ?? [],
      unknown: character === undefined,
      hidden: character?.hidden ?? false,
      pulls: perPull.length,
      perPull,
      consumables: { points, max, percent: consumablePercent },
      enchants: enchantScore,
      percent,
      grade: gradeOf(percent),
    };
  });

  // Worst first, so the report opens on whoever needs a word. Someone the roster does not know
  // goes last whatever they scored: the guild cannot ask a PuG for anything.
  raiders.sort((a, b) => {
    if (a.unknown !== b.unknown) return a.unknown ? 1 : -1;
    return a.percent - b.percent || (a.logName ?? '').localeCompare(b.logName ?? '');
  });

  // A hidden attribute keeps someone out of the raid's own total, the same way the roster hides
  // them, but their row stays in the report.
  const counted = raiders.filter((raider) => !raider.hidden);
  const totalPoints = counted.reduce((total, raider) => total + raider.consumables.points, 0);
  const totalMax = counted.reduce((total, raider) => total + raider.consumables.max, 0);

  return {
    raid: raidOf(
      log.pulls.map((pull) => pull.name),
      raids,
    ),
    startedAt: log.pulls[0]?.startedAt.toISOString() ?? log.startedAt?.toISOString() ?? null,
    endedAt:
      [...log.pulls]
        .reverse()
        .find((pull) => pull.endedAt)
        ?.endedAt?.toISOString() ?? null,
    size: log.pulls[0]?.size ?? 0,
    bosses: new Set(log.pulls.map((pull) => pull.encounterId)).size,
    kills: log.pulls.filter((pull) => pull.kill === true).length,
    wipes: log.pulls.filter((pull) => pull.kill === false).length,
    pulls,
    raiders,
    totals: {
      points: totalPoints,
      max: totalMax,
      percent: percentOf(totalPoints, totalMax),
      counted: counted.length,
      hiddenCount: raiders.length - counted.length,
    },
    notes,
  };
}
