import type { Role } from '../types';
import { RAID_COMPOSITION, RANGED_SHARE } from './raidCompositionRules.ts';
import type { RaidSize, SignupStatus } from './signupApi';

/**
 * The first half of the setup's Autosort: who from the bench joins the groups, up to the event's
 * raid size, by the composition in `raidCompositionRules.ts`. How and why: `raidComposition.md`.
 */

/**
 * How many of the setup's groups make the raid: as many as hold its size, from group 1 (a 20-man
 * raid's groups 1–4, in groups of 5). Anyone in a later group stands by, out of the raid: Autosort
 * neither counts, moves nor assigns them. The API has the same (`raidGroupCount`, raid-size.ts).
 */
export const raidGroupCount = (size: number, groupSize: number, groupCount: number): number =>
  Math.min(groupCount, Math.ceil(size / groupSize));

/** Someone signed up (not absent), as the pick sees them. */
export interface Candidate {
  id: string;
  /** What they signed up as; null when they gave no role. */
  role: Role | null;
  /** The roles their character plays; empty when not known (then never offered a switch). */
  characterRoles: readonly Role[];
  status: SignupStatus;
  /** Already in one of the raid's groups: they stay, whatever the pick. */
  placed: boolean;
}

export interface PickInput {
  people: readonly Candidate[];
  /** Sign-ups of Officers: picked before anyone else. */
  officers: ReadonlySet<string>;
  /** The event's id: the same event always picks the same people, in the same order. */
  seed: string;
  size: RaidSize;
}

/** The roles that have seats of their own and can be switched into. */
export type SeatRole = 'TANK' | 'HEALER';
const SEAT_ROLES: readonly SeatRole[] = ['TANK', 'HEALER'];
const FLEX_WANT = { TANK: 'flexTanks', HEALER: 'flexHealers' } as const;
const DPS: readonly Role[] = ['RANGED_DPS', 'MELEE_DPS'];

export interface RaidPick {
  /** People from the bench to put in the groups, in the order they were picked. */
  chosen: string[];
  /** How many of each role the size wants, and how many the raid has once `chosen` join. */
  seats: Record<Role, number>;
  have: Record<Role, number>;
  /**
   * Who could take a tank or healer seat nobody signed up as one is left for, by switching to it
   * (their character plays it): the best first, as many as there are such seats. `chosen` is the
   * pick without the switches; with them made, pick again.
   */
  switches: { entryId: string; from: Role | null; to: SeatRole }[];
  /** How many in the raid could tank or heal besides those seats, and how many the size wants. */
  flex: Record<SeatRole, { have: number; want: number }>;
  /** Places of the size nobody was left to take. */
  missing: number;
  /** How many of `chosen` are Officers. */
  officers: number;
}

/** A 32-bit FNV-1a hash: the pseudo-random order of an event's sign-ups. */
export function seededRank(seed: string, id: string): number {
  let hash = 0x811c9dc5;
  for (const char of `${seed}:${id}`) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** The seats a size has: tanks and healers as the rules say, the rest DPS, 60% of them ranged. */
export function seatsFor(size: RaidSize): Record<Role, number> {
  const { tanks, healers } = RAID_COMPOSITION[size];
  const dps = Math.max(0, size - tanks - healers);
  const ranged = Math.round(dps * RANGED_SHARE);
  return { TANK: tanks, HEALER: healers, RANGED_DPS: ranged, MELEE_DPS: dps - ranged };
}

const plays = (person: Candidate, role: Role) => person.characterRoles.includes(role);

/**
 * Picks who joins: the people already in the groups stay, and the bench fills the places left up
 * to `size`: tank and healer seats from those signed up as one, then the DPS seats, ranged and
 * melee as the size splits them, preferring someone who could also tank or heal while the raid
 * is short of such flex players. Among equals, Officers first, then Available or Late before
 * Tentative, then the event's own pseudo-random order (`seededRank`).
 */
export function pickRaid({ people, officers, seed, size }: PickInput): RaidPick {
  const composition = RAID_COMPOSITION[size];
  const seats = seatsFor(size);
  const rank = (person: Candidate): number[] => [
    officers.has(person.id) ? 0 : 1,
    person.status === 'TENTATIVE' ? 1 : 0,
    seededRank(seed, person.id),
  ];
  const before = (a: number[], b: number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
  };

  const inRaid = people.filter((person) => person.placed);
  const bench = people.filter((person) => !person.placed).sort((a, b) => before(rank(a), rank(b)));
  const have: Record<Role, number> = { TANK: 0, HEALER: 0, RANGED_DPS: 0, MELEE_DPS: 0 };
  const join = (person: Candidate) => {
    inRaid.push(person);
    if (person.role) have[person.role] += 1;
  };
  inRaid.forEach((person) => person.role && (have[person.role] += 1));
  let room = Math.max(0, size - inRaid.length);
  const chosen: Candidate[] = [];
  const take = (person: Candidate) => {
    bench.splice(bench.indexOf(person), 1);
    chosen.push(person);
    join(person);
    room -= 1;
  };

  // 1. Tank and healer seats, from people signed up as one.
  const short: Record<SeatRole, number> = { TANK: 0, HEALER: 0 };
  for (const role of SEAT_ROLES) {
    let want = Math.max(0, seats[role] - have[role]);
    while (want > 0 && room > 0) {
      const next = bench.find((person) => person.role === role);
      if (!next) break;
      take(next);
      want -= 1;
    }
    short[role] = want;
  }

  // 2. Who could take the seats left: someone in the groups first (they're in the raid anyway),
  // else the bench while there's room. Never a tank or healer: that would only move the gap.
  const offered = new Set<string>();
  const switches: RaidPick['switches'] = [];
  for (const role of SEAT_ROLES) {
    const able = (person: Candidate) =>
      !offered.has(person.id) &&
      person.role !== 'TANK' &&
      person.role !== 'HEALER' &&
      plays(person, role);
    const placedFirst = [...inRaid.filter(able).sort((a, b) => before(rank(a), rank(b)))];
    const fromBench = room > 0 ? bench.filter(able) : [];
    for (const person of [...placedFirst, ...fromBench].slice(0, short[role])) {
      offered.add(person.id);
      switches.push({ entryId: person.id, from: person.role, to: role });
    }
  }

  // 3. The DPS seats (and, without a switch, the tank and healer seats nobody took), ranged and
  // melee as the size splits them, the other kind filling in for one that runs out.
  const flexHave = (role: SeatRole) =>
    Math.max(0, have[role] - seats[role]) +
    inRaid.filter((person) => person.role !== role && plays(person, role)).length;
  const flexGain = (person: Candidate) =>
    SEAT_ROLES.filter(
      (role) =>
        person.role !== role &&
        plays(person, role) &&
        flexHave(role) < composition[FLEX_WANT[role]],
    ).length;
  while (room > 0 && bench.length > 0) {
    const need = DPS.filter((role) => have[role] < seats[role]);
    const pool =
      [
        bench.filter((person) => person.role !== null && need.includes(person.role)),
        bench.filter((person) => person.role !== null && DPS.includes(person.role)),
        bench,
      ].find((list) => list.length > 0) ?? [];
    // Officers and status first (as everywhere), then whoever adds a flex player still wanted.
    const key = (person: Candidate) => {
      const [officer, status, random] = rank(person);
      return [officer, status, -flexGain(person), random];
    };
    const best = pool.reduce((a, b) => (before(key(b), key(a)) < 0 ? b : a));
    take(best);
  }

  return {
    chosen: chosen.map((person) => person.id),
    seats,
    have,
    switches,
    flex: {
      TANK: { have: flexHave('TANK'), want: composition[FLEX_WANT.TANK] },
      HEALER: { have: flexHave('HEALER'), want: composition[FLEX_WANT.HEALER] },
    },
    missing: room,
    officers: chosen.filter((person) => officers.has(person.id)).length,
  };
}

const ROLE_WORDS: Record<Role, string> = {
  TANK: 'tanks',
  HEALER: 'healers',
  RANGED_DPS: 'ranged',
  MELEE_DPS: 'melee',
};

/** The note after Autosort: "Picked 7 from the bench (2 Officers). Tanks 1/1, healers 2/2, …" */
export function describePick(pick: RaidPick, size: RaidSize): string {
  const parts: string[] = [];
  if (pick.chosen.length > 0) {
    parts.push(
      `Picked ${pick.chosen.length} from the bench${pick.officers > 0 ? ` (${pick.officers} Officer${pick.officers === 1 ? '' : 's'} first)` : ''}.`,
    );
  }
  const counts = (Object.keys(ROLE_WORDS) as Role[]).map(
    (role) => `${ROLE_WORDS[role]} ${pick.have[role]}/${pick.seats[role]}`,
  );
  parts.push(`${counts.join(', ').replace(/^./, (c) => c.toUpperCase())}.`);
  const flex = SEAT_ROLES.filter((role) => pick.flex[role].want > 0).map(
    (role) =>
      `${ROLE_WORDS[role]} ${Math.min(pick.flex[role].have, pick.flex[role].want)}/${pick.flex[role].want}`,
  );
  if (flex.length > 0) parts.push(`Flex: ${flex.join(', ')}.`);
  if (pick.missing > 0) {
    parts.push(`${pick.missing} of the ${size} places are left: nobody else signed up.`);
  }
  return parts.join(' ');
}
