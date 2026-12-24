import { REGIONS, type RegionId } from '../config/regions';
import { MARKERS, isMarker, type Marker } from '../signup/assignment-lines';
import {
  CURE_TYPES,
  ROLES,
  scriptUseProblems,
  type CureTotems,
  type Cures,
  type ScriptUse,
  type Who,
} from './raid-scripts/scripts';

/**
 * What a version of the game looks like. Each version lives in its own directory,
 * `src/game/<version>/`, with a `config.ts` that default-exports one of these (built with
 * `defineGame`, which makes TypeScript check the class names). The versions found there are the
 * ones a guild can be created for, and the whole config is sent to the backoffice so its forms
 * (guild details, character race and class) render from it. Volatile on purpose: expect it to grow
 * and to change shape.
 */

/**
 * The paladin blessings a version has, as a raid setup's Pally Power config names them
 * (`signup-blessings.ts`, and the Raid Sort addon's `blessings`). PallyPower's own numbering, which
 * the addon sends, is this order: Wisdom 1 … Sanctuary 6.
 */
export const PALADIN_BLESSINGS = [
  'wisdom',
  'might',
  'kings',
  'salvation',
  'light',
  'sanctuary',
] as const;
export type PaladinBlessing = (typeof PALADIN_BLESSINGS)[number];

/**
 * The schools of magic a raid can want resistance to, as a version's `raids` name them. Paladins
 * have an aura for fire, frost and shadow; shamans a totem for fire, frost and nature.
 */
export const RESISTANCE_SCHOOLS = ['fire', 'frost', 'shadow', 'nature', 'arcane'] as const;
export type ResistanceSchool = (typeof RESISTANCE_SCHOOLS)[number];

/**
 * One of a version's raids, as an event's free-text location or name may call it: one file each,
 * in `src/game/<version>/raids/` (`defineRaid`), listed in the version's `raids`.
 */
export interface RaidConfig {
  /** As the game writes it ("Hyjal Summit"). */
  name: string;
  /**
   * Other ways people write it ("Hyjal"). The name and these are found in an event's location or
   * name as whole words, ignoring case, apostrophes and punctuation (`raidKey`).
   */
  aliases?: readonly string[];
  /**
   * The schools its bosses deal enough of to want resistance, the most first. The raid setup's
   * buff plan gives a caster group's paladin the resistance auras in this order, those a paladin
   * has. Left out or empty: none in particular.
   */
  resistances?: readonly ResistanceSchool[];
  /**
   * What the setup's Autosort assigns for the whole raid, from the base scripts
   * (`raid-scripts/scripts.ts`): written as one assignment "for the raid".
   */
  assignments?: readonly ScriptUse[];
  /** Its bosses, in the order they are usually killed, each with what Autosort assigns for it. */
  bosses?: readonly BossConfig[];
  /**
   * The bosses Autosort assigns for now, by name, in the order their assignments are posted.
   * Left out: every boss with assignments, in `bosses`' order.
   */
  assign?: readonly string[];
}

/** A raid's boss (or council: "Ravus and Darlissa"). */
export interface BossConfig {
  /** As the game writes it. */
  name: string;
  /**
   * What the setup's Autosort assigns for it, from the base scripts: written as one assignment
   * "for the boss", its lines in this order. Left out: nothing (yet). With `strategies`, these
   * are what every way of fighting it has in common, and they come after the strategy's own.
   */
  assignments?: readonly ScriptUse[];
  /**
   * The ways the guild fights it, when there is more than one — the Council of Thorns with four
   * tanks or with three (Sérgio, 2026-12-21). **The first is the default**: Autosort uses it, and
   * the backoffice offers the others on the assignment, which remembers the one it was made with.
   */
  strategies?: readonly BossStrategy[];
  /** Its raid marker, after its name in the raid warning ("[Kathris the Haunted] {diamond}"). */
  marker?: Marker;
}

/** One way of fighting a boss: its name, and what Autosort assigns when it is chosen. */
export interface BossStrategy {
  /** Short, and its own among the boss's: "4 tanks", "3 tanks". */
  name: string;
  /** Run before the boss's own `assignments`. */
  assignments: readonly ScriptUse[];
}

/** For a raid's file: checks its type, nothing else (`gameConfigProblems` checks the rest). */
export const defineRaid = (raid: RaidConfig): RaidConfig => raid;

/**
 * One slot a raider is expected to have enchanted, for the enchant audit
 * (`src/audit/enchant-audit.service.ts`). A slot listed here is audited; a slot left out is not
 * looked at, which is how a slot whose enchants don't exist in a version stays out of the score.
 */
export interface EnchantSlotConfig {
  /** The slot, as the armory types it: `HEAD`, `WRIST`, `MAIN_HAND`, `OFF_HAND`. */
  slot: string;
  /**
   * Only audited when the item worn there is one of these inventory types, as the armory types
   * them — an off hand takes an enchant as a `SHIELD` or a `WEAPONOFFHAND` but not as a
   * `HOLDABLE`, and a ranged slot takes a scope as a bow but not as a `RELIC`. Left out: whatever
   * is worn there counts.
   */
  inventoryTypes?: readonly string[];
  /**
   * The enchants worth the second point, written exactly as the armory writes them on the item
   * ("Crusader", "Agility +10", "+16 Spell Power"). Blizzard is not consistent about the order of
   * the stat and the number, so these are compared as whole strings, whatever the case and spacing.
   * Left out or empty: every enchant in this slot is worth one point, and nothing scores two.
   */
  good?: readonly string[];
}

/** For a version's enchant file: checks its type, nothing else. */
export const defineEnchants = (slots: readonly EnchantSlotConfig[]): readonly EnchantSlotConfig[] =>
  slots;

/** What kind of consumable an item is, as the game's own subclasses group them. */
export type ConsumableKind = 'potion' | 'elixir' | 'flask' | 'food' | 'weapon' | 'other';

/** One consumable: what it is, and the item a raider brought. */
export interface ConsumableConfig {
  kind: ConsumableKind;
  item: string;
}

/** For a version's consumables file: checks its type, nothing else. */
export const defineConsumables = (
  spells: Readonly<Record<number, ConsumableConfig>>,
): Readonly<Record<number, ConsumableConfig>> => spells;

/**
 * What the version's own game data says, for reading a combat log. Every field here is
 * **generated** from the game's data tables (`scripts/forever-game-data.mjs`), not written by
 * hand: a log names nothing, it gives ids, and these turn the ids back into enchants and
 * consumables. A version without this can still be audited from the armory; it just cannot have a
 * raid log read for it.
 */
export interface GameDataConfig {
  /** Enchantment id to the text the armory shows, so `enchants.ts` can stay written in names. */
  enchantNames: Readonly<Record<number, string>>;
  /** The spell a consumable item puts on you, to what it is. A class buff is simply not in here. */
  consumables: Readonly<Record<number, ConsumableConfig>>;
  /** Every "Well Fed" aura: eating applies one of these, never the food's own spell. */
  wellFed: ReadonlySet<number>;
  /** Off-hand items that take no enchant, so a caster's held item is not counted as bare. */
  heldInOffHand: ReadonlySet<number>;
}

/** How a raid's name or alias is compared: "Onyxia's Lair" and "onyxias-lair" are the same. */
export const raidKey = (text: string): string =>
  text
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The roles a specialization can play; the same names the roster shows. */
export const GAME_ROLES = ['Tank', 'Healer', 'Melee DPS', 'Ranged DPS'] as const;
export type GameRole = (typeof GAME_ROLES)[number];

/** A specialization of a class. Still being defined: what is here is what is known so far. */
export interface SpecializationConfig {
  roles: readonly GameRole[];
  raidBuffs?: readonly string[];
  groupBuffs?: readonly string[];
}

export interface ClassConfig {
  /**
   * The class colour as `#RRGGBB` (Paladin pink, Druid orange, ...). Sign-ups show it in place of
   * the class name: as a dot emoji in Discord, and on the website. Left out, a neutral grey.
   */
  color?: string;
  /** By name. Empty until a version defines them. */
  specializations: Readonly<Record<string, SpecializationConfig>>;
}

/** A race, and the classes it can be (each one must be a key of the game's `classes`). */
export interface RaceConfig<C extends string = string> {
  classes: readonly C[];
}

export interface FactionConfig<C extends string = string> {
  /** By name. */
  races: Readonly<Record<string, RaceConfig<C>>>;
}

/**
 * A server a guild can be on. `ruleSet` is the gameplay rules it enforces, not the server's name:
 * several servers could share one (e.g. two PvE servers both `'Normal'`), and features can gate
 * on it instead of hard-coding server names (bios need `'RP'` or `'RP-PVP'`, say).
 */
export interface ServerConfig {
  ruleSet: string;
  /**
   * What Blizzard's armory calls its rule set, when not `ruleSet` itself (compared ignoring case):
   * `'Roleplay'` for `'RP'`. "Verify with Battle.net" reads the player's characters on it, and it
   * is also the realm's own name on Warcraft Logs (`logsLink`'s `{ruleset}`).
   */
  armoryRuleset?: string;
}

export interface GameConfig<C extends string = string> {
  /** The name of the version, as guilds store it ("Forever"). Unique across versions. */
  gameVersion: string;
  /**
   * Characters of this version have a last name, written `Name-Lastname` and at least 2 letters
   * like the first name. When it is not there (or false) the version has no last names: the forms
   * do not show the field.
   */
  requiresLastName?: boolean;
  /**
   * Where a character's armory page is, as a link with placeholders: `{name}` (the character's
   * name), `{lastName}`, `{region}` (`eu`, `us`: the guild's region) and `{server}` (the guild's
   * server, lower case with hyphens). Left out, characters have no armory link. The roster tags
   * (`roster[i].armoryLink`) use it.
   */
  armoryLink?: string;
  /**
   * The version's armory doesn't exist yet: `armoryLink` is only a stand-in. The roster's "Open in
   * armory" then says the feature isn't there yet instead of opening a wrong page. Remove it once
   * the real armory is live.
   */
  armoryPending?: boolean;
  /**
   * Where a character's Warcraft Logs page is, as a link with placeholders: `{region}`,
   * `{ruleset}` (the realm as the armory and Warcraft Logs name it: `RP` is `roleplay`),
   * `{fullName}` (the first and last name in one segment, `shivan%20darkwhisp`), and
   * `{name}`/`{lastName}`/`{server}` as `armoryLink` takes them. Left out, characters have no logs
   * link and the character page's **Logs** says the feature isn't there yet.
   */
  logsLink?: string;
  /**
   * The Battle.net API namespace of the version's characters, `{region}` standing for the guild's
   * region in lower case (`profile-forever-{region}` is `profile-forever-eu`). "Load from armory"
   * looks a character up there by its name and last name (`/profile/wow/character/shivan-darkwhisp`:
   * no realm). Left out, the version has no armory lookup.
   */
  armoryNamespace?: string;
  /**
   * The version's path on Wowhead, for links to recipes and items (`forever` makes
   * https://www.wowhead.com/forever/spell=20034). Left out: links to Wowhead's Classic pages.
   */
  wowheadPath?: string;
  /**
   * The paladin blessings this version has, in the order the raid setup's Pally Power config offers
   * them. Left out means all of them; Forever has no Blessing of Salvation, so it lists the rest.
   * A blessing a version doesn't list isn't offered when setting a config (one already set stays,
   * so changing this never strands a config that has it). The addon itself takes all of them: the
   * numbers it sends are PallyPower's, and the same addon runs on servers that have Salvation.
   */
  paladinBlessings?: readonly PaladinBlessing[];
  /**
   * The version's raids, so an event's free-text location (or its name) can be read as one: the
   * raid setup's buff plan picks the resistance auras by it. Left out: no raid is known.
   */
  raids?: readonly RaidConfig[];
  /**
   * The slots a raider is expected to have enchanted, and which enchants count as good, for the
   * enchant audit. One file each in `src/game/<version>/enchants.ts` (`defineEnchants`). Left out:
   * the version has no enchant audit.
   */
  enchants?: readonly EnchantSlotConfig[];
  /**
   * The version's own game data, generated from its data tables, for reading a raid's combat log.
   * Left out: the version's logs cannot be audited, only its armory.
   */
  gameData?: GameDataConfig;
  /**
   * Who removes each kind of debuff (curse, poison, disease, magic), best first, for the raids'
   * `cures` scripts: classes, or a class as a role ("Druid" as RANGED_DPS for a Boomkin). Left
   * out: nobody, and those scripts say so.
   */
  cures?: Cures;
  /** A kind of debuff a totem removes for its group, before anyone is asked to (`cures` scripts). */
  cureTotems?: CureTotems;
  /** Who interrupts, best first, for the raids' `interrupts` scripts. Left out: nobody. */
  interrupts?: readonly Who[];
  /**
   * The totems a shaman drops for the whole raid, one owner each, for the setup's Autosort's
   * Totems assignment (`raid-scripts/totems.ts`), in the order they are handed out. Left out: no
   * Totems assignment.
   */
  raidTotems?: readonly RaidTotem[];
  /**
   * The servers a guild of this version can be on, per region (the regions of `config/regions.ts`),
   * by name, each with its rule set. A region with no entry is not available for this version.
   */
  allowedServers: Readonly<Partial<Record<RegionId, Readonly<Record<string, ServerConfig>>>>>;
  /** Every class of the game, by name. */
  classes: Readonly<Record<C, ClassConfig>>;
  /** By name ("Alliance", "Horde"). */
  factions: Readonly<Record<string, FactionConfig<C>>>;
}

/**
 * Writes a version's config with the classes checked: a race can only list classes that are keys
 * of `classes` (a typo is a compile error). The class names are taken from `classes` alone.
 */
export const defineGame = <const C extends string>(
  config: Omit<GameConfig<C>, 'factions'> & {
    factions: Readonly<Record<string, FactionConfig<NoInfer<C>>>>;
  },
): GameConfig<C> => config;

/**
 * Checks a config that was loaded at run time (what `defineGame` cannot see: the files are found
 * by scanning directories). Returns what is wrong, empty when it is fine.
 */
export function gameConfigProblems(config: unknown): string[] {
  const problems: string[] = [];
  const game = config as Partial<GameConfig> | null;
  if (!game || typeof game !== 'object') return ['it does not export a config object'];

  if (typeof game.gameVersion !== 'string' || game.gameVersion.trim() === '') {
    problems.push('gameVersion must be a name');
  }
  if (game.armoryPending !== undefined && typeof game.armoryPending !== 'boolean') {
    problems.push('armoryPending must be true or false (or left out)');
  }
  if (
    game.armoryNamespace !== undefined &&
    (typeof game.armoryNamespace !== 'string' ||
      !/^[a-z0-9-]*(\{region\}[a-z0-9-]*)?$/.test(game.armoryNamespace))
  ) {
    problems.push('armoryNamespace must be lower case letters, digits and hyphens, with {region}');
  }
  if (game.requiresLastName !== undefined && typeof game.requiresLastName !== 'boolean') {
    problems.push('requiresLastName must be true or false (or left out)');
  }

  if (
    game.armoryLink !== undefined &&
    (typeof game.armoryLink !== 'string' || !/^https:\/\/\S+$/.test(game.armoryLink))
  ) {
    problems.push(
      'armoryLink must be an https link (with {name}, {region}, {server} placeholders)',
    );
  }

  if (game.paladinBlessings !== undefined) {
    const blessings = game.paladinBlessings;
    if (!Array.isArray(blessings) || blessings.length === 0) {
      problems.push(`paladinBlessings must be a list of ${PALADIN_BLESSINGS.join(', ')}`);
    } else {
      for (const blessing of blessings) {
        if (!(PALADIN_BLESSINGS as readonly unknown[]).includes(blessing)) {
          problems.push(
            `paladinBlessings has "${String(blessing)}", which is not a blessing (${PALADIN_BLESSINGS.join(', ')})`,
          );
        }
      }
      if (new Set(blessings).size !== blessings.length) {
        problems.push('paladinBlessings lists the same blessing twice');
      }
    }
  }

  if (game.raids !== undefined) problems.push(...raidProblems(game.raids));
  if (game.cures !== undefined) problems.push(...cureProblems(game.cures, game.classes));
  if (game.cureTotems !== undefined) {
    problems.push(...cureTotemProblems(game.cureTotems, game.classes));
  }
  if (game.interrupts !== undefined) {
    problems.push(...whoProblems(game.interrupts, game.classes, 'interrupts'));
  }
  if (game.raidTotems !== undefined) problems.push(...raidTotemProblems(game.raidTotems));
  if (game.raids !== undefined && Array.isArray(game.raids)) {
    problems.push(...taskClassProblems(game.raids, game.classes));
  }

  if (
    game.logsLink !== undefined &&
    (typeof game.logsLink !== 'string' || !/^https:\/\/\S+$/.test(game.logsLink))
  ) {
    problems.push(
      'logsLink must be an https link (with {region}, {ruleset}, {fullName} placeholders)',
    );
  }

  const servers = game.allowedServers;
  if (!servers || typeof servers !== 'object') {
    problems.push('allowedServers is missing');
  } else {
    for (const [region, byName] of Object.entries(servers)) {
      if (!Object.hasOwn(REGIONS, region)) {
        problems.push(
          `allowedServers has "${region}", which is not a region (${Object.keys(REGIONS).join(', ')})`,
        );
      }
      if (!byName || typeof byName !== 'object' || Object.keys(byName).length === 0) {
        problems.push(`allowedServers.${region} must have at least one server`);
        continue;
      }
      for (const [server, serverConfig] of Object.entries(byName as Record<string, unknown>)) {
        const ruleSet = (serverConfig as ServerConfig | undefined)?.ruleSet;
        if (typeof ruleSet !== 'string' || ruleSet === '') {
          problems.push(`allowedServers.${region}.${server}.ruleSet must be a non-empty string`);
        }
        const armoryRuleset = (serverConfig as ServerConfig | undefined)?.armoryRuleset;
        if (armoryRuleset !== undefined && (typeof armoryRuleset !== 'string' || !armoryRuleset)) {
          problems.push(
            `allowedServers.${region}.${server}.armoryRuleset must be a non-empty string`,
          );
        }
      }
    }
    if (Object.keys(servers).length === 0)
      problems.push('allowedServers needs at least one region');
  }

  const classes = game.classes;
  const classNames = classes && typeof classes === 'object' ? Object.keys(classes) : [];
  if (classNames.length === 0) problems.push('classes needs at least one class');
  for (const [name, entry] of Object.entries(classes ?? {})) {
    const color = (entry as ClassConfig | undefined)?.color;
    if (color !== undefined && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))) {
      problems.push(`classes.${name}.color must be a colour like #FF7C0A`);
    }
    const specializations = (entry as ClassConfig | undefined)?.specializations;
    if (!specializations || typeof specializations !== 'object') {
      problems.push(`classes.${name}.specializations is missing (use {} when there are none yet)`);
      continue;
    }
    for (const [spec, details] of Object.entries(specializations)) {
      const roles = (details as SpecializationConfig | undefined)?.roles;
      if (
        !Array.isArray(roles) ||
        roles.length === 0 ||
        roles.some((r: unknown) => !(GAME_ROLES as readonly unknown[]).includes(r))
      ) {
        problems.push(
          `classes.${name}.specializations.${spec}.roles must list ${GAME_ROLES.join(', ')}`,
        );
      }
    }
  }

  const factions = game.factions;
  if (!factions || typeof factions !== 'object' || Object.keys(factions).length === 0) {
    problems.push('factions needs at least one faction');
  }
  for (const [faction, factionConfig] of Object.entries(factions ?? {})) {
    const races = (factionConfig as FactionConfig | undefined)?.races;
    if (!races || typeof races !== 'object' || Object.keys(races).length === 0) {
      problems.push(`factions.${faction}.races needs at least one race`);
      continue;
    }
    for (const [race, raceConfig] of Object.entries(races)) {
      const list = raceConfig?.classes;
      if (!Array.isArray(list) || list.length === 0) {
        problems.push(`${faction} ${race} needs at least one class`);
        continue;
      }
      for (const className of list) {
        if (!classNames.includes(className as string)) {
          problems.push(
            `${faction} ${race} lists the class "${className}", which is not in classes`,
          );
        }
      }
      if (new Set(list).size !== list.length)
        problems.push(`${faction} ${race} lists a class twice`);
    }
  }
  return problems;
}

/** What is wrong with a version's `raids`: each needs a name, and no two may be called the same. */
function raidProblems(raids: unknown): string[] {
  if (!Array.isArray(raids)) return ['raids must be a list'];
  const problems: string[] = [];
  const named = new Map<string, string>();
  raids.forEach((value: unknown, i) => {
    const raid = value as Partial<RaidConfig> | null;
    if (!raid || typeof raid !== 'object' || typeof raid.name !== 'string' || !raidKey(raid.name)) {
      problems.push(`raid ${i + 1} must have a name`);
      return;
    }
    const { name, aliases, resistances } = raid;
    if (
      aliases !== undefined &&
      (!Array.isArray(aliases) ||
        aliases.some((alias) => typeof alias !== 'string' || !raidKey(alias)))
    ) {
      problems.push(`${name}: aliases must be a list of names`);
    } else {
      for (const word of [name, ...((aliases ?? []) as readonly string[])]) {
        const other = named.get(raidKey(word));
        if (other !== undefined) problems.push(`${name}: "${word}" also names ${other}`);
        named.set(raidKey(word), name);
      }
    }
    if (resistances !== undefined) {
      if (
        !Array.isArray(resistances) ||
        resistances.some((school) => !(RESISTANCE_SCHOOLS as readonly unknown[]).includes(school))
      ) {
        problems.push(`${name}: resistances must be a list of ${RESISTANCE_SCHOOLS.join(', ')}`);
      } else if (new Set(resistances).size !== resistances.length) {
        problems.push(`${name}: resistances lists the same school twice`);
      }
    }
    problems.push(...assignmentProblems(raid.assignments, name));
    const { bosses } = raid;
    if (bosses === undefined) return;
    if (!Array.isArray(bosses)) {
      problems.push(`${name}: bosses must be a list`);
      return;
    }
    const bossNames = new Set<string>();
    bosses.forEach((boss: Partial<BossConfig> | null, j) => {
      if (
        !boss ||
        typeof boss !== 'object' ||
        typeof boss.name !== 'string' ||
        !raidKey(boss.name)
      ) {
        problems.push(`${name}: boss ${j + 1} must have a name`);
        return;
      }
      if (bossNames.has(raidKey(boss.name))) problems.push(`${name}: ${boss.name} is there twice`);
      bossNames.add(raidKey(boss.name));
      if (boss.marker !== undefined && !isMarker(boss.marker)) {
        problems.push(`${name}, ${boss.name}: marker must be one of ${MARKERS.join(', ')}`);
      }
      problems.push(...assignmentProblems(boss.assignments, `${name}, ${boss.name}`));
      problems.push(...strategyProblems(boss.strategies, `${name}, ${boss.name}`));
    });
    const { assign } = raid;
    if (assign !== undefined) {
      if (!Array.isArray(assign) || !assign.every((boss) => typeof boss === 'string')) {
        problems.push(`${name}: assign must be a list of its bosses' names`);
      } else {
        const seen = new Set<string>();
        for (const boss of assign) {
          if (!bossNames.has(raidKey(boss)))
            problems.push(`${name}: assign names ${boss}, not one of its bosses`);
          if (seen.has(raidKey(boss))) problems.push(`${name}: assign names ${boss} twice`);
          seen.add(raidKey(boss));
        }
      }
    }
  });
  return problems;
}

/** What is wrong with a boss's ways of being fought: each wants its own name and assignments. */
function strategyProblems(strategies: unknown, where: string): string[] {
  if (strategies === undefined) return [];
  if (!Array.isArray(strategies) || strategies.length === 0) {
    return [`${where}: strategies must be a list of ways to fight it`];
  }
  const problems: string[] = [];
  const named = new Set<string>();
  (strategies as (Partial<BossStrategy> | null)[]).forEach((strategy, i) => {
    if (!strategy || typeof strategy !== 'object' || typeof strategy.name !== 'string') {
      problems.push(`${where}: strategy ${i + 1} must have a name`);
      return;
    }
    const key = strategy.name.trim().toLowerCase();
    if (key === '') problems.push(`${where}: strategy ${i + 1} must have a name`);
    else if (named.has(key)) problems.push(`${where}: strategy "${strategy.name}" is there twice`);
    named.add(key);
    if (!Array.isArray(strategy.assignments) || strategy.assignments.length === 0) {
      problems.push(`${where}, ${strategy.name}: a strategy must assign something`);
      return;
    }
    problems.push(...assignmentProblems(strategy.assignments, `${where}, ${strategy.name}`));
  });
  return problems;
}

/** What is wrong with a raid's or a boss's `assignments` (each a base script and its options). */
function assignmentProblems(assignments: unknown, where: string): string[] {
  if (assignments === undefined) return [];
  if (!Array.isArray(assignments)) return [`${where}: assignments must be a list`];
  return assignments.flatMap((use) =>
    scriptUseProblems(use).map((problem) => `${where}: ${problem}`),
  );
}

const classNames = (classes: unknown): string[] =>
  classes && typeof classes === 'object' ? Object.keys(classes) : [];

/** What is wrong with a list of who does a job: classes, or a class with a role. */
function whoProblems(list: unknown, classes: unknown, where: string): string[] {
  if (!Array.isArray(list)) return [`${where} must be a list of classes, or a class with a role`];
  const known = classNames(classes);
  return list.flatMap((who: unknown): string[] => {
    const entry =
      typeof who === 'string'
        ? { class: who }
        : (who as Partial<{ class: unknown; role: unknown }>);
    if (!entry || typeof entry !== 'object' || typeof entry.class !== 'string') {
      return [`${where}: each must be a class, or a class with a role`];
    }
    return [
      ...(known.includes(entry.class)
        ? []
        : [`${where} names "${entry.class}", which is not a class`]),
      ...(typeof who === 'string' || ROLES.includes(entry.role as never)
        ? []
        : [`${where}: ${entry.class}'s role must be one of ${ROLES.join(', ')}`]),
    ];
  });
}

/** What is wrong with a version's `cures`: kinds of debuff, each with who removes it. */
function cureProblems(cures: unknown, classes: unknown): string[] {
  if (!cures || typeof cures !== 'object' || Array.isArray(cures)) {
    return ['cures must say, per kind of debuff, who removes it'];
  }
  return Object.entries(cures).flatMap(([type, removers]: [string, unknown]) =>
    (CURE_TYPES as readonly string[]).includes(type)
      ? whoProblems(removers, classes, `cures: ${type}`)
      : [`cures: "${type}" is not one of ${CURE_TYPES.join(', ')}`],
  );
}

/** What is wrong with a version's `cureTotems`: kinds of debuff, each a class and its totem. */
function cureTotemProblems(totems: unknown, classes: unknown): string[] {
  if (!totems || typeof totems !== 'object' || Array.isArray(totems)) {
    return ['cureTotems must say, per kind of debuff, which class drops which totem'];
  }
  const known = classNames(classes);
  return Object.entries(totems).flatMap(([type, value]: [string, unknown]) => {
    if (!(CURE_TYPES as readonly string[]).includes(type)) {
      return [`cureTotems: "${type}" is not one of ${CURE_TYPES.join(', ')}`];
    }
    const totem = value as Partial<{ class: unknown; totem: unknown }> | null;
    if (!totem || typeof totem.totem !== 'string' || totem.totem.trim() === '') {
      return [`cureTotems: ${type} must name its totem`];
    }
    return typeof totem.class === 'string' && known.includes(totem.class)
      ? []
      : [`cureTotems: ${type}'s class must be a class`];
  });
}

export const TOTEM_ELEMENTS = ['Earth', 'Fire', 'Water', 'Air'] as const;
export type TotemElement = (typeof TOTEM_ELEMENTS)[number];

/** A totem that reaches the whole raid, and its element: a shaman drops one totem per element. */
export interface RaidTotem {
  totem: string;
  element: TotemElement;
}

/** What is wrong with a version's `raidTotems`: a list of totems, each named, with its element. */
function raidTotemProblems(totems: unknown): string[] {
  if (!Array.isArray(totems)) return ['raidTotems must be a list of totems'];
  const problems = totems.flatMap((value: unknown, i) => {
    const totem = value as Partial<{ totem: unknown; element: unknown }> | null;
    if (!totem || typeof totem.totem !== 'string' || totem.totem.trim() === '') {
      return [`raidTotems: totem ${i + 1} must have a name`];
    }
    return (TOTEM_ELEMENTS as readonly unknown[]).includes(totem.element)
      ? []
      : [`raidTotems: ${totem.totem}'s element must be one of ${TOTEM_ELEMENTS.join(', ')}`];
  });
  const names = totems.map((totem: { totem?: unknown }) => totem?.totem);
  if (new Set(names).size !== names.length) problems.push('raidTotems lists a totem twice');
  return problems;
}

/** A raid's `task` scripts may only name the version's classes. */
function taskClassProblems(raids: readonly unknown[], classes: unknown): string[] {
  const known = classNames(classes);
  return raids.flatMap((value) => {
    const raid = value as Partial<RaidConfig> | null;
    if (!raid || typeof raid !== 'object') return [];
    const listed = (value: unknown): readonly ScriptUse[] =>
      Array.isArray(value) ? (value as ScriptUse[]) : [];
    const uses = [
      ...listed(raid.assignments),
      ...(Array.isArray(raid.bosses)
        ? (raid.bosses as (BossConfig | null)[]).flatMap((boss) => [
            ...listed(boss?.assignments),
            ...(boss?.strategies ?? []).flatMap((strategy) => listed(strategy.assignments)),
          ])
        : []),
    ];
    return uses.flatMap((use): string[] =>
      use?.script === 'task' && Array.isArray(use.classes)
        ? use.classes
            .filter((name: unknown) => typeof name === 'string' && !known.includes(name))
            .map(
              (name: string) => `${String(raid.name)}: task names "${name}", which is not a class`,
            )
        : [],
    );
  });
}
