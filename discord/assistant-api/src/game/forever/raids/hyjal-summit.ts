import { defineRaid } from '../../game-config';

/**
 * Hyjal Summit, 20 players, open since 2026-12-09. The source is the repo's
 * **forever-raid-bosses** skill (`.claude/skills/forever-raid-bosses/hyjal-summit.md`), written
 * from Sérgio's tactics posts: what is assigned here is what it says, and nothing else. Change the
 * skill, then this file. The bosses are in the posts' order, wing by wing; Rootspire is last.
 */
/**
 * Who soaks Nythus' Diamond and Square, best first (Sérgio, 2026-12-21: "Warlock > Mage >
 * Balance Druid > Ranged Hunter > Range Shaman"). A Balance druid is a Druid signed up as ranged
 * DPS, and so on for the last two.
 */
/**
 * Decursing on the bosses that want **mages first** (Sérgio, 2026-12-21, for Sylvestris Dusksong
 * and Elder Minderel): mages, then balance druids, then healing druids. This is the boss's own
 * order, not the raid's — the raid-wide one puts Boomkins and Resto druids first, and healers
 * before DPS (the forever-raid-bosses skill, rules 2 and 3).
 */
const DECURSE_MAGES_FIRST = [
  'Mage',
  { class: 'Druid', role: 'RANGED_DPS' },
  { class: 'Druid', role: 'HEALER' },
] as const;

const SOAKERS = [
  { class: 'Warlock' },
  { class: 'Mage' },
  { class: 'Druid', role: 'RANGED_DPS' },
  { class: 'Hunter', role: 'RANGED_DPS' },
  { class: 'Shaman', role: 'RANGED_DPS' },
] as const;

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
    'Nythus the Dreambound',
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
      assignments: [
        { script: 'cures', type: 'curse', debuff: 'Ruination', who: DECURSE_MAGES_FIRST },
        {
          script: 'reminder',
          says: 'Armor Aura, and Nature resistance from the shaman’s totem and the hunters',
        },
      ],
    },
    // Southern Peaks
    {
      // The types are Wowhead's (magic). The tanks' dispeller comes first, so the marks'
      // dispellers are others where the raid has them. The Fire comes off the tank once they're
      // at the dispel point; the Marks once they've moved out, anticlockwise.
      name: 'Anara Chillwind',
      marker: 'MOON',
      assignments: [
        // The tanks' dedicated dispeller stands at the dispel point with them, so it is the
        // melee paladin and nobody else (Sérgio, 2026-12-21).
        {
          script: 'cures',
          type: 'magic',
          debuff: 'Lunar and Umbral Fire',
          count: 1,
          who: [{ class: 'Paladin', role: 'MELEE_DPS' }],
        },
        {
          script: 'cures',
          type: 'magic',
          debuff: 'Lunar and Umbral Mark',
          who: [
            { class: 'Paladin', role: 'HEALER' },
            { class: 'Priest', role: 'HEALER' },
            { class: 'Priest', role: 'RANGED_DPS' },
          ],
        },
        { script: 'reminder', says: 'Armor Aura and Shadow Resistance Aura' },
      ],
    },
    {
      // Sérgio, 2026-12-21: a tank on Skull and a tank on Cross, and the ranged DPS split
      // between Star and Circle, three a side as his slide has them. The map's spots are
      // `elder-minderel.png`'s own pixels, measured off that slide; its snow wants dark names.
      name: 'Elder Minderel',
      marker: 'STAR',
      assignments: [
        {
          script: 'map',
          image: 'elder-minderel.png',
          ink: 'dark',
          spots: [
            {
              target: 'Skull',
              task: 'Tank Skull',
              category: 'Tank assignments',
              subject: 'Skull',
              verb: 'tanked by',
              marker: 'SKULL',
              x: 912,
              y: 137,
              align: 'right',
            },
            {
              target: 'Cross',
              task: 'Tank Cross',
              category: 'Tank assignments',
              subject: 'Cross',
              verb: 'tanked by',
              marker: 'CROSS',
              x: 229,
              y: 142,
              align: 'left',
            },
            {
              target: 'Star',
              task: 'Spread Star',
              category: 'Where the ranged stand',
              subject: 'Star',
              verb: 'taken by',
              marker: 'STAR',
              want: [{ role: 'RANGED_DPS' }],
              count: 4,
              // Standing somewhere is no job: these ranged still decurse. The two spots split
              // the ranged between them, so a raid with four has two a side.
              shared: true,
              split: 'ranged',
              x: 191,
              y: 282,
              align: 'left',
              room: 230,
            },
            {
              target: 'Circle',
              task: 'Spread Circle',
              category: 'Where the ranged stand',
              subject: 'Circle',
              verb: 'taken by',
              marker: 'CIRCLE',
              want: [{ role: 'RANGED_DPS' }],
              count: 4,
              // Standing somewhere is no job: these ranged still decurse. The two spots split
              // the ranged between them, so a raid with four has two a side.
              shared: true,
              split: 'ranged',
              x: 806,
              y: 285,
              align: 'left',
              room: 235,
            },
          ],
        },
        {
          script: 'cures',
          type: 'curse',
          debuff: 'Prismatic Affliction',
          who: [...DECURSE_MAGES_FIRST, { class: 'Druid', role: 'MELEE_DPS' }],
        },
        {
          // Two dispellers "for each kind of affliction" (Sérgio, 2026-12-21). He named no
          // debuff for these two, so they say only what they remove.
          script: 'cures',
          type: 'magic',
          who: [
            { class: 'Paladin', role: 'HEALER' },
            { class: 'Priest', role: 'HEALER' },
            { class: 'Priest', role: 'RANGED_DPS' },
            { class: 'Paladin', role: 'TANK' },
            { class: 'Paladin', role: 'MELEE_DPS' },
          ],
        },
        {
          script: 'cures',
          type: 'poison',
          who: [
            { class: 'Paladin', role: 'HEALER' },
            { class: 'Druid', role: 'RANGED_DPS' },
            { class: 'Druid', role: 'HEALER' },
            'Shaman',
          ],
        },
      ],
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
      // the tanks are taken, which is his order of 2026-12-21, tankiest first: Baelin — the tank
      // buster, which wants the beefy one — gets the main tank, then Sendariel, Mave and
      // Starsong. With only three tanks in the raid the fourth spot goes to someone whose
      // character tanks, and Autosort says so. The map's coordinates are
      // council-of-thorns.png's own pixels. Moonfire is Lady Starsong's; its type is Wowhead's
      // (magic), and it comes off the tank instantly.
      name: 'Council of Thorns',
      assignments: [
        {
          script: 'map',
          image: 'council-of-thorns.png',
          // The spots are the picture's own pixels, measured off the example slide he drew by
          // hand: each name sits beside its own icon, growing away from it. They are written a
          // council member at a time, which is both how Discord reads them (one sentence a
          // member) and the order the tanks are taken in: Baelin, Sendariel, Mave, Starsong.
          spots: [
            {
              target: 'Baelin Ashleaf',
              category: 'Tank assignments',
              subject: 'Baelin',
              verb: 'tanked by',
              marker: 'DIAMOND',
              x: 985,
              y: 555,
              align: 'right',
            },
            {
              // A tank buster: a paladin healer, else any healer.
              target: 'Baelin Ashleaf',
              task: 'Heal Baelin Ashleaf',
              category: 'Tank assignments',
              subject: 'Baelin',
              verb: 'healed by',
              want: [{ class: 'Paladin', role: 'HEALER' }, { role: 'HEALER' }],
              x: 768,
              y: 431,
              align: 'left',
            },
            {
              // Whoever the guild gave the "Tranq Shot" attribute, else any hunter.
              target: 'Baelin Ashleaf',
              task: 'Tranquilizing Shot Baelin Ashleaf',
              category: 'Tank assignments',
              subject: 'Baelin',
              verb: 'Tranquilizing Shot by',
              want: [{ class: 'Hunter', attribute: 'Tranq Shot' }, { class: 'Hunter' }],
              x: 768,
              y: 376,
              align: 'left',
            },
            {
              target: 'Elder Sendariel',
              category: 'Tank assignments',
              subject: 'Sendariel',
              verb: 'tanked by',
              marker: 'TRIANGLE',
              x: 945,
              y: 233,
              align: 'right',
            },
            {
              target: 'Elder Sendariel',
              task: 'Heal Elder Sendariel',
              category: 'Tank assignments',
              subject: 'Sendariel',
              verb: 'healed by',
              want: [
                { class: 'Shaman', role: 'HEALER' },
                { class: 'Druid', role: 'HEALER' },
                { role: 'HEALER' },
              ],
              x: 822,
              y: 290,
              align: 'left',
            },
            {
              target: 'Mave Whisperwind',
              category: 'Tank assignments',
              subject: 'Mave',
              verb: 'tanked by',
              marker: 'CIRCLE',
              x: 252,
              y: 330,
              align: 'left',
            },
            {
              target: 'Mave Whisperwind',
              task: 'Heal Mave Whisperwind',
              category: 'Tank assignments',
              subject: 'Mave',
              verb: 'healed by',
              want: [
                { class: 'Shaman', role: 'HEALER' },
                { class: 'Druid', role: 'HEALER' },
                { role: 'HEALER' },
              ],
              x: 368,
              y: 442,
              align: 'right',
            },
            {
              // Tranquility, a 1.5 s cast: a rogue, else a shaman.
              target: 'Mave Whisperwind',
              task: 'Interrupt (Tranquility) Mave Whisperwind',
              category: 'Tank assignments',
              subject: 'Mave',
              verb: 'interrupted by',
              want: [{ class: 'Rogue' }, { class: 'Shaman' }],
              x: 252,
              y: 383,
              align: 'left',
            },
            {
              target: 'Lady Starsong',
              category: 'Tank assignments',
              subject: 'Starsong',
              verb: 'tanked by',
              marker: 'STAR',
              x: 352,
              y: 175,
              align: 'right',
            },
            {
              // Her healer takes Moonfire off the tank too, so the line says so.
              target: 'Lady Starsong',
              task: 'Heal Lady Starsong',
              category: 'Tank assignments',
              subject: 'Starsong',
              verb: 'healed and dispelled by',
              want: [
                { class: 'Priest', role: 'HEALER' },
                { class: 'Paladin', role: 'HEALER' },
                { role: 'HEALER' },
              ],
              x: 591,
              y: 122,
              align: 'left',
            },
          ],
        },
        { script: 'cures', type: 'magic', debuff: 'Moonfire' },
        { script: 'cures', type: 'poison', debuff: 'Mass Insect Swarm' },
      ],
    },
    {
      // Sérgio, 2026-12-21: both tanks at the tanking spot, the main tanks first, and a soaker
      // on the Diamond and on the Square. The spots are `nythus.png`'s own pixels.
      name: 'Nythus the Dreambound',
      assignments: [
        {
          script: 'map',
          image: 'nythus.png',
          size: 30,
          spots: [
            {
              target: 'Nythus the Dreambound',
              category: 'Tank assignments',
              subject: 'Nythus',
              verb: 'tanked by',
              marker: 'SKULL',
              count: 2,
              x: 287,
              y: 139,
              align: 'right',
            },
            {
              target: 'Diamond',
              task: 'Soak Diamond',
              category: 'Soakers',
              subject: 'Diamond',
              verb: 'soaked by',
              marker: 'DIAMOND',
              want: SOAKERS,
              x: 456,
              y: 400,
              align: 'center',
            },
            {
              target: 'Square',
              task: 'Soak Square',
              category: 'Soakers',
              subject: 'Square',
              verb: 'soaked by',
              marker: 'SQUARE',
              want: SOAKERS,
              x: 994,
              y: 331,
              align: 'center',
            },
          ],
        },
      ],
    },
    {
      // The post doesn't name the poison: the ones in Spider Form.
      name: 'The Wild King',
      assignments: [{ script: 'cures', type: 'poison' }],
    },
  ],
});
