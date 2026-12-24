import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GuildAttribute, Role } from '../types.ts';
import { isFiltering, keepRow, type FilterableRow } from './filterRows.ts';

const attributes = [
  { id: '1', name: 'Main', color: '#fff', hidden: false },
  { id: '2', name: 'PuG', color: '#fff', hidden: true },
  { id: '3', name: 'Alt', color: '#fff', hidden: true },
] as unknown as GuildAttribute[];

const row = (overrides: Partial<FilterableRow> = {}): FilterableRow => ({
  mainSpec: 'RANGED_DPS',
  attributes: ['Main'],
  searchable: ['Shivan', 'Darkwhisp', 'Mage'],
  ...overrides,
});

const none = { query: '', pickedAttributes: [], pickedRoles: [] };

describe('keepRow', () => {
  it('keeps everyone when nothing is filtered', () => {
    assert.equal(keepRow(none, attributes, row()), true);
  });

  it('leaves out a character carrying a hidden attribute', () => {
    assert.equal(keepRow(none, attributes, row({ attributes: ['PuG'] })), false);
  });

  it('brings the hidden ones back once that attribute is picked', () => {
    const picked = { ...none, pickedAttributes: ['PuG'] };
    assert.equal(keepRow(picked, attributes, row({ attributes: ['PuG'] })), true);
    // And then only those: picking an attribute is a filter, not just an unhide.
    assert.equal(keepRow(picked, attributes, row({ attributes: ['Main'] })), false);
  });

  it('does not hide an attribute the guild has not marked hidden', () => {
    assert.equal(keepRow(none, attributes, row({ attributes: ['Main'] })), true);
  });

  it('filters by main spec', () => {
    const healers = { ...none, pickedRoles: ['HEALER'] as Role[] };
    assert.equal(keepRow(healers, attributes, row({ mainSpec: 'HEALER' })), true);
    assert.equal(keepRow(healers, attributes, row({ mainSpec: 'RANGED_DPS' })), false);
  });

  it('leaves out someone with no main spec once a spec is picked', () => {
    const healers = { ...none, pickedRoles: ['HEALER'] as Role[] };
    assert.equal(keepRow(healers, attributes, row({ mainSpec: null })), false);
  });

  it('searches every field it was given, case and all', () => {
    assert.equal(keepRow({ ...none, query: 'DARKwhisp' }, attributes, row()), true);
    assert.equal(keepRow({ ...none, query: 'mage' }, attributes, row()), true);
    assert.equal(keepRow({ ...none, query: 'warrior' }, attributes, row()), false);
  });

  it('ignores the fields a row does not have', () => {
    const sparse = row({ searchable: [null, undefined, 'Nefrod'] });
    assert.equal(keepRow({ ...none, query: 'nefrod' }, attributes, sparse), true);
    assert.equal(keepRow({ ...none, query: 'shivan' }, attributes, sparse), false);
  });

  it('treats a search of only spaces as no search at all', () => {
    assert.equal(keepRow({ ...none, query: '   ' }, attributes, row()), true);
  });

  it('applies the spec, attribute and search filters together', () => {
    const state = {
      query: 'shivan',
      pickedAttributes: ['PuG'],
      pickedRoles: ['RANGED_DPS'] as Role[],
    };
    assert.equal(keepRow(state, attributes, row({ attributes: ['PuG'] })), true);
    assert.equal(
      keepRow(state, attributes, row({ attributes: ['PuG'], searchable: ['Other'] })),
      false,
    );
  });
});

describe('isFiltering', () => {
  it('is false with nothing picked and true with anything', () => {
    assert.equal(isFiltering(none), false);
    assert.equal(isFiltering({ ...none, query: 'a' }), true);
    assert.equal(isFiltering({ ...none, query: '  ' }), false);
    assert.equal(isFiltering({ ...none, pickedRoles: ['HEALER'] as Role[] }), true);
    assert.equal(isFiltering({ ...none, pickedAttributes: ['PuG'] }), true);
  });
});
