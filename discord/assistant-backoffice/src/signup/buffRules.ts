import type { ResistanceSchool, Role } from '../types';
import type { Marker } from './signupApi';

/**
 * Who buffs what in a WoW Forever raid, for the Buffs assignment the setup's Autosort writes
 * (`buffPlan.ts`; why and how in `buffs.md` next to this file). The game facts behind it, with
 * where each comes from and what is still unverified, are the repo's **forever-buffs** skill
 * (`.claude/skills/forever-buffs/SKILL.md`). Changing who buffs what is changing this file.
 *
 * Class names are as in the game config (`assistant-api/src/game/<version>/config.ts`).
 */

/**
 * Buffs a class's casters give by groups: the raid's groups in even runs, one run per caster, the
 * first casters taking the bigger runs (4 groups and 3 priests: 1–2, 3, 4). Each caster gives all
 * of them to their groups. The priests' since 2026-12-14; Gift of the Wild and Arcane Brilliance
 * since 2026-12-15, when Sérgio said these big buffs reach a party, so they are split too.
 */
export const GROUP_CASTS: readonly { className: string; buffs: readonly string[] }[] = [
  { className: 'Priest', buffs: ['Fortitude', 'Spirit', 'Shadow Protection'] },
  { className: 'Druid', buffs: ['Gift of the Wild'] },
  { className: 'Mage', buffs: ['Arcane Brilliance'] },
];

/**
 * The raid marker in front of each buffer's line, by class, in the class's colour as near as the
 * markers come, so a raid warning reads at a glance: priest white, druid orange, mage blue,
 * shaman green (the totems), paladin pink.
 */
export const BUFF_MARKERS: Readonly<Record<string, Marker>> = {
  Priest: 'MOON',
  Druid: 'CIRCLE',
  Mage: 'SQUARE',
  Shaman: 'TRIANGLE',
  Paladin: 'DIAMOND',
};

/**
 * Who of a class casts first (a raid-wide cast, or the bigger run of groups): DPS before healers
 * before tanks (a DPS has the free global cooldowns to rebuff someone who died), then in setup
 * order.
 */
export const CASTER_ROLE_ORDER: readonly Role[] = ['RANGED_DPS', 'MELEE_DPS', 'HEALER', 'TANK'];

export type TotemElement = 'Earth' | 'Fire' | 'Water' | 'Air';

/**
 * Totems that reach the whole raid (30 yd): one shaman owns each. A shaman has one totem per
 * element, so Windfury and Grace of Air (both Air) take two shamans. Given in this order, each to
 * the shaman with that element free who owns the fewest so far, so three shamans carry one each.
 */
export const RAID_TOTEMS: readonly { totem: string; element: TotemElement }[] = [
  { totem: 'Windfury Totem', element: 'Air' },
  { totem: 'Strength of Earth Totem', element: 'Earth' },
  { totem: 'Grace of Air Totem', element: 'Air' },
];

/**
 * Who owns the raid totems first: the melee totems want a shaman standing with the melee, then a
 * healer (in the middle), then the rest.
 */
export const TOTEM_OWNER_ROLE_ORDER: readonly Role[] = [
  'MELEE_DPS',
  'HEALER',
  'RANGED_DPS',
  'TANK',
];

/**
 * Each shaman's Water totem, for their own group only: the group's first shaman drops the first,
 * a second shaman in the same group the next (the same totem twice doesn't stack).
 */
export const GROUP_WATER_TOTEMS: readonly string[] = ['Mana Spring Totem', 'Healing Stream Totem'];

/**
 * What makes a group a melee group: someone in it who stands at the boss and takes or deals the
 * blows, where Devotion's armour and Retribution count. A group with neither (ranged DPS and
 * healers) is a caster group.
 */
export const MELEE_GROUP_ROLES: readonly Role[] = ['TANK', 'MELEE_DPS'];

/**
 * A melee group's paladin auras, which reach only their own group: the group's first paladin runs
 * the first, a second the next (one aura of each kind per player counts).
 */
export const MELEE_GROUP_AURAS: readonly string[] = [
  'Devotion Aura',
  'Retribution Aura',
  'Concentration Aura',
];

/**
 * A caster group's paladin runs a resistance aura instead: it reaches the whole raid within 30 yd,
 * where Devotion would only give casters armour they seldom need (Sérgio, 2026-12-14). One paladin
 * each, as the same aura twice doesn't stack, in the order the event's raid wants them (its
 * `resistances` in the version's config, read from the event's location: `raids.ts`), only the
 * schools a paladin has an aura for.
 */
export const RESISTANCE_AURAS: Readonly<Partial<Record<ResistanceSchool, string>>> = {
  shadow: 'Shadow Resistance Aura',
  fire: 'Fire Resistance Aura',
  frost: 'Frost Resistance Aura',
};

/** The order when the event names no raid the version knows: Shadow first (Sérgio, 2026-12-14). */
export const DEFAULT_RESISTANCES: readonly ResistanceSchool[] = ['shadow', 'fire', 'frost'];

/** A caster group's paladin once every resistance aura is running: for their own group. */
export const CASTER_GROUP_AURAS: readonly string[] = ['Concentration Aura', 'Devotion Aura'];
