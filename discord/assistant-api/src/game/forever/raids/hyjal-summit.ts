import { defineRaid } from '../../game-config';

/**
 * Hyjal Summit, 20 players, open since 2026-12-09. The source is the repo's
 * **forever-raid-bosses** skill (`.claude/skills/forever-raid-bosses/hyjal-summit.md`), written
 * from Sérgio's tactics posts: what is assigned here is what it says, and nothing else. Change the
 * skill, then this file. The bosses are in the posts' order, wing by wing; Rootspire is last.
 */
export default defineRaid({
  name: 'Hyjal Summit',
  aliases: ['Hyjal'],
  // Nature, shadow and fire damage (the forever-buffs skill): the resistance auras, in this order.
  resistances: ['nature', 'shadow', 'fire'],
  bosses: [
    { name: 'Bandalar' },
    // Verdant Labyrinth
    {
      name: 'Ancient of Decay',
      assignments: [
        {
          script: 'cures',
          type: 'disease',
          debuff: 'Mycosis',
          detail: "once they've moved left to drop it, not right away",
        },
      ],
    },
    {
      name: 'Time-Lost Battalion',
      assignments: [{ script: 'cures', type: 'magic', debuff: 'Fel Kindling' }],
    },
    {
      // With Stormwraith. Ruination's type is Wowhead's (a curse); the post says to dispel it.
      name: 'Sylvestris Dusksong',
      assignments: [{ script: 'cures', type: 'curse', debuff: 'Ruination' }],
    },
    // Southern Peaks
    {
      // The types are Wowhead's (magic). The tanks' dispeller comes first, so the marks'
      // dispellers are others where the raid has them.
      name: 'Anara Chillwind',
      assignments: [
        {
          script: 'cures',
          type: 'magic',
          debuff: 'Lunar and Umbral Fire',
          count: 1,
          detail: "off the tank once they're at the dispel point",
        },
        {
          script: 'cures',
          type: 'magic',
          debuff: 'Lunar and Umbral Mark',
          detail: "once they've moved out, anticlockwise",
        },
      ],
    },
    {
      name: 'Elder Minderel',
      assignments: [{ script: 'cures', type: 'curse', debuff: 'Prismatic Affliction' }],
    },
    { name: 'Tracker Stillwind' },
    // Undergrove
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
        { script: 'interrupts', target: 'Shriek', count: 2 },
        { script: 'cures', type: 'curse', debuff: 'Tortured Mind' },
      ],
    },
    // Rootspire, once every other boss is dead
    {
      // Moonfire is Lady Starsong's; its type is Wowhead's (magic).
      name: 'Council of Thorns',
      assignments: [
        { script: 'cures', type: 'magic', debuff: 'Moonfire', detail: 'off the tank instantly' },
        { script: 'cures', type: 'poison', debuff: 'Mass Insect Swarm' },
      ],
    },
    { name: 'Nythus the Dreambound' },
    {
      // The post doesn't name the poison.
      name: 'The Wild King',
      assignments: [{ script: 'cures', type: 'poison', detail: 'in Spider Form' }],
    },
  ],
});
