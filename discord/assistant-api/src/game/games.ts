import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Faction } from '@prisma/client';
import type { RegionId } from '../config/regions';
import { readClassIcons, readMarkerIcons, readRoleIcons, type ClassIcon } from './class-icons';
import {
  GAME_ROLES,
  gameConfigProblems,
  type GameConfig,
  type GameRole,
  type ServerConfig,
} from './game-config';
import { readMaps, type FightMapFile } from './maps';

/**
 * The versions of the game, found by looking at the directories next to this file: every
 * `src/game/<version>/` with a `config.ts` (a `config.js` once built) that default-exports a game
 * config is a version. Adding a version is adding a directory; nothing else lists them.
 */
export function loadGames(root: string = __dirname): GameConfig[] {
  const games: GameConfig[] = [];
  const directories = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const directory of directories) {
    // Only a directory with a config is a version; others may hold shared code.
    if (!['config.ts', 'config.js'].some((file) => existsSync(join(root, directory, file)))) {
      continue;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loaded = require(join(root, directory, 'config')) as { default?: unknown };
    const problems = gameConfigProblems(loaded.default);
    if (problems.length > 0) {
      throw new Error(`The game config in "${directory}" is not valid: ${problems.join('; ')}.`);
    }
    const game = loaded.default as GameConfig;
    if (games.some((other) => other.gameVersion === game.gameVersion)) {
      throw new Error(
        `Two game configs are for "${game.gameVersion}" ("${directory}" is the second).`,
      );
    }
    const { icons, problems: classIconProblems } = readClassIcons(
      join(root, directory),
      Object.keys(game.classes),
    );
    const { icons: markers, problems: markerProblems } = readMarkerIcons(join(root, directory));
    const { icons: roles, problems: roleProblems } = readRoleIcons(join(root, directory));
    const { maps, problems: mapProblems } = readMaps(join(root, directory));
    const iconProblems = [...classIconProblems, ...markerProblems, ...roleProblems, ...mapProblems];
    if (iconProblems.length > 0) {
      throw new Error(
        `The class icons of "${directory}" are not valid: ${iconProblems.join('; ')}.`,
      );
    }
    const missing = mapsWanted(game).filter((name) => !maps.has(name));
    if (missing.length > 0) {
      throw new Error(
        `The raids of "${directory}" want maps it hasn't: ${missing.join(', ')} (in maps/).`,
      );
    }
    classIconsByGame.set(game, icons);
    markerIconsByGame.set(game, markers);
    roleIconsByGame.set(game, roles);
    mapsByGame.set(game, maps);
    games.push(game);
  }
  if (games.length === 0) throw new Error(`No game config was found in ${root}.`);
  return games;
}

/** Every fight map a version's raids ask for by name, so a missing one is caught at start-up. */
const mapsWanted = (game: GameConfig): string[] => [
  ...new Set(
    (game.raids ?? []).flatMap((raid) =>
      [
        ...(raid.assignments ?? []),
        ...(raid.bosses ?? []).flatMap((boss) => [
          ...(boss.assignments ?? []),
          ...(boss.strategies ?? []).flatMap((strategy) => strategy.assignments),
        ]),
      ]
        .filter((use) => use.script === 'map')
        .flatMap((use) => (use.script === 'map' ? [use.image, use.imageWithout?.image] : []))
        .filter((image): image is string => image !== undefined),
    ),
  ),
];

/** Each loaded version's class icons (see class-icons.ts), kept out of the config itself. */
const classIconsByGame = new WeakMap<GameConfig, Map<string, ClassIcon>>();
const markerIconsByGame = new WeakMap<GameConfig, Map<string, ClassIcon>>();
const roleIconsByGame = new WeakMap<GameConfig, Map<string, ClassIcon>>();
const mapsByGame = new WeakMap<GameConfig, Map<string, FightMapFile>>();

let loaded: GameConfig[] | null = null;

/** Every version of the game, loaded once. */
export const games = (): readonly GameConfig[] => (loaded ??= loadGames());

export const gameVersions = (): string[] => games().map((game) => game.gameVersion);

export const getGame = (gameVersion: string): GameConfig | undefined =>
  games().find((game) => game.gameVersion === gameVersion);

/** A class's icon file, if its version has one (`src/game/<version>/class-icons/<Class>.png`). */
export function classIcon(gameVersion: string, className: string): ClassIcon | null {
  const game = gameAnyCase(gameVersion);
  return (game && classIconsByGame.get(game)?.get(className)) ?? null;
}

/** A raid marker's icon (`Skull`, ...), if its version has one (`raid-markers/<Marker>.png`). */
export function markerIcon(gameVersion: string, marker: string): ClassIcon | null {
  const game = gameAnyCase(gameVersion);
  return (game && markerIconsByGame.get(game)?.get(marker)) ?? null;
}

/** A role's icon (`Tank`, `Healer`, `Melee`, `Ranged`, `Leader`), if its version has one. */
export function roleIcon(gameVersion: string, role: string): ClassIcon | null {
  const game = gameAnyCase(gameVersion);
  return (game && roleIconsByGame.get(game)?.get(role)) ?? null;
}

/** A version's fight map by file name (`src/game/<version>/maps/council-of-thorns.png`). */
export function fightMapFile(gameVersion: string, name: string): FightMapFile | null {
  const game = gameAnyCase(gameVersion);
  return (game && mapsByGame.get(game)?.get(name)) ?? null;
}

/** Any casing: the website may only have the version from an address (`forever`). */
const gameAnyCase = (gameVersion: string): GameConfig | undefined =>
  games().find((g) => g.gameVersion.toLowerCase() === gameVersion.toLowerCase());

export const isGameVersion = (value: unknown): value is string =>
  typeof value === 'string' && getGame(value) !== undefined;

/** The classes of a version (empty for an unknown one). */
export const classesOf = (gameVersion: string): string[] =>
  Object.keys(getGame(gameVersion)?.classes ?? {});

/**
 * The roles a class can play in a version: those of its specializations. Empty when the version
 * has not defined any specialization for the class yet (or does not have the class), which means
 * nothing is known and every role is allowed.
 */
export function rolesOfClass(gameVersion: string, characterClass: string): GameRole[] {
  const specializations = getGame(gameVersion)?.classes[characterClass]?.specializations ?? {};
  const roles = new Set(Object.values(specializations).flatMap((spec) => spec.roles));
  return GAME_ROLES.filter((role) => roles.has(role));
}

/** Whether any version of the game has this class. */
export const isWowClass = (value: string): boolean =>
  games().some((game) => Object.hasOwn(game.classes, value));

/** Whether any version of the game has this race, in any faction. */
export const isWowRace = (value: string): boolean =>
  games().some((game) =>
    Object.values(game.factions).some((faction) => Object.hasOwn(faction.races, value)),
  );

/** A race of a version's faction, and the classes it can be. */
export interface RaceOption {
  race: string;
  classes: string[];
}

/**
 * The races of a version's faction, with the classes each can be (empty for a version or faction
 * we know nothing of, which means nothing is restricted).
 */
export function racesOf(gameVersion: string, faction: Faction): RaceOption[] {
  const factions = getGame(gameVersion)?.factions ?? {};
  const entry = Object.entries(factions).find(([name]) => name.toUpperCase() === faction);
  return Object.entries(entry?.[1].races ?? {}).map(([race, { classes }]) => ({
    race,
    classes: [...classes],
  }));
}

/** Whether a race exists in the guild's faction for this version (a version/faction we know nothing of accepts any). */
export const raceInFaction = (gameVersion: string, faction: Faction, race: string): boolean => {
  const races = racesOf(gameVersion, faction);
  return races.length === 0 || races.some((entry) => entry.race === race);
};

/**
 * The classes a race can be, in this version's faction; null when we know nothing of the version
 * or faction (so any class fits).
 */
export function classesOfRace(
  gameVersion: string,
  faction: Faction,
  race: string,
): string[] | null {
  const races = racesOf(gameVersion, faction);
  if (races.length === 0) return null;
  return races.find((entry) => entry.race === race)?.classes ?? [];
}

/** The servers a guild of this version can be on in a region (empty when it is not available there). */
export const serversOf = (gameVersion: string, region: RegionId): readonly string[] =>
  Object.keys(getGame(gameVersion)?.allowedServers[region] ?? {});

/** A server, with the exact casing it is stored as (guilds, characters: `gameVersion`/`region`/`realm`). */
export interface ServerId {
  gameVersion: string;
  region: string;
  realm: string;
}

/**
 * Resolves a server from URL segments of any case (a character's page is addressed by its server,
 * lower case in the address, e.g. `/forever/eu/rp/characters/…`) to the exact casing it is stored
 * as. Undefined when no such server exists.
 */
export function resolveServer(
  urlVersion: string,
  urlRegion: string,
  urlRealm: string,
): ServerId | undefined {
  const gameVersion = gameVersions().find(
    (version) => version.toLowerCase() === urlVersion.toLowerCase(),
  );
  if (!gameVersion) return undefined;
  const allowedServers = getGame(gameVersion)?.allowedServers ?? {};
  const region = Object.keys(allowedServers).find(
    (id) => id.toLowerCase() === urlRegion.toLowerCase(),
  );
  if (!region) return undefined;
  const realm = serversOf(gameVersion, region as RegionId).find(
    (server) => server.toLowerCase() === urlRealm.toLowerCase(),
  );
  if (!realm) return undefined;
  return { gameVersion, region, realm };
}

/**
 * The rule set a server enforces (e.g. `'RP'`, `'PVP'`), or undefined if we don't know it. Takes
 * a plain region string (a guild's stored `region` is one, not always narrowed to `RegionId`).
 */
export const ruleSetOf = (
  gameVersion: string,
  region: string,
  server: string,
): string | undefined => {
  const byRegion: Record<string, Readonly<Record<string, ServerConfig>>> | undefined =
    getGame(gameVersion)?.allowedServers;
  return byRegion?.[region]?.[server]?.ruleSet;
};

/**
 * What Blizzard's armory calls a server's rule set ("Roleplay" for RP): its `armoryRuleset`, else
 * its `ruleSet`; undefined if we don't know the server. Warcraft Logs names a Forever realm the
 * same way, so a link template's `{ruleset}` is this.
 */
export const armoryRulesetOf = (
  gameVersion: string,
  region: string,
  server: string,
): string | undefined => {
  const byRegion: Record<string, Readonly<Record<string, ServerConfig>>> | undefined =
    getGame(gameVersion)?.allowedServers;
  const config = byRegion?.[region]?.[server];
  return config ? (config.armoryRuleset ?? config.ruleSet) : undefined;
};

/** The rule sets of roleplay servers: their guilds' characters get bios. */
export const RP_RULE_SETS: readonly string[] = ['RP', 'RP-PVP'];

/** Bios are an RP (roleplay) feature: only guilds on a roleplay server ('RP', 'RP-PVP') get them. */
export const supportsBios = (gameVersion: string, region: string, server: string): boolean =>
  RP_RULE_SETS.includes(ruleSetOf(gameVersion, region, server) ?? '');

/** Characters must have a last name (`Name-Lastname`) in this version. */
export const requiresLastName = (gameVersion: string): boolean =>
  getGame(gameVersion)?.requiresLastName ?? false;

/** Everything a character link template (`armoryLink`, `logsLink`) can fill in. */
export interface CharacterLinkValues {
  name: string;
  lastName: string;
  /** The guild's region id, like `EU`. */
  region: string;
  /** The guild's server, like `PVE`. */
  server: string;
}

const slug = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/** The version's armory namespace for a region (`EU` makes `profile-forever-eu`); null without one. */
export function armoryNamespaceFor(gameVersion: string, region: string): string | null {
  const template = getGame(gameVersion)?.armoryNamespace;
  return template ? template.replace('{region}', region.toLowerCase()) : null;
}

/**
 * A part of a character's name as Blizzard's armory addresses it, in its API and on its pages
 * alike: lower case, accents kept and encoded (Zoë Saldana and Zoë Saldaña are two characters;
 * `Zoë` is `zo%C3%AB`). The backoffice's `game.ts` writes links the same way.
 */
export const armoryNamePart = (part: string): string =>
  encodeURIComponent(part.trim().normalize('NFC').toLowerCase());

/**
 * A character as the armory addresses it (`/profile/wow/character/<this>` in its API,
 * `/armory/character/<this>` on its pages): the first name, then the last name after a dash when
 * the version has them (`zo%C3%AB-k%C3%A9res`). Forever has no realms: this is the whole address.
 */
export function armoryCharacterSlug(name: string, lastName: string): string {
  return [name, lastName]
    .filter((part, i) => i === 0 || part.trim())
    .map(armoryNamePart)
    .join('-');
}

/**
 * A character's whole name in one segment, as Warcraft Logs addresses it: the first name, a space
 * and the last name, written like an armory name part (lower case, accents kept and encoded), so
 * `Shivan Darkwhisp` is `shivan%20darkwhisp`. The first name alone is never the address.
 */
export function fullNamePart(name: string, lastName: string): string {
  return armoryNamePart(
    [name, lastName]
      .map((part) => part.trim())
      .filter((part, i) => i === 0 || part)
      .join(' '),
  );
}

/**
 * Fills a character link template (`armoryLink`, `logsLink`) for a character on a server of the
 * version. Each value is made safe for an address: `{name}` and `{lastName}` as these sites write
 * a name (`armoryNamePart`), `{fullName}` both of them in one segment (`shivan%20darkwhisp`),
 * `{region}` and `{server}` lower case with hyphens, and `{ruleset}` the server's rule set under
 * the name the armory and Warcraft Logs give it (`RP` is `roleplay`). Null when the template asks
 * for a `{ruleset}` and the server isn't one we know: better no link than a wrong one.
 */
function fillCharacterLink(
  gameVersion: string,
  template: string,
  values: CharacterLinkValues,
): string | null {
  const ruleset = armoryRulesetOf(gameVersion, values.region, values.server);
  const replacements: Record<string, string | undefined> = {
    name: armoryNamePart(values.name),
    lastName: armoryNamePart(values.lastName),
    fullName: fullNamePart(values.name, values.lastName),
    region: slug(values.region),
    server: slug(values.server),
    ruleset: ruleset === undefined ? undefined : slug(ruleset),
  };
  let missing = false;
  const link = template.replace(
    /\{(name|lastName|fullName|region|server|ruleset)\}/g,
    (_match, key: string) => {
      const value = replacements[key];
      if (value === undefined) missing = true;
      return value ?? '';
    },
  );
  return missing ? null : link;
}

/**
 * The armory page of a character in a version, from its `armoryLink` template
 * (`fillCharacterLink`); null when the version has none.
 */
export function armoryLinkFor(gameVersion: string, values: CharacterLinkValues): string | null {
  const template = getGame(gameVersion)?.armoryLink;
  return template ? fillCharacterLink(gameVersion, template, values) : null;
}

/**
 * The Warcraft Logs page of a character in a version, from its `logsLink` template
 * (`fillCharacterLink`); null when the version has no logs site.
 */
export function logsLinkFor(gameVersion: string, values: CharacterLinkValues): string | null {
  const template = getGame(gameVersion)?.logsLink;
  return template ? fillCharacterLink(gameVersion, template, values) : null;
}

/** As much of a stored character as the link helpers need (a `characters` row has all of it). */
export interface StoredCharacterName {
  gameVersion: string;
  region: string;
  realm: string;
  firstName: string;
  lastName: string;
}

/**
 * A stored character's armory page: from its own version, region, server and name
 * (`armoryLinkFor`). Null when its version has no armory, or not yet (`armoryPending`).
 */
export function characterArmoryLink(character: StoredCharacterName): string | null {
  if (getGame(character.gameVersion)?.armoryPending) return null;
  return armoryLinkFor(character.gameVersion, {
    name: character.firstName,
    lastName: character.lastName,
    region: character.region,
    server: character.realm,
  });
}

/**
 * A stored character's Warcraft Logs page: from its own version, region, server and name
 * (`logsLinkFor`). Null when its version has no logs site, or its server isn't one we know.
 */
export function characterLogsLink(character: StoredCharacterName): string | null {
  return logsLinkFor(character.gameVersion, {
    name: character.firstName,
    lastName: character.lastName,
    region: character.region,
    server: character.realm,
  });
}

export const lastNameRequiredMessage = (gameVersion: string): string =>
  `Characters in ${gameVersion} need a last name: use Name-Lastname (a dash between first and last name).`;
