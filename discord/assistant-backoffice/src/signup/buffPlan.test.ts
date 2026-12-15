import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '../types';
import { describeBuffs, planBuffs, type Buffer } from './buffPlan.ts';
import type { Blessings } from './blessings.ts';

/** `id` is also the name the tests look people up by. */
const member = (id: string, characterClass: string, role: Role, group: number): Buffer => ({
  id,
  characterClass,
  role,
  group,
});

const jobsOf = (plan: ReturnType<typeof planBuffs>) =>
  Object.fromEntries(plan.lines.map((line) => [line.entryIds[0], line.task]));

describe('Autosort: who buffs what (Forever)', () => {
  it('shares the groups out among the priests, DPS taking the bigger run', () => {
    const plan = planBuffs([
      member('HolyPriest', 'Priest', 'HEALER', 1),
      member('ShadowPriest', 'Priest', 'RANGED_DPS', 2),
      member('Mage', 'Mage', 'RANGED_DPS', 2),
      member('Rogue', 'Rogue', 'MELEE_DPS', 3),
    ]);
    assert.deepEqual(jobsOf(plan), {
      ShadowPriest: 'buffs Fortitude, Spirit and Shadow Protection (groups 1–2)',
      HolyPriest: 'buffs Fortitude, Spirit and Shadow Protection (group 3)',
      Mage: 'buffs Arcane Brilliance (groups 1–3)',
    });
    // No druid, and no shaman for the raid totems.
    assert.deepEqual(plan.missing, [
      'Gift of the Wild',
      'Windfury Totem',
      'Strength of Earth Totem',
      'Grace of Air Totem',
    ]);
    assert.match(describeBuffs(plan), /Nobody for: Gift of the Wild/);
  });

  it('splits Gift of the Wild and Arcane Brilliance by groups too (they reach a party)', () => {
    const plan = planBuffs([
      member('Resto', 'Druid', 'HEALER', 1),
      member('Boomkin', 'Druid', 'RANGED_DPS', 2),
      member('Mage1', 'Mage', 'RANGED_DPS', 3),
      member('Mage2', 'Mage', 'RANGED_DPS', 4),
    ]);
    const jobs = jobsOf(plan);
    // DPS first, taking the bigger run.
    assert.equal(jobs.Boomkin, 'buffs Gift of the Wild (groups 1–2)');
    assert.equal(jobs.Resto, 'buffs Gift of the Wild (groups 3–4)');
    assert.equal(jobs.Mage1, 'buffs Arcane Brilliance (groups 1–2)');
    assert.equal(jobs.Mage2, 'buffs Arcane Brilliance (groups 3–4)');
  });

  it('puts each line behind its class’s marker', () => {
    const plan = planBuffs([
      member('Priest', 'Priest', 'HEALER', 1),
      member('Druid', 'Druid', 'HEALER', 1),
      member('Mage', 'Mage', 'RANGED_DPS', 1),
      member('Shaman', 'Shaman', 'HEALER', 1),
      member('Paladin', 'Paladin', 'HEALER', 1),
    ]);
    assert.deepEqual(
      Object.fromEntries(plan.lines.map((line) => [line.entryIds[0], line.marker])),
      { Priest: 'MOON', Druid: 'CIRCLE', Mage: 'SQUARE', Shaman: 'TRIANGLE', Paladin: 'DIAMOND' },
    );
  });

  it('gives each raid totem to one shaman, one per element, the melee shaman first', () => {
    const plan = planBuffs([
      member('RestoShaman', 'Shaman', 'HEALER', 1),
      member('EnhShaman', 'Shaman', 'MELEE_DPS', 2),
    ]);
    assert.deepEqual(jobsOf(plan), {
      EnhShaman: 'drops Windfury Totem (raid) and Mana Spring Totem (group 2)',
      RestoShaman:
        'drops Strength of Earth Totem (raid), Grace of Air Totem (raid) and Mana Spring Totem (group 1)',
    });
  });

  it('with one shaman, Grace of Air has nobody: Windfury takes the Air slot', () => {
    const plan = planBuffs([member('Shaman', 'Shaman', 'HEALER', 1)]);
    assert.ok(plan.missing.includes('Grace of Air Totem'));
    assert.equal(
      jobsOf(plan).Shaman,
      'drops Windfury Totem (raid), Strength of Earth Totem (raid) and Mana Spring Totem (group 1)',
    );
  });

  it('a second shaman or paladin in a group gives the group something else', () => {
    const plan = planBuffs([
      member('Shaman1', 'Shaman', 'HEALER', 3),
      member('Shaman2', 'Shaman', 'HEALER', 3),
      member('Paladin1', 'Paladin', 'HEALER', 3),
      member('Paladin2', 'Paladin', 'TANK', 3),
      member('Paladin3', 'Paladin', 'MELEE_DPS', 4),
    ]);
    const jobs = jobsOf(plan);
    assert.match(jobs.Shaman1, /Mana Spring Totem \(group 3\)/);
    assert.match(jobs.Shaman2, /Healing Stream Totem \(group 3\)/);
    // Group 3 has a tank, so it is a melee group: Devotion, then Retribution.
    assert.equal(jobs.Paladin1, 'runs Devotion Aura (group 3)');
    assert.equal(jobs.Paladin2, 'runs Retribution Aura (group 3)');
    assert.equal(jobs.Paladin3, 'runs Devotion Aura (group 4)');
  });

  it('a caster group’s paladin runs a resistance aura for the raid, Shadow first', () => {
    const plan = planBuffs([
      member('Warrior', 'Warrior', 'TANK', 1),
      member('TankGroupPaladin', 'Paladin', 'HEALER', 1),
      member('Holy1', 'Paladin', 'HEALER', 2),
      member('Mage', 'Mage', 'RANGED_DPS', 2),
      member('Holy2', 'Paladin', 'HEALER', 3),
      member('Holy3', 'Paladin', 'HEALER', 4),
      member('Holy4', 'Paladin', 'HEALER', 4),
      member('Holy5', 'Paladin', 'HEALER', 4),
    ]);
    const jobs = jobsOf(plan);
    assert.equal(jobs.TankGroupPaladin, 'runs Devotion Aura (group 1)');
    assert.equal(jobs.Holy1, 'runs Shadow Resistance Aura (raid)');
    assert.equal(jobs.Holy2, 'runs Fire Resistance Aura (raid)');
    assert.equal(jobs.Holy3, 'runs Frost Resistance Aura (raid)');
    // Every resistance aura is running: the rest are for their own group.
    assert.equal(jobs.Holy4, 'runs Concentration Aura (group 4)');
    assert.equal(jobs.Holy5, 'runs Devotion Aura (group 4)');
  });

  it('gives the resistance auras the raid wants, and only those', () => {
    const casters = [
      member('Holy1', 'Paladin', 'HEALER', 1),
      member('Holy2', 'Paladin', 'HEALER', 2),
      member('Holy3', 'Paladin', 'HEALER', 3),
    ];
    const onyxia = planBuffs(casters, {}, { name: "Onyxia's Lair", resistances: ['fire'] });
    let jobs = jobsOf(onyxia);
    assert.equal(jobs.Holy1, 'runs Fire Resistance Aura (raid)');
    // Fire is all Onyxia wants: the others run an aura for their group.
    assert.equal(jobs.Holy2, 'runs Concentration Aura (group 2)');
    assert.match(describeBuffs(onyxia), /Resistance auras for Onyxia's Lair: Fire\./);

    // Nature and arcane have no paladin aura: they are passed over.
    const barrow = planBuffs(
      casters,
      {},
      {
        name: 'Barrow Deeps',
        resistances: ['frost', 'nature', 'arcane', 'fire'],
      },
    );
    jobs = jobsOf(barrow);
    assert.equal(jobs.Holy1, 'runs Frost Resistance Aura (raid)');
    assert.equal(jobs.Holy2, 'runs Fire Resistance Aura (raid)');
    assert.equal(jobs.Holy3, 'runs Concentration Aura (group 3)');

    // No raid known: Shadow, Fire, Frost, and the note says the location named none.
    const unknown = planBuffs(casters);
    assert.equal(jobsOf(unknown).Holy1, 'runs Shadow Resistance Aura (raid)');
    assert.match(describeBuffs(unknown), /Shadow, Fire, Frost: the location names no raid/);
  });

  it('adds each paladin’s Greater Blessings from the Pally Power config', () => {
    const blessings: Blessings = {
      Paladin1: { classes: { WARRIOR: 'might', ROGUE: 'might', MAGE: 'wisdom' }, players: {} },
      Paladin2: { classes: { WARRIOR: 'kings' }, players: {} },
    };
    const jobs = jobsOf(
      planBuffs(
        [member('Paladin1', 'Paladin', 'HEALER', 1), member('Paladin2', 'Paladin', 'HEALER', 2)],
        blessings,
      ),
    );
    assert.equal(
      jobs.Paladin1,
      'runs Shadow Resistance Aura (raid); gives Greater Blessings of Might, Wisdom',
    );
    assert.equal(
      jobs.Paladin2,
      'runs Fire Resistance Aura (raid); gives Greater Blessing of Kings',
    );
  });

  it('leaves out who has nothing to give, and says so when nobody does', () => {
    const plan = planBuffs([member('Rogue', 'Rogue', 'MELEE_DPS', 1)]);
    assert.deepEqual(plan.lines, []);
    assert.match(describeBuffs(plan), /Nobody in the groups gives a raid buff/);
  });

  it('stays within what an assignment holds', () => {
    const paladins = Array.from({ length: 40 }, (_, i) =>
      member(`Paladin${i}`, 'Paladin', 'HEALER', Math.floor(i / 5) + 1),
    );
    assert.ok(planBuffs(paladins).lines.length <= 30);
  });

  it('gives a priest each group when there are more priests than groups, and says when there is none', () => {
    const plan = planBuffs([
      member('P1', 'Priest', 'HEALER', 1),
      member('P2', 'Priest', 'HEALER', 1),
      member('P3', 'Priest', 'HEALER', 2),
    ]);
    assert.deepEqual(jobsOf(plan), {
      P1: 'buffs Fortitude, Spirit and Shadow Protection (group 1)',
      P2: 'buffs Fortitude, Spirit and Shadow Protection (group 2)',
    });
    const none = planBuffs([member('Mage', 'Mage', 'RANGED_DPS', 1)]);
    assert.deepEqual(none.missing.slice(0, 3), ['Fortitude', 'Spirit', 'Shadow Protection']);
  });
});
