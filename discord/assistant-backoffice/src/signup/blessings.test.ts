import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { blessingsOf, blessingClassOf } from './blessings.ts';
import type { GameConfig } from '../types.ts';

const game = (over: Partial<GameConfig>): GameConfig =>
  ({
    gameVersion: 'Forever',
    allowedServers: {},
    classes: {},
    factions: {},
    ...over,
  }) as GameConfig;

describe('blessingsOf', () => {
  it('offers only the blessings the version has', () => {
    const games = [game({ paladinBlessings: ['wisdom', 'might', 'kings', 'light', 'sanctuary'] })];
    assert.deepEqual(blessingsOf(games, 'Forever'), [
      'wisdom',
      'might',
      'kings',
      'light',
      'sanctuary',
    ]);
    assert.ok(!blessingsOf(games, 'Forever').includes('salvation'), 'no Salvation on Forever');
  });

  it('offers all of them for a version that doesn’t say, or one it doesn’t know', () => {
    assert.deepEqual(blessingsOf([game({})], 'Forever'), [
      'wisdom',
      'might',
      'kings',
      'salvation',
      'light',
      'sanctuary',
    ]);
    assert.equal(blessingsOf([], 'Nowhere').length, 6);
  });

  it('keeps a blessing already set, so an older config still shows what it says', () => {
    const games = [game({ paladinBlessings: ['wisdom', 'might'] })];
    assert.deepEqual(blessingsOf(games, 'Forever', 'salvation'), ['wisdom', 'might', 'salvation']);
    // In its usual place, not appended: the order is always the same.
    assert.deepEqual(blessingsOf([game({})], 'Forever', 'salvation')[3], 'salvation');
  });
});

describe('blessingClassOf', () => {
  it('reads a class as Pally Power names its columns', () => {
    assert.equal(blessingClassOf('Paladin'), 'PALADIN');
    assert.equal(blessingClassOf('Death Knight'), null);
    assert.equal(blessingClassOf(null), null);
  });
});
