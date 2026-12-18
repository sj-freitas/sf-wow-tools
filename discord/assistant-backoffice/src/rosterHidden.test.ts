import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GuildAttribute } from './types';
import { withoutHidden } from './rosterHidden.ts';

const attribute = (name: string, hidden: boolean, characterIds: string[]): GuildAttribute => ({
  id: name.toLowerCase(),
  name,
  color: 'teal',
  hidden,
  givenOnJoin: false,
  characterIds,
});
const row = (id: string) => ({ character: { id } });
const ids = (rows: { character: { id: string } }[]) => rows.map(({ character }) => character.id);

describe('withoutHidden', () => {
  const rows = ['arthas', 'jaina', 'pugsy', 'drifter'].map(row);
  const attributes = [
    attribute('Main', false, ['arthas', 'pugsy']),
    attribute('PuG', true, ['pugsy', 'drifter']),
    attribute('Inactive', true, ['drifter']),
  ];

  it('leaves out the characters a hidden attribute is on', () => {
    assert.deepEqual(ids(withoutHidden(rows, attributes, [])), ['arthas', 'jaina']);
  });

  it('keeps them out when only a shown attribute is picked', () => {
    assert.deepEqual(ids(withoutHidden(rows, attributes, ['Main'])), ['arthas', 'jaina']);
  });

  it('brings them back when their hidden attribute is picked', () => {
    assert.deepEqual(ids(withoutHidden(rows, attributes, ['PuG'])), [
      'arthas',
      'jaina',
      'pugsy',
      'drifter',
    ]);
  });

  it('brings back only the characters of the hidden attribute that is picked', () => {
    const inactiveOnly = [
      attribute('PuG', true, ['pugsy']),
      attribute('Inactive', true, ['drifter']),
    ];
    assert.deepEqual(ids(withoutHidden(rows, inactiveOnly, ['Inactive'])), [
      'arthas',
      'jaina',
      'drifter',
    ]);
  });

  it('changes nothing when no attribute is hidden', () => {
    const shown = [attribute('Main', false, ['arthas']), attribute('PuG', false, ['pugsy'])];
    assert.deepEqual(ids(withoutHidden(rows, shown, [])), ['arthas', 'jaina', 'pugsy', 'drifter']);
  });
});
