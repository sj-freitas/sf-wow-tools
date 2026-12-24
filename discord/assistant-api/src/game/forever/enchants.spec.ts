import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import enchants from './enchants';

/**
 * The two slots where the skill rule read Forever's own data wrong, and the corrections Sérgio
 * asked for on 2026-12-24. They are pinned here because the lists can be regenerated from the
 * recipe tiers (the file says how), and a regeneration would quietly drop them and put six
 * raiders back on one point for wearing the best boot enchant of their kind.
 */
describe("Forever's enchants: hands and feet", () => {
  const goodIn = (slot: string): readonly string[] =>
    enchants.find((entry) => entry.slot === slot)?.good ?? [];

  it('counts the best of each kind on boots, the run speed with them', () => {
    // Greater Agility at 315 is the whole slot's best recipe; these are 280 to 295 and there is
    // nothing bigger of their kind to wear.
    for (const enchant of [
      'Agility +7',
      'Spirit +5',
      'Stamina +7',
      'Speed Increase',
      'Minor Speed Increase',
    ]) {
      assert.ok(goodIn('FEET').includes(enchant), `${enchant} should be good on boots`);
    }
    // A lesser tier of a kind whose best is good still scores one.
    for (const enchant of ['Agility +5', 'Stamina +5', 'Stamina +4']) {
      assert.ok(!goodIn('FEET').includes(enchant), `${enchant} should not be good on boots`);
    }
  });

  it('counts Agility +10 on gloves, as it already counted Strength +10', () => {
    // The same enchant by another name: Greater Strength is 315 and Greater Agility 290, so the
    // skill rule let one through and not the other.
    for (const enchant of ['Strength +10', 'Agility +10', 'Haste +1%']) {
      assert.ok(goodIn('HANDS').includes(enchant), `${enchant} should be good on gloves`);
    }
    // Two tiers down, and Sérgio put the bar at +10.
    for (const enchant of ['Strength +7', 'Agility +7']) {
      assert.ok(!goodIn('HANDS').includes(enchant), `${enchant} should not be good on gloves`);
    }
  });
});
