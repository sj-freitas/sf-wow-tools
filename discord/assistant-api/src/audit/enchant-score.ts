import type { EnchantSlotConfig } from '../game/game-config';
import type { EquippedItemDto } from '../armory/armory-equipment';

/**
 * What the audit made of one slot:
 *
 *  - `good` — enchanted with one the version's config calls good: two points.
 *  - `enchanted` — enchanted, but not one of those: one point.
 *  - `bare` — an item that takes an enchant and hasn't got one: no points, and counted.
 *  - `none` — nothing to enchant: the slot is empty, or what is worn there takes no enchant (a
 *    caster's held-in-off-hand). Not counted either way, so an empty slot never costs anyone a
 *    point.
 */
export type EnchantVerdict = 'good' | 'enchanted' | 'bare' | 'none';

export interface EnchantSlotResult {
  /** As the armory types it (`MAIN_HAND`), and as it names it ("Main Hand"). */
  slot: string;
  slotName: string;
  /** What is worn there; null when the slot is empty. */
  item: { id: number; name: string; quality: string } | null;
  /** The permanent enchantment on it, null without one. A temporary one is never reported here. */
  enchant: string | null;
  verdict: EnchantVerdict;
  /** 0, 1 or 2. */
  points: number;
  /**
   * The most this slot could have earned: 2 where the version says which enchants are good, and 1
   * where it doesn't yet, since nothing in that slot can score two. 0 for a slot not counted. That
   * keeps the percentage "how close to the best you could do" rather than marking everyone down
   * for a bar that hasn't been set.
   */
  maxPoints: number;
}

export interface EnchantScore {
  /** Every slot the version audits, in the order its config lists them. */
  slots: EnchantSlotResult[];
  /** The points earned and the most they could have been (`maxPoints` summed). */
  points: number;
  max: number;
  /** `points` out of `max` as a whole percentage; 0 when there was nothing to count. */
  percent: number;
  /** Slots that earned at least a point, out of those counted. */
  enchanted: number;
  counted: number;
}

/** How enchant names are compared: whatever the case, and however it is spaced. */
const key = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Scores one character's gear against the slots a version expects enchanted
 * (`GameConfig.enchants`), on Sérgio's scale: an enchanted item is a point, and one carrying an
 * enchant the config calls good is two.
 *
 * Only **permanent** enchantments count. The armory reports a temporary one a consumable put there
 * (a sharpening stone, a warlock's spellstone) in the same place, and `EquippedItemDto.enchant`
 * shows either — counting those would score a consumable as an enchant, so this reads
 * `enchantPermanent`.
 */
export function scoreEnchants(
  items: readonly EquippedItemDto[],
  expected: readonly EnchantSlotConfig[],
): EnchantScore {
  const bySlot = new Map(items.map((item) => [item.slot, item]));
  const slots = expected.map((config): EnchantSlotResult => {
    const item = bySlot.get(config.slot);
    const base = {
      slot: config.slot,
      slotName: item?.slotName ?? config.slot,
      item: item ? { id: item.id, name: item.name, quality: item.quality } : null,
    };
    // Nothing worn, or what is worn there takes no enchant: not the raider's doing, so not counted.
    const takesOne =
      item !== undefined &&
      (config.inventoryTypes === undefined ||
        config.inventoryTypes.includes(item.inventoryType ?? ''));
    if (!takesOne) return { ...base, enchant: null, verdict: 'none', points: 0, maxPoints: 0 };

    // Two points are only on offer where the version has said which enchants are good.
    const graded = (config.good ?? []).length > 0;
    const maxPoints = graded ? 2 : 1;
    const enchant = item.enchantPermanent ? item.enchant : null;
    if (!enchant) return { ...base, enchant: null, verdict: 'bare', points: 0, maxPoints };
    const good = graded && config.good!.some((name) => key(name) === key(enchant));
    return {
      ...base,
      enchant,
      verdict: good ? 'good' : 'enchanted',
      points: good ? 2 : 1,
      maxPoints,
    };
  });

  const counted = slots.filter((slot) => slot.verdict !== 'none');
  const points = counted.reduce((total, slot) => total + slot.points, 0);
  const max = counted.reduce((total, slot) => total + slot.maxPoints, 0);
  return {
    slots,
    points,
    max,
    percent: max === 0 ? 0 : Math.round((100 * points) / max),
    enchanted: counted.filter((slot) => slot.points > 0).length,
    counted: counted.length,
  };
}
