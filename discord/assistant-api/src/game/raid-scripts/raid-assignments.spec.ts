import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '@prisma/client';
import type { RaidConfig } from '../game-config';
import { getGame } from '../games';
import {
  bossHasMap,
  defaultStrategy,
  mapsFromNames,
  planRaidAssignments,
  raidOf,
  strategiesOf,
} from './raid-assignments';
import { pickCurers, type RaidPlayer } from './scripts';

const RAIDS: RaidConfig[] = [
  { name: 'Barrow Deeps', aliases: ['Barrow'] },
  { name: 'Hyjal Summit', aliases: ['Hyjal'] },
  { name: 'Summit' },
];

describe('raidOf', () => {
  it('reads a raid from the location, then the event name, as whole words', () => {
    assert.equal(raidOf(RAIDS, 'hyjal summit')?.name, 'Hyjal Summit');
    assert.equal(raidOf(RAIDS, 'Hyjal - first clear')?.name, 'Hyjal Summit');
    assert.equal(raidOf(RAIDS, '', 'Barrow, Thursday')?.name, 'Barrow Deeps');
    assert.equal(raidOf(RAIDS, 'Barrow Deeps', 'Hyjal')?.name, 'Barrow Deeps');
    assert.equal(raidOf(RAIDS, 'Wheelbarrow race'), null);
    assert.equal(raidOf(undefined, 'Hyjal'), null);
  });

  it('prefers the longest name a text mentions', () => {
    assert.equal(raidOf(RAIDS, 'Hyjal Summit')?.name, 'Hyjal Summit');
    assert.equal(raidOf(RAIDS, 'the Summit')?.name, 'Summit');
  });
});

const member = (name: string, characterClass: string, role: Role, group: number): RaidPlayer => ({
  entryId: `id-${name}`,
  name,
  characterClass,
  role,
  characterRoles: [role],
  group,
  slot: 0,
});

describe('planRaidAssignments', () => {
  const raid: RaidConfig = {
    name: 'Hyjal Summit',
    assignments: [{ script: 'task', task: 'bring Nature resistance gear' }],
    bosses: [
      {
        name: 'Council of Thorns',
        assignments: [
          { script: 'tanks', targets: ['Sendariel', 'Starsong'] },
          { script: 'cures', type: 'poison', debuff: 'Mass Insect Swarm' },
        ],
      },
      { name: 'Tracker Stillwind' },
      { name: 'Kathris the Haunted', assignments: [{ script: 'cures', type: 'curse' }] },
    ],
  };
  const players = [
    member('Mt', 'Warrior', 'TANK', 1),
    member('Ot', 'Warrior', 'TANK', 1),
    member('Resto', 'Shaman', 'HEALER', 2),
    member('Hunter', 'Hunter', 'RANGED_DPS', 2),
  ];

  it('writes one assignment for the raid and one per boss its scripts give lines for', () => {
    const plan = planRaidAssignments(raid, players, {
      cures: { poison: ['Shaman'], curse: ['Mage'] },
    });
    assert.deepEqual(
      plan.assignments.map((a) => [a.key, a.scope, a.scopeLabel, a.title, a.lines.length]),
      [
        ['raid/hyjal-summit', 'RAID', 'Hyjal Summit', 'Jobs', 1],
        ['raid/hyjal-summit/council-of-thorns', 'BOSS', 'Council of Thorns', 'Tanks, poisons', 3],
      ],
    );
    // Kathris: nobody removes curses, so no assignment, and a note saying so.
    assert.deepEqual(plan.notes, ['Kathris the Haunted: Nobody in the groups removes curses.']);
  });

  it('assigns only the bosses `assign` names, in its order, each with its marker', () => {
    const plan = planRaidAssignments(
      {
        name: 'Hyjal Summit',
        assign: ['Kathris the Haunted', 'Council of Thorns'],
        bosses: [
          {
            name: 'Council of Thorns',
            marker: 'MOON',
            assignments: [{ script: 'cures', type: 'curse' }],
          },
          { name: 'The Wild King', assignments: [{ script: 'cures', type: 'curse' }] },
          {
            name: 'Kathris the Haunted',
            marker: 'DIAMOND',
            assignments: [{ script: 'cures', type: 'curse' }],
          },
        ],
      },
      [member('Mage', 'Mage', 'RANGED_DPS', 1)],
      { cures: { curse: ['Mage'] } },
    );
    assert.deepEqual(
      plan.assignments.map((a) => [a.scopeLabel, a.marker]),
      [
        ['Kathris the Haunted', 'DIAMOND'],
        ['Council of Thorns', 'MOON'],
      ],
    );
  });

  it('names the debuff only where a boss has two jobs of one name', () => {
    const plan = planRaidAssignments(
      {
        name: 'Hyjal Summit',
        bosses: [
          {
            name: 'Anara Chillwind',
            assignments: [
              { script: 'cures', type: 'magic', debuff: 'Lunar and Umbral Fire', count: 1 },
              { script: 'cures', type: 'magic', debuff: 'Lunar and Umbral Mark' },
              { script: 'cures', type: 'curse', debuff: 'Tortured Mind' },
            ],
          },
        ],
      },
      [
        member('Holy', 'Priest', 'HEALER', 1),
        member('Holy2', 'Priest', 'HEALER', 2),
        member('Mage', 'Mage', 'RANGED_DPS', 2),
      ],
      { cures: { magic: ['Priest'], curse: ['Mage'] } },
    );
    assert.deepEqual(
      plan.assignments[0].lines.map((line) => [line.task, ...line.entryIds]),
      [
        ['Dispel Magic (Lunar and Umbral Fire)', 'id-Holy'],
        ['Dispel Magic (Lunar and Umbral Mark)', 'id-Holy2'],
        ['Dispel Curse', 'id-Mage'],
      ],
    );
    assert.ok(plan.assignments[0].lines.every((line) => !('qualifier' in line)));
  });
});

describe("Forever's raids", () => {
  const forever = getGame('Forever')!;

  it("are Barrow Deeps, Hyjal Summit and Onyxia's Lair, with their bosses", () => {
    assert.deepEqual(
      forever.raids?.map((raid) => [raid.name, raid.bosses?.length]),
      [
        ['Barrow Deeps', 8],
        ['Hyjal Summit', 13],
        ["Onyxia's Lair", 1],
      ],
    );
    assert.equal(raidOf(forever.raids, 'Ony tonight')?.name, "Onyxia's Lair");
    assert.equal(raidOf(forever.raids, "onyxia's lair")?.name, "Onyxia's Lair");
  });

  // A 20 with a shaman in each group, as the raid is sorted.
  const twenty = (): RaidPlayer[] => {
    const classes: [string, Role][] = [
      ['Warrior', 'TANK'],
      ['Paladin', 'HEALER'],
      ['Shaman', 'HEALER'],
      ['Rogue', 'MELEE_DPS'],
      ['Warrior', 'MELEE_DPS'],
      ['Druid', 'TANK'],
      ['Priest', 'HEALER'],
      ['Shaman', 'MELEE_DPS'],
      ['Rogue', 'MELEE_DPS'],
      ['Hunter', 'RANGED_DPS'],
      ['Druid', 'HEALER'],
      ['Shaman', 'RANGED_DPS'],
      ['Mage', 'RANGED_DPS'],
      ['Mage', 'RANGED_DPS'],
      ['Hunter', 'RANGED_DPS'],
      ['Druid', 'RANGED_DPS'],
      ['Shaman', 'HEALER'],
      ['Priest', 'RANGED_DPS'],
      ['Warlock', 'RANGED_DPS'],
      ['Warlock', 'RANGED_DPS'],
    ];
    return classes.map(([characterClass, role], i) =>
      member(`${characterClass}${i + 1}`, characterClass, role, Math.floor(i / 5) + 1),
    );
  };
  const rules = {
    cures: forever.cures,
    cureTotems: forever.cureTotems,
    interrupts: forever.interrupts,
  };
  const tasks = (assignment: { lines: { entryIds: string[]; task: string }[] }) =>
    assignment.lines.map((line) => `${line.entryIds.join(', ')} ${line.task}`);

  // Sérgio, 2026-12-24: "give melee DPS and Tank Druids the least amount of priority" for the
  // debuffs druids remove. A Resto druid and a Boomkin keep theirs, so within melee a paladin and
  // a shaman come first, and within the tanks a paladin does.
  it('leaves melee and tank druids last for what druids remove', () => {
    const who = [
      member('Feral', 'Druid', 'MELEE_DPS', 1),
      member('Bear', 'Druid', 'TANK', 1),
      member('Pally', 'Paladin', 'MELEE_DPS', 1),
      member('Shammy', 'Shaman', 'MELEE_DPS', 1),
      member('ProtPally', 'Paladin', 'TANK', 1),
      member('Resto', 'Druid', 'HEALER', 1),
      member('Boomkin', 'Druid', 'RANGED_DPS', 1),
    ];
    assert.deepEqual(
      pickCurers(who, forever.cures?.poison ?? []).map((player) => player.name),
      ['Resto', 'Boomkin', 'Pally', 'Shammy', 'Feral', 'ProtPally', 'Bear'],
    );
    // Only druids remove a curse here, so the role order alone keeps the feral and the bear last.
    assert.deepEqual(
      pickCurers(who, forever.cures?.curse ?? []).map((player) => player.name),
      ['Resto', 'Boomkin', 'Feral', 'Bear'],
    );
  });

  it("plan every Hyjal boss with assignments, in Sérgio's order: two per dispel, healers first", () => {
    const plan = planRaidAssignments(raidOf(forever.raids, 'Hyjal')!, twenty(), rules);
    // This twenty has two tanks, and the Council wants four. It also has no melee paladin,
    // which is the only one Anara's dedicated dispeller may be (Sérgio, 2026-12-21).
    assert.deepEqual(plan.notes, [
      'Anara Chillwind: Nobody in the groups removes Lunar and Umbral Fire (magic).',
      'Council of Thorns: Nobody to tank Elder Sendariel and Mave Whisperwind.',
    ]);
    assert.deepEqual(
      plan.assignments.map((a) => [a.scopeLabel, a.marker, ...tasks(a)]),
      [
        ['Old Gloomlurker', 'TRIANGLE', 'id-Hunter10, id-Hunter15 Spot (Horrors)'],
        [
          'Kathris the Haunted',
          'DIAMOND',
          'id-Shaman12, id-Rogue4 Interrupt (Shriek)',
          // The Resto druid, then the Boomkin: the mages aren't needed.
          'id-Druid11, id-Druid16 Dispel Curse',
        ],
        ['Ancient of Decay', 'SKULL', 'id-Priest7, id-Paladin2 Dispel Disease'],
        ['Time-Lost Battalion', 'CROSS', 'id-Priest7, id-Paladin2 Dispel Magic'],
        [
          'Sylvestris Dusksong',
          'CIRCLE',
          // This boss wants mages first, which the raid-wide curse order doesn't.
          'id-Mage13, id-Mage14 Dispel Curse',
          ' Resistances: Armor Aura, and Nature resistance from the shaman’s totem and the hunters',
        ],
        [
          'Anara Chillwind',
          'MOON',
          // The tanks' dedicated dispeller is a melee paladin, and this twenty has none, so only
          // the marks are dispelled (and the debuff isn't said, there being one line).
          'id-Paladin2, id-Priest7 Dispel Magic',
          ' Resistances: Armor Aura and Shadow Resistance Aura',
        ],
        [
          'Elder Minderel',
          'STAR',
          'id-Warrior1 Tank Skull',
          'id-Druid6 Tank Cross',
          // Standing on Star or Circle is a place, not a job: the decursers are still free.
          'id-Hunter10, id-Shaman12, id-Mage13, id-Mage14 Spread Star',
          'id-Hunter15, id-Druid16, id-Priest18, id-Warlock19 Spread Circle',
          // Mages first here too, then the two he named no debuff for.
          'id-Mage13, id-Mage14 Dispel Curse',
          'id-Paladin2, id-Priest7 Dispel Magic',
          'id-Druid16, id-Druid11 Dispel Poison',
        ],
        [
          'Council of Thorns',
          null,
          // A council member at a time: its tank, then its healer, then its own job.
          'id-Warrior1 Tank Baelin Ashleaf',
          'id-Paladin2 Heal Baelin Ashleaf',
          'id-Hunter10 Tranquilizing Shot Baelin Ashleaf',
          // Two tanks in this twenty: the first holds Baelin, the second Starsong, and the note
          // above says Sendariel and Mave have nobody.
          'id-Druid6 Tank Lady Starsong',
          'id-Priest7 Heal Lady Starsong',
          'id-Shaman3 Heal Elder Sendariel',
          'id-Shaman17 Heal Mave Whisperwind',
          'id-Rogue4 Interrupt (Tranquility) Mave Whisperwind',
          'id-Priest18 Dispel Magic',
          'id-Shaman3, id-Shaman8, id-Shaman12, id-Shaman17 Poison Cleansing Totem',
        ],
        [
          'Nythus the Dreambound',
          null,
          'id-Warrior1, id-Druid6 Tank Nythus the Dreambound',
          'id-Warlock19 Soak Diamond',
          'id-Warlock20 Soak Square',
        ],
        [
          'The Wild King',
          null,
          'id-Shaman3, id-Shaman8, id-Shaman12, id-Shaman17 Poison Cleansing Totem',
        ],
      ],
    );
    // Two at most, never by group — the Poison Cleansing Totem aside, which is one a group, and
    // the places on a map, which hold as many as the picture has room for.
    for (const assignment of plan.assignments) {
      for (const line of assignment.lines) {
        if (line.task === 'Poison Cleansing Totem' || line.task.startsWith('Spread ')) continue;
        assert.ok(line.entryIds.length <= 2, line.task);
        assert.doesNotMatch(line.task, /group/);
      }
    }
  });

  /** The Council's assignment for a raid with these tanks (and twelve DPS behind them). */
  const council = (tanks: RaidPlayer[]) => {
    const rest = twenty().filter((player) => player.role !== 'TANK');
    const plan = planRaidAssignments(raidOf(forever.raids, 'Hyjal')!, [...tanks, ...rest], rules);
    return plan.assignments.find((a) => a.scopeLabel === 'Council of Thorns')!;
  };

  it('give the Council of Thorns a tank a spot, in order, each marked, on the map', () => {
    const tanks = ['Beef', 'Second', 'Third', 'Fourth'].map((name, i) =>
      member(name, 'Warrior', 'TANK', i + 1),
    );
    const thorns = council(tanks);
    // The tank spots in the raid's order, which is his order of tankiest first: Baelin, then
    // Starsong since 2026-12-24, then Sendariel and Mave. The raid's first tank holds the buster,
    // and Starsong takes the beefiest of the rest — nobody's health is known here, so that is
    // simply the next in order.
    const tanked = thorns.lines.filter((line) => line.task.startsWith('Tank '));
    assert.deepEqual(
      tanked.map((line) => [line.task, line.target, line.entryIds[0], line.subject, line.verb]),
      [
        [
          'Tank Baelin Ashleaf',
          { kind: 'marker', marker: 'DIAMOND' },
          'id-Beef',
          'Baelin',
          'tanked by',
        ],
        [
          'Tank Lady Starsong',
          { kind: 'marker', marker: 'STAR' },
          'id-Second',
          'Starsong',
          'tanked by',
        ],
        [
          'Tank Elder Sendariel',
          { kind: 'marker', marker: 'TRIANGLE' },
          'id-Third',
          'Sendariel',
          'tanked by',
        ],
        [
          'Tank Mave Whisperwind',
          { kind: 'marker', marker: 'CIRCLE' },
          'id-Fourth',
          'Mave',
          'tanked by',
        ],
      ],
    );
    // Every line of the picture is under one heading in Discord.
    assert.ok(tanked.every((line) => line.category === 'Tank assignments'));
    // Said in game as well as in Discord (Sérgio, 2026-12-21): each council member's sentence is
    // its own raid warning, so none of the Council's lines is held back.
    assert.ok(thorns.lines.every((line) => line.discordOnly === undefined));
    assert.deepEqual(
      thorns.maps.map((map) => map.image),
      ['council-of-thorns.png'],
    );
    // The four tanks are written where his slide has them.
    const tankSpots = thorns.maps[0].spots.filter((spot) =>
      ['Beef', 'Second', 'Third', 'Fourth'].includes(spot.names[0]),
    );
    assert.deepEqual(tankSpots, [
      { x: 985, y: 555, names: ['Beef'], align: 'right' },
      { x: 352, y: 175, names: ['Second'], align: 'right' },
      { x: 945, y: 233, names: ['Third'], align: 'right' },
      { x: 252, y: 330, names: ['Fourth'], align: 'left' },
    ]);
  });

  // Sérgio, 2026-12-24: "make the tank with the most HP that isn't the tankiest handle
  // Starsong". The health is the best each has been seen with in a tank spec, from the armory
  // snapshots; Baelin still takes the raid's first tank whoever that is.
  it('give Lady Starsong the beefiest tank after the first', () => {
    const health: Record<string, number> = { Beef: 7000, Second: 8200, Third: 9400, Fourth: 8800 };
    const tanks = ['Beef', 'Second', 'Third', 'Fourth'].map((name, i) => ({
      ...member(name, 'Warrior', 'TANK', i + 1),
      health: health[name],
    }));
    assert.deepEqual(
      council(tanks)
        .lines.filter((line) => line.task.startsWith('Tank '))
        .map((line) => [line.task, line.entryIds[0]]),
      [
        ['Tank Baelin Ashleaf', 'id-Beef'],
        // The most health of the three left, not the next in order.
        ['Tank Lady Starsong', 'id-Third'],
        ['Tank Elder Sendariel', 'id-Second'],
        ['Tank Mave Whisperwind', 'id-Fourth'],
      ],
    );
  });

  it('give the Council’s fourth spot to a DPS whose character tanks, and say so', () => {
    const tanks = ['Beef', 'Second', 'Third'].map((name, i) =>
      member(name, 'Warrior', 'TANK', i + 1),
    );
    const offspec: RaidPlayer = {
      ...member('Offspec', 'Druid', 'MELEE_DPS', 4),
      characterRoles: ['MELEE_DPS', 'TANK'],
    };
    const thorns = council([...tanks, offspec]);
    assert.deepEqual(
      thorns.lines
        .filter((line) => line.task.startsWith('Tank '))
        .map((line) => [line.task, line.entryIds[0]]),
      [
        ['Tank Baelin Ashleaf', 'id-Beef'],
        ['Tank Lady Starsong', 'id-Second'],
        ['Tank Elder Sendariel', 'id-Third'],
        ['Tank Mave Whisperwind', 'id-Offspec'],
      ],
    );
    const plan = planRaidAssignments(
      raidOf(forever.raids, 'Hyjal')!,
      [...tanks, offspec, ...twenty().filter((player) => player.role !== 'TANK')],
      rules,
    );
    assert.deepEqual(plan.notes, [
      'Anara Chillwind: Nobody in the groups removes Lunar and Umbral Fire (magic).',
      'Council of Thorns: Offspec tanks Mave Whisperwind as a flex (signed up as DPS).',
    ]);
  });

  it('can draw the Council’s map again from names given by what is tanked', () => {
    const hyjal = raidOf(forever.raids, 'Hyjal')!;
    assert.ok(bossHasMap(hyjal, 'Council of Thorns'));
    assert.ok(!bossHasMap(hyjal, 'Kathris the Haunted'));
    assert.ok(!bossHasMap(hyjal, 'No Such Boss'));
    // Asked by the spot's own task, so a healer's spot is found as well as a tank's.
    const names: Record<string, string[]> = {
      'Tank Baelin Ashleaf': ['Swapped In'],
      'Heal Baelin Ashleaf': ['Healer Swapped In'],
      'Tank Lady Starsong': ['Mírel Dawnsong'],
    };
    // Only the spots a name was given for; the others are left off the picture.
    assert.deepEqual(
      mapsFromNames(hyjal, 'Council of Thorns', (task) => names[task] ?? []),
      [
        {
          image: 'council-of-thorns.png',
          spots: [
            { x: 985, y: 555, names: ['Swapped In'], align: 'right' },
            { x: 768, y: 431, names: ['Healer Swapped In'], align: 'left' },
            { x: 352, y: 175, names: ['Mírel Dawnsong'], align: 'right' },
          ],
        },
      ],
    );
    // Nobody on any spot: nothing to draw at all.
    assert.deepEqual(
      mapsFromNames(hyjal, 'Council of Thorns', () => []),
      [],
    );
    assert.deepEqual(
      mapsFromNames(hyjal, 'Kathris the Haunted', () => ['Someone']),
      [],
    );
  });

  it('fight the Council four ways or three, four tanks by default', () => {
    const hyjal = raidOf(forever.raids, 'Hyjal')!;
    assert.deepEqual(strategiesOf(hyjal, 'Council of Thorns'), ['4 tanks', '3 tanks']);
    assert.deepEqual(strategiesOf(hyjal, 'Kathris the Haunted'), []);
    assert.equal(defaultStrategy(hyjal, 'Council of Thorns'), '4 tanks');
    assert.equal(defaultStrategy(hyjal, 'Kathris the Haunted'), null);

    const tanks = ['Beef', 'Second', 'Third', 'Fourth'].map((name, i) =>
      member(name, 'Warrior', 'TANK', i + 1),
    );
    const fought = (way?: string) => {
      const rest = twenty().filter((player) => player.role !== 'TANK');
      const plan = planRaidAssignments(
        hyjal,
        [...tanks, ...rest],
        rules,
        way ? new Map([['council of thorns', way]]) : new Map(),
      );
      return plan.assignments.find((a) => a.scopeLabel === 'Council of Thorns')!;
    };

    const four = fought();
    assert.equal(four.strategy, '4 tanks');
    assert.equal(four.maps[0].image, 'council-of-thorns.png');
    assert.equal(four.lines.filter((line) => line.task.startsWith('Tank ')).length, 4);

    const three = fought('3 tanks');
    assert.equal(three.strategy, '3 tanks');
    // One tank on Sendariel and Mave both, so three tank lines and two markers on theirs.
    const tanked = three.lines.filter((line) => line.task.startsWith('Tank '));
    assert.deepEqual(
      tanked.map((line) => line.subject),
      ['Baelin', 'Starsong', 'Sendariel + Mave'],
    );
    assert.deepEqual(tanked[2].markers, ['TRIANGLE', 'CIRCLE']);
    // Both ways end with what they have in common.
    for (const way of [four, three]) {
      assert.ok(way.lines.some((line) => line.task === 'Dispel Magic'));
    }
    // A way it isn't fought is simply the default one.
    assert.equal(fought('5 tanks').strategy, '4 tanks');
  });

  it('give the Council with three tanks the picture with a place for a fourth healer', () => {
    const hyjal = raidOf(forever.raids, 'Hyjal')!;
    const tanks = ['Beef', 'Second', 'Third'].map((name, i) =>
      member(name, 'Warrior', 'TANK', i + 1),
    );
    const withHealers = (count: number) => {
      const healers = ['Pala', 'Priest', 'Sham', 'Dru']
        .slice(0, count)
        .map((name, i) =>
          member(
            name,
            { Pala: 'Paladin', Priest: 'Priest', Sham: 'Shaman', Dru: 'Druid' }[name]!,
            'HEALER',
            i + 1,
          ),
        );
      const plan = planRaidAssignments(
        hyjal,
        [...tanks, ...healers],
        rules,
        new Map([['council of thorns', '3 tanks']]),
      );
      return plan.assignments.find((a) => a.scopeLabel === 'Council of Thorns')!;
    };
    assert.equal(withHealers(4).maps[0].image, 'council-3-tanks-4-healers.png');
    // Three healers: nobody heals the raid from the middle, so the other picture.
    assert.equal(withHealers(3).maps[0].image, 'council-3-tanks-3-healers.png');
  });

  it('keep the Council’s poisons on each group’s shaman', () => {
    const thorns = council([member('Beef', 'Warrior', 'TANK', 1)]);
    assert.deepEqual(
      tasks(thorns).filter((task) => task.includes('Totem') || task.endsWith('Dispel Magic')),
      [
        // One of the two: the other magic curers are healing a council member each, and
        // Starsong's healer dispels Moonfire off her tank anyway.
        'id-Priest18 Dispel Magic',
        'id-Shaman3, id-Shaman8, id-Shaman12, id-Shaman17 Poison Cleansing Totem',
      ],
    );
  });

  it('plan Onyxia: odd groups left on Star, even right on Square, the tanks, Fear Ward on the MT', () => {
    const plan = planRaidAssignments(raidOf(forever.raids, 'Onyxia')!, twenty(), rules);
    assert.deepEqual(plan.notes, []);
    assert.equal(plan.assignments.length, 1);
    const [onyxia] = plan.assignments;
    assert.equal(onyxia.scopeLabel, 'Onyxia');
    assert.equal(onyxia.marker, null);
    assert.equal(onyxia.title, 'Sides, tanks, fear ward');
    assert.deepEqual(onyxia.lines, [
      { entryIds: [], task: 'Groups 1, 3: left', target: { kind: 'marker', marker: 'STAR' } },
      { entryIds: [], task: 'Groups 2, 4: right', target: { kind: 'marker', marker: 'SQUARE' } },
      { entryIds: ['id-Warrior1'], task: 'Tank Onyxia', target: null },
      { entryIds: ['id-Druid6'], task: 'Tank Whelps', target: null },
      // The healing priest, then the Shadow one, on the main tank.
      {
        entryIds: ['id-Priest7', 'id-Priest18'],
        task: 'Fear Ward',
        target: { kind: 'player', entryId: 'id-Warrior1' },
      },
    ]);
  });

  it("plan Barrow Deeps: only Khalith's poison", () => {
    const plan = planRaidAssignments(
      raidOf(forever.raids, 'Barrow')!,
      twenty().slice(0, 10),
      rules,
    );
    assert.deepEqual(
      plan.assignments.map((a) => [a.scopeLabel, a.title]),
      [['Khalith the Dreadspinner', 'Poisons']],
    );
  });
});
