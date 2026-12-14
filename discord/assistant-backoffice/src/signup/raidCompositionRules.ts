import type { RaidSize } from './signupApi';

/**
 * What a raid of each size wants, for the setup's Autosort when it fills the groups up to the
 * event's size (`raidComposition.ts`; why and how in `raidComposition.md` next to this file).
 * Changing the composition is changing this file.
 *
 * - `tanks`, `healers`: the seats for players signed up as one. Short of them, Autosort offers to
 *   switch someone whose character also plays it (it asks: going with fewer is a fine answer).
 * - `flexTanks`, `flexHealers`: how many more in the raid should be able to take that role if it
 *   comes to it: a DPS whose character also tanks or heals, or a permanent extra tank or healer
 *   already there. Autosort prefers such people for the DPS seats; it never makes a seat for them.
 * - The DPS seats are the rest, `RANGED_SHARE` of them ranged (rounded) and the others melee; when
 *   one kind runs short the other fills in.
 */
export interface Composition {
  tanks: number;
  healers: number;
  flexTanks: number;
  flexHealers: number;
}

export const RAID_COMPOSITION: Readonly<Record<RaidSize, Composition>> = {
  // A dungeon: Sérgio gave no flex here (assumed 1 tank, 1 healer, 3 DPS).
  5: { tanks: 1, healers: 1, flexTanks: 0, flexHealers: 0 },
  // "1 tank (+1 flex), although 2 permanent tanks is OK; 2 healers (+1 flex recommended)."
  10: { tanks: 1, healers: 2, flexTanks: 1, flexHealers: 1 },
  20: { tanks: 2, healers: 3, flexTanks: 2, flexHealers: 2 },
  40: { tanks: 2, healers: 6, flexTanks: 2, flexHealers: 3 },
};

/** "Usually a 60 to 40 ratio between ranged and melee is preferred", for every size. */
export const RANGED_SHARE = 0.6;
