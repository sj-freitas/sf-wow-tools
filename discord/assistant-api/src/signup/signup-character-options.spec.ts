import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PrismaService } from '../database/prisma.service';
import type { RealtimeService } from '../realtime/realtime.service';
import { SignupEntriesService } from './signup-entries.service';
import type { SignupEventsService, SignupGuild } from './signup-events.service';

const GUILD = {
  id: 'g1',
  gameVersion: 'Forever',
  region: 'EU',
  realm: 'RP',
  faction: 'ALLIANCE',
} as unknown as SignupGuild;

/** A fake over the characters a person has on the guild's server. */
const serviceFor = (characters: unknown[]) => {
  let asked: any;
  const prisma = {
    character: {
      findMany: async (args: any) => {
        asked = args;
        return characters;
      },
    },
  } as unknown as PrismaService;
  const service = new SignupEntriesService(
    prisma,
    {} as unknown as SignupEventsService,
    { publish: () => undefined } as unknown as RealtimeService,
  );
  return { service, asked: () => asked };
};

/** `guilds`: the one membership of the guild being signed up for, or none when it isn't in it. */
const character = (firstName: string, roles: string[], guilds: unknown[]) => ({
  id: firstName.toLowerCase(),
  firstName,
  lastName: '',
  class: 'Druid',
  roles,
  level: 60,
  attributes: [],
  guilds,
});

describe('the characters someone can sign up with', () => {
  it('asks the guild’s membership for the roles and main spec it holds', async () => {
    const { service, asked } = serviceFor([]);
    await service.characterOptions(GUILD, 'u1', null);
    assert.deepEqual(asked().select.guilds, {
      where: { guildId: 'g1' },
      select: { id: true, roles: true, mainSpec: true },
    });
  });

  it('offers the roles this guild plays it as, and the main spec among those', async () => {
    const { service } = serviceFor([
      character('Aela', ['TANK', 'HEALER'], [{ id: 'm1', roles: ['HEALER'], mainSpec: 'HEALER' }]),
    ]);
    const [option] = await service.characterOptions(GUILD, 'u1', null);
    assert.deepEqual(option.roles, ['HEALER']);
    assert.equal(option.mainSpec, 'HEALER');
  });

  it('falls back to the character’s own where this guild has said nothing', async () => {
    const { service } = serviceFor([
      character('Brann', ['TANK', 'HEALER'], [{ id: 'm1', roles: [], mainSpec: 'TANK' }]),
    ]);
    const [option] = await service.characterOptions(GUILD, 'u1', null);
    assert.deepEqual(option.roles, ['TANK', 'HEALER']);
    assert.equal(option.mainSpec, 'TANK');
  });

  it('gives a character on the server but in no guild its own roles and no main spec', async () => {
    const { service } = serviceFor([character('Cael', ['RANGED_DPS', 'HEALER'], [])]);
    const [option] = await service.characterOptions(GUILD, 'u1', null);
    assert.deepEqual(option.roles, ['RANGED_DPS', 'HEALER']);
    assert.equal(option.mainSpec, null);
    assert.equal(option.inGuild, false);
  });
});
