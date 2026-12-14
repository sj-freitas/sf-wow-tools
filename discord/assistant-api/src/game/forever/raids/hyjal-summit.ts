import { defineRaid } from '../../game-config';

/**
 * Hyjal Summit, 20 players, open since 2026-12-09. Bandalar is first; after him the order is up
 * to the raid, so the bosses are in the order the game client lists them (Timesaver's first full
 * clear). What each boss asks for comes from the fan guides of December 2026 (MMONerds, Metammo,
 * Timesaver, read 2026-12-14), not from the game: change it once seen in a fight. The
 * forever-buffs skill has the sources.
 */
export default defineRaid({
  name: 'Hyjal Summit',
  aliases: ['Hyjal'],
  // Nature: Nythus's Emerald Lightning, the Wild King. Shadow: Sylvestris and Stormwraith's
  // curse, Kathris. Fire: Tracker Stillwind's blades, the Battalion's Fel Fire.
  resistances: ['nature', 'shadow', 'fire'],
  bosses: [
    {
      name: 'Bandalar',
      assignments: [
        // The off-tank pulls the Force of Nature Treants onto him.
        { script: 'tanks', targets: ['Bandalar', 'the Treants'] },
        { script: 'cures', type: 'magic', debuff: 'Entangling Roots' },
      ],
    },
    {
      name: 'Ancient of Decay',
      assignments: [{ script: 'cures', type: 'disease', debuff: 'Mycosis' }],
    },
    {
      // Three commanders, one at a time, each coming back at low health.
      name: 'Time-Lost Battalion',
      assignments: [
        { script: 'tanks', targets: ['Vaelorian', 'Basaltus', 'Astraea'] },
        { script: 'cures', type: 'magic', debuff: 'Fel Kindling' },
      ],
    },
    { name: 'Sylvestris Dusksong' },
    {
      name: 'Old Gloomlurker',
      assignments: [
        // Mournful Blow knocks the tank back and drops their threat.
        { script: 'tank-swap', on: 'Mournful Blow' },
        { script: 'task', task: 'kill the Mist-Forgotten Horrors', count: 2 },
      ],
    },
    { name: 'Gharalis the Abyssal' },
    {
      name: 'Kathris the Haunted',
      assignments: [
        { script: 'tank-swap', on: 'Shrouding Bolt' },
        { script: 'cures', type: 'curse', debuff: 'Tortured Mind' },
      ],
    },
    {
      // Curses and poisons, per MMONerds; which debuff is which isn't said.
      name: 'Elder Minderel',
      assignments: [
        { script: 'cures', type: 'curse', debuff: 'Enfeeble' },
        { script: 'cures', type: 'poison', debuff: 'Bloom' },
      ],
    },
    {
      // Only once the marked player stands at the edge, away from the raid.
      name: 'Anara Chillwind',
      assignments: [{ script: 'cures', type: 'magic', debuff: 'Lunar and Umbral Mark' }],
    },
    { name: 'Tracker Stillwind' },
    {
      // Four druids, each tanked apart.
      name: 'Council of Thorns',
      assignments: [
        {
          script: 'tanks',
          targets: ['Elder Sendariel', 'Lady Starsong', 'Baelin Ashleaf', 'Mave Whisperwind'],
        },
        // Its type isn't said; MMONerds lists it with the poisons.
        { script: 'cures', type: 'poison', debuff: 'Mass Insect Swarm' },
      ],
    },
    {
      name: 'Nythus the Dreambound',
      assignments: [{ script: 'tank-swap', on: 'Breath of Decay' }],
    },
    {
      name: 'The Wild King',
      assignments: [
        { script: 'tank-swap', on: 'Dire Laceration' },
        // Its type isn't said; MMONerds lists it with the poisons.
        { script: 'cures', type: 'poison', debuff: 'Malignancy' },
        {
          script: 'task',
          task: 'kill or slow the Wild Spirits',
          count: 2,
          roles: ['RANGED_DPS'],
        },
      ],
    },
  ],
});
