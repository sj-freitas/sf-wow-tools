import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isEmpty, readBlessings, storedBlessings } from './signup-blessings';

const PALADIN = 'f0f0f0f0-0000-4000-8000-000000000001';
const PRIEST = 'f0f0f0f0-0000-4000-8000-000000000002';
const GONE = 'f0f0f0f0-0000-4000-8000-00000000dead';
const entries = new Set([PALADIN, PRIEST]);

describe('readBlessings', () => {
  it('reads a config by sign-up', () => {
    const read = readBlessings(
      {
        [PALADIN]: {
          classes: { WARRIOR: 'might', MAGE: 'wisdom' },
          players: { [PRIEST]: 'salvation' },
        },
      },
      entries,
    );
    assert.ok('blessings' in read);
    assert.deepEqual(read.blessings, {
      [PALADIN]: {
        classes: { WARRIOR: 'might', MAGE: 'wisdom' },
        players: { [PRIEST]: 'salvation' },
      },
    });
    assert.equal(isEmpty(read.blessings), false);
  });

  it('leaves out what is set to nothing, and a paladin left with nothing', () => {
    const read = readBlessings(
      { [PALADIN]: { classes: { WARRIOR: '', MAGE: null }, players: {} } },
      entries,
    );
    assert.ok('blessings' in read);
    assert.deepEqual(read.blessings, {});
    assert.equal(isEmpty(read.blessings), true);
  });

  it('refuses anything that isn’t a config', () => {
    for (const value of ['might', 42, null, [], { [PALADIN]: 'might' }]) {
      assert.ok('problem' in readBlessings(value, entries), `${JSON.stringify(value)}`);
    }
    assert.ok('problem' in readBlessings({ [PALADIN]: { classes: 'might' } }, entries));
  });

  it('refuses a class or blessing it doesn’t know', () => {
    const bad = readBlessings({ [PALADIN]: { classes: { BARD: 'might' } } }, entries);
    assert.ok('problem' in bad);
    assert.match(bad.problem, /BARD/);
    const worse = readBlessings({ [PALADIN]: { classes: { MAGE: 'banana' } } }, entries);
    assert.ok('problem' in worse);
    assert.match(worse.problem, /banana/);
  });

  it('refuses someone who is no longer signed up, so nothing is saved against a stale page', () => {
    assert.ok('problem' in readBlessings({ [GONE]: { classes: { MAGE: 'wisdom' } } }, entries));
    assert.ok(
      'problem' in readBlessings({ [PALADIN]: { players: { [GONE]: 'wisdom' } } }, entries),
    );
  });
});

describe('storedBlessings', () => {
  it('drops a paladin or player whose sign-up is gone, and anything unreadable', () => {
    assert.deepEqual(
      storedBlessings(
        {
          [PALADIN]: { classes: { MAGE: 'wisdom', BARD: 'might' }, players: { [GONE]: 'light' } },
          [GONE]: { classes: { MAGE: 'wisdom' } },
        },
        entries,
      ),
      { [PALADIN]: { classes: { MAGE: 'wisdom' }, players: {} } },
    );
    assert.deepEqual(storedBlessings(null, entries), {});
    assert.deepEqual(storedBlessings('nonsense', entries), {});
    // A paladin left with nothing at all isn't in it.
    assert.deepEqual(storedBlessings({ [PALADIN]: { classes: { BARD: 'might' } } }, entries), {});
  });
});
