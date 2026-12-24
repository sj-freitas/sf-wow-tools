import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import type { RealtimeService } from '../realtime/realtime.service';
import type { ClassEmojiService } from '../discord/class-emojis.service';
import {
  isOwnedAssignmentKey,
  SignupAssignmentsService,
  type AssignmentInput,
} from './signup-assignments.service';
import type { EventRow, SignupEventsService } from './signup-events.service';
import type { PlannedAssignment } from '../game/raid-scripts/raid-assignments';

/** An assignment as stored, as far as owning one is concerned. */
interface Row {
  id: string;
  eventId: string;
  title: string;
  scopeLabel?: string;
  pluginKey: string | null;
  editedManually: boolean;
  messageId: string | null;
  position: number;
  images?: { id: string; generated: boolean }[];
}

/** An image of the event, as the fake store holds one. */
interface Image {
  id: string;
  assignmentId: string | null;
  generated: boolean;
  size: number;
}

const EVENT = { id: 'event-1', guildId: 'guild-1', channelId: 'channel-1' } as EventRow;

const input = (title: string): AssignmentInput => ({
  team: 1,
  scope: 'GLOBAL',
  scopeLabel: '',
  title,
  lines: [],
  notes: '',
  mentions: false,
  marker: null,
  imageIds: [],
});

describe('assignments the backoffice owns (Autosort’s buff plan)', () => {
  let rows: Row[];
  let deletedMessages: string[];
  let service: SignupAssignmentsService;

  beforeEach(() => {
    rows = [];
    deletedMessages = [];
    let next = 0;
    const prisma = {
      signupAssignment: {
        findMany: ({
          where,
        }: {
          where: { eventId: string; pluginKey?: string | { startsWith: string } };
        }) =>
          Promise.resolve(
            rows
              .filter(
                (row) =>
                  row.eventId === where.eventId &&
                  (where.pluginKey === undefined ||
                    (typeof where.pluginKey === 'string'
                      ? row.pluginKey === where.pluginKey
                      : (row.pluginKey ?? '').startsWith(where.pluginKey.startsWith))),
              )
              .sort((a, b) => a.position - b.position)
              .map((row) => Object.assign(row, { images: [] })),
          ),
        aggregate: () =>
          Promise.resolve({
            _max: { position: rows.length ? Math.max(...rows.map((row) => row.position)) : null },
          }),
        create: ({ data }: { data: Omit<Row, 'id' | 'editedManually' | 'messageId'> }) => {
          const row: Row = {
            ...data,
            id: `a${(next += 1)}`,
            editedManually: false,
            messageId: null,
          };
          rows.push(row);
          return Promise.resolve(row);
        },
        update: ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
          const row = rows.find((r) => r.id === where.id)!;
          Object.assign(row, data);
          return Promise.resolve(row);
        },
        delete: ({ where }: { where: { id: string } }) => {
          rows = rows.filter((row) => row.id !== where.id);
          return Promise.resolve();
        },
        count: () => Promise.resolve(0),
      },
      signupImage: { updateMany: () => Promise.resolve({ count: 0 }) },
      // The guild's attributes, so a script can ask for one by name ("Tranq Shot").
      guildAttribute: { findMany: () => Promise.resolve([]) },
      // Nobody has an armory snapshot here, so no tank has a health and the tank spots
      // fall back to the raid's own order.
      characterGearSnapshot: { groupBy: () => Promise.resolve([]) },
    };
    const events = {
      deleteQuietly: (_channel: string, messageId: string) => {
        deletedMessages.push(messageId);
        return Promise.resolve();
      },
    };
    service = new SignupAssignmentsService(
      prisma as unknown as PrismaService,
      {} as DiscordBotService,
      events as unknown as SignupEventsService,
      { publish: () => undefined } as unknown as RealtimeService,
      { markersFor: () => Promise.resolve(() => null) } as unknown as ClassEmojiService,
    );
  });

  it('knows only its own keys', () => {
    assert.ok(isOwnedAssignmentKey('autosort-buffs'));
    assert.ok(!isOwnedAssignmentKey('anything-else'));
  });

  it('adds it the first time, at the end, marked as its own', async () => {
    rows.push({
      id: 'by-hand',
      eventId: EVENT.id,
      title: 'Tanks',
      pluginKey: null,
      editedManually: false,
      messageId: null,
      position: 0,
    });
    await service.saveOwned(EVENT, 'autosort-buffs', input('Buffs'));
    assert.deepEqual(
      rows.map((row) => [row.title, row.pluginKey, row.position]),
      [
        ['Tanks', null, 0],
        ['Buffs', 'autosort-buffs', 1],
      ],
    );
  });

  it('replaces it when run again, even after an edit by hand: never two', async () => {
    await service.saveOwned(EVENT, 'autosort-buffs', input('Buffs'));
    rows[0].editedManually = true;
    await service.saveOwned(EVENT, 'autosort-buffs', input('Buffs again'));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, 'Buffs again');
    assert.equal(rows[0].editedManually, false);
  });

  it('removes any duplicate of it (and its message), keeping the first', async () => {
    for (const [id, messageId, position] of [
      ['first', null, 0],
      ['second', 'posted', 1],
    ] as const) {
      rows.push({
        id,
        eventId: EVENT.id,
        title: id,
        pluginKey: 'autosort-buffs',
        editedManually: false,
        messageId,
        position,
      });
    }
    await service.saveOwned(EVENT, 'autosort-buffs', input('Buffs'));
    assert.deepEqual(
      rows.map((row) => [row.id, row.title]),
      [['first', 'Buffs']],
    );
    assert.deepEqual(deletedMessages, ['posted']);
  });
});

describe('a raid’s assignments (Autosort runs the raid’s scripts)', () => {
  let rows: Row[];
  let deletedMessages: string[];
  let service: SignupAssignmentsService;
  /** The event's images, as the fake store holds them. */
  let images: Image[];

  const raidRow = (id: string, editedManually: boolean, messageId: string | null = null): Row => ({
    id,
    eventId: EVENT.id,
    title: 'Tanks',
    scopeLabel: id,
    pluginKey: `raid/hyjal-summit/${id}`,
    editedManually,
    messageId,
    position: rows.length,
  });
  const planned = (id: string) => ({
    key: `raid/hyjal-summit/${id}`,
    scope: 'BOSS' as const,
    scopeLabel: id,
    title: `Tanks for ${id}`,
    marker: null,
    strategy: null,
    lines: [],
    maps: [],
  });

  beforeEach(() => {
    rows = [];
    deletedMessages = [];
    images = [];
    let next = 0;
    const findMany = ({
      where,
    }: {
      where: { pluginKey: string | { startsWith: string }; team?: number };
    }) =>
      Promise.resolve(
        rows
          .filter(
            (row) =>
              (where.team === undefined || ((row as { team?: number }).team ?? 1) === where.team) &&
              (typeof where.pluginKey === 'string'
                ? row.pluginKey === where.pluginKey
                : (row.pluginKey ?? '').startsWith(where.pluginKey.startsWith)),
          )
          .map((row) => Object.assign(row, { images: row.images ?? [], notes: '' })),
      );
    service = new SignupAssignmentsService(
      {
        signupAssignment: {
          findMany,
          findFirst: (args: Parameters<typeof findMany>[0]) =>
            findMany(args).then((found) => found[0] ?? null),
          aggregate: () => Promise.resolve({ _max: { position: rows.length - 1 } }),
          create: ({ data }: { data: Row }) => {
            rows.push({ ...data, id: `new${(next += 1)}`, editedManually: false, messageId: null });
            return Promise.resolve(rows[rows.length - 1]);
          },
          update: ({ where, data }: { where: { id: string }; data: Partial<Row> }) =>
            Promise.resolve(
              Object.assign(
                rows.find((row) => row.id === where.id)!,
                data,
              ),
            ),
          delete: ({ where }: { where: { id: string } }) => {
            rows = rows.filter((row) => row.id !== where.id);
            return Promise.resolve();
          },
          count: () => Promise.resolve(0),
        },
        signupImage: {
          findMany: ({ where }: { where: { id: { in: string[] } } }) =>
            Promise.resolve(images.filter((image) => where.id.in.includes(image.id))),
          updateMany: ({
            where,
            data,
          }: {
            where: { assignmentId?: string | null; id?: { in?: string[]; notIn?: string[] } };
            data: { assignmentId: string | null };
          }) => {
            for (const image of images) {
              const byId = where.id?.in
                ? where.id.in.includes(image.id)
                : where.id?.notIn
                  ? !where.id.notIn.includes(image.id)
                  : true;
              const byAssignment =
                where.assignmentId === undefined || image.assignmentId === where.assignmentId;
              if (byId && byAssignment) image.assignmentId = data.assignmentId;
            }
            return Promise.resolve({ count: 0 });
          },
          create: ({ data }: { data: { generated: boolean; size: number } }) => {
            const image: Image = {
              id: `0000000${images.length + 1}-0000-4000-8000-000000000000`,
              assignmentId: null,
              ...data,
            };
            images.push(image);
            return Promise.resolve(image);
          },
          deleteMany: ({ where }: { where: { id: { in: string[] } } }) => {
            images = images.filter((image) => !where.id.in.includes(image.id));
            return Promise.resolve({ count: 0 });
          },
        },
        // The guild's attributes, which a script can ask for by name ("Tranq Shot").
        guildAttribute: { findMany: () => Promise.resolve([]) },
        // Nobody has an armory snapshot here, so no tank has a health and the tank spots
        // fall back to the raid's own order.
        characterGearSnapshot: { groupBy: () => Promise.resolve([]) },
      } as unknown as PrismaService,
      {} as DiscordBotService,
      {
        deleteQuietly: (_channel: string, messageId: string) => {
          deletedMessages.push(messageId);
          return Promise.resolve();
        },
      } as unknown as SignupEventsService,
      { publish: () => undefined } as unknown as RealtimeService,
      { markersFor: () => Promise.resolve(() => null) } as unknown as ClassEmojiService,
    );
  });

  it('writes each, keeps one edited by hand, and removes one it has nothing for now', async () => {
    rows.push(raidRow('bandalar', true), raidRow('gone', false, 'posted'), raidRow('mine', true));
    const result = await service.saveRaidAssignments(
      EVENT,
      [planned('bandalar'), planned('kathris')],
      false,
    );
    assert.deepEqual(result, { written: 1, kept: ['bandalar: Tanks'], removed: 1 });
    // "gone" went with its message; "mine" was edited by hand, so it stays though not planned.
    assert.deepEqual(
      rows.map((row) => [row.pluginKey, row.title]),
      [
        ['raid/hyjal-summit/bandalar', 'Tanks'],
        ['raid/hyjal-summit/mine', 'Tanks'],
        ['raid/hyjal-summit/kathris', 'Tanks for kathris'],
      ],
    );
    assert.deepEqual(deletedMessages, ['posted']);
  });

  it('puts them in the raid’s order, in the places they had, whatever order they were written in', async () => {
    rows.push(
      { ...raidRow('kathris', false), position: 2 },
      {
        id: 'by-hand',
        eventId: EVENT.id,
        title: 'Tanks',
        pluginKey: null,
        editedManually: false,
        messageId: null,
        position: 3,
      },
      { ...raidRow('minderel', false), position: 5 },
    );
    await service.saveRaidAssignments(EVENT, [planned('minderel'), planned('kathris')], false);
    assert.deepEqual(
      [...rows].sort((a, b) => a.position - b.position).map((row) => [row.id, row.position]),
      [
        ['minderel', 2],
        ['by-hand', 3],
        ['kathris', 5],
      ],
    );
  });

  /** A boss whose assignment asks for Forever's Council of Thorns map. */
  const withMap = (name: string) => ({
    ...planned(name),
    maps: [
      {
        image: 'council-of-thorns.png',
        spots: [{ x: 985, y: 555, names: ['Shivan Darkwhisp'], align: 'right' as const }],
      },
    ],
  });

  it('draws the map a boss asked for the first time it writes the assignment', async () => {
    await service.saveRaidAssignments(EVENT, [withMap('thorns')], false, 1, 'Forever');
    assert.equal(images.length, 1);
    assert.equal(images[0].generated, true);
    assert.ok(images[0].size > 1000, 'the drawn map should have something in it');
  });

  it('leaves the picture it drew before alone, and the officer’s own images with it', async () => {
    const previous = raidRow('thorns', false);
    const before: Image[] = [
      { id: 'aaaaaaaa-0000-4000-8000-000000000000', assignmentId: 'thorns', generated: true },
      { id: 'bbbbbbbb-0000-4000-8000-000000000000', assignmentId: 'thorns', generated: false },
    ].map((image) => ({ ...image, size: 10 }));
    images.push(...before);
    previous.images = before.map(({ id, generated }) => ({ id, generated }));
    rows.push(previous);
    await service.saveRaidAssignments(EVENT, [withMap('thorns')], false, 1, 'Forever');
    // Nothing drawn again, nothing removed: both are still on the assignment.
    assert.deepEqual(
      images.map((image) => [image.id, image.assignmentId]),
      before.map((image) => [image.id, 'thorns']),
    );
  });

  it('drops the picture when the boss no longer asks for a map', async () => {
    const previous = raidRow('thorns', false);
    images.push({
      id: 'aaaaaaaa-0000-4000-8000-000000000000',
      assignmentId: 'thorns',
      generated: true,
      size: 10,
    });
    previous.images = [{ id: 'aaaaaaaa-0000-4000-8000-000000000000', generated: true }];
    rows.push(previous);
    await service.saveRaidAssignments(EVENT, [planned('thorns')], false, 1, 'Forever');
    assert.deepEqual(images, []);
  });

  // Which is how a new picture is asked for: take the old one off and run Autosort again.
  it('draws one for an assignment that has no picture on it', async () => {
    rows.push(raidRow('thorns', false));
    await service.saveRaidAssignments(EVENT, [withMap('thorns')], false, 1, 'Forever');
    assert.equal(images.length, 1);
  });

  it('draws nothing when the event’s guild is on a version without that map', async () => {
    await service.saveRaidAssignments(EVENT, [withMap('thorns')], false, 1, 'Nowhere');
    assert.deepEqual(images, []);
  });

  it('overwrites those edited by hand when asked to', async () => {
    rows.push(raidRow('bandalar', true));
    const result = await service.saveRaidAssignments(EVENT, [planned('bandalar')], true);
    assert.deepEqual(result, { written: 1, kept: [], removed: 0 });
    assert.equal(rows[0].title, 'Tanks for bandalar');
    assert.equal(rows[0].editedManually, false);
  });

  it('leaves out anyone in a group the raid size doesn’t have (group 5 of a 20-man raid)', async () => {
    const entry = (id: string, characterClass: string, role: string) => ({
      id,
      discordName: id,
      role,
      character: {
        firstName: id,
        lastName: 'Test',
        class: characterClass,
        roles: [role],
        // The guild gave it none of its own, so it plays its own roles here.
        guilds: [],
      },
    });
    const raid = (raidSize: number) =>
      ({
        ...EVENT,
        kind: 'CHARACTERS',
        raidSize,
        location: 'Hyjal Summit',
        title: 'Raid night',
        entries: [
          entry('hunter', 'Hunter', 'RANGED_DPS'),
          entry('priest', 'Priest', 'HEALER'),
          entry('mage', 'Mage', 'RANGED_DPS'),
        ],
      }) as unknown as EventRow;
    let planned: PlannedAssignment[] = [];
    service.saveRaidAssignments = (_event, assignments) => {
      planned = [...assignments];
      return Promise.resolve({ written: assignments.length, kept: [], removed: 0 });
    };
    const placements = [
      { entryId: 'hunter', group: 1, slot: 0 },
      { entryId: 'priest', group: 1, slot: 1 },
      // The only one who removes curses, in group 5 (from before groups followed the size).
      { entryId: 'mage', group: 5, slot: 0 },
    ];
    const named = () => planned.flatMap((a) => a.lines.flatMap((line) => line.entryIds));

    const twenty = await service.runRaidAssignments(raid(20), 'Forever', placements, false);
    // Old Gloomlurker's spotter is in group 1.
    assert.ok(named().includes('hunter'));
    assert.ok(!named().includes('mage'));
    assert.ok(!planned.some((a) => a.lines.some((line) => /group.*5/.test(line.task))));
    assert.ok(twenty.notes.some((note) => /Nobody in the groups removes .*curse/.test(note)));

    // In a 40-man raid, group 5 is in it.
    await service.runRaidAssignments(raid(40), 'Forever', placements, false);
    assert.ok(named().includes('mage'));
  });

  describe('the Totems assignment, written with them', () => {
    const shamanRaid = (shamans: number) =>
      ({
        ...EVENT,
        kind: 'CHARACTERS',
        raidSize: 20,
        location: 'Somewhere',
        title: 'Raid night',
        entries: Array.from({ length: shamans }, (_, i) => ({
          id: `shaman${i + 1}`,
          discordName: `shaman${i + 1}`,
          role: 'HEALER',
          character: {
            firstName: `S${i + 1}`,
            lastName: 'Test',
            class: 'Shaman',
            roles: [],
            guilds: [],
          },
        })),
      }) as unknown as EventRow;
    const placed = (shamans: number) =>
      Array.from({ length: shamans }, (_, i) => ({ entryId: `shaman${i + 1}`, group: 1, slot: i }));

    it('writes Totems, the Square marker, under the owned key, and says how many have a shaman', async () => {
      const result = await service.runRaidAssignments(shamanRaid(2), 'Forever', placed(2), false);
      assert.deepEqual(result.totems, { assigned: 3, missing: [] });
      const totems = rows.find((row) => row.pluginKey === 'autosort-buffs') as Row & {
        marker?: string;
        lines?: { task: string }[];
      };
      assert.equal(totems.title, 'Totems');
      assert.equal(totems.marker, 'SQUARE');
      assert.deepEqual(
        totems.lines?.map((line) => line.task),
        ['Windfury Totem', 'Strength of Earth Totem', 'Nature Resistance Totem'],
      );
    });

    it('keeps one edited by hand unless asked, and removes it when no shaman is left', async () => {
      await service.runRaidAssignments(shamanRaid(1), 'Forever', placed(1), false);
      rows[0].editedManually = true;
      const kept = await service.runRaidAssignments(shamanRaid(2), 'Forever', placed(2), false);
      assert.deepEqual(kept.kept, ['Totems']);
      rows[0].editedManually = false;
      rows[0].messageId = 'posted';
      // Editing a posted one re-posts it, which this test doesn't follow: take it down first.
      await service.runRaidAssignments(shamanRaid(0), 'Forever', [], false);
      assert.equal(
        rows.some((row) => row.pluginKey === 'autosort-buffs'),
        false,
      );
      assert.deepEqual(deletedMessages, ['posted']);
    });

    it('writes each team’s own in a split event, from its own shamans only', async () => {
      const split = { ...shamanRaid(3), teams: [{ number: 2 }] } as unknown as EventRow;
      // shaman1 and shaman2 in team 1; shaman3 alone in team 2.
      const placements = [
        { entryId: 'shaman1', team: 1, group: 1, slot: 0 },
        { entryId: 'shaman2', team: 1, group: 1, slot: 1 },
        { entryId: 'shaman3', team: 2, group: 1, slot: 0 },
      ];
      await service.runRaidAssignments(split, 'Forever', placements, false, 1);
      const two = await service.runRaidAssignments(split, 'Forever', placements, false, 2);
      const totems = rows.filter((row) => row.pluginKey === 'autosort-buffs') as (Row & {
        team: number;
        lines: { entryIds: string[] }[];
      })[];
      assert.deepEqual(
        totems.map((row) => [row.team, [...new Set(row.lines.flatMap((l) => l.entryIds))]]),
        [
          [1, ['shaman1', 'shaman2']],
          [2, ['shaman3']],
        ],
      );
      // One shaman can drop two of the three (two are Air).
      assert.deepEqual(two.totems, { assigned: 2, missing: ['Nature Resistance Totem'] });
    });
  });
});
