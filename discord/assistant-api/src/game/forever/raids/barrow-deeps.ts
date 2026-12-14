import { defineRaid } from '../../game-config';

/**
 * Barrow Deeps, 10 players, open since 2026-12-09. The source is the repo's
 * **forever-raid-bosses** skill (`.claude/skills/forever-raid-bosses/barrow-deeps.md`): what is
 * assigned here is what it says, and nothing else. Change the skill, then this file. The last
 * three bosses are behind a door the Brooch of the Wardens opens.
 */
export default defineRaid({
  name: 'Barrow Deeps',
  aliases: ['Barrow'],
  // Frost, nature, arcane and fire damage (the forever-buffs skill): the resistance auras, in
  // this order.
  resistances: ['frost', 'nature', 'arcane', 'fire'],
  bosses: [
    { name: 'Chillhowl' },
    { name: 'Elder Tangleclaw' },
    {
      name: 'Khalith the Dreadspinner',
      assignments: [{ script: 'cures', type: 'poison', debuff: 'Ruinous Blight' }],
    },
    { name: 'Amethrax' },
    { name: 'Well of Sorrow' },
    { name: "Del'lynar Songwood" },
    { name: 'Ravus and Darlissa' },
    { name: 'Sonya Darkhallow' },
  ],
});
