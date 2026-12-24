import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { EquippedItemDto } from '../armory/armory-equipment';
import type { EnchantSlotConfig } from '../game/game-config';
import { scoreEnchants } from './enchant-score';

/** An equipped item as the armory parses one; only what the score reads is set. */
const item = (
  slot: string,
  options: {
    enchant?: string | null;
    permanent?: boolean;
    inventoryType?: string | null;
    name?: string;
  } = {},
): EquippedItemDto => ({
  slot,
  slotName: slot === 'MAIN_HAND' ? 'Main Hand' : slot[0] + slot.slice(1).toLowerCase(),
  inventoryType: options.inventoryType ?? null,
  id: 1,
  name: options.name ?? `${slot} item`,
  quality: 'epic',
  enchant: options.enchant ?? null,
  enchantPermanent: options.permanent ?? options.enchant !== undefined,
  lines: [],
});

const EXPECTED: EnchantSlotConfig[] = [
  { slot: 'HEAD' },
  { slot: 'WRIST', good: ['Strength +9'] },
  { slot: 'MAIN_HAND', good: ['Crusader', 'Fiery Weapon'] },
  { slot: 'OFF_HAND', inventoryTypes: ['SHIELD', 'WEAPONOFFHAND'] },
];

describe('scoreEnchants', () => {
  it('gives two points for a good enchant, one for any other, none for a bare slot', () => {
    const score = scoreEnchants(
      [
        item('HEAD', { enchant: 'Strength +8' }),
        item('WRIST', { enchant: 'Strength +9' }),
        item('MAIN_HAND', { enchant: 'Crusader' }),
        item('OFF_HAND', { inventoryType: 'SHIELD' }),
      ],
      EXPECTED,
    );
    assert.deepEqual(
      score.slots.map(({ slot, verdict, points }) => ({ slot, verdict, points })),
      [
        { slot: 'HEAD', verdict: 'enchanted', points: 1 },
        { slot: 'WRIST', verdict: 'good', points: 2 },
        { slot: 'MAIN_HAND', verdict: 'good', points: 2 },
        { slot: 'OFF_HAND', verdict: 'bare', points: 0 },
      ],
    );
    assert.equal(score.points, 5);
    // Head and the off hand have no good list, so they are worth one each: 1 + 2 + 2 + 1 = 6.
    assert.equal(score.max, 6);
    assert.equal(score.percent, 83);
    assert.equal(score.enchanted, 3);
    assert.equal(score.counted, 4);
  });

  it('does not count a temporary enchantment a consumable put there', () => {
    // Forever's armory really answers this for a warlock's weapon; counting it would score a
    // consumable as an enchant.
    const score = scoreEnchants(
      [item('MAIN_HAND', { enchant: 'Spellstone 3', permanent: false })],
      [{ slot: 'MAIN_HAND' }],
    );
    assert.deepEqual(score.slots[0].verdict, 'bare');
    assert.equal(score.slots[0].enchant, null);
    assert.equal(score.points, 0);
    assert.equal(score.counted, 1);
  });

  it('counts nothing for an empty slot, so it costs no points', () => {
    const score = scoreEnchants([item('HEAD', { enchant: 'Strength +8' })], EXPECTED);
    const bySlot = Object.fromEntries(score.slots.map((slot) => [slot.slot, slot]));
    assert.equal(bySlot.WRIST.verdict, 'none');
    assert.equal(bySlot.WRIST.item, null);
    assert.equal(bySlot.OFF_HAND.verdict, 'none');
    // Only the head counted, and it has no good list, so its point is full marks.
    assert.equal(score.counted, 1);
    assert.equal(score.max, 1);
    assert.equal(score.percent, 100);
  });

  it('leaves out an item whose kind takes no enchant, like a held-in-off-hand', () => {
    const score = scoreEnchants(
      [item('OFF_HAND', { inventoryType: 'HOLDABLE', name: 'Tome of the Lost' })],
      EXPECTED,
    );
    const offHand = score.slots.find((slot) => slot.slot === 'OFF_HAND')!;
    assert.equal(offHand.verdict, 'none');
    // The item is still reported, so the page can show what is worn there.
    assert.deepEqual(offHand.item?.name, 'Tome of the Lost');
    assert.equal(score.counted, 0);
    assert.equal(score.percent, 0);
  });

  it('compares an enchant whatever its case and spacing', () => {
    const score = scoreEnchants(
      [item('MAIN_HAND', { enchant: '  crusader  ' })],
      [{ slot: 'MAIN_HAND', good: ['Crusader'] }],
    );
    assert.equal(score.slots[0].verdict, 'good');
  });

  it('scores a character with nothing enchanted at nought, and a full one at 100', () => {
    const bare = scoreEnchants(
      [
        item('HEAD'),
        item('WRIST'),
        item('MAIN_HAND'),
        item('OFF_HAND', { inventoryType: 'SHIELD' }),
      ],
      EXPECTED,
    );
    assert.equal(bare.points, 0);
    assert.equal(bare.percent, 0);
    assert.equal(bare.enchanted, 0);

    const full = scoreEnchants(
      [
        item('HEAD', { enchant: 'Strength +8' }),
        item('WRIST', { enchant: 'Strength +9' }),
        item('MAIN_HAND', { enchant: 'Fiery Weapon' }),
        item('OFF_HAND', { inventoryType: 'SHIELD', enchant: 'Stamina +9' }),
      ],
      EXPECTED,
    );
    // Head and the off hand have no good list, so they cap at a point each: 1 + 2 + 2 + 1.
    assert.equal(full.points, 6);
    assert.equal(full.max, 6);
    assert.equal(full.percent, 100);
    assert.equal(full.enchanted, 4);
    assert.equal(full.counted, 4);
  });

  it('only offers the second point where the version says which enchants are good', () => {
    // Until a slot has a `good` list nothing in it can score two, so being enchanted is full marks
    // there — otherwise everyone would be capped at half for a bar nobody has set.
    const ungraded = scoreEnchants([item('HEAD', { enchant: 'Strength +8' })], [{ slot: 'HEAD' }]);
    assert.equal(ungraded.slots[0].maxPoints, 1);
    assert.equal(ungraded.percent, 100);

    const graded = scoreEnchants(
      [item('HEAD', { enchant: 'Strength +8' })],
      [{ slot: 'HEAD', good: ['Agility +8'] }],
    );
    assert.equal(graded.slots[0].maxPoints, 2);
    assert.equal(graded.slots[0].verdict, 'enchanted');
    assert.equal(graded.percent, 50);
  });

  it('says nothing was counted when the version expects no slots', () => {
    const score = scoreEnchants([item('HEAD', { enchant: 'Strength +8' })], []);
    assert.deepEqual(score.slots, []);
    assert.equal(score.max, 0);
    assert.equal(score.percent, 0);
  });
});
