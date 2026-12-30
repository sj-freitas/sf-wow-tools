import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import type { RealtimeService } from '../realtime/realtime.service';
import type { CharacterLogService } from './character-log.service';
import { GuildAttributesService } from './guild-attributes.service';

const GUILD = '0b6f3c2e-5d4a-4f1b-9c8d-7e6f5a4b3c2d';
const PUG = '8b732a69-24f9-4cde-854b-73e449ad7ce3';

describe('GuildAttributesService: hidden attributes', () => {
  let created: Record<string, unknown>[];
  let updated: Record<string, unknown>[];
  let published: string[];
  let service: GuildAttributesService;

  beforeEach(() => {
    created = [];
    updated = [];
    published = [];
    const prisma = {
      guildAttribute: {
        findMany: () =>
          Promise.resolve([
            {
              id: PUG,
              name: 'PuG',
              color: 'teal',
              hidden: true,
              characters: [{ characterId: 'c1' }],
            },
            { id: 'a2', name: 'Switcher', color: 'blue', hidden: false, characters: [] },
          ]),
        findFirst: ({ where }: { where: { id: string } }) =>
          Promise.resolve(where.id === PUG ? { id: PUG } : null),
        create: ({ data }: { data: Record<string, unknown> }) => (
          created.push(data),
          Promise.resolve(data)
        ),
        update: ({ data }: { data: Record<string, unknown> }) => (
          updated.push(data),
          Promise.resolve(data)
        ),
      },
    } as unknown as PrismaService;
    const realtime = {
      publish: (_guildId: string, topic: string) => published.push(topic),
    } as unknown as RealtimeService;
    service = new GuildAttributesService(prisma, realtime);
  });

  it('says which attributes are hidden', async () => {
    const list = await service.list(GUILD);
    assert.deepEqual(
      list.map(({ name, hidden }) => ({ name, hidden })),
      [
        { name: 'PuG', hidden: true },
        { name: 'Switcher', hidden: false },
      ],
    );
  });

  it('creates an attribute shown unless it is asked to be hidden', async () => {
    await service.create(GUILD, { name: 'Switcher', color: 'blue' });
    await service.create(GUILD, { name: 'PuG', color: 'teal', hidden: true });
    assert.deepEqual(
      created.map(({ name, hidden }) => ({ name, hidden })),
      [
        { name: 'Switcher', hidden: false },
        { name: 'PuG', hidden: true },
      ],
    );
    assert.deepEqual(published, ['characters', 'characters']);
  });

  it('hides or shows an attribute without touching its name or colour', async () => {
    await service.update(GUILD, PUG, { hidden: true });
    await service.update(GUILD, PUG, { hidden: false });
    assert.deepEqual(updated, [{ hidden: true }, { hidden: false }]);
  });

  it('takes only on or off for hidden', async () => {
    await assert.rejects(
      service.create(GUILD, { name: 'PuG', color: 'teal', hidden: 'yes' }),
      BadRequestException,
    );
    await assert.rejects(service.update(GUILD, PUG, { hidden: 1 }), BadRequestException);
    assert.deepEqual(created, []);
    assert.deepEqual(updated, []);
  });
});

describe('GuildAttributesService: labels given on join', () => {
  let given: { data: { attributeId: string; characterId: string }[]; skipDuplicates?: boolean }[];
  let published: string[];
  let attributes: { id: string; name: string; givenOnJoin: boolean }[];
  let service: GuildAttributesService;

  beforeEach(() => {
    given = [];
    published = [];
    attributes = [
      { id: PUG, name: 'PuG', givenOnJoin: true },
      { id: 'a2', name: 'Needs a trial', givenOnJoin: true },
      { id: 'a3', name: 'Switcher', givenOnJoin: false },
    ];
    const prisma = {
      guildAttribute: {
        findMany: ({ where }: { where: { givenOnJoin?: boolean } }) =>
          Promise.resolve(
            attributes.filter(
              (attribute) =>
                where.givenOnJoin === undefined || attribute.givenOnJoin === where.givenOnJoin,
            ),
          ),
      },
      characterAttribute: {
        createMany: (args: (typeof given)[number]) => (given.push(args), Promise.resolve({})),
      },
    } as unknown as PrismaService;
    const realtime = {
      publish: (_guildId: string, topic: string) => published.push(topic),
    } as unknown as RealtimeService;
    service = new GuildAttributesService(prisma, realtime);
  });

  it('gives a new character every label marked for it, keeping the ones it has', async () => {
    assert.deepEqual(await service.giveOnJoin(GUILD, 'c1'), ['PuG', 'Needs a trial']);
    assert.deepEqual(given, [
      {
        data: [
          { attributeId: PUG, characterId: 'c1' },
          { attributeId: 'a2', characterId: 'c1' },
        ],
        skipDuplicates: true,
      },
    ]);
    assert.deepEqual(published, ['characters']);
  });

  it('writes nothing when the guild marked none', async () => {
    attributes = [{ id: 'a3', name: 'Switcher', givenOnJoin: false }];
    assert.deepEqual(await service.giveOnJoin(GUILD, 'c1'), []);
    assert.deepEqual([given, published], [[], []]);
  });
});

describe('GuildAttributesService: single changes and the log', () => {
  let did: unknown[];
  let logged: unknown[];
  let service: GuildAttributesService;

  beforeEach(() => {
    did = [];
    logged = [];
    const prisma = {
      guildAttribute: {
        findFirst: () => Promise.resolve({ id: PUG }),
        delete: () =>
          Promise.resolve({
            name: 'PuG',
            characters: [{ characterId: 'c1' }, { characterId: 'c2' }],
          }),
      },
      characterAttribute: {
        deleteMany: ({ where }: { where: { attributeId: { in: string[] } } }) => (
          did.push(['off', where.attributeId.in]),
          Promise.resolve()
        ),
        createMany: ({ data }: { data: { attributeId: string }[] }) => (
          did.push(['on', data[0].attributeId]),
          Promise.resolve()
        ),
      },
    } as unknown as PrismaService;
    service = new GuildAttributesService(
      prisma,
      { publish: () => undefined } as unknown as RealtimeService,
      {
        record: (_guild: string, characterId: string, line: { text: string }, by: string) => (
          logged.push([characterId, line.text, by]),
          Promise.resolve()
        ),
      } as unknown as CharacterLogService,
    );
  });

  it('swaps one tag for another, touching no other', async () => {
    await service.change(GUILD, 'c1', { add: 'rejected', remove: ['applicant'] });
    assert.deepEqual(did, [
      ['off', ['applicant']],
      ['on', 'rejected'],
    ]);
  });

  it('does nothing for a tag the guild has not set', async () => {
    await service.change(GUILD, 'c1', { add: null, remove: [null, undefined] });
    assert.deepEqual(did, []);
  });

  it('tells the log of every character a deleted tag was on', async () => {
    await service.delete(GUILD, PUG, 'Officer Bo');
    assert.deepEqual(logged, [
      ['c1', 'Tag removed: PuG (the tag was deleted)', 'Officer Bo'],
      ['c2', 'Tag removed: PuG (the tag was deleted)', 'Officer Bo'],
    ]);
  });
});
