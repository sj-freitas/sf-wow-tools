import { defineRaid } from '../../game-config';

/**
 * Onyxia's Lair. The source is the repo's **forever-raid-bosses** skill
 * (`.claude/skills/forever-raid-bosses/onyxias-lair.md`), from Sérgio's notes in chat
 * (2026-12-18): what is assigned here is what it says, and nothing else. Change the skill, then
 * this file. No resistances of its own: "Rest is regular assignments", and the Totems are the
 * version's, as for any raid.
 */
export default defineRaid({
  name: "Onyxia's Lair",
  aliases: ['Onyxia', 'Ony'],
  bosses: [
    {
      // No marker of its own: Star and Square are the sides here.
      name: 'Onyxia',
      assignments: [
        // Odd groups left on Star, even groups right on Square, said in the raid warning.
        {
          script: 'sides',
          odd: { side: 'left', marker: 'STAR' },
          even: { side: 'right', marker: 'SQUARE' },
        },
        // The main tank on Onyxia, the off tank on the whelps.
        { script: 'tanks', targets: ['Onyxia', 'Whelps'] },
        // Fear Ward on the main tank: two priests (healers first), so one has it ready.
        {
          script: 'task',
          title: 'Fear Ward',
          task: 'Fear Ward',
          classes: ['Priest'],
          roles: ['HEALER', 'RANGED_DPS'],
          count: 2,
          on: 'main tank',
        },
      ],
    },
  ],
});
