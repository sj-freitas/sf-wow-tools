import type { Role } from '@prisma/client';
import type { GameRole } from '../game/game-config';

/** How a character role is written for people (the roster shows the same names). */
export const ROLE_LABELS: Record<Role, GameRole> = {
  TANK: 'Tank',
  HEALER: 'Healer',
  MELEE_DPS: 'Melee DPS',
  RANGED_DPS: 'Ranged DPS',
};

/** The role a label belongs to ("Melee DPS" -> MELEE_DPS); undefined for anything else. */
export const roleOfLabel = (label: string): Role | undefined =>
  (Object.keys(ROLE_LABELS) as Role[]).find((role) => ROLE_LABELS[role] === label);

/**
 * The main spec to read for a character: the one a guild gave it
 * (`character_guild_memberships.main_spec`) while its roles still cover it, and for a character
 * that plays a single role that role, said or not — there is nothing else it could main.
 * `CharactersService.update` clears a stale one, yet roles can also be written straight to the row
 * (the armory sync does, when a class change drops a role), so every reader checks instead of
 * trusting what is stored.
 */
export const playableMainSpec = (roles: readonly Role[], mainSpec: Role | null): Role | null =>
  mainSpec !== null && roles.includes(mainSpec) ? mainSpec : roles.length === 1 ? roles[0] : null;
