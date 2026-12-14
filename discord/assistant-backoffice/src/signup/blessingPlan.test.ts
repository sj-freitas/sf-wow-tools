import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describePlan, planBlessings } from './blessingPlan.ts';
import type { Blessing } from './blessings.ts';
import type { Role } from '../types.ts';
import type { Entry } from './signupApi.ts';

/** What Forever has: Wisdom, Might and Kings (its paladin spellbook has no others). */
const FOREVER: Blessing[] = ['wisdom', 'might', 'kings'];

let next = 0;
const person = (characterClass: string, role: Role, name?: string): Entry =>
  ({
    id: `entry-${(next += 1)}`,
    characterName: name ?? `${characterClass} ${next}`,
    characterClass,
    role,
    status: 'AVAILABLE',
  }) as Entry;

const paladin = (role: Role, name: string) => person('Paladin', role, name);

describe('planBlessings', () => {
  it('gives every class what it lives on with one paladin', () => {
    const holy = paladin('HEALER', 'Holy Hands');
    const placed = [
      holy,
      person('Warrior', 'TANK'),
      person('Rogue', 'MELEE_DPS'),
      person('Mage', 'RANGED_DPS'),
      person('Priest', 'HEALER'),
    ];
    const plan = planBlessings(placed, FOREVER);
    assert.deepEqual(plan.blessings[holy.id].classes, {
      PALADIN: 'wisdom',
      WARRIOR: 'might',
      ROGUE: 'might',
      MAGE: 'wisdom',
      PRIEST: 'wisdom',
    });
    assert.equal(plan.paladins.length, 1);
    assert.deepEqual(plan.spare, []);
  });

  it('adds Kings with a second paladin, and the rest with a third', () => {
    const one = paladin('HEALER', 'One');
    const two = paladin('MELEE_DPS', 'Two');
    const three = paladin('TANK', 'Three');
    const placed = [one, two, three, person('Hunter', 'RANGED_DPS'), person('Warrior', 'TANK')];
    const plan = planBlessings(placed, FOREVER);

    // Hunters would rather have Wisdom than Might, and only a third paladin gives them both.
    assert.equal(plan.blessings[one.id].classes.HUNTER, 'wisdom');
    assert.equal(plan.blessings[two.id].classes.HUNTER, 'kings');
    assert.equal(plan.blessings[three.id].classes.HUNTER, 'might');
    // A warrior has nothing to spend mana on, so the third paladin gives them nothing.
    assert.equal(plan.blessings[one.id].classes.WARRIOR, 'might');
    assert.equal(plan.blessings[two.id].classes.WARRIOR, 'kings');
    assert.equal(plan.blessings[three.id].classes.WARRIOR, undefined);
    assert.deepEqual(plan.spare, []);
  });

  it('leaves a fourth paladin empty: there is nothing left to give', () => {
    const [one, two, three, four] = [
      paladin('HEALER', 'One'),
      paladin('HEALER', 'Two'),
      paladin('HEALER', 'Three'),
      paladin('HEALER', 'Four'),
    ];
    const plan = planBlessings([one, two, three, four, person('Shaman', 'HEALER')], FOREVER);
    assert.deepEqual(plan.spare, ['Four']);
    assert.equal(plan.blessings[four.id], undefined);
    assert.equal(plan.paladins.length, 3);
  });

  it('gives a Retribution paladin and a feral druid Might of their own', () => {
    const holy = paladin('HEALER', 'Holy Hands');
    const ret = paladin('MELEE_DPS', 'Smiter');
    const feral = person('Druid', 'MELEE_DPS', 'Clawz');
    const bear = person('Druid', 'TANK', 'Bearz');
    const moonkin = person('Druid', 'RANGED_DPS', 'Boomer');
    const plan = planBlessings([holy, ret, feral, bear, moonkin], FOREVER);

    // Their class column still gives Wisdom (the healers and the moonkin want it)…
    assert.equal(plan.blessings[holy.id].classes.DRUID, 'wisdom');
    assert.equal(plan.blessings[holy.id].classes.PALADIN, 'wisdom');
    // …and the three who fight get Might instead, as their own assignment.
    assert.deepEqual(plan.blessings[holy.id].players, {
      [ret.id]: 'might',
      [feral.id]: 'might',
      [bear.id]: 'might',
    });
    assert.ok(!(moonkin.id in plan.blessings[holy.id].players), 'a moonkin keeps Wisdom');
    assert.deepEqual(plan.exceptions, [
      'Retribution paladins: Smiter',
      'Feral druids: Clawz, Bearz',
    ]);
  });

  it('only sets what the version has: no Salvation where there is none', () => {
    const holy = paladin('HEALER', 'Holy Hands');
    const plan = planBlessings([holy, person('Priest', 'HEALER')], ['wisdom', 'kings']);
    assert.deepEqual(Object.values(plan.blessings[holy.id].classes), ['wisdom', 'wisdom']);
    // With Might missing, a warrior's list falls back to the rest of it.
    const warriors = planBlessings([holy, person('Warrior', 'TANK')], ['kings']);
    assert.equal(warriors.blessings[holy.id].classes.WARRIOR, 'kings');
  });

  it('has nothing to say without a paladin in the groups', () => {
    const plan = planBlessings([person('Warrior', 'TANK'), person('Mage', 'RANGED_DPS')], FOREVER);
    assert.deepEqual(plan.blessings, {});
    assert.deepEqual(plan.paladins, []);
    assert.match(describePlan(plan), /No paladin is in the groups/);
  });

  it('ignores a class Pally Power has no column for, and says which', () => {
    const holy = paladin('HEALER', 'Holy Hands');
    const plan = planBlessings([holy, person('Death Knight', 'TANK')], FOREVER);
    assert.deepEqual(plan.unknown, ['Death Knight']);
    assert.equal(plan.blessings[holy.id].classes.PALADIN, 'wisdom');
  });

  it('gives the same answer every time, in setup order', () => {
    const placed = [
      paladin('HEALER', 'One'),
      paladin('HEALER', 'Two'),
      person('Mage', 'RANGED_DPS'),
    ];
    assert.deepEqual(planBlessings(placed, FOREVER), planBlessings(placed, FOREVER));
    assert.deepEqual(
      planBlessings(placed, FOREVER).paladins.map((p) => p.name),
      ['One', 'Two'],
    );
  });
});

describe('describePlan', () => {
  it('says who hands out what', () => {
    const one = paladin('HEALER', 'One');
    const two = paladin('MELEE_DPS', 'Two');
    const note = describePlan(
      planBlessings([one, two, person('Warrior', 'TANK'), person('Mage', 'RANGED_DPS')], FOREVER),
    );
    assert.match(note, /One: Wisdom, Might/);
    assert.match(note, /Two: Kings/);
    assert.match(note, /Retribution paladins: Two/);
  });
});
