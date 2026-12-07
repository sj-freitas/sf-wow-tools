/**
 * A character's equipped items, as the armory's `/profile/wow/character/<slug>/equipment` answers
 * (Forever's, watched answering in December 2026), turned into what the character page shows: each
 * item's name, quality and slot, and its tooltip as the armory draws it, line by line. Blizzard
 * already writes every line (`display_string`): this only picks them, in the game's order, and
 * says which colour each one is.
 */

/** A tooltip line's colour, as in the game: white, green (equip, use, enchants, active set
 *  bonuses), gold (the set's name), gray (an inactive set bonus), set and set-missing (a set's
 *  pieces, worn or not, indented), transmog (pink), flavor (the item's own description), red (a
 *  malus). */
export type TooltipTone =
  | 'white'
  | 'green'
  | 'gold'
  | 'gray'
  | 'set'
  | 'set-missing'
  | 'transmog'
  | 'flavor'
  | 'red'
  | 'reagent';

/** One line of an item's tooltip; `right` is the right-aligned text on the same line ("Plate",
 *  "Speed 2.20"). An empty `text` is a gap. */
export interface TooltipLine {
  text: string;
  right?: string;
  tone?: TooltipTone;
}

/**
 * A character's pictures from the armory, in the original (SD) models: its portrait (84×84, with a
 * background) and its whole body (1600×1200, see-through, standing on the same line for every
 * race). Null for one the armory doesn't give.
 */
export interface CharacterMediaDto {
  portrait: string | null;
  render: string | null;
}

/** `<character>/character-media`: the pictures Blizzard rendered of it, by key. */
export interface CharacterMediaResponse {
  assets?: { key: string; value: string }[];
}

export interface EquippedItemDto {
  /** The slot, as the armory types it: `HEAD`, `FINGER_1`, `MAIN_HAND`, `AMMO`… */
  slot: string;
  /** Its name in the armory's words: "Head", "Finger 1". */
  slotName: string;
  /** What kind of item it is, as the armory types it (`SHIELD`, `TWOHWEAPON`); null without one. */
  inventoryType: string | null;
  /** The item's id: its Wowhead page and its icon. */
  id: number;
  name: string;
  /** `poor`, `common`, `uncommon`, `rare`, `epic`, `legendary`, `artifact` or `heirloom`. */
  quality: string;
  /** The permanent enchantment, without "Enchanted: " ("Crusader"); null without one. */
  enchant: string | null;
  /** The tooltip after the item's name, which the page writes in its quality's colour. */
  lines: TooltipLine[];
}

interface Display {
  display_string?: string;
  color?: { r?: number; g?: number; b?: number };
}
interface Named {
  name?: string;
  type?: string;
}

/** The parts of an equipped item the page uses; the rest of Blizzard's answer is left alone. */
export interface EquipmentItemResponse {
  item?: { id?: number };
  slot?: Named;
  quality?: Named;
  name?: string;
  name_description?: Display;
  level?: Display;
  transmog?: { display_string?: string; item?: { name?: string } };
  binding?: Named;
  unique_equipped?: string;
  limit_category?: string;
  inventory_type?: Named;
  item_subclass?: Named;
  is_subclass_hidden?: boolean;
  weapon?: { damage?: Display; attack_speed?: Display; dps?: Display };
  armor?: { display?: Display };
  shield_block?: { display?: Display };
  stats?: { display?: Display; is_equip_bonus?: boolean; is_negated?: boolean }[];
  enchantments?: { display_string?: string; enchantment_slot?: { type?: string } }[];
  durability?: Display;
  requirements?: Record<string, Display | undefined>;
  spells?: { description?: string }[];
  description?: string;
  set?: {
    display_string?: string;
    items?: { item?: { name?: string }; is_equipped?: boolean }[];
    effects?: { display_string?: string; required_count?: number; is_active?: boolean }[];
  };
}

export interface EquipmentResponse {
  equipped_items?: EquipmentItemResponse[];
}

/** Item qualities by the game's number (0 poor … 7 heirloom), as the page names them. */
export const QUALITIES = [
  'poor',
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
  'artifact',
  'heirloom',
];

/** A stat's colour from the one Blizzard gives it: green for a bonus, red for a malus. */
function toneOf(display: Display | undefined): TooltipTone {
  const { r = 255, g = 255, b = 255 } = display?.color ?? {};
  if (g >= 200 && r < 100 && b < 100) return 'green';
  if (r >= 200 && g < 100 && b < 100) return 'red';
  return 'white';
}

const text = (value: string | undefined): string => (value ?? '').trim();

/** The requirements in the game's order: classes and races, then the level, then the rest. */
const REQUIREMENT_ORDER = ['playable_classes', 'playable_races', 'level'];

function requirementLines(requirements: EquipmentItemResponse['requirements']): TooltipLine[] {
  if (!requirements) return [];
  const keys = Object.keys(requirements).sort((a, b) => {
    const rank = (key: string) => {
      const index = REQUIREMENT_ORDER.indexOf(key);
      return index === -1 ? REQUIREMENT_ORDER.length : index;
    };
    return rank(a) - rank(b);
  });
  return keys.flatMap((key) => {
    const line = text(requirements[key]?.display_string);
    return line ? [{ text: line }] : [];
  });
}

/** The tooltip after the name, as the armory draws it. */
export function tooltipLines(item: EquipmentItemResponse): TooltipLine[] {
  const lines: TooltipLine[] = [];
  const add = (line: string | undefined, tone?: TooltipTone, right?: string) => {
    const value = text(line);
    if (value) lines.push({ text: value, ...(right ? { right } : {}), ...(tone ? { tone } : {}) });
  };

  add(item.name_description?.display_string, 'green');
  add(item.level?.display_string, 'gold');
  // "Transmogrified to:\nHidden Helm" is one line in the game; left out when it looks like itself.
  if (text(item.transmog?.item?.name) !== text(item.name)) {
    add(item.transmog?.display_string?.replace(/\s*\n\s*/g, ' '), 'transmog');
  }
  add(item.binding?.name);
  add(item.limit_category ?? item.unique_equipped);
  const type = text(item.inventory_type?.name);
  const subclass = item.is_subclass_hidden ? '' : text(item.item_subclass?.name);
  if (type) add(type, undefined, subclass);
  else add(subclass);
  if (item.weapon) {
    add(
      item.weapon.damage?.display_string,
      undefined,
      text(item.weapon.attack_speed?.display_string),
    );
    add(item.weapon.dps?.display_string);
  }
  add(item.armor?.display?.display_string);
  add(item.shield_block?.display?.display_string);
  for (const stat of item.stats ?? []) add(stat.display?.display_string, toneOf(stat.display));
  for (const enchantment of item.enchantments ?? []) add(enchantment.display_string, 'green');
  add(item.durability?.display_string);
  lines.push(...requirementLines(item.requirements));
  for (const spell of item.spells ?? []) add(spell.description, 'green');
  const description = text(item.description);
  if (description) lines.push({ text: `“${description}”`, tone: 'flavor' });

  const set = item.set;
  if (set?.display_string) {
    lines.push({ text: '' }, { text: set.display_string, tone: 'gold' });
    for (const piece of set.items ?? []) {
      const name = text(piece.item?.name);
      if (name) lines.push({ text: name, tone: piece.is_equipped ? 'set' : 'set-missing' });
    }
    const effects = (set.effects ?? []).filter((effect) => text(effect.display_string));
    if (effects.length > 0) lines.push({ text: '' });
    for (const effect of effects) {
      const count = effect.required_count ? `(${effect.required_count}) ` : '';
      lines.push({
        text: `${count}${text(effect.display_string)}`,
        tone: effect.is_active ? 'green' : 'gray',
      });
    }
  }
  return lines;
}

/** The permanent enchantment's name, for the item's line on the page. */
function enchantOf(item: EquipmentItemResponse): string | null {
  const enchantments = item.enchantments ?? [];
  const permanent =
    enchantments.find((enchantment) => enchantment.enchantment_slot?.type === 'PERMANENT') ??
    enchantments[0];
  const line = text(permanent?.display_string).replace(/^Enchanted:\s*/i, '');
  return line || null;
}

/** Every equipped item the armory names, in its order. Items without an id or a name are left out. */
export function parseEquipment(body: EquipmentResponse): EquippedItemDto[] {
  return (body.equipped_items ?? []).flatMap((item) => {
    const id = item.item?.id;
    const name = text(item.name);
    const slot = item.slot?.type;
    if (typeof id !== 'number' || !name || !slot) return [];
    const quality = (item.quality?.type ?? '').toLowerCase();
    return [
      {
        slot,
        slotName: text(item.slot?.name) || slot,
        inventoryType: item.inventory_type?.type ?? null,
        id,
        name,
        quality: QUALITIES.includes(quality) ? quality : 'common',
        enchant: enchantOf(item),
        lines: tooltipLines(item),
      },
    ];
  });
}
