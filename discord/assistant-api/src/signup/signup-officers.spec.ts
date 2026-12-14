import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GuildAccessService } from '../auth/guild-access.service';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import { SignupAccessService } from './signup-access.service';
import type { SignupGuild } from './signup-events.service';

const GUILD = {
  id: 'guild-1',
  officerRoleId: 'officer',
  servers: [
    { discordId: 'alt-server', isMain: false },
    { discordId: 'main-server', isMain: true },
  ],
} as unknown as SignupGuild;

const ROLES: Record<string, string[]> = {
  ann: ['officer', 'raider'],
  bob: ['raider'],
  cid: ['officer'],
};

function service(canList: boolean) {
  const calls: string[] = [];
  const discord = {
    listGuildMembers: (serverId: string) => {
      calls.push(`list ${serverId}`);
      if (!canList) return Promise.reject(new Error('Missing Access'));
      return Promise.resolve(
        Object.entries(ROLES).map(([id, roles]) => ({ id, name: id, roles, bot: false })),
      );
    },
    fetchMemberRoles: (serverId: string, id: string) => {
      calls.push(`roles ${serverId} ${id}`);
      return Promise.resolve(ROLES[id] ?? []);
    },
  };
  return {
    calls,
    access: new SignupAccessService(
      {} as PrismaService,
      {} as GuildAccessService,
      discord as unknown as DiscordBotService,
    ),
  };
}

describe('which sign-ups are Officers (Autosort places them first)', () => {
  it('reads the main server’s member list once', async () => {
    const { access, calls } = service(true);
    const officers = await access.officersAmong(GUILD, ['ann', 'bob', 'cid', 'dan']);
    assert.deepEqual([...officers].sort(), ['ann', 'cid']);
    assert.deepEqual(calls, ['list main-server']);
  });

  it('without the member list, asks for each person’s roles', async () => {
    const { access, calls } = service(false);
    const officers = await access.officersAmong(GUILD, ['ann', 'bob']);
    assert.deepEqual([...officers], ['ann']);
    assert.deepEqual(calls, ['list main-server', 'roles main-server ann', 'roles main-server bob']);
  });

  it('nobody, for a guild with no Officer role', async () => {
    const { access, calls } = service(true);
    const officers = await access.officersAmong({ ...GUILD, officerRoleId: null }, ['ann']);
    assert.equal(officers.size, 0);
    assert.deepEqual(calls, []);
  });
});
