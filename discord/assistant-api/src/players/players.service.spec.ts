import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DiscordOAuthService } from '../auth/discord-oauth.service';
import type { PrismaService } from '../database/prisma.service';
import { PlayersService } from './players.service';

describe('PlayersService', () => {
  it('reads only the players of the requested guild', async () => {
    let where: unknown;
    const prisma = {
      player: {
        findMany: async (args: { where: unknown }) => {
          where = args.where;
          return [];
        },
      },
    } as unknown as PrismaService;
    await new PlayersService(prisma, {} as DiscordOAuthService).findForGuild('guild-a');
    assert.deepEqual(where, {
      characters: { some: { guilds: { some: { guildId: 'guild-a' } } } },
    });
  });

  it('flattens the guild membership into mainSpec, null when the guild has set none', async () => {
    const prisma = {
      player: {
        findMany: async () => [
          {
            id: 'p1',
            discordUserId: '1',
            discordUsername: 'ana',
            discordDisplayName: 'Ana',
            characters: [
              { id: 'c1', roles: ['TANK', 'MELEE_DPS'], guilds: [{ mainSpec: 'TANK' }] },
              { id: 'c2', roles: ['HEALER'], guilds: [{ mainSpec: null }] },
              // Its roles no longer cover the stored spec (the armory sync can write roles
              // straight to the row): read as none, not as a spec it cannot play.
              { id: 'c3', roles: ['HEALER'], guilds: [{ mainSpec: 'TANK' }] },
            ],
          },
        ],
      },
    } as unknown as PrismaService;
    const players = await new PlayersService(prisma, {} as DiscordOAuthService).findForGuild('g1');
    assert.deepEqual(
      players[0].characters.map(({ id, mainSpec }) => ({ id, mainSpec })),
      [
        { id: 'c1', mainSpec: 'TANK' },
        { id: 'c2', mainSpec: null },
        { id: 'c3', mainSpec: null },
      ],
    );
    // The membership itself is not part of the roster row.
    assert.equal('guilds' in players[0].characters[0], false);
  });

  it("asks for this guild's membership only, so another guild's main spec is never read", async () => {
    let select: { characters: { select: Record<string, unknown> } } | undefined;
    const prisma = {
      player: {
        findMany: async (args: { select: typeof select }) => {
          select = args.select;
          return [];
        },
      },
    } as unknown as PrismaService;
    await new PlayersService(prisma, {} as DiscordOAuthService).findForGuild('guild-a');
    assert.deepEqual(select?.characters.select.guilds, {
      where: { guildId: 'guild-a' },
      select: { mainSpec: true },
    });
  });
});
