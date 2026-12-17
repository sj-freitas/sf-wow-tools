import type { Role } from '../types';

/**
 * The rules the raid setup's Autosort arranges groups by, most important first. Read
 * `autosort.md` (next to this file) before changing them: it says what each field does, how
 * Autosort weighs the rules against each other, and what to test.
 *
 * Changing a rule is changing this list: reorder it, add or remove a class or role in a `for`, or
 * add a rule. Autosort (`raidGroups.ts`) and the help text in the setup read it from here.
 */

/**
 * Who a rule is about: people of one of `classes` (class names as in the game config:
 * `assistant-api/src/game/<version>/config.ts`) and signed up in one of `roles`. Leave a field out
 * for "any".
 */
export interface Who {
  /** How Autosort's summary names them: plural for whom a rule helps ("Healers"), else singular. */
  label: string;
  classes?: readonly string[];
  roles?: readonly Role[];
}

export type GroupRule =
  /**
   * `with`: everyone matching one of `for` should share a group with a `provider`. The list is in
   * order of importance: a person counts for the first entry they match, so a Restoration Shaman
   * counts as a Healer, not a Shaman.
   */
  | { kind: 'with'; why: string; provider: Who; for: readonly Who[] }
  /** `every-group`: each group should have a `provider` (as far as there are enough of them). */
  | { kind: 'every-group'; why: string; provider: Who };

const DPS: readonly Role[] = ['RANGED_DPS', 'MELEE_DPS'];

const HEALERS: Who = { label: 'Healers', roles: ['HEALER'] };
const MAGES: Who = { label: 'Mages', classes: ['Mage'] };
const SHAMANS: Who = { label: 'Shamans', classes: ['Shaman'] };
const HUNTERS: Who = { label: 'Hunters', classes: ['Hunter'] };
const WARLOCKS: Who = { label: 'Warlocks', classes: ['Warlock'] };

/**
 * The order Autosort numbers the groups in once it has sorted them, from group 1: each group goes
 * with the side most of it is (a tie: the earlier side), and the sides come in this order. Melee
 * and tanks first, then ranged DPS, then healers (Sérgio, 2026-12-17). Within a side, the group
 * with more of it comes first, then the one with more of its first role (tanks).
 */
export const GROUP_ORDER: readonly { label: string; roles: readonly Role[] }[] = [
  { label: 'melee and tanks', roles: ['TANK', 'MELEE_DPS'] },
  { label: 'ranged DPS', roles: ['RANGED_DPS'] },
  { label: 'healers', roles: ['HEALER'] },
];

export const RAID_GROUP_RULES: readonly GroupRule[] = [
  {
    kind: 'with',
    why: 'Mana users want a Shaman: their totems reach only their own group.',
    provider: { label: 'Shaman', classes: ['Shaman'] },
    for: [HEALERS, MAGES, HUNTERS, WARLOCKS],
  },
  {
    kind: 'with',
    why: 'Mana users want a Shadow Priest: the mana they give back reaches only their own group.',
    provider: { label: 'Shadow Priest', classes: ['Priest'], roles: DPS },
    for: [HEALERS, MAGES, SHAMANS, HUNTERS, WARLOCKS],
  },
  {
    kind: 'every-group',
    why: 'Each group would like a Paladin (their auras reach only their own group); nice to have, not urgent.',
    provider: { label: 'Paladin', classes: ['Paladin'] },
  },
];
