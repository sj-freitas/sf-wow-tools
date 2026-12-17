import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { layoutOf } from './event-kinds';
import { isRaidSize, parseRaidSize } from './raid-size';

describe('raid size', () => {
  it('takes 5, 10, 20 or 40, as a number or its text', () => {
    assert.equal(parseRaidSize(5), 5);
    assert.equal(parseRaidSize(10), 10);
    assert.equal(parseRaidSize('20'), 20);
    assert.equal(parseRaidSize(40), 40);
    assert.ok(isRaidSize(40));
    assert.ok(!isRaidSize('40'));
  });

  it('left out is undefined (40 when creating, unchanged when editing)', () => {
    assert.equal(parseRaidSize(undefined), undefined);
    assert.equal(parseRaidSize(null), undefined);
    assert.equal(parseRaidSize(''), undefined);
  });

  it('refuses any other size, saying which there are', () => {
    for (const wrong of [25, 0, -10, 10.5, 'ten', true]) {
      assert.match(String(parseRaidSize(wrong)), /5, 10, 20, 40/);
    }
  });

  it('gives the setup as many groups of 5 as its size takes; a members event keeps one list', () => {
    const groups = (raidSize: number) => layoutOf({ kind: 'CHARACTERS', raidSize }).groupCount;
    assert.deepEqual([5, 10, 20, 40].map(groups), [1, 2, 4, 8]);
    const members = layoutOf({ kind: 'MEMBERS', raidSize: 40 });
    assert.equal(members.groupCount, 1);
    assert.equal(members.groupSize, null);
  });
});
