import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { simulatorSummary } from '../plugins/simulatorKind.ts';
import type { RosterSimulation } from './simulatorApi';

const simulation = (over: Partial<RosterSimulation> = {}): RosterSimulation => ({
  id: 's1',
  name: 'Ideal 40',
  raidSize: 40,
  minLevel: null,
  allowedAttributeIds: [],
  excludedAttributeIds: [],
  filterText: '',
  benchCount: 0,
  placedCount: 0,
  ...over,
});

describe('a Roster Simulator’s card line', () => {
  it('says the size and that it takes the whole roster when it filters nothing', () => {
    assert.equal(simulatorSummary(simulation()), '40-man · the whole roster');
  });

  it('says the size and the filters when it has them', () => {
    assert.equal(
      simulatorSummary(simulation({ raidSize: 20, filterText: 'Main, not PuG' })),
      '20-man · Main, not PuG',
    );
  });
});
