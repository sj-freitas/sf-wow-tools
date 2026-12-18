import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '@prisma/client';
import type { RaidConfig } from '../game-config';
import { getGame } from '../games';
import { planRaidAssignments, raidOf } from './raid-assignments';
import type { RaidPlayer } from './scripts';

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

  it("plan Hyjal's seven bosses for now, in Sérgio's order: two per dispel, healers first", () => {
    const plan = planRaidAssignments(raidOf(forever.raids, 'Hyjal')!, twenty(), rules);
    assert.deepEqual(plan.notes, []);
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
        ['Sylvestris Dusksong', 'CIRCLE', 'id-Druid11, id-Druid16 Dispel Curse'],
        [
          'Anara Chillwind',
          'MOON',
          // The tanks' dispeller is dedicated: the marks go to the others.
          'id-Priest7 Dispel Magic (Lunar and Umbral Fire)',
          'id-Paladin2, id-Priest18 Dispel Magic (Lunar and Umbral Mark)',
        ],
        ['Elder Minderel', 'STAR', 'id-Druid11, id-Druid16 Dispel Curse'],
      ],
    );
    // Two at most, never by group.
    for (const assignment of plan.assignments) {
      for (const line of assignment.lines) {
        assert.ok(line.entryIds.length <= 2, line.task);
        assert.doesNotMatch(line.task, /group/);
      }
    }
  });

  it('keep Council of Thorns and the Wild King for later: poisons are each group’s shaman', () => {
    const hyjal = raidOf(forever.raids, 'Hyjal')!;
    const plan = planRaidAssignments({ ...hyjal, assign: undefined }, twenty(), rules);
    const later = plan.assignments.filter((a) =>
      ['Council of Thorns', 'The Wild King'].includes(a.scopeLabel),
    );
    assert.deepEqual(
      later.map((a) => [a.scopeLabel, ...tasks(a)]),
      [
        [
          'Council of Thorns',
          'id-Priest7, id-Paladin2 Dispel Magic',
          'id-Shaman3, id-Shaman8, id-Shaman12, id-Shaman17 Poison Cleansing Totem',
        ],
        [
          'The Wild King',
          'id-Shaman3, id-Shaman8, id-Shaman12, id-Shaman17 Poison Cleansing Totem',
        ],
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
