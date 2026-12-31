import type { CharacterItemDto } from '../armory/armory-equipment.service';

/** An item the character was wearing when it applied: its name, its icon and its Wowhead page. */
export type ApplicationItem = Pick<
  CharacterItemDto,
  'slot' | 'slotName' | 'id' | 'name' | 'quality' | 'icon' | 'link'
>;

/**
 * The equipment by what it is, in the order it is shown. The shirt and the tabard are left to the
 * character's picture.
 */
const GROUPS: { name: string; slots: string[] }[] = [
  {
    name: 'Armor',
    slots: ['HEAD', 'SHOULDER', 'BACK', 'CHEST', 'WRIST', 'HANDS', 'WAIST', 'LEGS', 'FEET'],
  },
  { name: 'Jewelry', slots: ['NECK', 'FINGER_1', 'FINGER_2', 'TRINKET_1', 'TRINKET_2'] },
  { name: 'Weapons', slots: ['MAIN_HAND', 'OFF_HAND', 'RANGED', 'AMMO'] },
];

/** The groups that have an item, each with its items. */
export function groupEquipment<T extends { slot: string }>(
  items: readonly T[],
): { name: string; items: T[] }[] {
  const bySlot = new Map(items.map((item) => [item.slot, item]));
  return GROUPS.map(({ name, slots }) => ({
    name,
    items: slots.flatMap((slot) => bySlot.get(slot) ?? []),
  })).filter((group) => group.items.length > 0);
}

/** What an application keeps of a character's gear, in the order it is shown. */
export const applicationItems = (items: readonly CharacterItemDto[]): ApplicationItem[] =>
  groupEquipment(items).flatMap((group) =>
    group.items.map(({ slot, slotName, id, name, quality, icon, link }) => ({
      slot,
      slotName,
      id,
      name,
      quality,
      icon,
      link,
    })),
  );
