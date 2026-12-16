import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { PrismaService } from '../database/prisma.service';
import type { RealtimeService } from '../realtime/realtime.service';
import type { SignupAccessService } from './signup-access.service';
import type { SignupAssignmentsService } from './signup-assignments.service';
import type { EventRow, SignupEventsService } from './signup-events.service';
import { SignupSignOffService, type Leaver } from './signup-sign-off.service';

interface Entry {
  id: string;
  discordUserId: string;
  status: string;
  role: string;
  groupNumber: number | null;
  groupSlot: number | null;
  character: { class: string };
}

const entry = (
  id: string,
  characterClass: string,
  role: string,
  groupNumber: number | null,
  groupSlot: number | null = null,
): Entry => ({
  id,
  discordUserId: `u-${id}`,
  status: 'AVAILABLE',
  role,
  groupNumber,
  groupSlot,
  character: { class: characterClass },
});

describe('a sign-off after Autosort wrote the assignments', () => {
  let entries: Entry[];
  let owned: { lines: unknown }[];
  let runs: { entryId: string; group: number | null; slot: number | null }[][];
  let refreshed: string[];
  let service: SignupSignOffService;

  // Ulbrick (Windfury) signed off from group 1, place 2; the setStatus before this took him out.
  const ULBRICK: Leaver = {
    id: 'ulbrick',
    groupNumber: 1,
    groupSlot: 2,
    role: 'MELEE_DPS',
    status: 'AVAILABLE',
    characterClass: 'Shaman',
  };

  beforeEach(() => {
    entries = [
      { ...entry('ulbrick', 'Shaman', 'MELEE_DPS', null), status: 'ABSENT' },
      entry('fearless', 'Shaman', 'HEALER', 2, 0),
      entry('rogue', 'Rogue', 'MELEE_DPS', 1, 0),
      // The bench: a melee shaman, a rogue, and a healer shaman.
      entry('benchRogue', 'Rogue', 'MELEE_DPS', null),
      entry('benchEnh', 'Shaman', 'MELEE_DPS', null),
      entry('benchResto', 'Shaman', 'HEALER', null),
    ];
    owned = [{ lines: [{ entryIds: ['ulbrick'], task: 'Windfury Totem', target: null }] }];
    runs = [];
    refreshed = [];
    const event = () =>
      ({
        id: 'event-1',
        guildId: 'guild-1',
        kind: 'CHARACTERS',
        raidSize: 20,
        archivedAt: null,
        entries: entries.map((e) => ({ ...e })),
      }) as unknown as EventRow;
    service = new SignupSignOffService(
      {
        signupAssignment: { findMany: () => Promise.resolve(owned) },
        guild: {
          findUnique: () => Promise.resolve({ id: 'guild-1', gameVersion: 'Forever', servers: [] }),
        },
        signupEntry: {
          update: ({ where, data }: { where: { id: string }; data: Partial<Entry> }) => {
            Object.assign(
              entries.find((e) => e.id === where.id)!,
              data,
            );
            return Promise.resolve();
          },
        },
      } as unknown as PrismaService,
      {
        loadById: () => Promise.resolve(event()),
        refresh: (id: string) => refreshed.push(id),
      } as unknown as SignupEventsService,
      {
        runRaidAssignments: (
          _event: EventRow,
          _version: string,
          placements: { entryId: string; group: number | null; slot: number | null }[],
        ) => {
          runs.push(placements);
          return Promise.resolve();
        },
      } as unknown as SignupAssignmentsService,
      { officersAmong: () => Promise.resolve(new Set<string>()) } as unknown as SignupAccessService,
      { publish: () => undefined } as unknown as RealtimeService,
    );
  });

  it('puts a melee shaman from the bench in their place, then redoes the assignments', async () => {
    assert.equal(await service.redo('event-1', ULBRICK), 'benchEnh');
    const benchEnh = entries.find((e) => e.id === 'benchEnh')!;
    assert.deepEqual([benchEnh.groupNumber, benchEnh.groupSlot], [1, 2]);
    assert.equal(runs.length, 1);
    assert.ok(runs[0].some((p) => p.entryId === 'benchEnh' && p.group === 1 && p.slot === 2));
    assert.ok(!runs[0].some((p) => p.entryId === 'ulbrick'));
    // The setup post follows the groups.
    assert.deepEqual(refreshed, ['event-1']);
  });

  it('redoes them without anyone new when the bench has nobody of their role', async () => {
    entries = entries.filter((e) => !['benchRogue', 'benchEnh'].includes(e.id));
    assert.equal(await service.redo('event-1', ULBRICK), null);
    assert.equal(runs.length, 1);
    assert.deepEqual(refreshed, []);
  });

  it('does nothing when they had no job in Autosort’s assignments', async () => {
    owned = [
      { lines: [{ entryIds: ['fearless'], task: 'Strength of Earth Totem', target: null }] },
    ];
    assert.equal(await service.redo('event-1', ULBRICK), undefined);
    assert.equal(runs.length, 0);
    assert.equal(entries.find((e) => e.id === 'benchEnh')!.groupNumber, null);
  });

  it('starts only for someone who was in the raid’s groups, on an event with assignments', async () => {
    const event = { id: 'event-1', kind: 'CHARACTERS', raidSize: 20 } as unknown as EventRow;
    service.signedOff(event, { ...ULBRICK, groupNumber: 5 });
    service.signedOff(event, { ...ULBRICK, groupNumber: null });
    service.signedOff({ ...event, kind: 'MEMBERS' }, ULBRICK);
    await service.settled('event-1');
    assert.equal(runs.length, 0);
    service.signedOff(event, ULBRICK);
    await service.settled('event-1');
    assert.equal(runs.length, 1);
  });
});
