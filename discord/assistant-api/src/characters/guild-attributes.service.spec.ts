import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import type { RealtimeService } from '../realtime/realtime.service';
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
