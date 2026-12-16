import type { Role } from '@prisma/client';
import type { AssignmentLine, Marker } from '../../signup/assignment-lines';
import type { RaidTotem, TotemElement } from '../game-config';
import type { RaidPlayer } from './scripts';

/**
 * The setup's Autosort's **Totems** assignment: which shaman drops which of the version's raid
 * totems (`raidTotems` in its config), one owner each. Why and how: `totems.md` next to this file,
 * and the repo's **forever-buffs** skill for the game facts.
 *
 * Until 2026-12-16 the backoffice worked this out (with every other buff, as "Buffs"); it is here
 * so the API can redo it on its own when a shaman signs off (`signup-sign-off.service.ts`).
 */

/** The assignment's title, said in Discord and at the start of its raid warning. */
export const TOTEMS_TITLE = 'Totems';

/** Its raid marker, after the title in the raid warning: blue, like shamans (Sérgio, 2026-12-16). */
export const TOTEMS_MARKER: Marker = 'SQUARE';

/**
 * Who owns the raid totems first: the melee totems want a shaman standing with the melee, then a
 * healer (in the middle), then the rest.
 */
export const TOTEM_OWNER_ROLE_ORDER: readonly Role[] = [
  'MELEE_DPS',
  'HEALER',
  'RANGED_DPS',
  'TANK',
];

export interface TotemPlan {
  /** One line per raid totem, the totem first: "Windfury Totem: Ulbrick Medulr". */
  lines: AssignmentLine[];
  /** Raid totems nobody in the groups can drop. */
  missing: string[];
}

const rank = (role: Role | null) => {
  const i = role ? TOTEM_OWNER_ROLE_ORDER.indexOf(role) : -1;
  return i === -1 ? TOTEM_OWNER_ROLE_ORDER.length : i;
};

/**
 * Each raid totem to a shaman in the groups (`players`, in setup order): one totem per element per
 * shaman, spread out (the next to whoever with that element free owns the fewest so far), melee
 * shamans first.
 */
export function planTotems(
  players: readonly RaidPlayer[],
  totems: readonly RaidTotem[],
): TotemPlan {
  const shamans = players
    .filter((player) => player.characterClass === 'Shaman')
    .sort((a, b) => rank(a.role) - rank(b.role));
  const used = new Map<string, Set<TotemElement>>(shamans.map((s) => [s.entryId, new Set()]));
  const lines: AssignmentLine[] = [];
  const missing: string[] = [];
  for (const { totem, element } of totems) {
    const free = shamans.filter((shaman) => !used.get(shaman.entryId)!.has(element));
    if (free.length === 0) {
      missing.push(totem);
      continue;
    }
    const owner = free.reduce((a, b) =>
      used.get(b.entryId)!.size < used.get(a.entryId)!.size ? b : a,
    );
    used.get(owner.entryId)!.add(element);
    lines.push({ entryIds: [owner.entryId], task: totem, target: null });
  }
  return { lines, missing };
}
