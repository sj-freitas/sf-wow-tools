import type { Role } from '../types';
import { RAID_TOTEMS, TOTEM_OWNER_ROLE_ORDER, type TotemElement } from './buffRules.ts';
import type { AssignmentLine } from './signupApi';

/**
 * The second half of the setup's Autosort: once the groups are sorted, which shaman drops which
 * raid totem, as the lines of one assignment ("Totems"), by `buffRules.ts`. How and why:
 * `buffs.md`.
 */

/** Someone in the groups. Give them in setup order (group, then place). */
export interface Buffer {
  id: string;
  characterClass: string | null;
  role: Role | null;
  /** Their group, 1 for the first. */
  group: number;
}

export interface BuffPlan {
  /** One line per raid totem, the totem first: "Windfury Totem: Ulbrick Medulr". */
  lines: AssignmentLine[];
  /** Raid totems nobody in the groups can drop. */
  missing: string[];
}

const byRole = (order: readonly Role[]) => (a: Buffer, b: Buffer) =>
  (a.role ? order.indexOf(a.role) : order.length) - (b.role ? order.indexOf(b.role) : order.length);

/**
 * Each raid totem to a shaman: one owner each, one totem per element per shaman, spread out (the
 * next to whoever with that element free owns the fewest so far), melee shamans first.
 */
export function planBuffs(members: readonly Buffer[]): BuffPlan {
  const shamans = members
    .filter((member) => member.characterClass === 'Shaman')
    .sort(byRole(TOTEM_OWNER_ROLE_ORDER));
  const used = new Map<string, Set<TotemElement>>(shamans.map((s) => [s.id, new Set()]));
  const lines: AssignmentLine[] = [];
  const missing: string[] = [];
  for (const { totem, element } of RAID_TOTEMS) {
    const free = shamans.filter((shaman) => !used.get(shaman.id)!.has(element));
    if (free.length === 0) {
      missing.push(totem);
      continue;
    }
    const owner = free.reduce((a, b) => (used.get(b.id)!.size < used.get(a.id)!.size ? b : a));
    used.get(owner.id)!.add(element);
    lines.push({ entryIds: [owner.id], task: totem, target: null });
  }
  return { lines, missing };
}

/** The note's part about totems: "Totems: 3 of 3." or "Totems: 2 of 3, nobody for Grace of Air Totem." */
export function describeBuffs(plan: BuffPlan): string {
  const total = plan.lines.length + plan.missing.length;
  if (plan.lines.length === 0) return 'No shaman in the groups for the raid totems.';
  return plan.missing.length === 0
    ? `Totems: ${plan.lines.length} of ${total}.`
    : `Totems: ${plan.lines.length} of ${total}, nobody for ${plan.missing.join(', ')}.`;
}
