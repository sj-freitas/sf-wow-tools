import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GameConfig } from '../types';
import { raidKey, raidOf } from './raids.ts';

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
