import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '../types';
import {
  arrangeGroups,
  arrangeSides,
  describeArrangement,
  describeSides,
  type Member,
} from './raidGroups.ts';
import type { GroupRule } from './raidGroupRules.ts';

/** `id` is also the name the tests look people up by. */
const member = (
  id: string,
  characterClass: string,
  role: Role,
  group: number | null = 1,
): Member => ({
  id,
  characterClass,
  role,
  group,
});

/** Which group (1 for the first) `id` ends up in. */
const groupOf = (groups: string[][], id: string) => groups.findIndex((g) => g.includes(id)) + 1;
const together = (groups: string[][], ...ids: string[]) =>
  ids.every((id) => groupOf(groups, id) === groupOf(groups, ids[0]));

describe('Autosort', () => {
  it('puts the healers and then the mana DPS with the Shaman, and a Paladin in each group', () => {
    // A ten-player raid as it was picked, in no useful order.
    const members = [
      member('Tank1', 'Warrior', 'TANK', 1),
      member('Tank2', 'Warrior', 'TANK', 1),
      member('Shaman', 'Shaman', 'MELEE_DPS', 1),
      member('Rogue', 'Rogue', 'MELEE_DPS', 1),
      member('Ret', 'Paladin', 'MELEE_DPS', 1),
      member('PriestHeal', 'Priest', 'HEALER', 2),
      member('DruidHeal', 'Druid', 'HEALER', 2),
      member('HolyPala', 'Paladin', 'HEALER', 2),
      member('Warlock', 'Warlock', 'RANGED_DPS', 2),
      member('Moonkin', 'Druid', 'RANGED_DPS', 2),
    ];
    const { groups, results } = arrangeGroups(members, 5, 8);
    assert.equal(groups.length, 2);
    assert.ok(together(groups, 'Shaman', 'PriestHeal', 'DruidHeal', 'HolyPala', 'Warlock'));
    assert.notEqual(groupOf(groups, 'Ret'), groupOf(groups, 'HolyPala'));
    assert.equal(
      describeArrangement(results),
      'With a Shaman: Healers 3/3, Warlocks 1/1. No Shadow Priest in the groups. ' +
        'A Paladin in 2 of 2 groups.',
    );
  });

  it('takes healers first, then mages before hunters, when the Shaman’s group fills up', () => {
    const members = [
      member('Shaman', 'Shaman', 'MELEE_DPS'),
      member('Hunter1', 'Hunter', 'RANGED_DPS'),
      member('Hunter2', 'Hunter', 'RANGED_DPS'),
      member('Mage1', 'Mage', 'RANGED_DPS'),
      member('Heal1', 'Priest', 'HEALER'),
      member('Heal2', 'Druid', 'HEALER'),
      member('Heal3', 'Priest', 'HEALER'),
      member('Warrior', 'Warrior', 'TANK'),
    ];
    const { groups } = arrangeGroups(members, 5, 8);
    assert.ok(together(groups, 'Shaman', 'Heal1', 'Heal2', 'Heal3', 'Mage1'));
  });

  it('puts the Shadow Priest with the mana users once the Shaman rule is met', () => {
    const members = [
      member('Shaman', 'Shaman', 'MELEE_DPS'),
      member('Shadow', 'Priest', 'RANGED_DPS'),
      member('Heal1', 'Priest', 'HEALER'),
      member('Heal2', 'Paladin', 'HEALER'),
      member('Mage', 'Mage', 'RANGED_DPS'),
      member('Warrior1', 'Warrior', 'TANK'),
      member('Warrior2', 'Warrior', 'TANK'),
      member('Rogue1', 'Rogue', 'MELEE_DPS'),
      member('Rogue2', 'Rogue', 'MELEE_DPS'),
      member('Rogue3', 'Rogue', 'MELEE_DPS'),
    ];
    const { groups, results } = arrangeGroups(members, 5, 8);
    assert.ok(together(groups, 'Shaman', 'Shadow', 'Heal1', 'Heal2', 'Mage'));
    assert.match(
      describeArrangement(results),
      /With a Shadow Priest: Healers 2\/2, Mages 1\/1, Shamans 1\/1\./,
    );
  });

  it('keeps an earlier rule over a later one: a mage with the Shaman beats healers with the Shadow Priest', () => {
    const members = [
      member('Shaman', 'Shaman', 'MELEE_DPS'),
      member('Shadow', 'Priest', 'RANGED_DPS'),
      member('Heal1', 'Priest', 'HEALER'),
      member('Heal2', 'Druid', 'HEALER'),
      member('Heal3', 'Priest', 'HEALER'),
      member('Mage', 'Mage', 'RANGED_DPS'),
      member('Warrior1', 'Warrior', 'TANK'),
      member('Warrior2', 'Warrior', 'TANK'),
      member('Rogue1', 'Rogue', 'MELEE_DPS'),
      member('Rogue2', 'Rogue', 'MELEE_DPS'),
    ];
    const { groups } = arrangeGroups(members, 5, 8);
    assert.ok(together(groups, 'Shaman', 'Heal1', 'Heal2', 'Heal3', 'Mage'));
    assert.notEqual(groupOf(groups, 'Shadow'), groupOf(groups, 'Shaman'));
  });

  it('spreads two Shamans so every mana user has one', () => {
    const members = [
      member('Shaman1', 'Shaman', 'MELEE_DPS'),
      member('Shaman2', 'Shaman', 'MELEE_DPS'),
      ...['Heal1', 'Heal2', 'Heal3', 'Heal4'].map((id) => member(id, 'Priest', 'HEALER')),
      ...['Mage1', 'Mage2', 'Mage3', 'Mage4'].map((id) => member(id, 'Mage', 'RANGED_DPS')),
    ];
    const { groups, results } = arrangeGroups(members, 5, 8);
    assert.notEqual(groupOf(groups, 'Shaman1'), groupOf(groups, 'Shaman2'));
    assert.match(describeArrangement(results), /With a Shaman: Healers 4\/4, Mages 4\/4\./);
  });

  it('counts a Restoration Shaman as a Healer, the first thing it matches', () => {
    const members = [
      member('RestoShaman', 'Shaman', 'HEALER'),
      member('Shadow', 'Priest', 'RANGED_DPS'),
      member('Warrior', 'Warrior', 'TANK'),
    ];
    const { results } = arrangeGroups(members, 5, 8);
    assert.match(describeArrangement(results), /With a Shadow Priest: Healers 1\/1\./);
  });

  it('leaves people where they are when no rule cares, and packs the groups from 1', () => {
    const members = [
      ...['A', 'B', 'C', 'D', 'E'].map((id) => member(id, 'Warrior', 'MELEE_DPS', 1)),
      ...['F', 'G'].map((id) => member(id, 'Rogue', 'MELEE_DPS', 3)),
    ];
    const { groups } = arrangeGroups(members, 5, 8);
    assert.deepEqual(groups, [
      ['A', 'B', 'C', 'D', 'E'],
      ['F', 'G'],
    ]);
  });

  it('numbers the groups melee and tanks first, then ranged DPS, then healers', () => {
    // No rules: nobody moves, so only the numbering changes.
    const members = [
      ...['H1', 'H2', 'H3', 'H4'].map((id) => member(id, 'Priest', 'HEALER', 1)),
      member('HMage', 'Mage', 'RANGED_DPS', 1),
      ...['M1', 'M2', 'M3', 'M4', 'M5'].map((id) => member(id, 'Mage', 'RANGED_DPS', 2)),
      member('T1', 'Warrior', 'TANK', 3),
      ...['R1', 'R2'].map((id) => member(id, 'Rogue', 'MELEE_DPS', 3)),
      ...['M6', 'M7'].map((id) => member(id, 'Mage', 'RANGED_DPS', 3)),
    ];
    const { groups } = arrangeGroups(members, 5, 8, []);
    assert.deepEqual(groups, [
      ['T1', 'M6', 'M7', 'R1', 'R2'],
      ['M1', 'M2', 'M3', 'M4', 'M5'],
      ['H1', 'H2', 'H3', 'H4', 'HMage'],
    ]);
  });

  it('puts a tie between sides on the earlier one, and the group with more of its side, then more tanks, first', () => {
    const members = [
      // Two ranged, two melee: a melee group, after the ones with more melee.
      ...['A1', 'A2'].map((id) => member(id, 'Mage', 'RANGED_DPS', 1)),
      ...['A3', 'A4'].map((id) => member(id, 'Rogue', 'MELEE_DPS', 1)),
      // Four melee, no tank.
      ...['B1', 'B2', 'B3', 'B4'].map((id) => member(id, 'Rogue', 'MELEE_DPS', 2)),
      // Four melee, two of them tanks: before the group with none.
      ...['C1', 'C2'].map((id) => member(id, 'Warrior', 'TANK', 3)),
      ...['C3', 'C4'].map((id) => member(id, 'Rogue', 'MELEE_DPS', 3)),
    ];
    const { groups } = arrangeGroups(members, 5, 8, []);
    assert.deepEqual(
      groups.map((group) => group[0][0]),
      ['C', 'B', 'A'],
    );
  });

  it('numbers Autosort’s own groups the same way: the melee group before the healers’', () => {
    const members = [
      member('Shaman', 'Shaman', 'MELEE_DPS', 1),
      member('PriestHeal', 'Priest', 'HEALER', 1),
      member('DruidHeal', 'Druid', 'HEALER', 1),
      member('HolyPala', 'Paladin', 'HEALER', 1),
      member('Warlock', 'Warlock', 'RANGED_DPS', 1),
      member('Tank1', 'Warrior', 'TANK', 2),
      member('Tank2', 'Warrior', 'TANK', 2),
      member('Rogue', 'Rogue', 'MELEE_DPS', 2),
      member('Ret', 'Paladin', 'MELEE_DPS', 2),
      member('Moonkin', 'Druid', 'RANGED_DPS', 2),
    ];
    const { groups } = arrangeGroups(members, 5, 8);
    assert.equal(groupOf(groups, 'Tank1'), 1);
    assert.equal(groupOf(groups, 'PriestHeal'), 2);
  });

  it('lists each group’s tanks, then healers, then ranged and melee', () => {
    const members = [
      member('Melee', 'Rogue', 'MELEE_DPS'),
      member('Ranged', 'Mage', 'RANGED_DPS'),
      member('Healer', 'Priest', 'HEALER'),
      member('Tank', 'Warrior', 'TANK'),
    ];
    assert.deepEqual(arrangeGroups(members, 5, 8).groups, [['Tank', 'Healer', 'Ranged', 'Melee']]);
  });

  it('places everyone once, never more than a group holds, and gives the same answer each time', () => {
    const classes: [string, Role][] = [
      ['Shaman', 'HEALER'],
      ['Priest', 'RANGED_DPS'],
      ['Paladin', 'MELEE_DPS'],
      ['Mage', 'RANGED_DPS'],
      ['Hunter', 'RANGED_DPS'],
      ['Warlock', 'RANGED_DPS'],
      ['Warrior', 'TANK'],
      ['Druid', 'HEALER'],
      ['Rogue', 'MELEE_DPS'],
    ];
    const members = Array.from({ length: 37 }, (_, i) =>
      member(`P${i}`, classes[i % classes.length][0], classes[i % classes.length][1], (i % 8) + 1),
    );
    const { groups } = arrangeGroups(members, 5, 8);
    assert.equal(groups.length, 8);
    assert.ok(groups.every((group) => group.length <= 5));
    assert.deepEqual(groups.flat().sort(), members.map((m) => m.id).sort());
    assert.deepEqual(arrangeGroups(members, 5, 8).groups, groups);
  });

  it('follows whatever rules it is given', () => {
    const rules: GroupRule[] = [
      { kind: 'every-group', why: 'test', provider: { label: 'Warrior', classes: ['Warrior'] } },
    ];
    const members = [
      ...['W1', 'W2'].map((id) => member(id, 'Warrior', 'TANK', 1)),
      ...['R1', 'R2', 'R3', 'R4', 'R5', 'R6'].map((id) => member(id, 'Rogue', 'MELEE_DPS', 2)),
    ];
    const { groups, results } = arrangeGroups(members, 5, 8, rules);
    assert.notEqual(groupOf(groups, 'W1'), groupOf(groups, 'W2'));
    assert.equal(describeArrangement(results), 'A Warrior in 2 of 2 groups.');
  });

  it('has nothing to do without anyone in the groups', () => {
    assert.deepEqual(arrangeGroups([], 5, 8), { groups: [], results: [] });
  });
});

describe('Autosort for a raid split by group (Onyxia: odd groups left, even right)', () => {
  // A 40 as signed up: 3 tanks, 10 healers, 12 melee, 15 ranged, in no useful order.
  const forty = (): Member[] => {
    const people: [string, Role, number][] = [
      ['Warrior', 'TANK', 2],
      ['Druid', 'TANK', 1],
      ['Priest', 'HEALER', 4],
      ['Paladin', 'HEALER', 3],
      ['Shaman', 'HEALER', 2],
      ['Druid', 'HEALER', 1],
      ['Rogue', 'MELEE_DPS', 5],
      ['Warrior', 'MELEE_DPS', 4],
      ['Paladin', 'MELEE_DPS', 1],
      ['Shaman', 'MELEE_DPS', 2],
      ['Mage', 'RANGED_DPS', 6],
      ['Warlock', 'RANGED_DPS', 4],
      ['Hunter', 'RANGED_DPS', 3],
      ['Priest', 'RANGED_DPS', 1],
      ['Druid', 'RANGED_DPS', 1],
    ];
    const list = people.flatMap(([characterClass, role, count]) =>
      Array.from({ length: count }, (_, k) => ({ characterClass, role, k })),
    );
    return list.map(({ characterClass, role, k }, i) =>
      member(`${characterClass}-${role}-${k}`, characterClass, role, (i % 8) + 1),
    );
  };
  const side = (group: number) => (group % 2 === 1 ? 'odd' : 'even');
  const count = (
    groups: string[][],
    members: Member[],
    which: 'odd' | 'even',
    keep: (m: Member) => boolean,
  ) => members.filter((m) => keep(m) && side(groupOf(groups, m.id)) === which).length;
  /** What a group mostly is, as the groups are numbered: 0 melee and tanks, 1 ranged, 2 healers. */
  const kind = (group: string[], members: Member[]) => {
    const roles = group.map((id) => members.find((m) => m.id === id)!.role);
    const sides = [
      roles.filter((r) => r === 'TANK' || r === 'MELEE_DPS').length,
      roles.filter((r) => r === 'RANGED_DPS').length,
      roles.filter((r) => r === 'HEALER').length,
    ];
    return sides.indexOf(Math.max(...sides));
  };

  it('gives the odd and the even groups as many tanks, healers, melee and ranged, each class too', () => {
    const members = forty();
    const { groups, sides } = arrangeSides(members, 5, 8);
    assert.equal(groups.length, 8);
    assert.ok(groups.every((group) => group.length <= 5));
    assert.deepEqual(groups.flat().sort(), members.map((m) => m.id).sort());
    for (const role of ['TANK', 'HEALER', 'MELEE_DPS', 'RANGED_DPS'] as Role[]) {
      const odd = count(groups, members, 'odd', (m) => m.role === role);
      const even = count(groups, members, 'even', (m) => m.role === role);
      assert.ok(Math.abs(odd - even) <= 1, `${role}: ${odd} odd, ${even} even`);
      for (const characterClass of new Set(members.map((m) => m.characterClass))) {
        const keep = (m: Member) => m.role === role && m.characterClass === characterClass;
        const diff = count(groups, members, 'odd', keep) - count(groups, members, 'even', keep);
        assert.ok(Math.abs(diff) <= 1, `${characterClass} ${role}`);
      }
    }
    assert.equal(
      describeSides(sides),
      'Odd and even groups: tanks 2/1, healers 5/5, melee 6/6, ranged 7/8.',
    );
  });

  it('numbers each side’s groups as any raid’s: melee and tanks first, then ranged, then healers', () => {
    const members = forty();
    const { groups } = arrangeSides(members, 5, 8);
    for (const first of [0, 1]) {
      const kinds = [first, first + 2, first + 4, first + 6].map((g) => kind(groups[g], members));
      assert.deepEqual(
        kinds,
        [...kinds].sort((a, b) => a - b),
        `${first === 0 ? 'odd' : 'even'}: ${kinds.join(', ')}`,
      );
    }
  });

  it('moves nobody when pressed again, and gives the same answer each time', () => {
    const members = forty();
    const { groups } = arrangeSides(members, 5, 8);
    assert.deepEqual(arrangeSides(members, 5, 8).groups, groups);
    // As the setup gives them next time: in group order, each in the group it was put in.
    const again = groups.flatMap((group, g) =>
      group.map((id) => ({ ...members.find((m) => m.id === id)!, group: g + 1 })),
    );
    assert.deepEqual(arrangeSides(again, 5, 8).groups, groups);
  });

  it('puts one tank on each side, and the main tank stays in group 1', () => {
    const members = [
      member('Mt', 'Warrior', 'TANK', 1),
      member('Ot', 'Warrior', 'TANK', 1),
      ...['H1', 'H2'].map((id) => member(id, 'Priest', 'HEALER', 2)),
      ...['M1', 'M2', 'M3'].map((id) => member(id, 'Rogue', 'MELEE_DPS', 1)),
      ...['R1', 'R2', 'R3'].map((id) => member(id, 'Mage', 'RANGED_DPS', 2)),
    ];
    const { groups } = arrangeSides(members, 5, 2);
    assert.equal(groupOf(groups, 'Mt'), 1);
    assert.equal(groupOf(groups, 'Ot'), 2);
    assert.notEqual(groupOf(groups, 'H1'), groupOf(groups, 'H2'));
  });

  it('numbers the groups from 1 without a gap when the raid isn’t full', () => {
    const members = forty().slice(0, 23);
    const { groups } = arrangeSides(members, 5, 8);
    assert.ok(groups.every((group) => group.length > 0));
    assert.deepEqual(groups.flat().sort(), members.map((m) => m.id).sort());
  });

  it('still follows the rules on each side, and adds their results up', () => {
    const members = forty();
    const { results } = arrangeSides(members, 5, 8);
    assert.match(describeArrangement(results), /A Paladin in \d of 8 groups\./);
  });

  it('has nothing to split in a single group', () => {
    const members = [member('A', 'Warrior', 'TANK'), member('B', 'Priest', 'HEALER')];
    const { groups, sides } = arrangeSides(members, 5, 8);
    assert.deepEqual(groups, arrangeGroups(members, 5, 8).groups);
    assert.equal(describeSides(sides), '');
  });
});
