import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role, SignupStatus } from '@prisma/client';
import { hasJob, pickStandIn, seededRank, type BenchEntry } from './sign-off';

const entry = (
  id: string,
  role: Role,
  characterClass: string,
  groupNumber: number | null,
  status: SignupStatus = 'AVAILABLE',
): BenchEntry => ({ id, discordUserId: `u-${id}`, status, role, characterClass, groupNumber });

const LEAVER = { id: 'shaman', role: 'HEALER' as Role, characterClass: 'Shaman' };

describe('signing off with a job', () => {
  it('knows who has a job: named on a line, or its target', () => {
    const assignments = [
      {
        lines: [
          { entryIds: ['a'], task: 'Windfury Totem', target: null },
          { entryIds: ['b'], task: 'Heal', target: { kind: 'player' as const, entryId: 'c' } },
        ],
      },
    ];
    assert.equal(hasJob('a', assignments), true);
    assert.equal(hasJob('c', assignments), true);
    assert.equal(hasJob('d', assignments), false);
  });

  it('orders sign-ups as the backoffice’s Autosort does (raidComposition.ts)', () => {
    assert.equal(seededRank('event-1', 'entry-a'), 810792841);
    assert.equal(seededRank('event-1', 'entry-b'), 760459984);
  });

  it('pulls from the bench someone of the same role, the same class first', () => {
    const standIn = pickStandIn(
      LEAVER,
      [
        entry('priest', 'HEALER', 'Priest', null),
        entry('resto', 'HEALER', 'Shaman', null),
        entry('enh', 'MELEE_DPS', 'Shaman', null),
      ],
      4,
      new Set(),
      'event-1',
    );
    assert.equal(standIn?.id, 'resto');
  });

  it('takes Officers first, then Available or Late before Tentative', () => {
    const bench = [
      entry('maybe', 'HEALER', 'Priest', null, 'TENTATIVE'),
      entry('sure', 'HEALER', 'Priest', null, 'LATE'),
      entry('officer', 'HEALER', 'Priest', null, 'TENTATIVE'),
    ];
    assert.equal(pickStandIn(LEAVER, bench, 4, new Set(['u-officer']), 'e')?.id, 'officer');
    assert.equal(pickStandIn(LEAVER, bench, 4, new Set(), 'e')?.id, 'sure');
  });

  it('takes someone standing by past the raid’s groups, never someone in them, absent or another role', () => {
    const entries = [
      entry('inRaid', 'HEALER', 'Shaman', 2),
      entry('absent', 'HEALER', 'Shaman', null, 'ABSENT'),
      entry('dps', 'RANGED_DPS', 'Shaman', null),
      entry('standby', 'HEALER', 'Priest', 5),
    ];
    assert.equal(pickStandIn(LEAVER, entries, 4, new Set(), 'e')?.id, 'standby');
    assert.equal(pickStandIn(LEAVER, entries.slice(0, 3), 4, new Set(), 'e'), null);
  });
});
