import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { PrismaService } from '../database/prisma.service';
import type { RealtimeService } from '../realtime/realtime.service';
import { SignupEntriesService } from './signup-entries.service';
import type { EventRow, SignupEventsService } from './signup-events.service';

const entry = (id: string, status = 'CONFIRMED') => ({
  id,
  discordUserId: `player-${id}`,
  discordName: `Player ${id}`,
  status,
  assist: false,
  groupNumber: null,
  groupSlot: null,
  team: 1,
});

describe('saving the raid setup’s leader', () => {
  let events: unknown[];
  let service: SignupEntriesService;
  const event = (leaderDiscordUserId: string | null = null) =>
    ({
      id: 'event-1',
      guildId: 'guild-1',
      kind: 'CHARACTERS',
      raidSize: 10,
      createdByDiscordId: 'creator',
      leaderDiscordUserId,
      masterLooterDiscordUserId: null,
      teams: [],
      raids: [],
      entries: [entry('a'), entry('b', 'ABSENT')],
    }) as unknown as EventRow;
  const placements = [{ entryId: 'a', team: 1, group: 1, slot: 0 }];

  beforeEach(() => {
    events = [];
    const prisma = {
      signupEvent: {
        update: async ({ data }: { data: unknown }) => {
          events.push(data);
        },
      },
      signupEntry: { update: async () => undefined, updateMany: async () => undefined },
      $transaction: (all: Promise<unknown>[]) => Promise.all(all),
    } as unknown as PrismaService;
    service = new SignupEntriesService(
      prisma,
      { refresh: () => undefined } as unknown as SignupEventsService,
      { publish: () => undefined } as unknown as RealtimeService,
    );
  });

  it('keeps the event’s creator, who isn’t signed up', async () => {
    await service.savePlacements(event(), placements, { leaderDiscordUserId: 'creator' });
    assert.deepEqual(events, [{ leaderDiscordUserId: 'creator' }]);
  });

  it('keeps a leader who left or became absent since they were picked', async () => {
    for (const leader of ['gone', 'player-b']) {
      await service.savePlacements(event(leader), placements, { leaderDiscordUserId: leader });
    }
    assert.deepEqual(events, [
      { leaderDiscordUserId: 'gone' },
      { leaderDiscordUserId: 'player-b' },
    ]);
  });

  it('takes someone signed up as the new leader', async () => {
    await service.savePlacements(event(), placements, { leaderDiscordUserId: 'player-a' });
    assert.deepEqual(events, [{ leaderDiscordUserId: 'player-a' }]);
  });

  it('refuses a new leader who isn’t signed up, or is absent', async () => {
    for (const leader of ['someone-else', 'player-b']) {
      await assert.rejects(
        service.savePlacements(event(), placements, { leaderDiscordUserId: leader }),
        /The leader isn’t signed up/,
      );
    }
    assert.deepEqual(events, []);
  });

  it('still refuses a master looter who isn’t signed up', async () => {
    await assert.rejects(
      service.savePlacements(event(), placements, { masterLooterDiscordUserId: 'creator' }),
      /The master looter isn’t signed up/,
    );
  });
});
