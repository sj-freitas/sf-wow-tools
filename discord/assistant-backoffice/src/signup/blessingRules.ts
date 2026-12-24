import type { Role } from '../types';
import type { Blessing, BlessingClass } from './blessings.ts';

/**
 * What each class wants from the paladins, most wanted first: the rules **Suggest** fills the raid
 * setup's Pally Power config by. Read `blessings.md` (next to this file) before changing them: it
 * says how the suggestion uses this list and what to test.
 *
 * Changing what Suggest does is changing this file. `blessingPlan.ts` applies it and
 * `PallyPowerDrawer.tsx` offers it; neither decides anything of its own.
 *
 * The shape of every list is the same, and it is what makes one paladin enough and three ideal:
 * **the buff the class lives on first (Wisdom or Might), then Kings, then the other one** for a
 * class that can use both. The first paladin in the groups gives everyone their first want, the
 * second gives Kings, the third fills in the rest — so the more paladins, the further down these
 * lists the raid gets.
 */

/**
 * By class, as Pally Power columns them. A blessing a version doesn't have is dropped when the
 * plan is made (Forever has only Wisdom, Might and Kings), so these lists can name all of them.
 */
export const CLASS_BLESSINGS: Readonly<Record<BlessingClass, readonly Blessing[]>> = {
  // Nothing to spend mana on: Might, then Kings.
  WARRIOR: ['might', 'kings'],
  ROGUE: ['might', 'kings'],
  // Casters: Wisdom, then Kings. Might buffs attack power they don't use.
  MAGE: ['wisdom', 'kings'],
  WARLOCK: ['wisdom', 'kings'],
  PRIEST: ['wisdom', 'kings'],
  // Mana and a weapon, so all three are worth having. Wisdom first: Hunters and Shamans would
  // rather have it than Might, and only with a third paladin do they get both.
  HUNTER: ['wisdom', 'kings', 'might'],
  SHAMAN: ['wisdom', 'kings', 'might'],
  DRUID: ['wisdom', 'kings', 'might'],
  PALADIN: ['wisdom', 'kings', 'might'],
};

/**
 * Who wants something else than their class does, by the role they signed up as. Only the **first**
 * want is swapped: the rest of the class's list still follows, so a Retribution paladin ends up
 * with Might, then Kings, then Wisdom. These are sent as Pally Power's own per-player assignments.
 */
export interface RoleException {
  /** For the drawer's note: how it names them ("Retribution paladins"). */
  label: string;
  className: BlessingClass;
  roles: readonly Role[];
  wants: Blessing;
  why: string;
}

export const ROLE_EXCEPTIONS: readonly RoleException[] = [
  {
    label: 'Retribution paladins',
    className: 'PALADIN',
    roles: ['MELEE_DPS'],
    wants: 'might',
    why: 'a paladin in melee swings a weapon, so Might comes before Wisdom',
  },
  {
    label: 'Feral druids',
    className: 'DRUID',
    // A bear is feral too, and spends no mana in form.
    roles: ['MELEE_DPS', 'TANK'],
    wants: 'might',
    why: 'a feral druid fights in form, where Might is worth more than Wisdom',
  },
  {
    // Sérgio, 2026-12-21: "Hunters get wisdom if ranged but might if melee."
    label: 'Melee hunters',
    className: 'HUNTER',
    roles: ['MELEE_DPS'],
    wants: 'might',
    why: 'a hunter in melee swings a weapon, so Might comes before Wisdom',
  },
];
