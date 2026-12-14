import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import { criteriaOf } from './signup-criteria';
import type { EventRow, SignupGuild } from './signup-events.service';
import { SignupRemindersService } from './signup-reminders.service';

const GUILD = {
  id: 'guild-1',
  servers: [{ discordId: 'main-server', isMain: true }],
} as unknown as SignupGuild;

const MAIN = { id: 'flag-main', name: 'Main' };
const ALT = { id: 'flag-alt', name: 'Alt' };

/** Discord ids to their characters in the guild: [first name, level, flags]. */
const PLAYERS: Record<string, [string, number, string[]][]> = {
  ann: [
    ['Ann', 60, [MAIN.id]],
    ['Annalt', 60, [ALT.id]],
  ],
  bob: [['Bob', 60, [ALT.id]]],
  cid: [['Cid', 40, [MAIN.id]]],
  dee: [['Dee', 60, [MAIN.id]]],
};

function service() {
  const prisma = {
    guildRoleMapping: { findUnique: () => Promise.resolve({ discordRoleId: 'raider' }) },
    player: {
      findMany: () =>
        Promise.resolve(
          Object.entries(PLAYERS).map(([discordUserId, characters]) => ({
            discordUserId,
            discordDisplayName: discordUserId,
            discordUsername: discordUserId,
            characters: characters.map(([firstName, level, flags]) => ({
              firstName,
              lastName: '',
              level,
              attributes: flags.map((attributeId) => ({ attributeId })),
            })),
          })),
        ),
    },
    signupContact: { findMany: () => Promise.resolve([]) },
  };
  const discord = {
    // Everyone with characters, and eve with none, who holds the Raider role.
    listGuildMembers: () =>
      Promise.resolve(
        [...Object.keys(PLAYERS), 'eve'].map((id) => ({
          id,
          name: id,
          roles: id === 'eve' ? ['raider'] : [],
          bot: false,
        })),
      ),
  };
  return new SignupRemindersService(
    prisma as unknown as PrismaService,
    discord as unknown as DiscordBotService,
  );
}

const event = (kind: 'CHARACTERS' | 'MEMBERS', answered: string[] = []) =>
  ({
    id: 'event-1',
    kind,
    entries: answered.map((discordUserId) => ({ discordUserId })),
  }) as unknown as EventRow;

const byId = (people: { discordUserId: string; eligible: string[] }[]) =>
  Object.fromEntries(people.map((person) => [person.discordUserId, person.eligible]));

describe('SignupRemindersService.missing', () => {
  it("names each person's characters that meet the event's flags and level", async () => {
    const criteria = criteriaOf({ minLevel: 60, allowedAttributeIds: [MAIN.id] }, [ALT, MAIN]);
    const { people } = await service().missing(GUILD, event('CHARACTERS'), criteria);
    assert.deepEqual(byId(people), { ann: ['Ann'], bob: [], cid: [], dee: ['Dee'], eve: [] });
    // Every character is still there, eligible or not.
    assert.deepEqual(people.find((person) => person.discordUserId === 'ann')?.characters, [
      'Ann',
      'Annalt',
    ]);
  });

  it('lists who could sign up first, then anyone with a character, then the rest', async () => {
    const criteria = criteriaOf({ minLevel: null, allowedAttributeIds: [MAIN.id] }, [ALT, MAIN]);
    const { people } = await service().missing(GUILD, event('CHARACTERS'), criteria);
    assert.deepEqual(
      people.map((person) => person.discordUserId),
      ['ann', 'cid', 'dee', 'bob', 'eve'],
    );
  });

  it('counts every character when the event asks for nothing', async () => {
    const criteria = criteriaOf({ minLevel: null, allowedAttributeIds: [] });
    const { people } = await service().missing(GUILD, event('CHARACTERS'), criteria);
    assert.deepEqual(byId(people), {
      ann: ['Ann', 'Annalt'],
      bob: ['Bob'],
      cid: ['Cid'],
      dee: ['Dee'],
      eve: [],
    });
  });

  it('leaves out who answered, and has no eligible characters on a members event', async () => {
    const criteria = criteriaOf({ minLevel: null, allowedAttributeIds: [] });
    const { people } = await service().missing(GUILD, event('MEMBERS', ['bob']), criteria);
    assert.deepEqual(byId(people), { ann: [], cid: [], dee: [], eve: [] });
    assert.equal(people.find((person) => person.discordUserId === 'eve')?.isRaider, true);
  });
});
