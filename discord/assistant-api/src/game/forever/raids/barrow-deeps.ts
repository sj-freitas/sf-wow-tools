import { defineRaid } from '../../game-config';

/**
 * Barrow Deeps, 10 players, open since 2026-12-09. Five bosses are open; the last three are
 * behind a door the Brooch of the Wardens opens, and nobody had reached them by 2026-12-14, so
 * they have no assignments yet. From the fan guides of December 2026 (wowforever.be, Talents
 * Forever, Timesaver, read 2026-12-14), not from the game. The forever-buffs skill has the
 * sources.
 */
export default defineRaid({
  name: 'Barrow Deeps',
  aliases: ['Barrow'],
  // Frost: Well of Sorrow's Merciless Flood and Hydraulic Press. Nature: Khalith's Ruinous
  // Blight. Arcane: Amethrax's Geode Pulse. Fire: Elder Tangleclaw's Fire Nova totem.
  resistances: ['frost', 'nature', 'arcane', 'fire'],
  bosses: [
    {
      // Bitter Cold stacks on both tanks.
      name: 'Chillhowl',
      assignments: [{ script: 'tank-swap', on: 'Rime Slam' }],
    },
    {
      // The Earth totem's Raging Rumblers run at the healers. Totems die Fire, Air, Water, Earth.
      name: 'Elder Tangleclaw',
      assignments: [{ script: 'tanks', targets: ['Elder Tangleclaw', 'the Raging Rumblers'] }],
    },
    {
      // Two spiders at once; kill both within seconds, as the other enrages.
      name: 'Khalith the Dreadspinner',
      assignments: [
        // Arrax is held in the middle of the room.
        { script: 'tanks', targets: ['Broodweaver Arrax'] },
        // Khalith can't be tanked: it is kited onto Arrax so the raid cleaves both.
        { script: 'task', task: 'kites Khalith onto Arrax', roles: ['RANGED_DPS'] },
        { script: 'cures', type: 'poison', debuff: 'Ruinous Blight' },
      ],
    },
    {
      // One tank in front with their back to the wall, one behind; never both hit.
      name: 'Amethrax',
      assignments: [{ script: 'tank-swap', on: 'Crystal Breaker' }],
    },
    { name: 'Well of Sorrow' },
    { name: "Del'lynar Songwood" },
    { name: 'Ravus and Darlissa' },
    { name: 'Sonya Darkhallow' },
  ],
});
