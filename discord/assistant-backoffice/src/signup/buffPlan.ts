import type { Role } from '../types';
import { BLESSING_LABEL, type Blessing, type Blessings } from './blessings.ts';
import {
  CASTER_ROLE_ORDER,
  GROUP_AURAS,
  GROUP_WATER_TOTEMS,
  RAID_CASTS,
  RAID_TOTEMS,
  TOTEM_OWNER_ROLE_ORDER,
  type TotemElement,
} from './buffRules.ts';
import type { AssignmentLine } from './signupApi';

/**
 * The second half of the setup's Autosort: once the groups are sorted, who buffs what, as the
 * lines of one assignment ("Buffs"), by `buffRules.ts`. How and why: `buffs.md`.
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
  /**
   * One line per player with a job, their jobs in it as what they do ("casts Prayer of
   * Fortitude; backs up Prayer of Spirit"), so the line reads "Name casts …" in Discord and in game.
   */
  lines: AssignmentLine[];
  /** Raid buffs and totems nobody in the groups can give. */
  missing: string[];
}

/** The most an assignment holds (the API's assignment-lines.ts). */
export const MAX_LINES = 30;
export const MAX_TASK_LENGTH = 200;

const byRole = (order: readonly Role[]) => (a: Buffer, b: Buffer) =>
  (a.role ? order.indexOf(a.role) : order.length) - (b.role ? order.indexOf(b.role) : order.length);

/**
 * Who buffs what: each raid-wide cast to a caster and a backup, each raid totem to a shaman, each
 * shaman's Water totem and each paladin's aura to their own group, and each paladin's Greater
 * Blessings as the Pally Power config (`blessings`, by paladin id) has them.
 */
export function planBuffs(members: readonly Buffer[], blessings: Blessings = {}): BuffPlan {
  const jobs = new Map<string, string[]>();
  const give = (who: Buffer, job: string) => jobs.set(who.id, [...(jobs.get(who.id) ?? []), job]);
  const missing: string[] = [];
  const ofClass = (className: string) =>
    members.filter((member) => member.characterClass === className);

  // Cast once for the raid: the class's casters share the buffs out, each with a backup.
  const classes = [...new Set(RAID_CASTS.map((cast) => cast.className))];
  for (const className of classes) {
    const casts = RAID_CASTS.filter((cast) => cast.className === className);
    // Stable: the same role keeps setup order.
    const casters = [...ofClass(className)].sort(byRole(CASTER_ROLE_ORDER));
    casts.forEach((cast, i) => {
      if (casters.length === 0) {
        missing.push(cast.buff);
        return;
      }
      give(casters[i % casters.length], `casts ${cast.buff}`);
      if (casters.length > 1) give(casters[(i + 1) % casters.length], `backs up ${cast.buff}`);
    });
  }

  // Raid totems: one owner each, one totem per element per shaman, spread out.
  const shamans = [...ofClass('Shaman')].sort(byRole(TOTEM_OWNER_ROLE_ORDER));
  const used = new Map<string, Set<TotemElement>>(shamans.map((s) => [s.id, new Set()]));
  for (const { totem, element } of RAID_TOTEMS) {
    const free = shamans.filter((shaman) => !used.get(shaman.id)!.has(element));
    if (free.length === 0) {
      missing.push(totem);
      continue;
    }
    const owner = free.reduce((a, b) => (used.get(b.id)!.size < used.get(a.id)!.size ? b : a));
    used.get(owner.id)!.add(element);
    give(owner, `drops ${totem} (raid)`);
  }

  // Per group: each shaman's Water totem and each paladin's aura reach only their own group.
  const perGroup = (className: string, verb: string, list: readonly string[]) => {
    const seen = new Map<number, number>();
    for (const member of ofClass(className)) {
      const k = seen.get(member.group) ?? 0;
      seen.set(member.group, k + 1);
      if (k < list.length) give(member, `${verb} ${list[k]} (group ${member.group})`);
    }
  };
  perGroup('Shaman', 'drops', GROUP_WATER_TOTEMS);
  perGroup('Paladin', 'runs', GROUP_AURAS);

  // Greater Blessings, as the Pally Power config has them (Send Blessings sets them in game).
  for (const paladin of ofClass('Paladin')) {
    const config = blessings[paladin.id];
    if (!config) continue;
    const given = [...new Set(Object.values(config.classes))].filter(
      (blessing): blessing is Blessing => !!blessing,
    );
    if (given.length > 0) {
      const names = given.map((b) => BLESSING_LABEL[b]).join(', ');
      give(paladin, `gives Greater Blessing${given.length === 1 ? '' : 's'} of ${names}`);
    }
  }

  const lines = [...jobs].slice(0, MAX_LINES).map(([id, list]) => {
    const task = list.join('; ');
    return {
      entryIds: [id],
      task: task.length > MAX_TASK_LENGTH ? `${task.slice(0, MAX_TASK_LENGTH - 1)}…` : task,
      target: null,
    };
  });
  return { lines, missing };
}

/** The note's part about buffs: "Buffs for 8 players. Nobody for: Gift of the Wild." */
export function describeBuffs(plan: BuffPlan): string {
  const parts = [
    plan.lines.length === 0
      ? 'Nobody in the groups gives a raid buff.'
      : `Buffs for ${plan.lines.length} player${plan.lines.length === 1 ? '' : 's'}.`,
  ];
  if (plan.missing.length > 0) parts.push(`Nobody for: ${plan.missing.join(', ')}.`);
  return parts.join(' ');
}
