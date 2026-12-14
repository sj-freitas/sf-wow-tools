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
});

describe("Forever's raids", () => {
  const forever = getGame('Forever')!;

  it('are Barrow Deeps and Hyjal Summit, with their bosses', () => {
    assert.deepEqual(
      forever.raids?.map((raid) => [raid.name, raid.bosses?.length]),
      [
        ['Barrow Deeps', 8],
        ['Hyjal Summit', 13],
      ],
    );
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

  it("plan a full Hyjal raid from Sérgio's posts: dispels, spotters, Shriek's interrupts", () => {
    const plan = planRaidAssignments(raidOf(forever.raids, 'Hyjal')!, twenty(), rules);
    assert.deepEqual(plan.notes, []);
    assert.deepEqual(
      plan.assignments.map((a) => [a.scopeLabel, a.title, ...tasks(a)]),
      [
        [
          'Ancient of Decay',
          'Diseases',
          "id-Priest7, id-Priest18, id-Paladin2 remove Mycosis (disease) once they've moved left to drop it, not right away",
        ],
        [
          'Time-Lost Battalion',
          'Magic',
          'id-Priest7, id-Priest18, id-Paladin2 remove Fel Kindling (magic)',
        ],
        [
          'Sylvestris Dusksong',
          'Curses',
          'id-Druid16, id-Druid11, id-Mage13 remove Ruination (curse)',
        ],
        [
          'Anara Chillwind',
          'Magic',
          // The tanks' dispeller is dedicated: the marks go to the others.
          "id-Priest7 removes Lunar and Umbral Fire (magic) off the tank once they're at the dispel point",
          "id-Priest18, id-Paladin2 remove Lunar and Umbral Mark (magic) once they've moved out, anticlockwise",
        ],
        [
          'Elder Minderel',
          'Curses',
          'id-Druid16, id-Druid11, id-Mage13 remove Prismatic Affliction (curse)',
        ],
        ['Old Gloomlurker', 'Spotters', 'id-Hunter10, id-Hunter15 spot the Horrors'],
        [
          'Kathris the Haunted',
          'Interrupts, curses',
          'id-Shaman12, id-Rogue4 interrupt Shriek',
          'id-Druid16, id-Druid11, id-Mage13 remove Tortured Mind (curse)',
        ],
        [
          'Council of Thorns',
          'Magic, poisons',
          'id-Priest7, id-Priest18, id-Paladin2 remove Moonfire (magic) off the tank instantly',
          // Poisons: each group's shaman, nobody else.
          'id-Shaman3, id-Shaman8, id-Shaman12, id-Shaman17 drop Poison Cleansing Totem for Mass Insect Swarm (poison)',
        ],
        [
          'The Wild King',
          'Poisons',
          'id-Shaman3, id-Shaman8, id-Shaman12, id-Shaman17 drop Poison Cleansing Totem for poisons in Spider Form',
        ],
      ],
    );
    // Never more than 3, never by group.
    for (const assignment of plan.assignments) {
      for (const line of assignment.lines) {
        if (!line.task.includes('Totem')) assert.ok(line.entryIds.length <= 3, line.task);
        assert.doesNotMatch(line.task, /group/);
      }
    }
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
