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

  it('flattens the guild membership into roles and mainSpec, and verifiedAt into verified', async () => {
    const prisma = {
      player: {
        findMany: async () => [
          {
            id: 'p1',
            discordUserId: '1',
            discordUsername: 'ana',
            discordDisplayName: 'Ana',
            characters: [
              {
                id: 'c1',
                roles: ['TANK', 'MELEE_DPS'],
                verifiedAt: null,
                guilds: [{ roles: [], mainSpec: 'TANK' }],
              },
              // Plays one role, so that is its main spec although no one has said.
              {
                id: 'c2',
                roles: ['HEALER'],
                verifiedAt: new Date(),
                guilds: [{ roles: [], mainSpec: null }],
              },
              // Nobody has said, and it plays several: none.
              {
                id: 'c3',
                roles: ['TANK', 'HEALER'],
                verifiedAt: null,
                guilds: [{ roles: [], mainSpec: null }],
              },
              // Its roles no longer cover the stored spec (the armory sync can write roles
              // straight to the row): read as none, not as a spec it cannot play.
              {
                id: 'c4',
                roles: ['HEALER', 'RANGED_DPS'],
                verifiedAt: null,
                guilds: [{ roles: [], mainSpec: 'TANK' }],
              },
              // This guild plays it as a healer only; its main spec here is one of THOSE roles,
              // so the tank spec it has elsewhere is not read.
              {
                id: 'c5',
                roles: ['TANK', 'HEALER'],
                verifiedAt: null,
                guilds: [{ roles: ['HEALER'], mainSpec: 'TANK' }],
              },
            ],
          },
        ],
      },
    } as unknown as PrismaService;
    const players = await new PlayersService(prisma, {} as DiscordOAuthService).findForGuild('g1');
    assert.deepEqual(
      players[0].characters.map(({ id, roles, mainSpec, verified }) => ({
        id,
        roles,
        mainSpec,
        verified,
      })),
      [
        { id: 'c1', roles: ['TANK', 'MELEE_DPS'], mainSpec: 'TANK', verified: false },
        { id: 'c2', roles: ['HEALER'], mainSpec: 'HEALER', verified: true },
        { id: 'c3', roles: ['TANK', 'HEALER'], mainSpec: null, verified: false },
        { id: 'c4', roles: ['HEALER', 'RANGED_DPS'], mainSpec: null, verified: false },
        // Read as the healer this guild plays it as: one role, so that is its main spec here.
        { id: 'c5', roles: ['HEALER'], mainSpec: 'HEALER', verified: false },
      ],
    );
    // Neither the membership nor the raw verifiedAt is part of the roster row.
    assert.equal('verifiedAt' in players[0].characters[0], false);
    // The membership itself is not part of the roster row.
    assert.equal('guilds' in players[0].characters[0], false);
  });

  it("asks for this guild's membership only, so another guild's roles are never read", async () => {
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
      select: { roles: true, mainSpec: true },
    });
  });
});
