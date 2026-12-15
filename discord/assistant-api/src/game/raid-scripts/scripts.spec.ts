import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '@prisma/client';
import {
  groupsText,
  runScript,
  scriptTitle,
  SCRIPT_MARKERS,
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

describe('the tanks script', () => {
  it('gives each target a tank and a raid marker, in order', () => {
    const { lines, notes } = run({ script: 'tanks', targets: ['Bandalar', 'the Treants'] }, [
      player('Mt', 'Warrior', 'TANK', 1),
      player('Ot', 'Druid', 'TANK', 2),
    ]);
    assert.deepEqual(lines, [
      {
        entryIds: ['id-Mt'],
        task: 'tanks Bandalar',
        target: { kind: 'marker', marker: 'SKULL' },
        marker: null,
      },
      {
        entryIds: ['id-Ot'],
        task: 'tanks the Treants',
        target: { kind: 'marker', marker: 'CROSS' },
        marker: null,
      },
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
      ['id-Mt tanks first', 'id-Ot taunts after each Shrouding Bolt'],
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
  const line = (l: { entryIds: string[]; task: string }) => `${l.entryIds.join(', ')} ${l.task}`;

  it("names at most 3 who can remove it, in the version's order, no groups, never a tank", () => {
    const { lines, notes } = run({ script: 'cures', type: 'magic', debuff: 'Fel Kindling' }, [
      player('Prot', 'Paladin', 'TANK', 1),
      player('Holy2', 'Paladin', 'HEALER', 1),
      player('Shadow', 'Priest', 'RANGED_DPS', 1),
      player('Holy', 'Priest', 'HEALER', 2),
      player('Holy3', 'Paladin', 'HEALER', 3),
    ]);
    // Priests first (healers first among them), then paladins; a fourth isn't needed.
    assert.deepEqual(lines.map(line), ['id-Holy, id-Shadow, id-Holy2 remove Fel Kindling (magic)']);
    assert.deepEqual(notes, []);
  });

  it('asks Boomkins, then Resto druids, then mages to remove curses', () => {
    const { lines } = run({ script: 'cures', type: 'curse', debuff: 'Tortured Mind' }, [
      player('Mage', 'Mage', 'RANGED_DPS', 1),
      player('Feral', 'Druid', 'MELEE_DPS', 1),
      player('Resto', 'Druid', 'HEALER', 2),
      player('Boomkin', 'Druid', 'RANGED_DPS', 3),
      player('Bear', 'Druid', 'TANK', 3),
    ]);
    assert.deepEqual(lines.map(line), [
      'id-Boomkin, id-Resto, id-Mage remove Tortured Mind (curse)',
    ]);
  });

  it('puts each line behind its debuff’s colour: magic blue, curse purple, poison green, disease brown', () => {
    const markers = (type: 'magic' | 'curse' | 'poison' | 'disease') =>
      run({ script: 'cures', type }, [
        player('Priest', 'Priest', 'HEALER', 1),
        player('Druid', 'Druid', 'HEALER', 1),
        player('Shaman', 'Shaman', 'HEALER', 2),
        player('Mage', 'Mage', 'RANGED_DPS', 2),
        player('Paladin', 'Paladin', 'HEALER', 2),
      ]).lines.map((l) => l.marker);
    assert.deepEqual(markers('magic'), ['SQUARE']);
    assert.deepEqual(markers('curse'), ['DIAMOND']);
    // The totem line too.
    assert.deepEqual(markers('poison'), ['TRIANGLE', 'TRIANGLE']);
    // These test rules name nobody for diseases.
    assert.equal(SCRIPT_MARKERS.cures.disease, 'CIRCLE');
  });

  it('takes the marker a raid’s config gives it', () => {
    const { lines } = run({ script: 'cures', type: 'magic', marker: 'MOON' }, [
      player('Priest', 'Priest', 'HEALER', 1),
    ]);
    assert.equal(lines[0].marker, 'MOON');
  });

  it('says "removes" for one', () => {
    const { lines } = run({ script: 'cures', type: 'curse' }, [
      player('Mage', 'Mage', 'RANGED_DPS', 1),
    ]);
    assert.deepEqual(lines.map(line), ['id-Mage removes curses']);
  });

  it("has each group's shaman drop Poison Cleansing Totem, and nobody else when every group has one", () => {
    const { lines, notes } = run({ script: 'cures', type: 'poison', debuff: 'Bloom' }, [
      player('Resto', 'Shaman', 'HEALER', 1),
      player('Resto2', 'Shaman', 'HEALER', 1),
      player('Druid', 'Druid', 'HEALER', 1),
      player('Enh', 'Shaman', 'MELEE_DPS', 2),
    ]);
    assert.deepEqual(lines.map(line), [
      'id-Resto, id-Enh drop Poison Cleansing Totem for Bloom (poison)',
    ]);
    assert.deepEqual(notes, []);
  });

  it("asks the version's curers for poisons only when a group has no shaman", () => {
    const { lines, notes } = run({ script: 'cures', type: 'poison', debuff: 'Bloom' }, [
      player('Resto', 'Shaman', 'HEALER', 1),
      player('Holy', 'Paladin', 'HEALER', 2),
      player('Druid', 'Druid', 'HEALER', 3),
    ]);
    assert.deepEqual(lines.map(line), [
      'id-Resto drops Poison Cleansing Totem for Bloom (poison)',
      'id-Druid, id-Holy remove Bloom (poison)',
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

  it('names as many as its count, and says how after the debuff', () => {
    const players = [
      player('Holy', 'Priest', 'HEALER', 1),
      player('Holy2', 'Paladin', 'HEALER', 2),
      player('Resto', 'Shaman', 'HEALER', 1),
    ];
    const tank = run(
      {
        script: 'cures',
        type: 'magic',
        debuff: 'Lunar and Umbral Fire',
        count: 1,
        detail: "off the tank once they're at the dispel point",
      },
      players,
    );
    assert.deepEqual(tank.lines.map(line), [
      "id-Holy removes Lunar and Umbral Fire (magic) off the tank once they're at the dispel point",
    ]);
    const spider = run({ script: 'cures', type: 'poison', detail: 'in Spider Form' }, players);
    assert.deepEqual(spider.lines.map(line), [
      'id-Resto drops Poison Cleansing Totem for poisons in Spider Form',
      'id-Holy2 removes poisons in Spider Form',
    ]);
    assert.deepEqual(spider.notes, ['No Shaman in group 2 for Poison Cleansing Totem.']);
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
    assert.deepEqual(marks.lines.map(line), ['id-Shadow, id-Holy2 remove Lunar Mark (magic)']);
    const alone = runScript(
      { script: 'cures', type: 'magic' },
      {
        ...RULES,
        players: [players[0]],
        taken,
      },
    );
    assert.deepEqual(alone.lines.map(line), ['id-Holy removes magic']);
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
      {
        entryIds: ['id-Ele', 'id-Rogue'],
        task: 'interrupt Kathris the Haunted',
        target: null,
        marker: 'CROSS',
      },
    ]);
    assert.deepEqual(notes, []);
  });

  it('says how many it is short, and never asks anyone not listed', () => {
    const { lines, notes } = run(
      { script: 'interrupts', target: 'Kathris the Haunted', count: 2 },
      [player('Enh', 'Shaman', 'MELEE_DPS', 1), player('Mage', 'Mage', 'RANGED_DPS', 1)],
    );
    assert.deepEqual(lines, [
      {
        entryIds: ['id-Enh'],
        task: 'interrupts Kathris the Haunted',
        target: null,
        marker: 'CROSS',
      },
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
      { entryIds: ['id-Mage', 'id-Rogue'], task: 'kill the Horrors', target: null, marker: 'STAR' },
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
      {
        entryIds: ['id-Hunter', 'id-Hunter2'],
        task: 'spot the Horrors',
        target: null,
        marker: 'STAR',
      },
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

describe('checking a script in a raid config', () => {
  it('knows the scripts and their options', () => {
    assert.deepEqual(scriptUseProblems({ script: 'tanks', targets: ['Bandalar'] }), []);
    assert.deepEqual(scriptUseProblems({ script: 'cures', type: 'magic', title: 'Dispels' }), []);
    assert.deepEqual(scriptUseProblems({ script: 'task', task: 'spot', marker: 'MOON' }), []);
    assert.deepEqual(scriptUseProblems({ script: 'task', task: 'spot', marker: 'PINK' }), [
      'marker must be one of SKULL, CROSS, SQUARE, MOON, TRIANGLE, DIAMOND, CIRCLE, STAR',
    ]);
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
    assert.deepEqual(
      scriptUseProblems({ script: 'cures', type: 'magic', count: 1, detail: 'off the tank' }),
      [],
    );
    assert.match(
      scriptUseProblems({ script: 'cures', type: 'magic', count: 4 }).join(),
      /count must be a whole number from 1 to 3/,
    );
    assert.match(
      scriptUseProblems({ script: 'cures', type: 'magic', detail: ' ' }).join(),
      /detail/,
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
