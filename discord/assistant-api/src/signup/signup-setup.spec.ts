import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { PrismaService } from '../database/prisma.service';
import type { RealtimeService } from '../realtime/realtime.service';
import type { SignupAccessService } from './signup-access.service';
import type { SignupAssignmentsService } from './signup-assignments.service';
import type { SignupEntriesService } from './signup-entries.service';
import type { SignupEventsService } from './signup-events.service';
import type { Placement, SignupViewer } from './signup-rules';
import { SignupUserEventsService } from './signup-user-events.service';

const GUILD = '11111111-1111-4111-8111-111111111111';
const EVENT = '22222222-2222-4222-8222-222222222222';
const user = { id: 'u1', discordId: 'd1', displayName: 'Sam' };

const entry = (id: string, name: string, status = 'AVAILABLE') => ({
  id,
  discordUserId: `player-${id}`,
  discordName: name,
  status,
  character: { firstName: name, lastName: '' },
});

describe('saving the raid setup as a user (the MCP tool)', () => {
  let viewer: SignupViewer;
  let event: {
    id: string;
    createdByDiscordId: string;
    archivedAt: Date | null;
    setupMessageId: string | null;
    serverId: string;
    channelId: string;
    entries: ReturnType<typeof entry>[];
  };
  let saved: Placement[][];
  let service: SignupUserEventsService;

  beforeEach(() => {
    viewer = { discordId: 'd1', isOfficer: true, isEventCreator: false };
    event = {
      id: EVENT,
      createdByDiscordId: 'someone-else',
      archivedAt: null,
      setupMessageId: null,
      serverId: 's1',
      channelId: 'c1',
      entries: [
        entry('a', 'Zoe'),
        entry('b', 'Tearyn'),
        entry('c', 'Darkshivan'),
        entry('d', 'Bench'),
        entry('e', 'Away', 'ABSENT'),
      ],
    };
    saved = [];
    const events = {
      findGuild: async () => ({ id: GUILD }),
      load: async () => event,
    } as unknown as SignupEventsService;
    const access = { forUser: async () => viewer } as unknown as SignupAccessService;
    const entries = {
      savePlacements: async (_event: unknown, placements: Placement[]) => {
        saved.push(placements);
      },
    } as unknown as SignupEntriesService;
    service = new SignupUserEventsService(
      {} as PrismaService,
      {} as RealtimeService,
      access,
      events,
      entries,
      {} as SignupAssignmentsService,
    );
  });

  it('places each group in order, everyone else on the bench, and says who is where', async () => {
    const result = await service.saveSetup(user, GUILD, EVENT, [['a', 'b'], [], ['c']]);
    assert.deepEqual(saved, [
      [
        { entryId: 'a', group: 1, slot: 0 },
        { entryId: 'b', group: 1, slot: 1 },
        { entryId: 'c', group: 3, slot: 0 },
      ],
    ]);
    assert.deepEqual(result, {
      groups: [
        { group: 1, names: ['Zoe', 'Tearyn'] },
        { group: 2, names: [] },
        { group: 3, names: ['Darkshivan'] },
      ],
      bench: ['Bench'],
      setupPostUrl: null,
    });
  });

  it('never edits a setup posted in Discord unless asked to', async () => {
    event.setupMessageId = 'setup-message';
    await assert.rejects(service.saveSetup(user, GUILD, EVENT, [['a']]), /posted in Discord/);
    assert.deepEqual(saved, []);
    const result = await service.saveSetup(user, GUILD, EVENT, [['a']], true);
    assert.equal(saved.length, 1);
    assert.equal(result.setupPostUrl, 'https://discord.com/channels/s1/c1/setup-message');
  });

  it("is for Officers and the event's owner", async () => {
    viewer = { discordId: 'd1', isOfficer: false, isEventCreator: true };
    await assert.rejects(service.saveSetup(user, GUILD, EVENT, [['a']]), /Only Officers/);
    event.createdByDiscordId = 'd1';
    await service.saveSetup(user, GUILD, EVENT, [['a']]);
    assert.equal(saved.length, 1);
  });

  it('refuses an archived event', async () => {
    event.archivedAt = new Date();
    await assert.rejects(service.saveSetup(user, GUILD, EVENT, [['a']]), /archived/);
    assert.deepEqual(saved, []);
  });
});
