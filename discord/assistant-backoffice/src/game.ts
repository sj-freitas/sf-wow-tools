import { createContext, useContext } from 'react';
import { ROLE_LABELS, type Faction, type GameConfig, type Role } from './types';

/** The game versions the API knows, provided once for every form that needs them. */
export const GamesContext = createContext<GameConfig[]>([]);
/** Blizzard's armory, for "Load from armory" (null when it is not set up on the server). */
export const ArmoryContext = createContext<{ description: string } | null>(null);
export const useArmory = (): { description: string } | null => useContext(ArmoryContext);

export const useGames = (): GameConfig[] => useContext(GamesContext);

export const gameOf = (games: readonly GameConfig[], gameVersion: string): GameConfig | undefined =>
  games.find((game) => game.gameVersion === gameVersion);

/** Characters must have a last name in this version. */
export const requiresLastName = (games: readonly GameConfig[], gameVersion: string): boolean =>
  gameOf(games, gameVersion)?.requiresLastName ?? false;

/** The factions of a version as the API stores them (ALLIANCE, HORDE) with their names. */
export const factionsOf = (game: GameConfig | undefined): { id: Faction; label: string }[] =>
  Object.keys(game?.factions ?? {}).map((label) => ({
    id: label.toUpperCase() as Faction,
    label,
  }));

/**
 * The roles a class can play in a version: those of its specializations. Empty when the version does
 * not define any for the class yet, which means nothing is known and every role is allowed.
 */
export function rolesOfClass(game: GameConfig | undefined, className: string): Role[] {
  const specializations = Object.values(game?.classes[className]?.specializations ?? {});
  const names = new Set(specializations.flatMap((spec) => spec.roles));
  return (Object.keys(ROLE_LABELS) as Role[]).filter((role) => names.has(ROLE_LABELS[role]));
}

/**
 * A class's first role: its first specialization's first, in the version's config order (what the
 * API assumes when the armory gives no talents). Null when the version lists none for the class.
 */
export function firstRoleOfClass(game: GameConfig | undefined, className: string): Role | null {
  const [first] = Object.values(game?.classes[className]?.specializations ?? {});
  const label = first?.roles[0];
  return (Object.keys(ROLE_LABELS) as Role[]).find((role) => ROLE_LABELS[role] === label) ?? null;
}

/** Every class of a version, by name. */
export const classNamesOf = (game: GameConfig | undefined): string[] =>
  Object.keys(game?.classes ?? {});

/** The servers a guild of a version can be on in a region, by name. */
export const serversFor = (game: GameConfig | undefined, region: string): string[] =>
  Object.keys(game?.allowedServers[region] ?? {});

/** The regions (ids) a version is available in. */
export const regionsOf = (game: GameConfig | undefined): string[] =>
  Object.keys(game?.allowedServers ?? {});

/** The races of a version's faction, with the classes each can be. */
export function racesOf(
  game: GameConfig | undefined,
  faction: Faction,
): { race: string; classes: string[] }[] {
  const entry = Object.entries(game?.factions ?? {}).find(
    ([name]) => name.toUpperCase() === faction,
  );
  return Object.entries(entry?.[1].races ?? {}).map(([race, { classes }]) => ({ race, classes }));
}

const slug = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/**
 * A part of a character's name as the armory addresses it: lower case, accents kept and encoded
 * (`Zoë` is `zo%C3%AB`). The same as the API's `armoryNamePart`.
 */
const armoryNamePart = (part: string): string =>
  encodeURIComponent(part.trim().normalize('NFC').toLowerCase());

/**
 * A character's armory page, from the version's `armoryLink` template (the same as the API's
 * `armoryLinkFor`); null when the version has none, or its armory doesn't exist yet
 * (`armoryPending`).
 */
export function armoryLinkFor(
  game: GameConfig | undefined,
  values: { name: string; lastName: string; region: string; server: string },
): string | null {
  if (!game?.armoryLink || game.armoryPending) return null;
  const replacements: Record<string, string> = {
    name: armoryNamePart(values.name),
    lastName: armoryNamePart(values.lastName),
    region: slug(values.region),
    server: slug(values.server),
  };
  return game.armoryLink.replace(
    /\{(name|lastName|region|server)\}/g,
    (_match, key: string) => replacements[key],
  );
}
