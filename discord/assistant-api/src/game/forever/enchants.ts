import { defineEnchants } from '../game-config';

/**
 * What Relic Hunters expects a raider to have enchanted, for the enchant audit
 * (`src/audit/enchant-audit.service.ts`). **This file is Sérgio's to edit**: the audit is only as
 * fair as this list, and nothing else decides what the report says.
 *
 * It follows the guild's own Consumables List post, which says "We don't demand high tier enchants
 * but please do get all of your gear enchanted", and of the helm "This is the only slot that is not
 * mandatory unless you have a Tier or BiS Item".
 *
 * ## Where the lists come from
 *
 * The slots, and the `good` enchants in them, were read out of **Forever's own game data**, not
 * from what Classic allows — Forever is its own game, with its own enchants (Grand Crusader, Law of
 * Nature, Spellblasting). The tables are the ones `addons/scripts/database` already downloads from
 * wago.tools for product `wowf`, build 1.60.1.70938:
 *
 *  - every Enchanting recipe is `SkillLineAbility` with `SkillLine` 333, joined through
 *    `SpellEffect` (`Effect` 53, enchant item) to `SpellItemEnchantment`;
 *  - the text the armory shows for an enchant is that row's `Name_lang` with the game's `$k1`/`$k2`
 *    placeholders filled in from `EffectPointsMin_*` — that is what makes "+9 Agility" out of
 *    "+$k1 Agility", and it matches the armory's own answers for the roster exactly;
 *  - the tier is `TrivialSkillLineRankLow`, because Forever flattened `MinSkillLineRank` to 1 for
 *    every recipe, so the skill a recipe needs is only legible from where it stops giving skill-ups
 *    (Minor Strength 115, Superior Strength 315, Crusader 320).
 *
 * `good` is everything within **15 skill of the best recipe for that slot**, plus three
 * corrections:
 *
 *  - Forever's tiers are not always ordered by power — "Strength +25" sits at 295 and
 *    "Strength +15" at 310 — so within one stat family anything at least as big as a good one is
 *    good too, or the better enchant would have scored worse.
 *  - **hands and feet, where the skill rule read the game wrong** (Sérgio, 2026-12-24: "I see a
 *    lot of 1/2 on hands and feet ... the current enchants in the game can't allow you to go much
 *    higher"). Boots top out at Greater Agility, 315, with nothing else within 15 of it, so the
 *    best stamina and the best run speed there is both scored one; and on gloves, Greater
 *    Strength (+10) is 315 while Greater Agility (+10) is 290, so the same enchant scored
 *    differently by stat. Each slot's note says what was added. Chest, bracers and cloak were
 *    checked the same way and are fine: their second tiers really are a step down.
 *  - the **armor kits the post asks for** are in the lists of every slot that takes one, by the
 *    text the armory shows: Thick and Rugged, plain, Mystic and Forceful ("Spell Power +5 and
 *    Armor +32" is a Mystic Thick Armor Kit), and Wild Leather. The Heavy tier is left out because
 *    the post asks for Thick or Rugged. Without these, a raider who did exactly what the post says
 *    would have been marked down.
 *
 * To regenerate after a patch, redo that join; to overrule it, just edit a list here.
 *
 * ## Slots deliberately left out, so nobody is marked down for what they cannot buy
 *
 *  - `SHOULDER` — **there is no `Enchant Shoulder` recipe in Forever's data at all.** Only 4 of the
 *    41 level-60 characters on the roster had anything there, and all four were resistance
 *    (+5 Fire, Frost, Nature, Shadow), which comes off an item rather than an enchanter.
 *  - `RANGED` — a scope, which is Engineering's (Crude through Sniper, and Forever's own Obsidian
 *    and Poultry Precision), not an enchant, and the post never asks for one; 21 of the 41 had
 *    none. Add `{ slot: 'RANGED', inventoryTypes: ['RANGED', 'RANGEDRIGHT'] }` below to ask for it.
 *
 * ## Slots audited but left ungraded (any enchant there is full marks)
 *
 * `HEAD`, `NECK` and `LEGS` have **no Enchanting recipes**: they take Librams, Arcanums and armor
 * kits. The join above cannot rank those, and grading them on a partial list would mark down people
 * who followed the post, so they are worth one point each. Add a `good` list to raise one to two.
 */
export default defineEnchants([
  // No Enchanting recipes for the head: Arcanum of Rapidity shows as "Attack Speed +1%", of
  // Protection as "Dodge +1%", of Focus as "Healing and Spell Damage +8". The post makes the helm
  // conditional ("not mandatory unless you have a Tier or BiS Item"), but 28 of 41 are bare, so it
  // is audited. Drop this line to stop asking for it.
  { slot: 'HEAD' },
  // Everyone can enchant their neck on Forever (the post says so, and the armory confirms it). The
  // five Enchanting options are all the same tier (225), and the post asks for armor kits here, so
  // there is nothing to grade: any neck enchant is full marks.
  { slot: 'NECK' },
  {
    slot: 'BACK',
    // Top recipe tier 320. Armor +70 (Superior Defense, 305) is in reach of the band.
    good: [
      '+15 Fire Resistance',
      '+15 Nature Resistance',
      '+5 Agility',
      'Armor +70',
      'Dodge +1%',
      'Increased Stealth',
      'Subtlety',
    ],
  },
  {
    slot: 'CHEST',
    // Top recipe tier 320, plus the armor kits.
    good: [
      'All Stats +4',
      'Attack Power +10 and Armor +40',
      'Attack Power +8 and Armor +32',
      'Defense +4 and Stamina +10',
      'Intellect +10',
      'Living Stats',
      'Spell Power +5 and Armor +32',
      'Spell Power +6 and Armor +40',
      'Stamina +4 and Armor +32',
      'Stamina +5 and Armor +40',
    ],
  },
  {
    slot: 'WRIST',
    // Top recipe tier 320, plus the armor kits.
    good: [
      '+12 Spell Power',
      '+16 Spell Power',
      '+9 Agility',
      'Attack Power +10 and Armor +40',
      'Attack Power +8 and Armor +32',
      'Defense +4 and Stamina +10',
      'Defense +9',
      'Healing Spells +24',
      'Intellect +9',
      'Mana Regen 4 per 5 sec.',
      'Spell Power +5 and Armor +32',
      'Spell Power +6 and Armor +40',
      'Stamina +4 and Armor +32',
      'Stamina +5 and Armor +40',
      'Stamina +9',
      'Strength +9',
    ],
  },
  {
    slot: 'HANDS',
    // Top recipe tier 320, plus the armor kits — and two the skill rule was wrong to leave out
    // (Sérgio, 2026-12-24: "+10 strength, etc on hands"). Greater Strength (+10) sits at 315 and
    // Greater Agility (+10) at 290, so the same enchant by another name scored differently
    // depending on the stat: five raiders wore Agility +10 for one point while three wore
    // Strength +10 for two. Minor Haste is at 270 but is the only haste there is for the slot,
    // and a raid reward rather than a cheap stand-in. Strength +7 and Agility +7, two tiers
    // down, still score one.
    good: [
      'Agility +10',
      'Agility +15',
      'Arcane Damage +20',
      'Attack Power +10 and Armor +40',
      'Attack Power +8 and Armor +32',
      'Defense +4 and Stamina +10',
      'Fire Damage +20',
      'Frost Damage +20',
      'Haste +1%',
      'Healing Spells +35/Damage Spells +12',
      'Holy Damage +20',
      'Nature Damage +20',
      'Shadow Damage +20',
      'Spell Power +5 and Armor +32',
      'Spell Power +6 and Armor +40',
      'Stamina +4 and Armor +32',
      'Stamina +5 and Armor +40',
      'Strength +10',
      'Strength +15',
      'Threat +2%',
    ],
  },
  // No Enchanting recipes for the legs either: armor kits and Arcanums ("Mana +150",
  // "Attack Speed +1%"). Ungraded for the same reason as the head.
  { slot: 'LEGS' },
  {
    slot: 'FEET',
    // The whole slot is small: the best recipe there is is Greater Agility at 315, and nothing
    // else comes within 15 of it, so the skill rule alone left six of twenty raiders on one point
    // for wearing the best of their own kind. Sérgio, 2026-12-24: "the current enchants in the
    // game can't allow you to go much higher than the +7 stamina or minor speed on boots". So the
    // top of each kind counts: Agility +7 (315), Spirit +5 (295), Stamina +7 and Speed (280), and
    // Minor Speed (245) with it, run speed being a choice rather than a tier. The lesser tiers of
    // those same kinds — Agility +5, Stamina +5 and below — still score one.
    good: [
      'Agility +7',
      'Attack Power +10 and Armor +40',
      'Attack Power +8 and Armor +32',
      'Defense +4 and Stamina +10',
      'Minor Speed Increase',
      'Speed Increase',
      'Spell Power +5 and Armor +32',
      'Spell Power +6 and Armor +40',
      'Spirit +5',
      'Stamina +4 and Armor +32',
      'Stamina +5 and Armor +40',
      'Stamina +7',
    ],
  },
  {
    slot: 'MAIN_HAND',
    // Top recipe tier 320. Revelation, Insight and Recovery are only 140, so the five
    // raiders wearing Revelation and the three wearing Insight score one point, not two.
    good: [
      '+65 Spell Power',
      'Agility +15',
      'Agility +25',
      'Crusader',
      'Grand Arcanist',
      'Grand Crusader',
      'Grand Inquisitor',
      'Grand Sorcerer',
      'Healing Spells +100, Damage Spells +34',
      'Healing Spells +55',
      'Icy Weapon',
      'Intellect +22',
      'Intellect +9',
      'Lifestealing',
      'Spell Power +30',
      'Spell Power +55',
      'Spirit +22',
      'Spirit +9',
      'Strength +15',
      'Strength +25',
      'Unholy Weapon',
      'Weapon Damage +5',
      'Weapon Damage +6',
      'Weapon Damage +7',
      'Weapon Damage +9',
    ],
  },
  {
    slot: 'OFF_HAND',
    // A shield or a second weapon takes one; a caster's held-in-off-hand (`HOLDABLE`) does not.
    // So both the shield enchants and the weapon ones are good here.
    inventoryTypes: ['SHIELD', 'WEAPON', 'WEAPONOFFHAND'],
    good: [
      '+12 Stamina',
      '+65 Spell Power',
      'Agility +15',
      'Agility +25',
      'Crusader',
      'Grand Arcanist',
      'Grand Crusader',
      'Grand Inquisitor',
      'Grand Sorcerer',
      'Healing Spells +100, Damage Spells +34',
      'Healing Spells +55',
      'Icy Weapon',
      'Intellect +22',
      'Intellect +9',
      'Law of Nature',
      'Lifestealing',
      'Spell Power +30',
      'Spell Power +55',
      'Spirit +22',
      'Spirit +9',
      'Strength +15',
      'Strength +25',
      'Unholy Weapon',
      'Weapon Damage +5',
      'Weapon Damage +6',
      'Weapon Damage +7',
      'Weapon Damage +9',
    ],
  },
]);

/**
 * One warning while reading the lists: the armory reports a *temporary* enhancement a consumable put
 * there in the same place as a permanent one — `Spellstone 3` on a warlock's weapon, `Mithril Spike
 * (16-20)` on an off hand. The audit ignores those (`enchantPermanent`), so they are not here.
 */
