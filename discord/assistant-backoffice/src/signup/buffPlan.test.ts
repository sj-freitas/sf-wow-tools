import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '../types';
import { describeBuffs, planBuffs, type Buffer } from './buffPlan.ts';

/** `id` is also the name the tests look people up by. */
const member = (id: string, characterClass: string, role: Role, group: number): Buffer => ({
  id,
  characterClass,
  role,
  group,
});

const linesOf = (plan: ReturnType<typeof planBuffs>) =>
  plan.lines.map((line) => `${line.task}: ${line.entryIds.join(', ')}`);

describe('Autosort: the Totems assignment (Forever)', () => {
  it('gives each raid totem to its own shaman, the melee shaman Windfury (Wednesday’s raid)', () => {
    const plan = planBuffs([
      member('Ulbrick', 'Shaman', 'MELEE_DPS', 1),
      member('Zilloa', 'Priest', 'HEALER', 3),
      member('Fearless', 'Shaman', 'HEALER', 3),
      member('Lutaryon', 'Paladin', 'MELEE_DPS', 2),
      member('Enzef', 'Shaman', 'HEALER', 4),
    ]);
    assert.deepEqual(linesOf(plan), [
      'Windfury Totem: Ulbrick',
      'Strength of Earth Totem: Fearless',
      'Grace of Air Totem: Enzef',
    ]);
    assert.deepEqual(plan.missing, []);
    assert.equal(describeBuffs(plan), 'Totems: 3 of 3.');
  });

  it('gives a shaman two when there are fewer, never two of one element', () => {
    const plan = planBuffs([
      member('Resto', 'Shaman', 'HEALER', 1),
      member('Enh', 'Shaman', 'MELEE_DPS', 2),
    ]);
    // Windfury and Grace of Air are both Air: two shamans.
    assert.deepEqual(linesOf(plan), [
      'Windfury Totem: Enh',
      'Strength of Earth Totem: Resto',
      'Grace of Air Totem: Resto',
    ]);
  });

  it('says which totem nobody can drop', () => {
    const plan = planBuffs([member('Enh', 'Shaman', 'MELEE_DPS', 1)]);
    assert.deepEqual(linesOf(plan), ['Windfury Totem: Enh', 'Strength of Earth Totem: Enh']);
    assert.deepEqual(plan.missing, ['Grace of Air Totem']);
    assert.equal(describeBuffs(plan), 'Totems: 2 of 3, nobody for Grace of Air Totem.');
  });

  it('assigns nothing else: the priests’, druids’ and mages’ buffs and the paladins are left out', () => {
    const plan = planBuffs([
      member('Priest', 'Priest', 'HEALER', 1),
      member('Druid', 'Druid', 'HEALER', 1),
      member('Mage', 'Mage', 'RANGED_DPS', 2),
      member('Paladin', 'Paladin', 'HEALER', 2),
    ]);
    assert.deepEqual(plan.lines, []);
    assert.equal(describeBuffs(plan), 'No shaman in the groups for the raid totems.');
  });
});
