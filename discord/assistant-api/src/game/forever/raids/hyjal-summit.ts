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
  // Every boss that has assignments, in the order their posts go out: Sérgio's seven
  // (2026-12-16), then Rootspire's two, which he turned back on (2026-12-20).
  assign: [
    'Old Gloomlurker',
    'Kathris the Haunted',
    'Ancient of Decay',
    'Time-Lost Battalion',
    'Sylvestris Dusksong',
    'Anara Chillwind',
    'Elder Minderel',
    'Council of Thorns',
    'The Wild King',
  ],
  // Each boss's marker tags its raid warning: Old Gloomlurker's and Kathris's are Sérgio's
  // (2026-12-16), the others picked from those left, and he kept them.
  bosses: [
    { name: 'Bandalar' },
    // Verdant Labyrinth
    {
      // Mycosis is removed once they've moved left to drop it, not right away: the post says it,
      // the assignment just names who (Sérgio, 2026-12-16).
      name: 'Ancient of Decay',
      marker: 'SKULL',
      assignments: [{ script: 'cures', type: 'disease', debuff: 'Mycosis' }],
    },
    {
      name: 'Time-Lost Battalion',
      marker: 'CROSS',
      assignments: [{ script: 'cures', type: 'magic', debuff: 'Fel Kindling' }],
    },
    {
      // With Stormwraith. Ruination's type is Wowhead's (a curse); the post says to dispel it.
      name: 'Sylvestris Dusksong',
      marker: 'CIRCLE',
      assignments: [{ script: 'cures', type: 'curse', debuff: 'Ruination' }],
    },
    // Southern Peaks
    {
      // The types are Wowhead's (magic). The tanks' dispeller comes first, so the marks'
      // dispellers are others where the raid has them. The Fire comes off the tank once they're
      // at the dispel point; the Marks once they've moved out, anticlockwise.
      name: 'Anara Chillwind',
      marker: 'MOON',
      assignments: [
        { script: 'cures', type: 'magic', debuff: 'Lunar and Umbral Fire', count: 1 },
        { script: 'cures', type: 'magic', debuff: 'Lunar and Umbral Mark' },
      ],
    },
    {
      name: 'Elder Minderel',
      marker: 'STAR',
      assignments: [{ script: 'cures', type: 'curse', debuff: 'Prismatic Affliction' }],
    },
    { name: 'Tracker Stillwind' },
    // Undergrove
    {
      // The DPS all kill the Horrors; two hunters spot them.
      name: 'Old Gloomlurker',
      marker: 'TRIANGLE',
      assignments: [
        {
          script: 'task',
          title: 'Spotters',
          task: 'Spot (Horrors)',
          count: 2,
          classes: ['Hunter'],
        },
      ],
    },
    { name: 'Gharalis the Abyssal' },
    {
      name: 'Kathris the Haunted',
      marker: 'DIAMOND',
      assignments: [
        { script: 'interrupts', target: 'Shriek', count: 2 },
        { script: 'cures', type: 'curse', debuff: 'Tortured Mind' },
      ],
    },
    // Rootspire, once every other boss is dead
    {
      // Four tanks, one a council member each (Sérgio, 2026-12-20). The spots are in the order
      // the tanks are taken, so Baelin — the tank buster, which wants the beefy one — gets the
      // main tank, the raid's first; the other three matter less. With only three tanks in the
      // raid the fourth spot goes to someone whose character tanks, and Autosort says so.
      // The map's coordinates are council-of-thorns.png's own pixels. Moonfire is Lady
      // Starsong's; its type is Wowhead's (magic), and it comes off the tank instantly.
      name: 'Council of Thorns',
      assignments: [
        {
          script: 'map',
          image: 'council-of-thorns.png',
          size: 24,
          spots: [
            { target: 'Baelin Ashleaf', x: 383, y: 512, marker: 'DIAMOND' },
            { target: 'Mave Whisperwind', x: 548, y: 190, marker: 'CIRCLE' },
            { target: 'Lady Starsong', x: 930, y: 148, marker: 'STAR' },
            { target: 'Elder Sendariel', x: 825, y: 655, marker: 'TRIANGLE' },
          ],
        },
        { script: 'cures', type: 'magic', debuff: 'Moonfire' },
        { script: 'cures', type: 'poison', debuff: 'Mass Insect Swarm' },
      ],
    },
    { name: 'Nythus the Dreambound' },
    {
      // The post doesn't name the poison: the ones in Spider Form.
      name: 'The Wild King',
      assignments: [{ script: 'cures', type: 'poison' }],
    },
  ],
});
