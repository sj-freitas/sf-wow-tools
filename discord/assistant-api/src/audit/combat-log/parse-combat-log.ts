/**
 * Reads a WoW combat log — the `WoWCombatLog-*.txt` the game writes after `/combatlog` — down to
 * the few things a raid kit audit needs: which bosses were pulled, who was in the raid, what each
 * of them wore at each pull, and what they had up or used.
 *
 * Verified against a real one: Relic Hunters' Hyjal Summit clear of 2026-12-23, 492,309 lines,
 * `COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,1.60.1,PROJECT_ID,18`. Forever is
 * built on Mainline, so the log is the retail format, not Classic's.
 *
 * ## What the format gives us, and the parts that bite
 *
 *  - A line is `MM/DD/YYYY HH:MM:SS.mmmm` then **two spaces** then the event. The time has no
 *    timezone: it is the clock of the machine that wrote it. `parseCombatLog` keeps the wall-clock
 *    reading, so formatting a time as UTC shows exactly what the log said (see `timestamp`).
 *  - **A boss's name can hold a comma** — `ENCOUNTER_START,3337,"Bandalar, Summit Guardian",242,20`
 *    — so a plain `split(',')` shifts every field after it and reads the kill flag off the wrong
 *    one. Everything here splits with `splitFields`, which respects quotes.
 *  - `COMBATANT_INFO` carries **no name**, only a GUID. Names come off any other event the player
 *    appears in, which is why `parseCombatLog` collects them as it goes.
 *  - A `COMBATANT_INFO` holds three bracketed groups and the order has changed between builds, so
 *    they are told apart by shape, not position: gear is the group of 5-part entries, talents the
 *    group of 3-part entries, and auras the flat one.
 *  - **A `COMBATANT_INFO`'s auras are not all of them.** Some buffs are never in it, for anyone, at
 *    any pull: Greater Mageblood Elixir was up at 209 raider-pulls over three of Relic Hunters'
 *    nights and listed at none, and the Cleric's Elixirs and Flask of Natural Precision are the
 *    same. Scored on that list alone, a healer on two elixirs reads as bare. So the parser also
 *    follows each buff going up and coming off (`BuffTracker`), and fills in the ones the log never
 *    lists.
 *  - **A potion has no target.** Its `SPELL_CAST_SUCCESS` names nobody (`NO_TARGET`), not the
 *    raider who drank it, and a mana potion leaves no buff to notice it by.
 */

import type { ConsumableKind } from '../../game/game-config';

/**
 * The only events the audit reads. A night's log is around 160 MB and nobody is uploading that, so
 * the backoffice keeps just these lines before sending the file up: 187 MB of Hyjal came to 17 MB,
 * 1.3 MB gzipped. The browser's copy of this list is in
 * `assistant-backoffice/src/audit/filterCombatLog.ts`: change one and change the other.
 *
 * `SPELL_*` lines are only kept where a raider cast on themselves or on nobody, which is what a
 * consumable looks like; `parseCombatLog` drops the rest anyway, so an unfiltered log reads the
 * same.
 */
export const LOG_EVENTS = [
  'COMBAT_LOG_VERSION',
  'ENCOUNTER_START',
  'ENCOUNTER_END',
  'COMBATANT_INFO',
  'SPELL_CAST_SUCCESS',
  'SPELL_AURA_APPLIED',
  'SPELL_AURA_REFRESH',
  'SPELL_AURA_REMOVED',
] as const;

/** What a log writes for a spell cast at nobody, as every potion is. */
const NO_TARGET = '0000000000000000';

/** The slots a `COMBATANT_INFO`'s gear array lists, in its own order, as the armory types them. */
export const GEAR_SLOTS = [
  'HEAD',
  'NECK',
  'SHOULDER',
  'SHIRT',
  'CHEST',
  'WAIST',
  'LEGS',
  'FEET',
  'WRIST',
  'HANDS',
  'FINGER_1',
  'FINGER_2',
  'TRINKET_1',
  'TRINKET_2',
  'BACK',
  'MAIN_HAND',
  'OFF_HAND',
  'RANGED',
  'TABARD',
] as const;

/** What a raider wore in one slot at one pull. A log gives ids, never names. */
export interface LoggedItem {
  /** The slot, as the armory types it (`MAIN_HAND`). */
  slot: string;
  /** The item's id; 0 for an empty slot. */
  itemId: number;
  itemLevel: number;
  /** The permanent enchantment's id, null without one. */
  enchant: number | null;
  /** A temporary enhancement's id — an oil, a sharpening stone, a poison — null without one. */
  temporaryEnchant: number | null;
}

/** One raider as a pull found them. */
export interface LoggedCombatant {
  guid: string;
  items: LoggedItem[];
  /**
   * Every aura up at the pull, by spell id, however it got there: what `COMBATANT_INFO` lists, then
   * the raider's own buffs it never does (`BuffTracker`).
   */
  auras: number[];
}

/** One pull of one boss. */
export interface LoggedPull {
  /** The encounter's own id, which is stable across pulls and nights. */
  encounterId: number;
  name: string;
  difficultyId: number;
  /** The raid size the log recorded (20 for a Forever raid). */
  size: number;
  /** Which try this was at that boss tonight, from 1. */
  attempt: number;
  startedAt: Date;
  /** Null for a pull the log stops in the middle of — the raid ended, or logging was turned off. */
  endedAt: Date | null;
  /** True when the boss died. Null while `endedAt` is null. */
  kill: boolean | null;
  combatants: LoggedCombatant[];
  /**
   * What each raider used on themselves during the pull, by GUID and spell id, in the order it
   * happened and with repeats kept: this is where a potion drunk mid-fight shows up.
   */
  castsByGuid: Record<string, number[]>;
}

export interface ParsedCombatLog {
  /** `COMBAT_LOG_VERSION`. 22 on Forever 1.60.1. */
  version: number;
  /**
   * Whether the log was written with advanced combat logging on. **Without it there is no gear**:
   * `COMBATANT_INFO` is the only event that carries what people wore.
   */
  advanced: boolean;
  /** `BUILD_VERSION`, e.g. "1.60.1". */
  buildVersion: string | null;
  /** The clock reading of the log's first line. */
  startedAt: Date | null;
  /** Every pull, in the order they happened. */
  pulls: LoggedPull[];
  /** GUID to the name the log writes, `First-Last-Realm-Region`. */
  names: Record<string, string>;
  /** Lines the parser could not make sense of; a handful is normal, a flood means a new format. */
  skipped: number;
}

/** The kinds of consumable a pull can show, for `castsByGuid` and the auras. */
export type { ConsumableKind };

/**
 * Splits a combat log's comma-separated fields, leaving the contents of quotes, brackets and
 * parentheses alone. This is the one function the whole parser depends on being right: a boss
 * called "Bandalar, Summit Guardian" breaks everything that splits naively.
 */
export function splitFields(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

/** Strips the quotes a log puts round a name. */
const unquote = (text: string): string =>
  text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1) : text;

/** A field as a number, 0 for anything that isn't one. */
const num = (text: string | undefined): number => {
  const value = Number(text);
  return Number.isFinite(value) ? value : 0;
};

/**
 * The clock reading of a log line, as a Date whose **UTC** parts are the numbers the log wrote.
 *
 * A combat log has no timezone in it: `12/23/2026 19:05:11.6510` is the clock of whoever was
 * logging. Reading it as UTC keeps that reading intact — format the Date as UTC anywhere and it
 * shows 19:05 again — and keeps every duration in the raid exact, which is what the audit
 * measures. It does mean the Date is not the true instant unless the logger was on UTC, so
 * anything comparing a pull to a time from elsewhere has to say so.
 */
export function timestamp(text: string): Date | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}):(\d{2})\.(\d{1,4})/.exec(text);
  if (!match) return null;
  const [, month, day, year, hour, minute, second, fraction] = match;
  const ms = Math.round(Number(`0.${fraction}`) * 1000);
  return new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
      ms,
    ),
  );
}

/** Splits a line into its clock reading and its event, or null when it is not a log line. */
function lineOf(line: string): { at: Date; body: string } | null {
  // The separator is two spaces, but a log written on another build may use one, so this takes the
  // first run of whitespace after the time rather than counting spaces.
  const match = /^(\d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d{2}:\d{2}\.\d{1,4})\s+(.*)$/.exec(line);
  if (!match) return null;
  const at = timestamp(match[1]);
  return at ? { at, body: match[2] } : null;
}

/** One bracketed group of a `COMBATANT_INFO`, split into its entries. */
function entriesOf(group: string): string[] {
  const inner = group.slice(1, -1).trim();
  return inner === '' ? [] : splitFields(inner);
}

/**
 * The gear and auras out of a `COMBATANT_INFO`'s bracketed groups, told apart by shape so a build
 * that reorders them still reads: gear's entries are 5-part tuples `(item, ilvl, (enchants),
 * (gems), (bonuses))`, a talent's are 3-part, and the auras are a flat list.
 */
function gearAndAuras(fields: string[]): { gear: string[]; auras: string[] } {
  const groups = fields.filter((field) => field.startsWith('[') && field.endsWith(']'));
  let gear: string[] = [];
  let auras: string[] = [];
  for (const group of groups) {
    const entries = entriesOf(group);
    if (entries.length === 0) continue;
    if (entries[0].startsWith('(')) {
      // A tuple group: gear if its entries have five parts, talents if three.
      if (splitFields(entries[0].slice(1, -1)).length >= 5) gear = entries;
    } else {
      auras = entries;
    }
  }
  return { gear, auras };
}

/** The items of a `COMBATANT_INFO`'s gear group. */
function itemsOf(gear: string[]): LoggedItem[] {
  return gear.slice(0, GEAR_SLOTS.length).map((entry, index) => {
    const parts = splitFields(entry.replace(/^\(/, '').replace(/\)$/, ''));
    const enchants = splitFields((parts[2] ?? '').replace(/^\(/, '').replace(/\)$/, ''));
    const permanent = num(enchants[0]);
    const temporary = num(enchants[1]);
    return {
      slot: GEAR_SLOTS[index],
      itemId: num(parts[0]),
      itemLevel: num(parts[1]),
      enchant: permanent === 0 ? null : permanent,
      temporaryEnchant: temporary === 0 ? null : temporary,
    };
  });
}

/** The spell ids of a `COMBATANT_INFO`'s aura group, which runs caster, spell, stack, repeated. */
function aurasOf(auras: string[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < auras.length; i += 3) {
    const spell = num(auras[i]);
    if (spell !== 0) out.push(spell);
  }
  return out;
}

/** Events that are a raider using something. Their 10th and 11th fields are a spell's id and name. */
const USE_EVENTS = new Set([
  'SPELL_CAST_SUCCESS',
  'SPELL_AURA_APPLIED',
  'SPELL_AURA_REFRESH',
  'SPELL_HEAL',
  'SPELL_ENERGIZE',
]);

/**
 * How close together two events of one spell are the same use of it. Drinking a Stoneshield potion
 * logs the cast and the buff in the same instant, and nothing drinkable can be used twice this fast.
 */
const SAME_USE_MS = 1000;

/**
 * How far back a buff that came off is taken to have been up, when the log never saw it go up. An
 * hour is what an elixir lasts, so one that ends was drunk no earlier than that.
 */
const LONGEST_UNSEEN_MS = 60 * 60 * 1000;

/**
 * Follows the buffs raiders put on themselves, so a pull can be told about the ones
 * `COMBATANT_INFO` leaves out.
 *
 * It only ever fills in a spell **no** `COMBATANT_INFO` in the log lists. For any other spell the
 * list is the better witness: a buff that ends out of the logger's range never logs its end, and
 * following the events alone would leave it up for the rest of the night.
 */
class BuffTracker {
  /** When each buff that is up went up, by raider and spell. */
  private readonly up = new Map<string, Map<number, Date>>();
  /** When each buff last came off, by raider and spell. */
  private readonly ended = new Map<string, Map<number, Date>>();
  /** The buffs events say each combatant had, which `fillIn` adds where the game never lists them. */
  private readonly seen = new Map<LoggedCombatant, Set<number>>();
  /** Every combatant so far, with the pull they were at. */
  private readonly combatants: { at: Date; combatant: LoggedCombatant }[] = [];

  /** A raider at a pull: whatever is known to be up on them now was up for it. */
  pulled(at: Date, combatant: LoggedCombatant): void {
    this.seen.set(combatant, new Set(this.up.get(combatant.guid)?.keys()));
    this.combatants.push({ at, combatant });
  }

  applied(at: Date, guid: string, spell: number): void {
    const buffs = this.up.get(guid) ?? new Map<number, Date>();
    buffs.set(spell, at);
    this.up.set(guid, buffs);
  }

  /** Drunk again before it ran out, so it was up already, whether or not the log saw it start. */
  refreshed(at: Date, guid: string, spell: number): void {
    if (!this.up.get(guid)?.has(spell)) this.wasUpBefore(at, guid, spell);
    this.applied(at, guid, spell);
  }

  removed(at: Date, guid: string, spell: number): void {
    if (!this.up.get(guid)?.delete(spell)) this.wasUpBefore(at, guid, spell);
    const ends = this.ended.get(guid) ?? new Map<number, Date>();
    ends.set(spell, at);
    this.ended.set(guid, ends);
  }

  /**
   * A buff the log never saw go up — it was drunk before the logging began, or too far away — was
   * up at the pulls before this, back to when it last ended or as long as it could have lasted.
   */
  private wasUpBefore(at: Date, guid: string, spell: number): void {
    const since = Math.max(+at - LONGEST_UNSEEN_MS, +(this.ended.get(guid)?.get(spell) ?? 0));
    for (let i = this.combatants.length - 1; i >= 0; i--) {
      const { at: pulledAt, combatant } = this.combatants[i];
      if (+pulledAt <= since) break;
      if (combatant.guid === guid) this.seen.get(combatant)?.add(spell);
    }
  }

  /**
   * Adds to every combatant the buffs they had that no `COMBATANT_INFO` in the log lists.
   *
   * A log with no buff ending in it was cut down by a page that did not keep those lines yet (a tab
   * left open over a deploy). Nothing in it says when a buff stopped, so it is left as it is rather
   * than have every elixir last the night.
   */
  fillIn(): void {
    if (this.ended.size === 0) return;
    const listed = new Set(this.combatants.flatMap(({ combatant }) => combatant.auras));
    for (const { combatant } of this.combatants) {
      for (const spell of this.seen.get(combatant) ?? []) {
        if (!listed.has(spell)) combatant.auras.push(spell);
      }
    }
  }
}

/**
 * Reads a combat log. `text` may be the whole file or the slice the backoffice filters out of it
 * (see `LOG_EVENTS`), since everything here keys off the event name and ignores the rest.
 */
export function parseCombatLog(text: string): ParsedCombatLog {
  const log: ParsedCombatLog = {
    version: 0,
    advanced: false,
    buildVersion: null,
    startedAt: null,
    pulls: [],
    names: {},
    skipped: 0,
  };
  const attempts = new Map<number, number>();
  const buffs = new BuffTracker();
  /** When each raider last used each spell in the open pull, by `guid|spell`. */
  const lastUse = new Map<string, Date>();
  let open: LoggedPull | null = null;

  // The game writes the file with CRLF, and JavaScript's `.` never matches a `\r`, so splitting on
  // "\n" alone leaves one on the end of every line and nothing below would match. Found the hard
  // way, against the real file.
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const parsed = lineOf(line);
    if (!parsed) {
      log.skipped++;
      continue;
    }
    const { at, body } = parsed;
    log.startedAt ??= at;
    const comma = body.indexOf(',');
    const event = comma === -1 ? body : body.slice(0, comma);

    switch (event) {
      case 'COMBAT_LOG_VERSION': {
        const fields = splitFields(body);
        log.version = num(fields[1]);
        log.advanced = fields[3] === '1';
        log.buildVersion = fields[5] ? unquote(fields[5]) : null;
        break;
      }
      case 'ENCOUNTER_START': {
        const fields = splitFields(body);
        const encounterId = num(fields[1]);
        const attempt = (attempts.get(encounterId) ?? 0) + 1;
        attempts.set(encounterId, attempt);
        open = {
          encounterId,
          name: unquote(fields[2] ?? ''),
          difficultyId: num(fields[3]),
          size: num(fields[4]),
          attempt,
          startedAt: at,
          endedAt: null,
          kill: null,
          combatants: [],
          castsByGuid: {},
        };
        log.pulls.push(open);
        lastUse.clear();
        break;
      }
      case 'ENCOUNTER_END': {
        const fields = splitFields(body);
        // Only ever closes the pull of the same boss, so a stray end does not end someone else's.
        if (open && open.encounterId === num(fields[1])) {
          open.endedAt = at;
          open.kill = fields[5] === '1';
          open = null;
        }
        break;
      }
      case 'COMBATANT_INFO': {
        const fields = splitFields(body);
        const guid = fields[1] ?? '';
        if (!guid.startsWith('Player-')) break;
        const { gear, auras } = gearAndAuras(fields);
        // A COMBATANT_INFO comes at the pull it belongs to; one outside a pull has nothing to
        // attach to and is dropped rather than guessed at.
        if (!open) break;
        const combatant = { guid, items: itemsOf(gear), auras: aurasOf(auras) };
        open.combatants.push(combatant);
        buffs.pulled(at, combatant);
        break;
      }
      default: {
        const use = USE_EVENTS.has(event);
        if (!use && event !== 'SPELL_AURA_REMOVED') break;
        const fields = splitFields(body);
        const source = fields[1] ?? '';
        // Only what a raider did to themselves, or at nobody, as a potion is drunk: this keeps the
        // whole raid's damage and blessings out of the way.
        if (!source.startsWith('Player-')) break;
        if (fields[5] !== source && fields[5] !== NO_TARGET) break;
        const spell = num(fields[9]);
        if (spell === 0) break;
        // Buffs are followed between pulls too: that is when they are drunk.
        if (event === 'SPELL_AURA_APPLIED') buffs.applied(at, source, spell);
        else if (event === 'SPELL_AURA_REFRESH') buffs.refreshed(at, source, spell);
        else if (event === 'SPELL_AURA_REMOVED') buffs.removed(at, source, spell);
        if (!open || !use) break;
        const key = `${source}|${spell}`;
        const last = lastUse.get(key);
        lastUse.set(key, at);
        if (last && +at - +last < SAME_USE_MS) break;
        (open.castsByGuid[source] ??= []).push(spell);
        break;
      }
    }

    collectNames(body, log.names);
  }
  buffs.fillIn();
  return log;
}

/**
 * Collects every GUID and name an event mentions. This is the only way to learn a raider's name:
 * `COMBATANT_INFO` gives a GUID and nothing else, so the names have to come off the events around
 * it.
 */
function collectNames(body: string, names: Record<string, string>): void {
  if (!body.includes('Player-')) return;
  const pattern = /(Player-\d+-[0-9A-Fa-f]+),"([^"]*)"/g;
  for (let match = pattern.exec(body); match; match = pattern.exec(body)) {
    if (match[2] !== '') names[match[1]] ??= match[2];
  }
}
