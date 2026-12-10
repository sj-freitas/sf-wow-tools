import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import FIXTURE from './armory-statistics.fixture.json';
import { statGroups, type StatGroupDto, type StatisticsResponse } from './armory-statistics';

// Shivan Darkwhisp's stats (a level 60 warrior tank with a shield) as Forever's EU armory answered
// for them (December 2026), without the links and retail-only parts the page doesn't use.
const BODY = FIXTURE as StatisticsResponse;

const valuesOf = (groups: StatGroupDto[]) =>
  Object.fromEntries(
    groups.map((group) => [
      group.key,
      Object.fromEntries(group.stats.map((stat) => [stat.name, stat.value])),
    ]),
  );

describe('statGroups', () => {
  const groups = statGroups(BODY, { level: 60, hasShield: true });
  const stat = (group: string, key: string) =>
    groups.find((g) => g.key === group)!.stats.find((s) => s.key === key)!;

  it('writes the character sheet’s groups and values as the game does, every enhancement too', () => {
    assert.deepEqual(valuesOf(groups), {
      // Rage isn't shown: only mana is.
      general: { Health: '7,169' },
      attributes: {
        Strength: '267',
        Agility: '120',
        Stamina: '384',
        Intellect: '30',
        Spirit: '45',
      },
      enhancements: {
        'Attack Power': '712',
        'Ranged Attack Power': '298',
        'Melee Hit': '4.0%',
        'Spell Hit': '4.0%',
        'Critical Strike': '11.0%',
        Haste: '0.0%',
        Expertise: '0.0%',
        'Armor Penetration': '0',
        'Spell Power': '0',
        'Bonus Healing': '0',
        'Spell Penetration': '0',
      },
      defense: {
        Defense: '442',
        Dodge: '13.6%',
        Block: '15.7%',
        Parry: '14.7%',
        Armor: '6,339',
      },
      avoidance: {
        'Chance to be missed': '10.1%',
        Avoidance: '38.4%',
        'With block': '54.1%',
        'Chance to be crit': '0.0%',
      },
      resistances: { Fire: '16', Nature: '8', Frost: '8', Shadow: '8', Arcane: '8' },
    });
    assert.equal(groups.find((g) => g.key === 'avoidance')!.note, 'vs a level 63 boss');
  });

  it('marks what gear raises, and a met cap', () => {
    assert.equal(stat('attributes', 'strength').tone, 'up');
    assert.equal(stat('attributes', 'intellect').tone, undefined);
    assert.equal(stat('avoidance', 'crit-taken').tone, 'good');
    assert.deepEqual(stat('attributes', 'strength').lines, [
      { text: 'Base 117' },
      { text: '+150 from gear and effects', tone: 'green' },
    ]);
  });

  it('explains Defense above the level’s cap, and each part of a best-of', () => {
    assert.deepEqual(stat('defense', 'defense').lines.slice(-2), [
      { text: '+5.68% chance to dodge, block and parry', tone: 'gold' },
      { text: '−5.68% chance to be hit and critically hit', tone: 'gold' },
    ]);
    assert.deepEqual(stat('enhancements', 'crit').lines, [
      { text: 'Melee', right: '11.0%' },
      { text: 'Ranged', right: '5.9%' },
      { text: 'Spell', right: '0.0%' },
    ]);
  });

  it('shows Melee Hit and Spell Hit apart, ranged under melee only when it differs', () => {
    assert.deepEqual(stat('enhancements', 'melee-hit').lines, [{ text: 'Rating', right: '40' }]);
    assert.deepEqual(stat('enhancements', 'spell-hit').lines, [{ text: 'Rating', right: '40' }]);
    const caster = statGroups(
      {
        ...BODY,
        melee_hit: { value: 1, rating_normalized: 10 },
        ranged_hit: { value: 4, rating_normalized: 10 },
        spell_hit: { value: 3, rating_normalized: 0 },
      },
      { level: 60, hasShield: false },
    );
    const hit = (key: string) =>
      caster.find((g) => g.key === 'enhancements')!.stats.find((s) => s.key === key)!;
    assert.equal(hit('melee-hit').value, '1.0%');
    assert.deepEqual(hit('melee-hit').lines, [
      { text: 'Rating', right: '10' },
      { text: 'Ranged', right: '4.0%' },
    ]);
    assert.equal(hit('spell-hit').value, '3.0%');
    assert.deepEqual(hit('spell-hit').lines, []);
  });

  it('leaves Block out without a shield, and says how much defense is missing', () => {
    const low = statGroups(
      { ...BODY, defense: { base: 300, effective: 400 } },
      { level: 60, hasShield: false },
    );
    const values = valuesOf(low);
    assert.equal(values.defense.Block, undefined);
    assert.equal(values.avoidance['With block'], undefined);
    // A level 63 boss's 315 skill over 400 defense: 5% − 3.4% = 1.6% to crit, 40 defense short.
    assert.equal(values.avoidance['Chance to be crit'], '1.6%');
    const critTaken = low
      .find((g) => g.key === 'avoidance')!
      .stats.find((s) => s.key === 'crit-taken')!;
    assert.deepEqual(critTaken.lines, [
      { text: '40 more defense to be uncrittable.', tone: 'gold' },
    ]);
  });

  it('shows mana, and expertise as the percentage the armory gives', () => {
    // A guildmate's: "+10 Expertise" on gear answers 1, and a second weapon has its own.
    const caster = statGroups(
      {
        ...BODY,
        power: 4210,
        power_type: { name: 'Mana' },
        expertise: 1,
        off_hand_expertise: 0.5,
        off_hand_damage_max: 80,
      },
      { level: 60, hasShield: false },
    );
    assert.equal(valuesOf(caster).general.Mana, '4,210');
    const expertise = caster
      .find((g) => g.key === 'enhancements')!
      .stats.find((s) => s.key === 'expertise')!;
    assert.equal(expertise.value, '1.0%');
    assert.deepEqual(expertise.lines.slice(0, 2), [
      { text: 'Main hand', right: '1.0%' },
      { text: 'Off hand', right: '0.5%' },
    ]);
  });

  it('gives only the enhancements, at 0, for an empty answer', () => {
    assert.deepEqual(
      statGroups({}, { level: 60, hasShield: false }).map((group) => group.key),
      ['enhancements'],
    );
  });
});
