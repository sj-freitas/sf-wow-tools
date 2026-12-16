import type { Role } from '../types';
import type { Marker } from './signupApi';

/**
 * Who drops which raid totem in a WoW Forever raid, for the Totems assignment the setup's Autosort
 * writes (`buffPlan.ts`; why and how in `buffs.md` next to this file). The game facts behind it,
 * with where each comes from and what is still unverified, are the repo's **forever-buffs** skill
 * (`.claude/skills/forever-buffs/SKILL.md`). Changing who drops what is changing this file.
 *
 * Only the shamans' raid totems are assigned (Sérgio, 2026-12-16: "Shaman Totems one -> Perfect.
 * Everything else, remove it, the paladin ones are hidden and handled by pally power"). The
 * priests', druids' and mages' buffs, the Water totems (Mana Spring "don't need to be announced")
 * and the resistance totems ("Not any resistance totems now") are left to the players.
 *
 * Class names are as in the game config (`assistant-api/src/game/<version>/config.ts`).
 */

/** The assignment's title, said in Discord and at the start of its raid warning. */
export const TOTEMS_TITLE = 'Totems';

/** Its raid marker, after the title in the raid warning: blue, like shamans (Sérgio, 2026-12-16). */
export const TOTEMS_MARKER: Marker = 'SQUARE';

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
