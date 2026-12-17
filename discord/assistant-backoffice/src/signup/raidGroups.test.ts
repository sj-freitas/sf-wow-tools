import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '../types';
import { arrangeGroups, describeArrangement, type Member } from './raidGroups.ts';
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
