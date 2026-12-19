import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cycle, stateOf, triSummary, type TriValue } from './triState.ts';

const OPTIONS = ['Alt', 'Main', 'PuG', 'Switcher'].map((label) => ({ value: label, label }));
const none: TriValue<string> = { included: [], excluded: [] };

describe('cycle', () => {
  it('goes off, include, exclude, then off again', () => {
    const once = cycle(none, 'PuG');
    assert.deepEqual(once, { included: ['PuG'], excluded: [] });
    assert.equal(stateOf(once, 'PuG'), 'include');
    const twice = cycle(once, 'PuG');
    assert.deepEqual(twice, { included: [], excluded: ['PuG'] });
    assert.equal(stateOf(twice, 'PuG'), 'exclude');
    const thrice = cycle(twice, 'PuG');
    assert.deepEqual(thrice, none);
    assert.equal(stateOf(thrice, 'PuG'), 'off');
  });

  it('leaves the other options as they are', () => {
    const value = { included: ['Main'], excluded: ['Alt'] };
    assert.deepEqual(cycle(value, 'PuG'), { included: ['Main', 'PuG'], excluded: ['Alt'] });
    assert.deepEqual(cycle(value, 'Main'), { included: [], excluded: ['Alt', 'Main'] });
    assert.deepEqual(cycle(value, 'Alt'), { included: ['Main'], excluded: [] });
  });
});

describe('triSummary', () => {
  it('is empty with nothing picked', () => {
    assert.equal(triSummary(OPTIONS, none), '');
  });

  it('names the included ones, then the excluded ones with "not"', () => {
    assert.equal(triSummary(OPTIONS, { included: ['Main'], excluded: [] }), 'Main');
    assert.equal(triSummary(OPTIONS, { included: ['Main'], excluded: ['PuG'] }), 'Main, not PuG');
    assert.equal(
      triSummary(OPTIONS, { included: [], excluded: ['PuG', 'Alt'] }),
      'not Alt, not PuG',
    );
    assert.equal(
      triSummary(OPTIONS, { included: ['Switcher', 'Main'], excluded: ['PuG'] }),
      'Main, Switcher, not PuG',
    );
  });

  it('leaves out an id that is no longer an option', () => {
    assert.equal(triSummary(OPTIONS, { included: ['gone'], excluded: ['PuG'] }), 'not PuG');
  });
});
