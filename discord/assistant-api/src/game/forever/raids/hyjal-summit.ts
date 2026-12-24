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

/** The `###` heading the Council's lines sit under in Discord. */
const COUNCIL = 'Tank assignments';
/** The two jobs whose lines say more than "Tank X" or "Heal X". */
const TRANQ = 'Tranquilizing Shot Baelin Ashleaf';
const MAVE_INTERRUPT = 'Interrupt (Tranquility) Mave Whisperwind';

/**
 * Which tank each council member would rather have (Sérgio, 2026-12-21, round 2): **Mave a
 * warrior**, who can interrupt her Tranquility, and **Sendariel a druid** for Swipe on the
 * Treants, else a paladin. Baelin takes the raid's first tank — the beefy one — so it says
 * nothing, and Starsong takes whoever is left.
 */
const MAVE_TANK = [{ class: 'Warrior', role: 'TANK' }] as const;
const SENDARIEL_TANK = [
  { class: 'Druid', role: 'TANK' },
  { class: 'Paladin', role: 'TANK' },
] as const;

/** Who heals each of them (2026-12-21); the last entry is any healer, so a spot is rarely empty. */
const HEALED_BY_PALADIN = [{ class: 'Paladin', role: 'HEALER' }, { role: 'HEALER' }] as const;
const HEALED_BY_SHAMAN_OR_DRUID = [
  { class: 'Shaman', role: 'HEALER' },
  { class: 'Druid', role: 'HEALER' },
  { role: 'HEALER' },
] as const;
/** Starsong's, and the one who dispels: a priest healer, else a paladin healer. */
const HEALED_BY_PRIEST = [
  { class: 'Priest', role: 'HEALER' },
  { class: 'Paladin', role: 'HEALER' },
  { role: 'HEALER' },
] as const;

/** Whoever the guild gave the "Tranq Shot" attribute, else any hunter. */
const TRANQ_SHOT = [{ class: 'Hunter', attribute: 'Tranq Shot' }, { class: 'Hunter' }] as const;

/**
 * Tranquility is a 1.5 s cast: a rogue, else a shaman — and with only three tanks, two of them,
 * a DPS warrior in between (Sérgio, 2026-12-21). The shamans are named by the role they signed
 * up as, so a healing shaman is left healing.
 */
const INTERRUPT_MAVE = [
  { class: 'Rogue' },
  { class: 'Shaman', role: 'MELEE_DPS' },
  { class: 'Shaman', role: 'RANGED_DPS' },
] as const;
const INTERRUPT_MAVE_THREE_TANKS = [
  { class: 'Rogue' },
  { class: 'Warrior', role: 'MELEE_DPS' },
  { class: 'Shaman', role: 'MELEE_DPS' },
  { class: 'Shaman', role: 'RANGED_DPS' },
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
          // Said in game too (Sérgio, 2026-12-21), as the Council's are: a raid warning per
          // marker, "{skull} Skull tanked by …".
          inGame: true,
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
      // The Council, fought one of two ways (Sérgio, 2026-12-21): with **four tanks**, the
      // default, or with **three**, where one tank holds Sendariel and Mave both. An officer
      // picks the other on the assignment and it is written again. What both have in common is
      // below the strategies: Moonfire is Lady Starsong's (Wowhead: magic), off the tank
      // instantly, and Mass Insect Swarm is her poison.
      //
      // The tank spots are filled in the order they are written, tankiest first (2026-12-21):
      // Baelin — the tank buster — takes the raid's first tank, and the spots after it say which
      // tank they would rather have: Mave a warrior, who can interrupt her Tranquility, and
      // Sendariel a druid for the Treants, else a paladin. With fewer tanks than spots the rest
      // go to whoever in the raid can tank, and Autosort says so.
      name: 'Council of Thorns',
      strategies: [
        {
          name: '4 tanks',
          assignments: [
            {
              script: 'map',
              image: 'council-of-thorns.png',
              // Said in game too (Sérgio, 2026-12-21): each council member's sentence is its own
              // raid warning, "{diamond} Baelin tanked by … healed by …".
              inGame: true,
              // The spots are the picture's own pixels, measured off the example slide he drew
              // by hand: each name sits beside its own icon, growing away from it. They are
              // written a council member at a time, which is both how Discord reads them (one
              // sentence a member) and the order the tanks are taken in — which is why Starsong
              // comes second since 2026-12-24: she takes the beefiest tank after Baelin's, so
              // Sendariel's druid and Mave's warrior are picked from the two left.
              spots: [
                {
                  target: 'Baelin Ashleaf',
                  category: COUNCIL,
                  subject: 'Baelin',
                  verb: 'tanked by',
                  marker: 'DIAMOND',
                  marks: [{ name: 'Baelin Ashleaf', marker: 'DIAMOND' }],
                  x: 985,
                  y: 555,
                  align: 'right',
                },
                {
                  target: 'Baelin Ashleaf',
                  task: 'Heal Baelin Ashleaf',
                  category: COUNCIL,
                  subject: 'Baelin',
                  verb: 'healed by',
                  want: HEALED_BY_PALADIN,
                  x: 768,
                  y: 431,
                  align: 'left',
                },
                {
                  target: 'Baelin Ashleaf',
                  task: TRANQ,
                  category: COUNCIL,
                  subject: 'Baelin',
                  verb: 'Tranquilizing Shot by',
                  want: TRANQ_SHOT,
                  x: 768,
                  y: 376,
                  align: 'left',
                },
                {
                  target: 'Lady Starsong',
                  category: COUNCIL,
                  subject: 'Starsong',
                  verb: 'tanked by',
                  marker: 'STAR',
                  marks: [{ name: 'Lady Starsong', marker: 'STAR' }],
                  // The beefiest tank left once Baelin has the first one (Sérgio, 2026-12-24:
                  // "the tank with the most HP that isn't the tankiest"), which is why she is
                  // written here rather than last: the tanks are taken in the order of the spots.
                  mostHealth: true,
                  x: 352,
                  y: 175,
                  align: 'right',
                },
                {
                  // Her healer takes Moonfire off the tank too, so the line says so.
                  target: 'Lady Starsong',
                  task: 'Heal Lady Starsong',
                  category: COUNCIL,
                  subject: 'Starsong',
                  verb: 'healed and dispelled by',
                  want: HEALED_BY_PRIEST,
                  x: 591,
                  y: 122,
                  align: 'left',
                },
                {
                  target: 'Elder Sendariel',
                  category: COUNCIL,
                  subject: 'Sendariel',
                  verb: 'tanked by',
                  marker: 'TRIANGLE',
                  marks: [{ name: 'Elder Sendariel', marker: 'TRIANGLE' }],
                  prefer: SENDARIEL_TANK,
                  x: 945,
                  y: 233,
                  align: 'right',
                },
                {
                  target: 'Elder Sendariel',
                  task: 'Heal Elder Sendariel',
                  category: COUNCIL,
                  subject: 'Sendariel',
                  verb: 'healed by',
                  want: HEALED_BY_SHAMAN_OR_DRUID,
                  x: 822,
                  y: 290,
                  align: 'left',
                },
                {
                  target: 'Mave Whisperwind',
                  category: COUNCIL,
                  subject: 'Mave',
                  verb: 'tanked by',
                  marker: 'CIRCLE',
                  marks: [{ name: 'Mave Whisperwind', marker: 'CIRCLE' }],
                  prefer: MAVE_TANK,
                  x: 252,
                  y: 330,
                  align: 'left',
                },
                {
                  target: 'Mave Whisperwind',
                  task: 'Heal Mave Whisperwind',
                  category: COUNCIL,
                  subject: 'Mave',
                  verb: 'healed by',
                  want: HEALED_BY_SHAMAN_OR_DRUID,
                  x: 368,
                  y: 442,
                  align: 'right',
                },
                {
                  target: 'Mave Whisperwind',
                  task: MAVE_INTERRUPT,
                  category: COUNCIL,
                  subject: 'Mave',
                  verb: 'interrupted by',
                  want: INTERRUPT_MAVE,
                  x: 252,
                  y: 383,
                  align: 'left',
                },
              ],
            },
          ],
        },
        {
          // One tank on Sendariel and Mave both, so the sentence about them carries two markers.
          // Wants 3 or 4 healers; the fourth heals the raid from the middle, and the picture with
          // a place for them is used only when there is one.
          name: '3 tanks',
          assignments: [
            {
              script: 'map',
              image: 'council-3-tanks-4-healers.png',
              // Said in game too (Sérgio, 2026-12-21): each council member's sentence is its own
              // raid warning, "{diamond} Baelin tanked by … healed by …".
              inGame: true,
              imageWithout: { task: 'Heal the raid', image: 'council-3-tanks-3-healers.png' },
              spots: [
                {
                  target: 'Baelin Ashleaf',
                  category: COUNCIL,
                  subject: 'Baelin',
                  verb: 'tanked by',
                  marker: 'DIAMOND',
                  marks: [{ name: 'Baelin Ashleaf', marker: 'DIAMOND' }],
                  x: 992,
                  y: 555,
                  align: 'right',
                },
                {
                  target: 'Baelin Ashleaf',
                  task: 'Heal Baelin Ashleaf',
                  category: COUNCIL,
                  subject: 'Baelin',
                  verb: 'healed by',
                  want: HEALED_BY_PALADIN,
                  x: 687,
                  y: 430,
                  align: 'right',
                },
                {
                  target: 'Baelin Ashleaf',
                  task: TRANQ,
                  category: COUNCIL,
                  subject: 'Baelin',
                  verb: 'Tranquilizing Shot by',
                  want: TRANQ_SHOT,
                  x: 687,
                  y: 375,
                  align: 'right',
                },
                {
                  target: 'Lady Starsong',
                  category: COUNCIL,
                  subject: 'Starsong',
                  verb: 'tanked by',
                  marker: 'STAR',
                  marks: [{ name: 'Lady Starsong', marker: 'STAR' }],
                  // The beefiest tank left once Baelin has the first, as in the four-tank way of
                  // fighting it (Sérgio, 2026-12-24): the same boss wants the same body.
                  mostHealth: true,
                  x: 352,
                  y: 174,
                  align: 'right',
                },
                {
                  target: 'Lady Starsong',
                  task: 'Heal Lady Starsong',
                  category: COUNCIL,
                  subject: 'Starsong',
                  verb: 'healed by',
                  want: HEALED_BY_SHAMAN_OR_DRUID,
                  x: 355,
                  y: 302,
                  align: 'right',
                },
                {
                  target: 'Elder Sendariel and Mave Whisperwind',
                  task: 'Tank Sendariel and Mave',
                  category: COUNCIL,
                  subject: 'Sendariel + Mave',
                  verb: 'tanked by',
                  markers: ['TRIANGLE', 'CIRCLE'],
                  marks: [
                    { name: 'Elder Sendariel', marker: 'TRIANGLE' },
                    { name: 'Mave Whisperwind', marker: 'CIRCLE' },
                  ],
                  prefer: MAVE_TANK,
                  x: 877,
                  y: 209,
                  align: 'left',
                },
                {
                  // Their healer dispels too, which is why it is the priest or the paladin.
                  target: 'Elder Sendariel and Mave Whisperwind',
                  task: 'Heal Sendariel and Mave',
                  category: COUNCIL,
                  subject: 'Sendariel + Mave',
                  verb: 'healed and dispelled by',
                  want: HEALED_BY_PRIEST,
                  x: 821,
                  y: 286,
                  align: 'left',
                },
                {
                  target: 'Mave Whisperwind',
                  task: MAVE_INTERRUPT,
                  category: COUNCIL,
                  subject: 'Sendariel + Mave',
                  verb: 'interrupted by',
                  want: INTERRUPT_MAVE_THREE_TANKS,
                  count: 2,
                  x: 930,
                  y: 98,
                  align: 'left',
                },
                {
                  // A fourth healer, if the raid has one: the middle, healing everyone.
                  target: 'the raid',
                  task: 'Heal the raid',
                  category: 'Raid healing',
                  subject: 'The raid',
                  verb: 'healed by',
                  want: [{ role: 'HEALER' }],
                  x: 557,
                  y: 75,
                  align: 'center',
                },
              ],
            },
          ],
        },
      ],
      assignments: [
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
          // Said in game too (Sérgio, 2026-12-21).
          inGame: true,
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
