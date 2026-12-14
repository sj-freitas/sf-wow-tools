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
    const plan = planRaidAssignments(raid, players, { poison: ['Shaman'], curse: ['Mage'] });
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

  it('plan a full Hyjal raid without a problem', () => {
    const hyjal = raidOf(forever.raids, 'Hyjal')!;
    const classes: [string, Role][] = [
      ['Warrior', 'TANK'],
      ['Paladin', 'TANK'],
      ['Druid', 'TANK'],
      ['Warrior', 'TANK'],
      ['Priest', 'HEALER'],
      ['Paladin', 'HEALER'],
      ['Shaman', 'HEALER'],
      ['Druid', 'HEALER'],
      ['Mage', 'RANGED_DPS'],
      ['Mage', 'RANGED_DPS'],
      ['Hunter', 'RANGED_DPS'],
      ['Warlock', 'RANGED_DPS'],
      ['Rogue', 'MELEE_DPS'],
      ['Warrior', 'MELEE_DPS'],
      ['Priest', 'RANGED_DPS'],
      ['Rogue', 'MELEE_DPS'],
      ['Shaman', 'RANGED_DPS'],
      ['Hunter', 'RANGED_DPS'],
      ['Warlock', 'RANGED_DPS'],
      ['Mage', 'RANGED_DPS'],
    ];
    const raid = classes.map(([characterClass, role], i) =>
      member(`P${i + 1}`, characterClass, role, Math.floor(i / 5) + 1),
    );
    const plan = planRaidAssignments(hyjal, raid, forever.cures);
    assert.deepEqual(plan.notes, []);
    // Every boss with assignments gets one; Sylvestris, Gharalis and Stillwind have none yet.
    assert.equal(plan.assignments.length, 10);
    const council = plan.assignments.find((a) => a.scopeLabel === 'Council of Thorns')!;
    assert.deepEqual(
      council.lines.slice(0, 4).map((line) => line.task),
      [
        'tanks Elder Sendariel',
        'tanks Lady Starsong',
        'tanks Baelin Ashleaf',
        'tanks Mave Whisperwind',
      ],
    );
  });
});
