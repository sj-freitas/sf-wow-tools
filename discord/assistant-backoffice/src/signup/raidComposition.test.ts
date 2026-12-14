import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '../types';
import {
  describePick,
  pickRaid,
  raidGroupCount,
  seatsFor,
  seededRank,
  type Candidate,
} from './raidComposition.ts';
import type { RaidSize, SignupStatus } from './signupApi';

/** `id` is also the name the tests look people up by. */
const person = (
  id: string,
  role: Role | null,
  over: Partial<Omit<Candidate, 'id' | 'role'>> = {},
): Candidate => ({
  id,
  role,
  characterRoles: [],
  status: 'AVAILABLE' as SignupStatus,
  placed: false,
  ...over,
});

const many = (prefix: string, role: Role, count: number, over = {}) =>
  Array.from({ length: count }, (_, i) => person(`${prefix}${i + 1}`, role, over));

const pick = (people: Candidate[], size: RaidSize, officers: string[] = [], seed = 'event-1') =>
  pickRaid({ people, officers: new Set(officers), seed, size });

const roleOf = (people: Candidate[], id: string) => people.find((p) => p.id === id)!.role;
const countRoles = (people: Candidate[], ids: string[]) =>
  ids.reduce<Record<string, number>>((counts, id) => {
    const role = roleOf(people, id) ?? 'none';
    counts[role] = (counts[role] ?? 0) + 1;
    return counts;
  }, {});

describe('Autosort: the composition of each raid size', () => {
  it('has the seats Sérgio gave, the DPS 60% ranged', () => {
    assert.deepEqual(seatsFor(5), { TANK: 1, HEALER: 1, RANGED_DPS: 2, MELEE_DPS: 1 });
    assert.deepEqual(seatsFor(10), { TANK: 1, HEALER: 2, RANGED_DPS: 4, MELEE_DPS: 3 });
    assert.deepEqual(seatsFor(20), { TANK: 2, HEALER: 3, RANGED_DPS: 9, MELEE_DPS: 6 });
    assert.deepEqual(seatsFor(40), { TANK: 2, HEALER: 6, RANGED_DPS: 19, MELEE_DPS: 13 });
  });
});

describe('Autosort: picking who joins from the bench', () => {
  const crowd = [
    ...many('Tank', 'TANK', 4),
    ...many('Healer', 'HEALER', 8),
    ...many('Ranged', 'RANGED_DPS', 30),
    ...many('Melee', 'MELEE_DPS', 20),
  ];

  it('fills a 10-man to its composition, from an empty setup', () => {
    const result = pick(crowd, 10);
    assert.equal(result.chosen.length, 10);
    assert.deepEqual(countRoles(crowd, result.chosen), {
      TANK: 1,
      HEALER: 2,
      RANGED_DPS: 4,
      MELEE_DPS: 3,
    });
    assert.equal(result.missing, 0);
    assert.deepEqual(result.switches, []);
  });

  it('fills a 40-man the same way', () => {
    const result = pick(crowd, 40);
    assert.deepEqual(countRoles(crowd, result.chosen), {
      TANK: 2,
      HEALER: 6,
      RANGED_DPS: 19,
      MELEE_DPS: 13,
    });
  });

  it('is the same pick every time for an event, and another for another event', () => {
    assert.deepEqual(pick(crowd, 10).chosen, pick(crowd, 10).chosen);
    assert.deepEqual(pick([...crowd].reverse(), 10).chosen.sort(), pick(crowd, 10).chosen.sort());
    const other = pick(crowd, 10, [], 'event-2');
    assert.notDeepEqual(other.chosen.sort(), pick(crowd, 10).chosen.sort());
    assert.notEqual(seededRank('event-1', 'Tank1'), seededRank('event-2', 'Tank1'));
  });

  it('takes Officers first', () => {
    const officers = ['Ranged30', 'Melee20', 'Tank4'];
    const result = pick(crowd, 10, officers);
    for (const id of officers) assert.ok(result.chosen.includes(id), id);
    assert.equal(result.officers, 3);
    assert.match(describePick(result, 10), /3 Officers first/);
  });

  it('takes the Available and Late before the Tentative', () => {
    const people = [
      person('Unsure', 'TANK', { status: 'TENTATIVE' }),
      person('Late', 'TANK', { status: 'LATE' }),
    ];
    assert.deepEqual(pick(people, 5).chosen.slice(0, 1), ['Late']);
  });

  it('keeps who is already in the groups, and only tops up', () => {
    const people = [
      person('MyTank', 'TANK', { placed: true }),
      person('MyHealer', 'HEALER', { placed: true }),
      ...many('Melee', 'MELEE_DPS', 5, { placed: true }),
      ...crowd,
    ];
    const result = pick(people, 10);
    assert.equal(result.chosen.length, 3);
    // The tank seat is taken; melee are over: the rest are a healer and ranged.
    assert.deepEqual(countRoles(people, result.chosen), { HEALER: 1, RANGED_DPS: 2 });
  });

  it('adds nobody when the groups already hold the raid size', () => {
    const people = [...many('Melee', 'MELEE_DPS', 12, { placed: true }), ...crowd];
    assert.deepEqual(pick(people, 10).chosen, []);
  });

  it('fills a short kind of DPS from the other', () => {
    const people = [
      person('Tank', 'TANK'),
      ...many('Healer', 'HEALER', 2),
      ...many('Melee', 'MELEE_DPS', 10),
      person('Ranged', 'RANGED_DPS'),
    ];
    assert.deepEqual(countRoles(people, pick(people, 10).chosen), {
      TANK: 1,
      HEALER: 2,
      RANGED_DPS: 1,
      MELEE_DPS: 6,
    });
  });

  it('prefers DPS who could also tank or heal, while the raid wants flex players', () => {
    const people = [
      person('Tank', 'TANK'),
      ...many('Healer', 'HEALER', 2),
      ...many('Ranged', 'RANGED_DPS', 10),
      ...many('Melee', 'MELEE_DPS', 10),
      person('FlexWarrior', 'MELEE_DPS', { characterRoles: ['MELEE_DPS', 'TANK'] }),
      person('FlexPriest', 'RANGED_DPS', { characterRoles: ['RANGED_DPS', 'HEALER'] }),
    ];
    const result = pick(people, 10);
    assert.ok(result.chosen.includes('FlexWarrior'));
    assert.ok(result.chosen.includes('FlexPriest'));
    assert.deepEqual(result.flex, { TANK: { have: 1, want: 1 }, HEALER: { have: 1, want: 1 } });
    assert.match(describePick(result, 10), /Flex: tanks 1\/1, healers 1\/1/);
  });

  it('but an Officer still comes before a flex player', () => {
    const people = [
      person('Tank', 'TANK'),
      ...many('Healer', 'HEALER', 2),
      ...many('Melee', 'MELEE_DPS', 4),
      person('FlexWarrior', 'MELEE_DPS', { characterRoles: ['MELEE_DPS', 'TANK'] }),
    ];
    const result = pick(people, 5, ['Melee1', 'Melee2', 'Melee3']);
    assert.ok(!result.chosen.includes('FlexWarrior'));
  });

  it('short of tanks, offers to switch someone whose character tanks, and picks DPS meanwhile', () => {
    const people = [
      person('Healer1', 'HEALER'),
      person('Healer2', 'HEALER'),
      person('Warrior', 'MELEE_DPS', { characterRoles: ['MELEE_DPS', 'TANK'] }),
      person('Druid', 'HEALER', { characterRoles: ['HEALER', 'TANK'] }),
      ...many('Ranged', 'RANGED_DPS', 10),
      ...many('Melee', 'MELEE_DPS', 10),
    ];
    const result = pick(people, 10);
    // Never takes a healer away to tank.
    assert.deepEqual(result.switches, [{ entryId: 'Warrior', from: 'MELEE_DPS', to: 'TANK' }]);
    assert.equal(result.chosen.length, 10);
    assert.equal(result.have.TANK, 0);

    // Said yes: the warrior is a tank now and takes the seat.
    const switched = people.map((p) => (p.id === 'Warrior' ? { ...p, role: 'TANK' as Role } : p));
    const again = pick(switched, 10);
    assert.ok(again.chosen.includes('Warrior'));
    assert.equal(again.have.TANK, 1);
    assert.deepEqual(again.switches, []);
  });

  it('offers someone already in the groups first', () => {
    const people = [
      person('Healer', 'HEALER'),
      person('PlacedWarrior', 'MELEE_DPS', { placed: true, characterRoles: ['TANK'] }),
      person('BenchWarrior', 'MELEE_DPS', { characterRoles: ['TANK'] }),
      ...many('Ranged', 'RANGED_DPS', 5),
    ];
    assert.deepEqual(
      pick(people, 5).switches.map((s) => s.entryId),
      ['PlacedWarrior'],
    );
  });

  it('offers nobody whose roles are not known', () => {
    const people = [person('Mystery', 'MELEE_DPS'), ...many('Ranged', 'RANGED_DPS', 5)];
    assert.deepEqual(pick(people, 5).switches, []);
  });

  it('says how many places are left when too few signed up', () => {
    const people = [
      person('Tank', 'TANK'),
      person('Healer', 'HEALER'),
      person('Mage', 'RANGED_DPS'),
    ];
    const result = pick(people, 10);
    assert.equal(result.missing, 7);
    assert.match(describePick(result, 10), /7 of the 10 places are left/);
  });
});

describe('Autosort: the groups that make the raid', () => {
  it('are those that hold the raid size; later groups stand by', () => {
    assert.equal(raidGroupCount(5, 5, 8), 1);
    assert.equal(raidGroupCount(10, 5, 8), 2);
    assert.equal(raidGroupCount(20, 5, 8), 4);
    assert.equal(raidGroupCount(40, 5, 8), 8);
    assert.equal(raidGroupCount(40, 5, 4), 4);
  });
});
