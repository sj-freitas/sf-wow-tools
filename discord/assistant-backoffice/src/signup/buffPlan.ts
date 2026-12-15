import type { RaidConfig, Role } from '../types';
import { BLESSING_LABEL, type Blessing, type Blessings } from './blessings.ts';
import {
  BUFF_MARKERS,
  CASTER_GROUP_AURAS,
  CASTER_ROLE_ORDER,
  DEFAULT_RESISTANCES,
  GROUP_CASTS,
  GROUP_WATER_TOTEMS,
  MELEE_GROUP_AURAS,
  MELEE_GROUP_ROLES,
  RAID_TOTEMS,
  RESISTANCE_AURAS,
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
   * One line per player with a job, their jobs in it as what they do ("drops Windfury Totem
   * (raid) and Mana Spring Totem (group 1)"), so the line reads "Name drops …" in Discord and in
   * game, behind their class's marker (`BUFF_MARKERS`).
   */
  lines: AssignmentLine[];
  /** Raid buffs and totems nobody in the groups can give. */
  missing: string[];
  /** The raid the resistance auras were chosen for; null when the event names none known. */
  raid: string | null;
  /** The resistance auras handed out, in order. */
  resistanceAuras: string[];
}

/** The most an assignment holds (the API's assignment-lines.ts). */
export const MAX_LINES = 30;
export const MAX_TASK_LENGTH = 200;

const byRole = (order: readonly Role[]) => (a: Buffer, b: Buffer) =>
  (a.role ? order.indexOf(a.role) : order.length) - (b.role ? order.indexOf(b.role) : order.length);

/** "group 3", "groups 1–2", "groups 1, 3". */
const groupsText = (groups: readonly number[]): string => {
  if (groups.length === 1) return `group ${groups[0]}`;
  const consecutive = groups.every((group, i) => i === 0 || group === groups[i - 1] + 1);
  return consecutive
    ? `groups ${groups[0]}–${groups[groups.length - 1]}`
    : `groups ${groups.join(', ')}`;
};

/** "Ann", "Ann and Bo", "Ann, Bo and Cy". */
const listed = (names: readonly string[]): string =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/**
 * Who buffs what: the priests', druids' and mages' buffs by groups, each raid totem to a shaman,
 * each shaman's Water totem to their own group, each paladin's aura (a melee group's for that
 * group, a caster group's a resistance aura for the raid, in the order `raid` wants them), and
 * each paladin's Greater Blessings as the Pally Power config (`blessings`, by paladin id) has
 * them.
 */
export function planBuffs(
  members: readonly Buffer[],
  blessings: Blessings = {},
  raid: RaidConfig | null = null,
): BuffPlan {
  // Each player's jobs as a verb and what: "drops", "Windfury Totem (raid)".
  const jobs = new Map<string, { verb: string; what: string }[]>();
  const give = (who: Buffer, verb: string, what: string) =>
    jobs.set(who.id, [...(jobs.get(who.id) ?? []), { verb, what }]);
  const missing: string[] = [];
  const ofClass = (className: string) =>
    members.filter((member) => member.characterClass === className);

  // By groups: the class's casters share the groups out in even runs, the first the bigger ones.
  const groups = [...new Set(members.map((member) => member.group))].sort((a, b) => a - b);
  for (const { className, buffs } of GROUP_CASTS) {
    const casters = [...ofClass(className)].sort(byRole(CASTER_ROLE_ORDER));
    if (casters.length === 0) {
      missing.push(...buffs);
      continue;
    }
    const count = Math.min(casters.length, groups.length);
    let next = 0;
    for (let i = 0; i < count; i++) {
      const size = Math.floor(groups.length / count) + (i < groups.length % count ? 1 : 0);
      give(
        casters[i],
        'buffs',
        `${listed(buffs)} (${groupsText(groups.slice(next, next + size))})`,
      );
      next += size;
    }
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
    give(owner, 'drops', `${totem} (raid)`);
  }

  // Per group: each shaman's Water totem reaches only their own group.
  const waterSeen = new Map<number, number>();
  for (const shaman of ofClass('Shaman')) {
    const k = waterSeen.get(shaman.group) ?? 0;
    waterSeen.set(shaman.group, k + 1);
    if (k < GROUP_WATER_TOTEMS.length) {
      give(shaman, 'drops', `${GROUP_WATER_TOTEMS[k]} (group ${shaman.group})`);
    }
  }

  // Paladin auras. A melee group's paladin runs one for that group (Devotion first); a caster
  // group's runs the first resistance aura nobody runs yet, for the whole raid (the raid's schools
  // that have one, or the default order when no raid is known), and once every one is running, one
  // for their group.
  const meleeGroups = new Set(
    members
      .filter((member) => member.role !== null && MELEE_GROUP_ROLES.includes(member.role))
      .map((member) => member.group),
  );
  const resistances = (raid ? (raid.resistances ?? []) : DEFAULT_RESISTANCES)
    .map((school) => RESISTANCE_AURAS[school])
    .filter((aura): aura is string => aura !== undefined);
  const resistanceAuras: string[] = [];
  const auraSeen = new Map<number, number>();
  for (const paladin of ofClass('Paladin')) {
    const melee = meleeGroups.has(paladin.group);
    if (!melee && resistances.length > 0) {
      const aura = resistances.shift()!;
      resistanceAuras.push(aura);
      give(paladin, 'runs', `${aura} (raid)`);
      continue;
    }
    const auras = melee ? MELEE_GROUP_AURAS : CASTER_GROUP_AURAS;
    const k = auraSeen.get(paladin.group) ?? 0;
    auraSeen.set(paladin.group, k + 1);
    if (k < auras.length) give(paladin, 'runs', `${auras[k]} (group ${paladin.group})`);
  }

  // Greater Blessings, as the Pally Power config has them (Send Blessings sets them in game).
  for (const paladin of ofClass('Paladin')) {
    const config = blessings[paladin.id];
    if (!config) continue;
    const given = [...new Set(Object.values(config.classes))].filter(
      (blessing): blessing is Blessing => !!blessing,
    );
    if (given.length > 0) {
      const names = given.map((b) => BLESSING_LABEL[b]).join(', ');
      give(paladin, 'gives', `Greater Blessing${given.length === 1 ? '' : 's'} of ${names}`);
    }
  }

  const classOf = new Map(members.map((member) => [member.id, member.characterClass]));
  const lines = [...jobs].slice(0, MAX_LINES).map(([id, list]): AssignmentLine => {
    // The same verb once: "drops Windfury Totem (raid) and Mana Spring Totem (group 1)".
    const verbs = [...new Set(list.map((job) => job.verb))];
    const task = verbs
      .map(
        (verb) =>
          `${verb} ${listed(list.filter((job) => job.verb === verb).map((job) => job.what))}`,
      )
      .join('; ');
    const characterClass = classOf.get(id);
    return {
      entryIds: [id],
      task: task.length > MAX_TASK_LENGTH ? `${task.slice(0, MAX_TASK_LENGTH - 1)}…` : task,
      target: null,
      marker: (characterClass && BUFF_MARKERS[characterClass]) || null,
    };
  });
  return { lines, missing, raid: raid?.name ?? null, resistanceAuras };
}

/**
 * The note's part about buffs: "Buffs for 8 players. Nobody for: Gift of the Wild. Resistance
 * auras for Onyxia's Lair: Fire." Without a raid, it says the location named none, so a typo in
 * it shows.
 */
export function describeBuffs(plan: BuffPlan): string {
  const parts = [
    plan.lines.length === 0
      ? 'Nobody in the groups gives a raid buff.'
      : `Buffs for ${plan.lines.length} player${plan.lines.length === 1 ? '' : 's'}.`,
  ];
  if (plan.missing.length > 0) parts.push(`Nobody for: ${plan.missing.join(', ')}.`);
  if (plan.resistanceAuras.length > 0) {
    const schools = plan.resistanceAuras.map((aura) => aura.replace(' Resistance Aura', ''));
    parts.push(
      plan.raid
        ? `Resistance auras for ${plan.raid}: ${schools.join(', ')}.`
        : `Resistance auras ${schools.join(', ')}: the location names no raid.`,
    );
  }
  return parts.join(' ');
}
