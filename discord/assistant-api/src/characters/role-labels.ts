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
 * The roles a character plays in ONE guild: the ones that guild gave it
 * (`character_guild_memberships.roles`), or, when it has given none, the character's own
 * (`characters.roles`) — what it plays anywhere, and all a membership has until someone says
 * otherwise. Every reader of a guild's roster resolves the two this way, so the memberships that
 * have no roles of their own (all of them before this column existed) read exactly as before.
 *
 * A character can be one guild's tank and another's healer; an edit addressed to a guild writes
 * both its membership's roles and the character's own, so a guild that has said nothing still sees
 * what the character last became (`CharactersService.setGuildRoles`).
 */
export const rolesInGuild = (own: readonly Role[], inGuild: readonly Role[] | undefined): Role[] =>
  inGuild !== undefined && inGuild.length > 0 ? [...inGuild] : [...own];

/**
 * The main spec to read for a character: the one a guild gave it
 * (`character_guild_memberships.main_spec`) while the roles it plays there (`rolesInGuild`) still
 * cover it, and for a character that plays a single role that role, said or not — there is nothing
 * else it could main. `CharactersService.update` and `setGuildRoles` clear a stale one, yet roles
 * can also be written straight to the row (the armory sync does, when a class change drops a role),
 * so every reader checks instead of trusting what is stored.
 */
export const playableMainSpec = (roles: readonly Role[], mainSpec: Role | null): Role | null =>
  mainSpec !== null && roles.includes(mainSpec) ? mainSpec : roles.length === 1 ? roles[0] : null;
