import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GameConfig } from '../types';
import {
  describeRaidAssignments,
  describeTotems,
  raidKey,
  raidOf,
  splitsBySides,
} from './raids.ts';

const GAMES = [
  {
    gameVersion: 'Forever',
    raids: [
      { name: 'Barrow Deeps', aliases: ['Barrow'], resistances: ['frost'] },
      { name: "Onyxia's Lair", aliases: ['Onyxia', 'Ony'], resistances: ['fire'] },
      { name: 'Lair' },
    ],
  },
  { gameVersion: 'Classic' },
] as unknown as GameConfig[];

const nameOf = (...texts: string[]) => raidOf(GAMES, 'Forever', ...texts)?.name ?? null;

describe('raidOf', () => {
  it('finds a raid by its name or an alias, whatever the case and punctuation', () => {
    assert.equal(nameOf("Onyxia's Lair"), "Onyxia's Lair");
    assert.equal(nameOf('onyxias lair'), "Onyxia's Lair");
    assert.equal(nameOf('Ony - weekly clear'), "Onyxia's Lair");
    assert.equal(nameOf('BARROW DEEPS'), 'Barrow Deeps');
    assert.equal(nameOf('Barrow, first night'), 'Barrow Deeps');
  });

  it('only matches whole words', () => {
    assert.equal(nameOf('Onyxian whelps'), null);
    assert.equal(nameOf('Pony ride'), null);
  });

  it('prefers the longest name a text mentions', () => {
    assert.equal(nameOf("Onyxia's Lair"), "Onyxia's Lair");
    assert.equal(nameOf('The Lair'), 'Lair');
  });

  it('reads the location first, then the event name', () => {
    assert.equal(nameOf('', 'Onyxia'), "Onyxia's Lair");
    assert.equal(nameOf('Barrow Deeps', 'Onyxia'), 'Barrow Deeps');
    assert.equal(nameOf('Goldshire inn', 'Guild meeting'), null);
  });

  it('knows no raid for a version that lists none', () => {
    assert.equal(raidOf(GAMES, 'Classic', 'Onyxia'), null);
    assert.equal(raidOf(GAMES, 'Unknown', 'Onyxia'), null);
  });

  it('keys names the way the API does', () => {
    assert.equal(raidKey('  Onyxia\u2019s   Lair! '), 'onyxias lair');
  });
});

describe('describeRaidAssignments', () => {
  const result = {
    raid: 'Hyjal Summit',
    written: 10,
    kept: [],
    removed: 0,
    notes: [],
    totems: null,
  };

  it('says nothing without a raid', () => {
    assert.equal(describeRaidAssignments({ ...result, raid: null }), '');
  });

  it('counts what was written and kept, then the first notes', () => {
    assert.equal(describeRaidAssignments(result), 'Hyjal Summit: 10 assignments written.');
    assert.equal(
      describeRaidAssignments({
        ...result,
        written: 1,
        kept: ['Bandalar: Tanks'],
        notes: ['A: one.', 'B: two.', 'C: three.', 'D: four.'],
      }),
      'Hyjal Summit: 1 assignment written, 1 kept as edited by hand. A: one. B: two. C: three. …',
    );
  });
});

describe('describeTotems', () => {
  it('says how many raid totems have a shaman, and which nobody can drop', () => {
    assert.equal(describeTotems({ totems: { assigned: 3, missing: [] } }), 'Totems: 3 of 3.');
    assert.equal(
      describeTotems({ totems: { assigned: 2, missing: ['Nature Resistance Totem'] } }),
      'Totems: 2 of 3, nobody for Nature Resistance Totem.',
    );
    assert.equal(
      describeTotems({ totems: { assigned: 0, missing: ['A', 'B', 'C'] } }),
      'No shaman in the groups for the raid totems.',
    );
  });

  it('says nothing when the version has no raid totems', () => {
    assert.equal(describeTotems({ totems: null }), '');
  });
});

describe('splitsBySides', () => {
  it('is a raid with a sides script, on a boss or for the raid', () => {
    const sides = { script: 'sides', odd: {}, even: {} };
    assert.equal(
      splitsBySides({ name: "Onyxia's Lair", bosses: [{ name: 'Onyxia', assignments: [sides] }] }),
      true,
    );
    assert.equal(splitsBySides({ name: 'Somewhere', assignments: [sides] }), true);
    assert.equal(
      splitsBySides({
        name: 'Hyjal Summit',
        bosses: [
          { name: 'Kathris', assignments: [{ script: 'interrupts' }] },
          { name: 'Bandalar' },
        ],
      }),
      false,
    );
    assert.equal(splitsBySides(null), false);
  });
});
