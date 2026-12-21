import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '@prisma/client';
import {
  groupsText,
  runScript,
  scriptTitle,
  scriptUseProblems,
  type RaidPlayer,
  type RaidRules,
} from './scripts';

const RULES: RaidRules = {
  cures: {
    curse: [
      { class: 'Druid', role: 'RANGED_DPS' },
      { class: 'Druid', role: 'HEALER' },
      'Mage',
      'Druid',
    ],
    poison: ['Druid', 'Paladin', 'Shaman'],
    magic: ['Priest', 'Paladin'],
  },
  cureTotems: { poison: { class: 'Shaman', totem: 'Poison Cleansing Totem' } },
  interrupts: [
    { class: 'Shaman', role: 'RANGED_DPS' },
    'Rogue',
    'Warrior',
    { class: 'Shaman', role: 'MELEE_DPS' },
  ],
};

let next = 0;
const player = (
  name: string,
  characterClass: string,
  role: Role,
  group: number,
  characterRoles: Role[] = [role],
): RaidPlayer => ({
  entryId: `id-${name}`,
  name,
  characterClass,
  role,
  characterRoles,
  group,
  slot: next++ % 5,
});

const run = (use: Parameters<typeof runScript>[0], players: RaidPlayer[]) =>
  runScript(use, { ...RULES, players });

describe('the sides script', () => {
  const use = {
    script: 'sides',
    odd: { side: 'left', marker: 'STAR' },
    even: { side: 'right', marker: 'SQUARE' },
  } as const;

  it('puts the odd groups on one side and the even on the other, naming groups, not players', () => {
    const players = [1, 2, 3, 4, 5, 6, 7, 8].map((group) =>
      player(`P${group}`, 'Mage', 'RANGED_DPS', group),
    );
    assert.deepEqual(run(use, players), {
      lines: [
        {
          entryIds: [],
          task: 'Groups 1, 3, 5, 7: left',
          target: { kind: 'marker', marker: 'STAR' },
        },
        {
          entryIds: [],
          task: 'Groups 2, 4, 6, 8: right',
          target: { kind: 'marker', marker: 'SQUARE' },
        },
      ],
      notes: [],
    });
  });

  it('lists only the groups someone is in', () => {
    const { lines } = run(use, [
      player('A', 'Mage', 'RANGED_DPS', 1),
      player('B', 'Mage', 'RANGED_DPS', 2),
    ]);
    assert.deepEqual(
      lines.map((line) => line.task),
      ['Group 1: left', 'Group 2: right'],
    );
  });

  it('needs a side and a raid marker for each', () => {
    assert.deepEqual(scriptUseProblems(use), []);
    assert.match(
      scriptUseProblems({ ...use, odd: { side: 'left', marker: 'BLUE' } }).join(),
      /odd must be a side and its raid marker/,
    );
    assert.match(
      scriptUseProblems({ script: 'sides', odd: use.odd }).join(),
      /even must be a side and its raid marker/,
    );
  });
});

describe('a task on the main tank', () => {
  const fearWard = {
    script: 'task',
    task: 'Fear Ward',
    classes: ['Priest'],
    roles: ['HEALER', 'RANGED_DPS'],
    count: 2,
    on: 'main tank',
  } as const;

  it('targets the first tank, as the tanks script does', () => {
    const { lines, notes } = run(fearWard, [
      player('Mt', 'Warrior', 'TANK', 1),
      player('Ot', 'Warrior', 'TANK', 2),
      player('Shadow', 'Priest', 'RANGED_DPS', 1),
      player('Holy', 'Priest', 'HEALER', 2),
      player('Disc', 'Priest', 'HEALER', 3),
    ]);
    assert.deepEqual(lines, [
      {
        entryIds: ['id-Holy', 'id-Disc'],
        task: 'Fear Ward',
        target: { kind: 'player', entryId: 'id-Mt' },
      },
    ]);
    assert.deepEqual(notes, []);
  });

  it('still names who, and says so, when there is no tank', () => {
    const { lines, notes } = run(fearWard, [player('Holy', 'Priest', 'HEALER', 1)]);
    assert.deepEqual(lines, [{ entryIds: ['id-Holy'], task: 'Fear Ward', target: null }]);
    assert.deepEqual(notes, ['Only 1 of 2 to Fear Ward.', 'No main tank to Fear Ward on.']);
  });

  it('takes only "main tank" as whom', () => {
    assert.deepEqual(scriptUseProblems(fearWard), []);
    assert.match(
      scriptUseProblems({ ...fearWard, on: 'healer' }).join(),
      /on can only be "main tank"/,
    );
  });
});

describe('the tanks script', () => {
  it('gives each target a tank, in order, and no raid marker: markers tag bosses only', () => {
    const { lines, notes } = run({ script: 'tanks', targets: ['Bandalar', 'the Treants'] }, [
      player('Mt', 'Warrior', 'TANK', 1),
      player('Ot', 'Druid', 'TANK', 2),
    ]);
    assert.deepEqual(lines, [
      { entryIds: ['id-Mt'], task: 'Tank Bandalar', target: null },
      { entryIds: ['id-Ot'], task: 'Tank the Treants', target: null },
    ]);
    assert.deepEqual(notes, []);
  });

  it('takes a DPS whose character tanks next, and says who is left without one', () => {
    const { lines, notes } = run(
      { script: 'tanks', targets: ['Sendariel', 'Starsong', 'Baelin', 'Mave'] },
      [
        player('Mt', 'Warrior', 'TANK', 1),
        player('Healer', 'Druid', 'HEALER', 1, ['HEALER', 'TANK']),
        player('Fury', 'Warrior', 'MELEE_DPS', 2, ['MELEE_DPS', 'TANK']),
      ],
    );
    assert.deepEqual(
      lines.map((line) => line.entryIds[0]),
      ['id-Mt', 'id-Fury'],
    );
    assert.deepEqual(notes, [
      'Fury tanks Starsong as a flex (signed up as DPS).',
      'Nobody to tank Baelin and Mave.',
    ]);
  });
});

describe('the tank-swap script', () => {
  it('has the first tank tank and the second taunt after the hit', () => {
    const { lines } = run({ script: 'tank-swap', on: 'Shrouding Bolt' }, [
      player('Mt', 'Warrior', 'TANK', 1),
      player('Ot', 'Paladin', 'TANK', 2),
    ]);
    assert.deepEqual(
      lines.map((line) => `${line.entryIds[0]} ${line.task}`),
      ['id-Mt Tank first', 'id-Ot Taunt after each Shrouding Bolt'],
    );
  });

  it('says so when there is only one tank', () => {
    const { lines, notes } = run({ script: 'tank-swap', on: 'Rime Slam' }, [
      player('Mt', 'Warrior', 'TANK', 1),
    ]);
    assert.equal(lines.length, 1);
    assert.deepEqual(notes, ['Only one tank: nobody to take over after Rime Slam.']);
  });
});

describe('the cures script', () => {
  const line = (l: { entryIds: string[]; task: string; qualifier?: string }) =>
    `${l.entryIds.join(', ')}: ${l.task}${l.qualifier ? ` [${l.qualifier}]` : ''}`;

  it('names 2 who can remove it: healers, then ranged, melee and tanks, the class order within', () => {
    const { lines, notes } = run({ script: 'cures', type: 'magic', debuff: 'Fel Kindling' }, [
      player('Prot', 'Paladin', 'TANK', 1),
      player('Ret', 'Paladin', 'MELEE_DPS', 1),
      player('Shadow', 'Priest', 'RANGED_DPS', 1),
      player('Holy2', 'Paladin', 'HEALER', 2),
      player('Holy', 'Priest', 'HEALER', 3),
    ]);
    // Healers first, the priest before the paladin; the ranged priest would be next.
    assert.deepEqual(lines.map(line), ['id-Holy, id-Holy2: Dispel Magic [Fel Kindling]']);
    assert.deepEqual(notes, []);
  });

  it('asks melee only when no healer or ranged can, and a tank last', () => {
    const { lines } = run({ script: 'cures', type: 'magic', count: 3 }, [
      player('Prot', 'Paladin', 'TANK', 1),
      player('Ret', 'Paladin', 'MELEE_DPS', 1),
      player('Holy', 'Priest', 'HEALER', 3),
    ]);
    assert.deepEqual(lines.map(line), ['id-Holy, id-Ret, id-Prot: Dispel Magic']);
  });

  it('asks Resto druids, then Boomkins, then mages to remove curses', () => {
    const { lines } = run({ script: 'cures', type: 'curse', debuff: 'Tortured Mind', count: 3 }, [
      player('Mage', 'Mage', 'RANGED_DPS', 1),
      player('Feral', 'Druid', 'MELEE_DPS', 1),
      player('Resto', 'Druid', 'HEALER', 2),
      player('Boomkin', 'Druid', 'RANGED_DPS', 3),
      player('Bear', 'Druid', 'TANK', 3),
    ]);
    assert.deepEqual(lines.map(line), [
      'id-Resto, id-Boomkin, id-Mage: Dispel Curse [Tortured Mind]',
    ]);
  });

  it('names each job by its type, the same for one or more', () => {
    const { lines } = run({ script: 'cures', type: 'curse' }, [
      player('Mage', 'Mage', 'RANGED_DPS', 1),
    ]);
    assert.deepEqual(lines.map(line), ['id-Mage: Dispel Curse']);
  });

  it("has each group's shaman drop Poison Cleansing Totem, and nobody else when every group has one", () => {
    const { lines, notes } = run({ script: 'cures', type: 'poison', debuff: 'Bloom' }, [
      player('Resto', 'Shaman', 'HEALER', 1),
      player('Resto2', 'Shaman', 'HEALER', 1),
      player('Druid', 'Druid', 'HEALER', 1),
      player('Enh', 'Shaman', 'MELEE_DPS', 2),
    ]);
    assert.deepEqual(lines.map(line), ['id-Resto, id-Enh: Poison Cleansing Totem [Bloom]']);
    assert.deepEqual(notes, []);
  });

  it("asks the version's curers for poisons only when a group has no shaman", () => {
    const { lines, notes } = run({ script: 'cures', type: 'poison', debuff: 'Bloom' }, [
      player('Resto', 'Shaman', 'HEALER', 1),
      player('Holy', 'Paladin', 'HEALER', 2),
      player('Druid', 'Druid', 'HEALER', 3),
    ]);
    assert.deepEqual(lines.map(line), [
      'id-Resto: Poison Cleansing Totem [Bloom]',
      'id-Druid, id-Holy: Dispel Poison [Bloom]',
    ]);
    assert.deepEqual(notes, ['No Shaman in groups 2–3 for Poison Cleansing Totem.']);
  });

  it('says so when nobody can', () => {
    const { lines, notes } = run({ script: 'cures', type: 'curse' }, [
      player('Holy', 'Priest', 'HEALER', 1),
    ]);
    assert.deepEqual(lines, []);
    assert.deepEqual(notes, ['Nobody in the groups removes curses.']);
  });

  it('names as many as its count', () => {
    const players = [
      player('Holy', 'Priest', 'HEALER', 1),
      player('Holy2', 'Paladin', 'HEALER', 2),
      player('Resto', 'Shaman', 'HEALER', 1),
    ];
    const tank = run(
      { script: 'cures', type: 'magic', debuff: 'Lunar and Umbral Fire', count: 1 },
      players,
    );
    assert.deepEqual(tank.lines.map(line), ['id-Holy: Dispel Magic [Lunar and Umbral Fire]']);
  });

  it('asks someone with another job on the boss only when nobody else can', () => {
    const players = [
      player('Holy', 'Priest', 'HEALER', 1),
      player('Holy2', 'Paladin', 'HEALER', 2),
      player('Shadow', 'Priest', 'RANGED_DPS', 3),
    ];
    const taken = new Set(['id-Holy']);
    const marks = runScript(
      { script: 'cures', type: 'magic', debuff: 'Lunar Mark' },
      {
        ...RULES,
        players,
        taken,
      },
    );
    // The dedicated tank dispeller (Holy) is left out: two others can.
    assert.deepEqual(marks.lines.map(line), ['id-Holy2, id-Shadow: Dispel Magic [Lunar Mark]']);
    const alone = runScript(
      { script: 'cures', type: 'magic' },
      {
        ...RULES,
        players: [players[0]],
        taken,
      },
    );
    assert.deepEqual(alone.lines.map(line), ['id-Holy: Dispel Magic']);
  });

  it('knows nobody for a kind the version lists no class for', () => {
    const { notes } = run({ script: 'cures', type: 'disease', debuff: 'Mycosis' }, [
      player('Holy', 'Priest', 'HEALER', 1),
    ]);
    assert.deepEqual(notes, ['Nobody in the groups removes Mycosis (disease).']);
  });
});

describe('the interrupts script', () => {
  it('picks Elemental shamans, rogues, warriors, then Enhancement shamans, never a tank', () => {
    const { lines, notes } = run(
      { script: 'interrupts', target: 'Kathris the Haunted', count: 2 },
      [
        player('Prot', 'Warrior', 'TANK', 1),
        player('Enh', 'Shaman', 'MELEE_DPS', 1),
        player('Fury', 'Warrior', 'MELEE_DPS', 2),
        player('Rogue', 'Rogue', 'MELEE_DPS', 3),
        player('Ele', 'Shaman', 'RANGED_DPS', 4),
        player('Mage', 'Mage', 'RANGED_DPS', 4),
      ],
    );
    assert.deepEqual(lines, [
      { entryIds: ['id-Ele', 'id-Rogue'], task: 'Interrupt (Kathris the Haunted)', target: null },
    ]);
    assert.deepEqual(notes, []);
  });

  it('says how many it is short, and never asks anyone not listed', () => {
    const { lines, notes } = run(
      { script: 'interrupts', target: 'Kathris the Haunted', count: 2 },
      [player('Enh', 'Shaman', 'MELEE_DPS', 1), player('Mage', 'Mage', 'RANGED_DPS', 1)],
    );
    assert.deepEqual(lines, [
      { entryIds: ['id-Enh'], task: 'Interrupt (Kathris the Haunted)', target: null },
    ]);
    assert.deepEqual(notes, ['Only 1 of 2 to interrupt Kathris the Haunted.']);
  });
});

describe('the task script', () => {
  it('picks DPS, ranged first, as many as asked', () => {
    const { lines, notes } = run({ script: 'task', task: 'kill the Horrors', count: 3 }, [
      player('Rogue', 'Rogue', 'MELEE_DPS', 1),
      player('Mage', 'Mage', 'RANGED_DPS', 2),
      player('Holy', 'Priest', 'HEALER', 2),
    ]);
    assert.deepEqual(lines, [
      { entryIds: ['id-Mage', 'id-Rogue'], task: 'kill the Horrors', target: null },
    ]);
    assert.deepEqual(notes, ['Only 2 of 3 to kill the Horrors.']);
  });

  it('keeps to the classes it is given', () => {
    const { lines, notes } = run(
      { script: 'task', task: 'spot the Horrors', count: 2, classes: ['Hunter'] },
      [
        player('Mage', 'Mage', 'RANGED_DPS', 1),
        player('Hunter', 'Hunter', 'RANGED_DPS', 2),
        player('Hunter2', 'Hunter', 'RANGED_DPS', 3),
        player('Hunter3', 'Hunter', 'RANGED_DPS', 4),
      ],
    );
    assert.deepEqual(lines, [
      { entryIds: ['id-Hunter', 'id-Hunter2'], task: 'spot the Horrors', target: null },
    ]);
    assert.deepEqual(notes, []);
  });

  it('leaves out who has another job on the boss, unless nobody else would do', () => {
    const hunters = [
      player('Hunter', 'Hunter', 'RANGED_DPS', 1),
      player('Hunter2', 'Hunter', 'RANGED_DPS', 2),
    ];
    const use = { script: 'task', task: 'spot the Horrors', classes: ['Hunter'] } as const;
    const busy = runScript(use, { ...RULES, players: hunters, taken: new Set(['id-Hunter']) });
    assert.deepEqual(busy.lines[0].entryIds, ['id-Hunter2']);
    const all = runScript(use, {
      ...RULES,
      players: hunters,
      taken: new Set(['id-Hunter', 'id-Hunter2']),
    });
    assert.deepEqual(all.lines[0].entryIds, ['id-Hunter']);
  });

  it('keeps to the roles it is given', () => {
    const { lines, notes } = run(
      { script: 'task', task: 'kites Khalith onto Arrax', roles: ['RANGED_DPS'] },
      [player('Rogue', 'Rogue', 'MELEE_DPS', 1)],
    );
    assert.deepEqual(lines, []);
    assert.deepEqual(notes, ['Nobody to kites Khalith onto Arrax.']);
  });
});

describe('a boss that names its own curers', () => {
  const sylvestris = {
    script: 'cures',
    type: 'curse',
    debuff: 'Ruination',
    who: ['Mage', { class: 'Druid', role: 'RANGED_DPS' }, { class: 'Druid', role: 'HEALER' }],
  } as const;

  it('takes them in its own order, not the raid’s, and not healers first', () => {
    const { lines } = run(sylvestris, [
      player('Resto', 'Druid', 'HEALER', 1),
      player('Boomy', 'Druid', 'RANGED_DPS', 1),
      player('Magi', 'Mage', 'RANGED_DPS', 2),
    ]);
    // The raid-wide order would put the Resto druid first; this boss wants the mage.
    assert.deepEqual(lines[0].entryIds, ['id-Magi', 'id-Boomy']);
  });

  it('drops no totem for a poison it names people for', () => {
    const { lines } = run(
      {
        script: 'cures',
        type: 'poison',
        who: [{ class: 'Paladin', role: 'HEALER' }, 'Shaman'],
      } as const,
      [player('Sham', 'Shaman', 'HEALER', 1), player('Pal', 'Paladin', 'HEALER', 2)],
    );
    assert.deepEqual(
      lines.map((line) => [line.task, line.entryIds]),
      [['Dispel Poison', ['id-Pal', 'id-Sham']]],
    );
  });
});

describe('the reminder script', () => {
  it('says something without naming anyone, in Discord alone', () => {
    const { lines, notes } = run(
      { script: 'reminder', says: 'Armor Aura and Shadow Resistance Aura' } as const,
      [player('Warr', 'Warrior', 'TANK', 1)],
    );
    assert.deepEqual(lines, [
      {
        entryIds: [],
        task: 'Resistances: Armor Aura and Shadow Resistance Aura',
        target: null,
        discordOnly: true,
      },
    ]);
    assert.deepEqual(notes, []);
  });

  it('can be said in game too, and under its own words', () => {
    const { lines } = run(
      {
        script: 'reminder',
        says: 'bring Fire Protection',
        about: 'Potions',
        inGame: true,
      } as const,
      [],
    );
    assert.deepEqual(lines[0].task, 'Potions: bring Fire Protection');
    assert.equal(lines[0].discordOnly, undefined);
  });
});

describe('the map script', () => {
  const use = {
    script: 'map',
    image: 'council-of-thorns.png',
    spots: [
      { target: 'Baelin Ashleaf', x: 383, y: 512, align: 'right', marker: 'DIAMOND' },
      { target: 'Mave Whisperwind', x: 548, y: 190, room: 200, marker: 'CIRCLE' },
      { target: 'Lady Starsong', x: 930, y: 148 },
    ],
  } as const;

  it('gives a tank each spot in order and asks for the map with their names on it', () => {
    const { lines, notes, maps } = run(use, [
      player('Warr', 'Warrior', 'TANK', 1),
      player('Bear', 'Druid', 'TANK', 1),
      player('Pala', 'Paladin', 'TANK', 2),
      player('Rogue', 'Rogue', 'MELEE_DPS', 2),
    ]);
    assert.deepEqual(
      lines.map((line) => [line.task, line.entryIds, line.target, line.discordOnly]),
      [
        ['Tank Baelin Ashleaf', ['id-Warr'], { kind: 'marker', marker: 'DIAMOND' }, true],
        ['Tank Mave Whisperwind', ['id-Bear'], { kind: 'marker', marker: 'CIRCLE' }, true],
        ['Tank Lady Starsong', ['id-Pala'], null, true],
      ],
    );
    assert.deepEqual(notes, []);
    assert.deepEqual(maps, [
      {
        image: 'council-of-thorns.png',
        size: undefined,
        spots: [
          { x: 383, y: 512, names: ['Warr'], align: 'right' },
          { x: 548, y: 190, names: ['Bear'], room: 200 },
          { x: 930, y: 148, names: ['Pala'] },
        ],
      },
    ]);
  });

  it('takes a DPS whose character tanks for a spot the tanks do not fill, and says so', () => {
    const { lines, notes, maps } = run(use, [
      player('Warr', 'Warrior', 'TANK', 1),
      player('Bear', 'Druid', 'TANK', 1),
      player('Flex', 'Warrior', 'MELEE_DPS', 2, ['MELEE_DPS', 'TANK']),
      player('Holy', 'Priest', 'HEALER', 2, ['HEALER', 'TANK']),
    ]);
    assert.deepEqual(lines[2], {
      entryIds: ['id-Flex'],
      task: 'Tank Lady Starsong',
      target: null,
      discordOnly: true,
    });
    // A healer is never pulled onto a boss, whatever their character plays.
    assert.deepEqual(notes, ['Flex tanks Lady Starsong as a flex (signed up as DPS).']);
    assert.deepEqual(maps?.[0].spots[2].names, ['Flex']);
  });

  it('leaves a spot nobody can tank off the map, and says which', () => {
    const { lines, notes, maps } = run(use, [player('Warr', 'Warrior', 'TANK', 1)]);
    assert.equal(lines.length, 1);
    assert.deepEqual(notes, ['Nobody to tank Mave Whisperwind and Lady Starsong.']);
    assert.equal(maps?.[0].spots.length, 1);
  });

  it('fills a spot that says who it wants, and reads as a sentence in Discord', () => {
    const jobs = {
      script: 'map',
      image: 'council-of-thorns.png',
      spots: [
        {
          target: 'Baelin Ashleaf',
          category: 'Tank assignments',
          subject: 'Baelin',
          verb: 'tanked by',
          marker: 'DIAMOND',
          x: 10,
          y: 10,
        },
        {
          target: 'Baelin Ashleaf',
          task: 'Heal Baelin Ashleaf',
          category: 'Tank assignments',
          subject: 'Baelin',
          verb: 'healed by',
          want: [{ class: 'Paladin', role: 'HEALER' }, { role: 'HEALER' }],
          x: 10,
          y: 40,
        },
        {
          target: 'Baelin Ashleaf',
          task: 'Tranquilizing Shot Baelin Ashleaf',
          category: 'Tank assignments',
          subject: 'Baelin',
          verb: 'Tranquilizing Shot by',
          want: [{ class: 'Hunter', attribute: 'Tranq Shot' }, { class: 'Hunter' }],
          x: 10,
          y: 70,
        },
      ],
    } as const;
    const hunter = {
      ...player('Bowman', 'Hunter', 'RANGED_DPS', 3),
      attributes: ['tranq shot'],
    };
    const { lines, notes } = run(jobs, [
      player('Warr', 'Warrior', 'TANK', 1),
      player('Holy', 'Priest', 'HEALER', 1),
      player('Pala', 'Paladin', 'HEALER', 2),
      player('Shoots', 'Hunter', 'RANGED_DPS', 2),
      hunter,
    ]);
    assert.deepEqual(
      lines.map((line) => [line.task, line.entryIds, line.subject, line.verb, line.category]),
      [
        ['Tank Baelin Ashleaf', ['id-Warr'], 'Baelin', 'tanked by', 'Tank assignments'],
        ['Heal Baelin Ashleaf', ['id-Pala'], 'Baelin', 'healed by', 'Tank assignments'],
        [
          'Tranquilizing Shot Baelin Ashleaf',
          ['id-Bowman'],
          'Baelin',
          'Tranquilizing Shot by',
          'Tank assignments',
        ],
      ],
    );
    assert.deepEqual(notes, []);
  });

  it('takes several names on one spot, and says when a spot has nobody', () => {
    const spread = {
      script: 'map',
      image: 'council-of-thorns.png',
      spots: [
        {
          target: 'Star',
          task: 'Spread Star',
          want: [{ role: 'RANGED_DPS' }],
          count: 3,
          shared: true,
          x: 10,
          y: 10,
        },
        { target: 'Circle', task: 'Soak Circle', want: [{ class: 'Warlock' }], x: 10, y: 40 },
      ],
    } as const;
    const { lines, notes, maps, shared } = run(spread, [
      player('Mage1', 'Mage', 'RANGED_DPS', 1),
      player('Mage2', 'Mage', 'RANGED_DPS', 1),
      player('Hunt', 'Hunter', 'RANGED_DPS', 2),
    ]);
    assert.deepEqual(lines[0].entryIds, ['id-Mage1', 'id-Mage2', 'id-Hunt']);
    assert.deepEqual(maps?.[0].spots[0].names, ['Mage1', 'Mage2', 'Hunt']);
    assert.deepEqual(notes, ['Nobody for Soak Circle.']);
    // Standing somewhere is a place, not a job: they are still free for the boss's other scripts.
    assert.deepEqual(shared, ['id-Mage1', 'id-Mage2', 'id-Hunt']);
  });

  it('splits one pool of players between the spots that share it', () => {
    const sides = {
      script: 'map',
      image: 'council-of-thorns.png',
      spots: (['Star', 'Circle'] as const).map((side, i) => ({
        target: side,
        task: `Spread ${side}`,
        want: [{ role: 'RANGED_DPS' as const }],
        count: 4,
        shared: true,
        split: 'ranged',
        x: 10,
        y: 10 + i * 40,
      })),
    } as const;
    const ranged = ['One', 'Two', 'Three', 'Four'].map((name) =>
      player(name, 'Mage', 'RANGED_DPS', 1),
    );
    const { lines } = run(sides, ranged);
    // Four ranged: two a side, not four on each. (Without the split, the second spot would fall
    // back to everyone, since nobody is left free.)
    assert.deepEqual(
      lines.map((line) => line.entryIds),
      [
        ['id-One', 'id-Two'],
        ['id-Three', 'id-Four'],
      ],
    );
  });

  it('asks for no map at all when nobody can tank anything', () => {
    const { lines, maps } = run(use, [player('Rogue', 'Rogue', 'MELEE_DPS', 1)]);
    assert.deepEqual(lines, []);
    assert.deepEqual(maps, []);
  });

  it('can say its lines in game too', () => {
    const { lines } = run({ ...use, inGame: true }, [player('Warr', 'Warrior', 'TANK', 1)]);
    assert.equal(lines[0].discordOnly, undefined);
  });

  it('is titled Tanks, like the tanks script', () => {
    assert.equal(scriptTitle(use), 'Tanks');
  });

  it('checks its map, its spots and its size', () => {
    assert.deepEqual(scriptUseProblems(use), []);
    assert.deepEqual(scriptUseProblems({ ...use, size: 24, inGame: false }), []);
    assert.match(scriptUseProblems({ ...use, image: '../secrets.png' }).join(), /maps folder/);
    assert.match(scriptUseProblems({ ...use, image: 'map.jpg' }).join(), /maps folder/);
    assert.match(scriptUseProblems({ ...use, spots: [] }).join(), /spots must be a list/);
    assert.match(
      scriptUseProblems({ ...use, spots: [{ target: 'Baelin', x: 1 }] }).join(),
      /spots\[0\] must have x and y/,
    );
    assert.match(
      scriptUseProblems({
        ...use,
        spots: [{ target: 'Baelin', x: 1, y: 2, marker: 'BLUE' }],
      }).join(),
      /spots\[0\]\.marker must be a raid marker/,
    );
    assert.match(scriptUseProblems({ ...use, size: 2 }).join(), /size must be from/);
    assert.match(scriptUseProblems({ ...use, where: 'left' }).join(), /no option "where"/);
  });
});

describe('checking a script in a raid config', () => {
  it('knows the scripts and their options', () => {
    assert.deepEqual(scriptUseProblems({ script: 'tanks', targets: ['Bandalar'] }), []);
    assert.deepEqual(scriptUseProblems({ script: 'cures', type: 'magic', title: 'Dispels' }), []);
    // Markers tag a boss now (its `marker` in the raid's file), not a script's lines.
    assert.match(
      scriptUseProblems({ script: 'task', task: 'spot', marker: 'MOON' }).join(),
      /no option "marker"/,
    );
    assert.match(scriptUseProblems({ script: 'heal' }).join(), /script must be one of tanks/);
    assert.match(
      scriptUseProblems({ script: 'tanks', target: ['X'] }).join(),
      /no option "target"/,
    );
    assert.match(
      scriptUseProblems({ script: 'tanks', targets: [] }).join(),
      /list of what to tank/,
    );
    assert.match(
      scriptUseProblems({ script: 'tanks', targets: 'ABCDEFGHI'.split('') }).join(),
      /at most 8/,
    );
    assert.match(scriptUseProblems({ script: 'cures', type: 'holy' }).join(), /type must be/);
    assert.match(scriptUseProblems({ script: 'task', task: 'x', count: 0 }).join(), /count must/);
    assert.match(
      scriptUseProblems({ script: 'task', task: 'x', roles: ['HEALS'] }).join(),
      /roles must/,
    );
    assert.match(scriptUseProblems({ script: 'tank-swap' }).join(), /on must say/);
    assert.deepEqual(scriptUseProblems({ script: 'interrupts', target: 'Kathris', count: 2 }), []);
    assert.match(scriptUseProblems({ script: 'interrupts' }).join(), /target must say/);
    assert.match(
      scriptUseProblems({ script: 'task', task: 'x', classes: [] }).join(),
      /classes must/,
    );
    assert.deepEqual(scriptUseProblems({ script: 'cures', type: 'magic', count: 1 }), []);
    assert.match(
      scriptUseProblems({ script: 'cures', type: 'magic', count: 4 }).join(),
      /count must be a whole number from 1 to 3/,
    );
    assert.match(
      scriptUseProblems({ script: 'cures', type: 'magic', detail: 'off the tank' }).join(),
      /no option "detail"/,
    );
  });

  it('titles a script by its own name, or the one it is given', () => {
    assert.equal(scriptTitle({ script: 'cures', type: 'poison' }), 'Poisons');
    assert.equal(scriptTitle({ script: 'cures', type: 'magic', title: 'Dispels' }), 'Dispels');
  });
});

describe('groupsText', () => {
  it('writes one group, a run, or a list', () => {
    assert.equal(groupsText([3]), 'group 3');
    assert.equal(groupsText([1, 2, 3]), 'groups 1–3');
    assert.equal(groupsText([1, 3]), 'groups 1, 3');
  });
});
