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
  team: number;
  character: { class: string };
}

const entry = (
  id: string,
  characterClass: string,
  role: string,
  groupNumber: number | null,
  groupSlot: number | null = null,
  team = 1,
): Entry => ({
  id,
  discordUserId: `u-${id}`,
  status: 'AVAILABLE',
  role,
  groupNumber,
  groupSlot,
  team,
  character: { class: characterClass },
});

interface Place {
  entryId: string;
  team: number;
  groupNumber: number;
  groupSlot: number;
}

describe('a sign-off after Autosort wrote the assignments', () => {
  let entries: Entry[];
  let owned: { lines: unknown }[];
  let ownedOf: unknown[];
  let runs: { entryId: string; group: number | null; slot: number | null; team?: number }[][];
  let runTeams: number[];
  let refreshed: string[];
  // Who is in the groups of the event's second raid, and which raid each stand-in was placed in.
  let raid2Places: Place[];
  let placedIn: number[];
  let service: SignupSignOffService;

  // Ulbrick (Windfury) signed off from group 1, place 2; the setStatus before this took him out.
  const ULBRICK: Leaver = {
    id: 'ulbrick',
    groupNumber: 1,
    groupSlot: 2,
    team: 1,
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
    ownedOf = [];
    runs = [];
    runTeams = [];
    refreshed = [];
    raid2Places = [];
    placedIn = [];
    const event = () =>
      ({
        id: 'event-1',
        guildId: 'guild-1',
        kind: 'CHARACTERS',
        raidSize: 20,
        archivedAt: null,
        location: 'Onyxia’s Lair',
        title: 'Sunday Raid',
        entries: entries.map((e) => ({ ...e })),
        raids: [
          { id: 'raid-2', number: 2, location: 'Barrow Deeps', raidSize: 10, places: raid2Places },
        ],
      }) as unknown as EventRow;
    service = new SignupSignOffService(
      {
        signupAssignment: {
          findMany: (args: { where: unknown }) => {
            ownedOf.push(args.where);
            return Promise.resolve(owned);
          },
        },
        guild: {
          findUnique: () => Promise.resolve({ id: 'guild-1', gameVersion: 'Forever', servers: [] }),
        },
      } as unknown as PrismaService,
      {
        loadById: () => Promise.resolve(event()),
        place: (seen: EventRow, id: string, place: Omit<Place, 'entryId'>) => {
          placedIn.push(seen.raid ?? 1);
          if (seen.raid === 2) raid2Places.push({ entryId: id, ...place });
          else
            Object.assign(
              entries.find((e) => e.id === id)!,
              place,
            );
          return Promise.resolve();
        },
        refresh: (id: string) => refreshed.push(id),
      } as unknown as SignupEventsService,
      {
        runRaidAssignments: (
          _event: EventRow,
          _version: string,
          placements: { entryId: string; group: number | null; slot: number | null }[],
          _replaceEdited: boolean,
          team: number,
        ) => {
          runs.push(placements);
          runTeams.push(team);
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

  it('in a split event, takes the stand-in from the shared bench into the leaver’s team', async () => {
    // Team 2's group 1: a rogue; team 1's group 1 has its own rogue at place 0 too.
    entries.push(entry('team2Rogue', 'Rogue', 'MELEE_DPS', 1, 0, 2));
    const leaver = { ...ULBRICK, team: 2, groupSlot: 1 };
    assert.equal(await service.redo('event-1', leaver), 'benchEnh');
    const benchEnh = entries.find((e) => e.id === 'benchEnh')!;
    assert.deepEqual([benchEnh.team, benchEnh.groupNumber, benchEnh.groupSlot], [2, 1, 1]);
    // Only team 2's assignments count, and only team 2's are redone.
    assert.deepEqual((ownedOf[0] as { team: number }).team, 2);
    assert.deepEqual(runTeams, [2]);
    assert.ok(runs[0].some((p) => p.entryId === 'benchEnh' && p.team === 2));
  });

  it('on an event with several raids, does it for the raid they left, not the others', async () => {
    // In Barrow Deeps, Ulbrick's place was group 1, place 1; the first raid's groups don't count.
    raid2Places = [{ entryId: 'rogue', team: 1, groupNumber: 1, groupSlot: 0 }];
    assert.equal(await service.redo('event-1', { ...ULBRICK, groupSlot: 1 }, 2), 'benchEnh');
    assert.deepEqual(placedIn, [2]);
    assert.deepEqual(raid2Places[1], {
      entryId: 'benchEnh',
      team: 1,
      groupNumber: 1,
      groupSlot: 1,
    });
    assert.equal(entries.find((e) => e.id === 'benchEnh')!.groupNumber, null);
    assert.equal((ownedOf[0] as { raid: number }).raid, 2);
    assert.deepEqual(
      runs[0].filter((p) => p.group !== null).map((p) => p.entryId),
      ['rogue', 'benchEnh'],
    );
  });

  it('starts only for someone who was in a group, on an event with assignments', async () => {
    const event = { id: 'event-1', kind: 'CHARACTERS', raidSize: 20 } as unknown as EventRow;
    service.signedOff(event, { ...ULBRICK, groupNumber: null });
    service.signedOff({ ...event, kind: 'MEMBERS' }, ULBRICK);
    await service.settled('event-1');
    assert.equal(runs.length, 0);
    service.signedOff(event, ULBRICK);
    await service.settled('event-1');
    assert.equal(runs.length, 1);
  });
});
