import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '@prisma/client';
import { groupsText, runScript, scriptTitle, scriptUseProblems, type RaidPlayer } from './scripts';

const CURES = {
  curse: ['Druid', 'Mage'],
  poison: ['Druid', 'Paladin', 'Shaman'],
  magic: ['Paladin', 'Priest'],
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
  runScript(use, { players, cures: CURES });

describe('the tanks script', () => {
  it('gives each target a tank and a raid marker, in order', () => {
    const { lines, notes } = run({ script: 'tanks', targets: ['Bandalar', 'the Treants'] }, [
      player('Mt', 'Warrior', 'TANK', 1),
      player('Ot', 'Druid', 'TANK', 2),
    ]);
    assert.deepEqual(lines, [
      { entryIds: ['id-Mt'], task: 'tanks Bandalar', target: { kind: 'marker', marker: 'SKULL' } },
      {
        entryIds: ['id-Ot'],
        task: 'tanks the Treants',
        target: { kind: 'marker', marker: 'CROSS' },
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
  it('shares the groups among who can remove it, healers first, never a tank', () => {
    const { lines } = run({ script: 'cures', type: 'magic', debuff: 'Fel Kindling' }, [
      player('Prot', 'Paladin', 'TANK', 1),
      player('Shadow', 'Priest', 'RANGED_DPS', 1),
      player('Holy', 'Priest', 'HEALER', 2),
      player('Holy2', 'Paladin', 'HEALER', 3),
      player('Rogue', 'Rogue', 'MELEE_DPS', 4),
    ]);
    assert.deepEqual(
      lines.map((line) => `${line.entryIds[0]} ${line.task}`),
      [
        'id-Holy removes Fel Kindling (magic) from groups 1–2',
        'id-Holy2 removes Fel Kindling (magic) from group 3',
        'id-Shadow removes Fel Kindling (magic) from group 4',
      ],
    );
  });

  it('says so when nobody can', () => {
    const { lines, notes } = run({ script: 'cures', type: 'curse' }, [
      player('Holy', 'Priest', 'HEALER', 1),
    ]);
    assert.deepEqual(lines, []);
    assert.deepEqual(notes, ['Nobody in the groups removes curses.']);
  });

  it('knows nobody for a kind the version lists no class for', () => {
    const { notes } = run({ script: 'cures', type: 'disease', debuff: 'Mycosis' }, [
      player('Holy', 'Priest', 'HEALER', 1),
    ]);
    assert.deepEqual(notes, ['Nobody in the groups removes Mycosis (disease).']);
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
