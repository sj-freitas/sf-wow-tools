import type { CharacterLogKind, Role } from '@prisma/client';
import { ROLE_LABELS } from './role-labels';

/** What a guild's Officers follow about a character, read before and after a change. */
export interface LoggedState {
  onRoster: boolean;
  name: string;
  class: string;
  race: string;
  faction: string;
  /** The roles it plays in the guild (`rolesInGuild`), and its main spec as the guild set it. */
  roles: Role[];
  mainSpec: Role | null;
  /** The names of the guild's attributes ("tags") it has. */
  tags: string[];
  /** Who plays it; null when no one has claimed it. */
  player: { id: string; name: string } | null;
}

/** One line of the log. */
export interface LogLine {
  kind: CharacterLogKind;
  text: string;
}

const ROLE_ORDER = Object.keys(ROLE_LABELS) as Role[];

const rolesText = (roles: readonly Role[]): string =>
  roles.length === 0
    ? 'none'
    : ROLE_ORDER.filter((role) => roles.includes(role))
        .map((role) => ROLE_LABELS[role])
        .join(', ');

const factionText = (faction: string): string => faction.charAt(0) + faction.slice(1).toLowerCase();

/**
 * What changed between two readings of a character in a guild, one line each, in the order they are
 * shown. `before` is null for a character that didn't exist; what it was made with is then not a
 * change, so only its place on the roster and its tags are told. Likewise the roles and main spec
 * of one that was not on the roster: they weren't this guild's.
 */
export function describeChanges(before: LoggedState | null, after: LoggedState): LogLine[] {
  const lines: LogLine[] = [];
  const add = (kind: CharacterLogKind, text: string) => void lines.push({ kind, text });
  const change = (kind: CharacterLogKind, what: string, from: string, to: string) => {
    if (from !== to) add(kind, `${what}: ${from} → ${to}`);
  };

  const wasOnRoster = before?.onRoster ?? false;
  if (!wasOnRoster && after.onRoster) add('ROSTER', 'Added to the roster');
  if (wasOnRoster && !after.onRoster) add('ROSTER', 'Taken off the roster');

  if (before) {
    change('DETAILS', 'Name', before.name, after.name);
    change('DETAILS', 'Class', before.class, after.class);
    change('DETAILS', 'Race', before.race, after.race);
    change('DETAILS', 'Faction', factionText(before.faction), factionText(after.faction));
    // By id: the same player's name on Discord changing is not the character changing hands.
    if (before.player?.id !== after.player?.id) {
      add(
        'DETAILS',
        `Player: ${before.player?.name ?? 'no one'} → ${after.player?.name ?? 'no one'}`,
      );
    }
  }
  if (before && wasOnRoster && after.onRoster) {
    change('ROLES', 'Roles', rolesText(before.roles), rolesText(after.roles));
    change(
      'ROLES',
      'Main spec',
      before.mainSpec ? ROLE_LABELS[before.mainSpec] : 'none',
      after.mainSpec ? ROLE_LABELS[after.mainSpec] : 'none',
    );
  }

  const had = before?.tags ?? [];
  for (const tag of after.tags) if (!had.includes(tag)) add('TAGS', `Tag added: ${tag}`);
  for (const tag of had) if (!after.tags.includes(tag)) add('TAGS', `Tag removed: ${tag}`);
  return lines;
}
