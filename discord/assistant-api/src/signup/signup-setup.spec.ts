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

const entry = (
  id: string,
  name: string,
  status = 'AVAILABLE',
  place: { team: number; groupNumber: number | null; groupSlot: number | null } = {
    team: 1,
    groupNumber: null,
    groupSlot: null,
  },
) => ({
  id,
  discordUserId: `player-${id}`,
  discordName: name,
  status,
  ...place,
  character: { firstName: name, lastName: '' },
});

describe('saving the raid setup as a user (the MCP tool)', () => {
  let viewer: SignupViewer;
  let event: {
    id: string;
    title: string;
    location: string;
    createdByDiscordId: string;
    archivedAt: Date | null;
    setupMessageId: string | null;
    setupMentions: boolean;
    setupShowsBench: boolean;
    leaderDiscordUserId: string | null;
    masterLooterDiscordUserId: string | null;
    serverId: string;
    channelId: string;
    entries: ReturnType<typeof entry>[];
    teams: { raid?: number; number: number; setupMessageId: string | null }[];
    raids?: { number: number; location: string; places: unknown[]; setupMessageId: null }[];
  };
  let saved: Placement[][];
  let service: SignupUserEventsService;

  beforeEach(() => {
    viewer = { discordId: 'd1', isOfficer: true, isEventCreator: false };
    event = {
      id: EVENT,
      title: 'Sunday Raid',
      location: 'Onyxia’s Lair',
      createdByDiscordId: 'someone-else',
      archivedAt: null,
      setupMessageId: null,
      setupMentions: false,
      setupShowsBench: false,
      leaderDiscordUserId: null,
      masterLooterDiscordUserId: null,
      serverId: 's1',
      channelId: 'c1',
      teams: [],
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
        { entryId: 'a', team: 1, group: 1, slot: 0 },
        { entryId: 'b', team: 1, group: 1, slot: 1 },
        { entryId: 'c', team: 1, group: 3, slot: 0 },
      ],
    ]);
    assert.deepEqual(result, {
      raid: 1,
      team: 1,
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

  it('saves one team of a split event, keeping the other team’s places but whoever moves', async () => {
    event.teams = [{ number: 2, setupMessageId: null }];
    // Team 1 has Zoe and Tearyn; Darkshivan moves to team 2 from team 1.
    event.entries[0] = entry('a', 'Zoe', 'AVAILABLE', { team: 1, groupNumber: 1, groupSlot: 0 });
    event.entries[1] = entry('b', 'Tearyn', 'AVAILABLE', { team: 1, groupNumber: 1, groupSlot: 1 });
    event.entries[2] = entry('c', 'Darkshivan', 'AVAILABLE', {
      team: 1,
      groupNumber: 2,
      groupSlot: 0,
    });
    const result = await service.saveSetup(user, GUILD, EVENT, [['c']], false, 2);
    assert.deepEqual(saved, [
      [
        { entryId: 'a', team: 1, group: 1, slot: 0 },
        { entryId: 'b', team: 1, group: 1, slot: 1 },
        { entryId: 'c', team: 2, group: 1, slot: 0 },
      ],
    ]);
    assert.deepEqual(result.bench, ['Bench']);
    await assert.rejects(service.saveSetup(user, GUILD, EVENT, [['c']], false, 3), /2 team/);
  });

  it('saves one raid of an event with several, from who is in that one’s groups', async () => {
    event.entries[0] = entry('a', 'Zoe', 'AVAILABLE', { team: 1, groupNumber: 1, groupSlot: 0 });
    event.raids = [
      {
        number: 2,
        location: 'Barrow Deeps',
        setupMessageId: null,
        places: [{ entryId: 'b', team: 2, groupNumber: 1, groupSlot: 0 }],
      },
    ];
    event.teams = [{ raid: 2, number: 2, setupMessageId: null }];
    const result = await service.saveSetup(user, GUILD, EVENT, [['a', 'c']], false, 1, 2);
    // Zoe is in the first raid's groups too; Tearyn keeps their place in the other team.
    assert.deepEqual(saved, [
      [
        { entryId: 'b', team: 2, group: 1, slot: 0 },
        { entryId: 'a', team: 1, group: 1, slot: 0 },
        { entryId: 'c', team: 1, group: 1, slot: 1 },
      ],
    ]);
    assert.deepEqual([result.raid, result.team, result.bench], [2, 1, ['Bench']]);
    // The first raid isn't split.
    await assert.rejects(service.saveSetup(user, GUILD, EVENT, [['a']], false, 2, 1), /1 team/);
    await assert.rejects(
      service.saveSetup(user, GUILD, EVENT, [['a']], false, 1, 3),
      /no longer in the event/,
    );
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
