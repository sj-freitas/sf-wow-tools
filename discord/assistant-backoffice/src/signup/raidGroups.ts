import type { Role } from '../types';
import { GROUP_ORDER, RAID_GROUP_RULES, type GroupRule, type Who } from './raidGroupRules.ts';

/**
 * The raid setup's Autosort: rearranges the people in the groups by `RAID_GROUP_RULES`. How it
 * decides, and how to change the rules, is in `autosort.md` next to this file.
 */

/** Someone in the groups, as Autosort sees them. Give them in the setup's order (group, place). */
export interface Member {
  id: string;
  characterClass: string | null;
  role: Role | null;
  /** Their group now (1 for the first): where Autosort leaves them when the rules don't mind. */
  group: number | null;
}

/** How a rule came out, for the summary. `of` counts the people it is about, `met` those it helped. */
export type RuleResult =
  | {
      kind: 'with';
      provider: string;
      providers: number;
      counts: { label: string; met: number; of: number }[];
    }
  | { kind: 'every-group'; provider: string; providers: number; met: number; of: number };

export interface Arrangement {
  /**
   * Entry ids per group, as few groups as hold everyone, numbered by `GROUP_ORDER` (melee and
   * tanks first, then ranged DPS, then healers); in a group, tanks, healers, then DPS.
   */
  groups: string[][];
  results: RuleResult[];
}

/** Random starts tried besides the current groups, to get past arrangements a single move can't. */
const RESTARTS = 24;

const ROLE_ORDER: readonly (Role | null)[] = ['TANK', 'HEALER', 'RANGED_DPS', 'MELEE_DPS', null];

const matches = (who: Who, member: Member): boolean =>
  (!who.classes ||
    (member.characterClass !== null && who.classes.includes(member.characterClass))) &&
  (!who.roles || (member.role !== null && who.roles.includes(member.role)));

/**
 * The score of an arrangement (`assign[i]`: member i's group, from 0): one number per goal, in the
 * rules' order, each `with` rule giving one per entry of its `for` (how many of them share a group
 * with a provider) and each `every-group` rule one (how many groups have a provider). Compared
 * number by number, so an earlier goal always beats any amount of the later ones.
 */
function scorer(members: readonly Member[], rules: readonly GroupRule[], groups: number) {
  const provides = rules.map((rule) => members.map((member) => matches(rule.provider, member)));
  // The first `for` entry each member matches (-1: none): they count for that one only.
  const tiers = rules.map((rule) =>
    rule.kind === 'with'
      ? members.map((member) => rule.for.findIndex((who) => matches(who, member)))
      : [],
  );
  return (assign: readonly number[]): number[] => {
    const score: number[] = [];
    rules.forEach((rule, r) => {
      const present = new Array<boolean>(groups).fill(false);
      provides[r].forEach((provider, i) => {
        if (provider) present[assign[i]] = true;
      });
      if (rule.kind === 'with') {
        const counts = new Array<number>(rule.for.length).fill(0);
        tiers[r].forEach((tier, i) => {
          if (tier >= 0 && present[assign[i]]) counts[tier]++;
        });
        score.push(...counts);
      } else {
        score.push(present.filter(Boolean).length);
      }
    });
    return score;
  };
}

type Scorer = ReturnType<typeof scorer>;

/** 1 when `a` is the better score, -1 when `b` is, 0 when they're equal. */
function compare(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  return 0;
}

/** Moves and swaps people while that improves the score; a better arrangement than `start`. */
function climb(start: readonly number[], groups: number, size: number, score: Scorer) {
  const assign = [...start];
  const sizes = new Array<number>(groups).fill(0);
  assign.forEach((group) => sizes[group]++);
  let current = score(assign);
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < assign.length; i++) {
      // Into another group with room.
      for (let group = 0; group < groups; group++) {
        const from = assign[i];
        if (group === from || sizes[group] >= size) continue;
        assign[i] = group;
        const next = score(assign);
        if (compare(next, current) > 0) {
          current = next;
          sizes[from]--;
          sizes[group]++;
          improved = true;
        } else assign[i] = from;
      }
      // Swapped with someone in another group.
      for (let j = i + 1; j < assign.length; j++) {
        if (assign[i] === assign[j]) continue;
        [assign[i], assign[j]] = [assign[j], assign[i]];
        const next = score(assign);
        if (compare(next, current) > 0) {
          current = next;
          improved = true;
        } else [assign[i], assign[j]] = [assign[j], assign[i]];
      }
    }
  }
  return { assign, score: current };
}

/** The current groups, packed into the first `groups`: a group past them moves into one with room. */
function currentGroups(members: readonly Member[], groups: number, size: number): number[] {
  const used = [...new Set(members.map((m) => m.group).filter((g): g is number => g !== null))];
  used.sort((a, b) => a - b);
  const sizes = new Array<number>(groups).fill(0);
  const firstWithRoom = () => sizes.findIndex((count) => count < size);
  return members.map((member) => {
    const rank = member.group === null ? -1 : used.indexOf(member.group);
    const group = rank >= 0 && rank < groups && sizes[rank] < size ? rank : firstWithRoom();
    sizes[group]++;
    return group;
  });
}

/** Numbers the groups of `assign` so that each keeps as many people as it can of `start`'s. */
function relabel(assign: readonly number[], start: readonly number[], groups: number): number[] {
  const overlap = Array.from({ length: groups }, () => new Array<number>(groups).fill(0));
  assign.forEach((group, i) => overlap[group][start[i]]++);
  const pairs: [number, number, number][] = [];
  for (let a = 0; a < groups; a++)
    for (let b = 0; b < groups; b++) pairs.push([overlap[a][b], a, b]);
  pairs.sort((x, y) => y[0] - x[0] || x[1] - y[1] || x[2] - y[2]);
  const to = new Array<number>(groups).fill(-1);
  const taken = new Set<number>();
  for (const [, a, b] of pairs) {
    if (to[a] === -1 && !taken.has(b)) {
      to[a] = b;
      taken.add(b);
    }
  }
  return assign.map((group) => to[group]);
}

/**
 * The groups of `assign` in the order they're numbered (`GROUP_ORDER`): by the side most of each
 * is (a tie: the earlier side; a group with nobody of any side last), then more of that side, then
 * more of its roles in order (tanks before melee), then the group whose first member comes first,
 * so the same groups are always numbered the same way.
 */
function numberGroups(members: readonly Member[], assign: readonly number[], groups: number) {
  const keys = Array.from({ length: groups }, (_, group) => {
    const inGroup = members.filter((_, i) => assign[i] === group);
    const count = (roles: readonly Role[]) =>
      inGroup.filter((member) => member.role !== null && roles.includes(member.role)).length;
    const sides = GROUP_ORDER.map((side) => count(side.roles));
    const most = Math.max(0, ...sides);
    const side = most === 0 ? GROUP_ORDER.length : sides.indexOf(most);
    const roles = side < GROUP_ORDER.length ? GROUP_ORDER[side].roles.map((r) => count([r])) : [];
    const first = assign.indexOf(group);
    return { group, side, most, roles, first: first < 0 ? members.length : first };
  });
  keys.sort(
    (a, b) =>
      a.side - b.side ||
      b.most - a.most ||
      compare(b.roles, a.roles) ||
      a.first - b.first ||
      a.group - b.group,
  );
  return keys.map((key) => key.group);
}

/** A seeded random number generator (mulberry32): the same groups give the same result. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffledStart(count: number, size: number, next: () => number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const assign = new Array<number>(count);
  order.forEach((member, k) => (assign[member] = Math.floor(k / size)));
  return assign;
}

function resultsOf(
  members: readonly Member[],
  assign: readonly number[],
  rules: readonly GroupRule[],
  groups: number,
): RuleResult[] {
  return rules.map((rule) => {
    const providers = members.filter((member) => matches(rule.provider, member));
    const present = new Set(
      members.flatMap((member, i) => (matches(rule.provider, member) ? [assign[i]] : [])),
    );
    if (rule.kind === 'every-group') {
      return {
        kind: 'every-group',
        provider: rule.provider.label,
        providers: providers.length,
        met: present.size,
        of: groups,
      };
    }
    const counts = rule.for.map((who) => ({ label: who.label, met: 0, of: 0 }));
    members.forEach((member, i) => {
      const tier = rule.for.findIndex((who) => matches(who, member));
      if (tier < 0) return;
      counts[tier].of++;
      if (present.has(assign[i])) counts[tier].met++;
    });
    return { kind: 'with', provider: rule.provider.label, providers: providers.length, counts };
  });
}

/**
 * Rearranges `members` into as few groups of `groupSize` as hold them (at most `maxGroups`), by
 * `rules`. Of the arrangements that score best, it keeps the one that moves the fewest people.
 */
export function arrangeGroups(
  members: readonly Member[],
  groupSize: number,
  maxGroups: number,
  rules: readonly GroupRule[] = RAID_GROUP_RULES,
): Arrangement {
  const groups = Math.min(maxGroups, Math.ceil(members.length / groupSize));
  if (members.length === 0 || groups === 0) return { groups: [], results: [] };
  const score = scorer(members, rules, groups);
  const start = currentGroups(members, groups, groupSize);
  const moved = (assign: readonly number[]) => assign.filter((g, i) => g !== start[i]).length;

  const first = climb(start, groups, groupSize, score);
  let best = { assign: relabel(first.assign, start, groups), score: first.score };
  const next = random(1);
  for (let i = 0; i < RESTARTS; i++) {
    const tried = climb(shuffledStart(members.length, groupSize, next), groups, groupSize, score);
    const assign = relabel(tried.assign, start, groups);
    const better = compare(tried.score, best.score);
    if (better > 0 || (better === 0 && moved(assign) < moved(best.assign))) {
      best = { assign, score: tried.score };
    }
  }

  const order = members.map((member, i) => ({ member, i, group: best.assign[i] }));
  order.sort(
    (a, b) => ROLE_ORDER.indexOf(a.member.role) - ROLE_ORDER.indexOf(b.member.role) || a.i - b.i,
  );
  return {
    groups: numberGroups(members, best.assign, groups).map((group) =>
      order.filter((o) => o.group === group).map((o) => o.member.id),
    ),
    results: resultsOf(members, best.assign, rules, groups),
  };
}

/** One line per rule for the note shown after Autosort: "With a Shaman: Healers 3/3, Mages 1/2." */
export function describeArrangement(results: readonly RuleResult[]): string {
  return results
    .flatMap((result) => {
      if (result.providers === 0) return [`No ${result.provider} in the groups.`];
      if (result.kind === 'every-group') {
        return [`A ${result.provider} in ${result.met} of ${result.of} groups.`];
      }
      const counts = result.counts.filter((count) => count.of > 0);
      if (counts.length === 0) return [];
      return [
        `With a ${result.provider}: ${counts.map((c) => `${c.label} ${c.met}/${c.of}`).join(', ')}.`,
      ];
    })
    .join(' ');
}
