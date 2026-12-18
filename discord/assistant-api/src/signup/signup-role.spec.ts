import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Role } from '@prisma/client';
import type { PrismaService } from '../database/prisma.service';
import type { RealtimeService } from '../realtime/realtime.service';
import { SignupEntriesService } from './signup-entries.service';
import type { EventRow, SignupEventsService } from './signup-events.service';

/**
 * `roles` are the character's own, `inGuild` the ones this event's guild gave it (left out: none,
 * so the guild plays it as the character's own).
 */
const entry = (id: string, role: Role | null, roles: Role[] | null, inGuild: Role[] = []) => ({
  id,
  discordUserId: `player-${id}`,
  discordName: `Player ${id}`,
  role,
  character:
    roles === null
      ? null
      : {
          firstName: `Char${id}`,
          lastName: '',
          roles,
          guilds: [{ guildId: 'guild-1', roles: inGuild }],
        },
});

describe('switching a sign-up’s role from the raid setup', () => {
  let updates: { where: unknown; data: unknown }[];
  let refreshed: string[];
  let published: string[];
  let service: SignupEntriesService;
  const event = {
    id: 'event-1',
    guildId: 'guild-1',
    entries: [
      entry('a', 'MELEE_DPS', ['MELEE_DPS', 'TANK']),
      entry('b', 'RANGED_DPS', []),
      entry('c', null, null),
      // This guild plays it as a healer only, whatever else the character itself can do.
      entry('d', 'HEALER', ['MELEE_DPS', 'TANK', 'HEALER'], ['HEALER']),
    ],
  } as unknown as EventRow;

  beforeEach(() => {
    updates = [];
    refreshed = [];
    published = [];
    const prisma = {
      signupEntry: {
        update: async (args: { where: unknown; data: unknown }) => {
          updates.push(args);
        },
      },
    } as unknown as PrismaService;
    const events = {
      refresh: (id: string) => refreshed.push(id),
    } as unknown as SignupEventsService;
    const realtime = {
      publish: (_guildId: string, topic: string) => published.push(topic),
    } as unknown as RealtimeService;
    service = new SignupEntriesService(prisma, events, realtime);
  });

  it('switches to a role the character plays, and refreshes the post and open pages', async () => {
    await service.setRole(event, 'a', 'TANK');
    assert.deepEqual(updates, [{ where: { id: 'a' }, data: { role: 'TANK' } }]);
    assert.deepEqual(refreshed, ['event-1']);
    assert.deepEqual(published, ['signup']);
  });

  it('refuses a role the character doesn’t play', async () => {
    await assert.rejects(service.setRole(event, 'a', 'HEALER'), /Chara does not play that role/);
    assert.deepEqual(updates, []);
  });

  it('takes any role when the character’s roles aren’t known', async () => {
    await service.setRole(event, 'b', 'HEALER');
    assert.deepEqual(updates, [{ where: { id: 'b' }, data: { role: 'HEALER' } }]);
  });

  it('goes by the roles this guild gave it, not the character’s own', async () => {
    await assert.rejects(service.setRole(event, 'd', 'TANK'), /Chard does not play that role/);
    assert.deepEqual(updates, []);
  });

  it('changes nothing when the role is the same', async () => {
    await service.setRole(event, 'a', 'MELEE_DPS');
    assert.deepEqual(updates, []);
    assert.deepEqual(refreshed, []);
  });

  it('refuses a sign-up without a character, or one that is gone', async () => {
    await assert.rejects(service.setRole(event, 'c', 'TANK'), /without a character/);
    await assert.rejects(service.setRole(event, 'zzz', 'TANK'), /no longer exists/);
    assert.deepEqual(updates, []);
  });
});
