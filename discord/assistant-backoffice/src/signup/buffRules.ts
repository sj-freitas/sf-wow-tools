import type { Role } from '../types';

/**
 * Who buffs what in a WoW Forever raid, for the Buffs assignment the setup's Autosort writes
 * (`buffPlan.ts`; why and how in `buffs.md` next to this file). The game facts behind it, with
 * where each comes from and what is still unverified, are the repo's **forever-buffs** skill
 * (`.claude/skills/forever-buffs/SKILL.md`). Changing who buffs what is changing this file.
 *
 * Class names are as in the game config (`assistant-api/src/game/<version>/config.ts`).
 */

/**
 * Buffs one cast gives the whole raid: one caster each, and a backup. A class's casters share
 * them out, one buff each in this order, so three priests carry one Prayer each; with fewer
 * casters than buffs, the first ones carry more. `book`: learned from a dropped book, so not every
 * caster has it (the backup is there for that too).
 */
export interface RaidCast {
  buff: string;
  className: string;
  book: boolean;
}

export const RAID_CASTS: readonly RaidCast[] = [
  { buff: 'Prayer of Fortitude', className: 'Priest', book: true },
  { buff: 'Prayer of Spirit', className: 'Priest', book: false },
  { buff: 'Prayer of Shadow Protection', className: 'Priest', book: true },
  { buff: 'Gift of the Wild', className: 'Druid', book: true },
  { buff: 'Arcane Brilliance', className: 'Mage', book: true },
];

/**
 * Who of a class casts first: DPS before healers before tanks (a DPS has the free global
 * cooldowns to rebuff someone who died), then in setup order.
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
 * Each paladin's aura, for their own group only: the group's first paladin runs the first, a
 * second the next, and so on (one aura of each kind per player counts).
 */
export const GROUP_AURAS: readonly string[] = [
  'Devotion Aura',
  'Concentration Aura',
  'Retribution Aura',
];
