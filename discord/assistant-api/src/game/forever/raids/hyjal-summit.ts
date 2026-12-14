import { defineRaid } from '../../game-config';

/**
 * Hyjal Summit, 20 players, open since 2026-12-09. The source is the repo's
 * **forever-raid-bosses** skill (`.claude/skills/forever-raid-bosses/hyjal-summit.md`): what is
 * assigned here is what it says, and nothing else. Change the skill, then this file. The bosses
 * are in the order the game client lists them; Bandalar is first, the rest is up to the raid.
 */
export default defineRaid({
  name: 'Hyjal Summit',
  aliases: ['Hyjal'],
  // Nature, shadow and fire damage (the forever-buffs skill): the resistance auras, in this order.
  resistances: ['nature', 'shadow', 'fire'],
  bosses: [
    {
      name: 'Bandalar',
      assignments: [{ script: 'cures', type: 'magic', debuff: 'Entangling Roots' }],
    },
    {
      name: 'Ancient of Decay',
      assignments: [{ script: 'cures', type: 'disease', debuff: 'Mycosis' }],
    },
    {
      name: 'Time-Lost Battalion',
      assignments: [{ script: 'cures', type: 'magic', debuff: 'Fel Kindling' }],
    },
    { name: 'Sylvestris Dusksong' },
    {
      // The DPS all kill the Horrors; two hunters spot them.
      name: 'Old Gloomlurker',
      assignments: [
        {
          script: 'task',
          title: 'Spotters',
          task: 'spot the Horrors',
          count: 2,
          classes: ['Hunter'],
        },
      ],
    },
    { name: 'Gharalis the Abyssal' },
    {
      name: 'Kathris the Haunted',
      assignments: [
        { script: 'interrupts', target: 'Kathris the Haunted', count: 2 },
        { script: 'cures', type: 'curse', debuff: 'Tortured Mind' },
      ],
    },
    {
      name: 'Elder Minderel',
      assignments: [
        { script: 'cures', type: 'curse', debuff: 'Enfeeble' },
        { script: 'cures', type: 'poison', debuff: 'Bloom' },
      ],
    },
    {
      name: 'Anara Chillwind',
      assignments: [{ script: 'cures', type: 'magic', debuff: 'Lunar and Umbral Mark' }],
    },
    { name: 'Tracker Stillwind' },
    {
      name: 'Council of Thorns',
      assignments: [{ script: 'cures', type: 'poison', debuff: 'Mass Insect Swarm' }],
    },
    { name: 'Nythus the Dreambound' },
    {
      name: 'The Wild King',
      assignments: [{ script: 'cures', type: 'poison', debuff: 'Malignancy' }],
    },
  ],
});
