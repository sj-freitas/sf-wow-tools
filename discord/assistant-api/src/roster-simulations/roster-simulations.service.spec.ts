import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import {
  parsePlacements,
  placementsOf,
  RosterSimulationsService,
} from './roster-simulations.service';

/** A character of the roster, as the service's own query returns it. */
const character = (
  id: string,
  over: Partial<{
    roles: string[];
    inGuild: string[];
    mainSpec: string | null;
    level: number;
    attributeIds: string[];
    discordUserId: string | null;
  }> = {},
) => ({
  id,
  firstName: id,
  lastName: '',
  class: 'Druid',
  roles: over.roles ?? ['HEALER'],
  level: over.level ?? 60,
  attributes: (over.attributeIds ?? []).map((attributeId) => ({ attributeId })),
  guilds: [{ roles: over.inGuild ?? [], mainSpec: over.mainSpec ?? null }],
  player: over.discordUserId === null ? null : { discordUserId: over.discordUserId ?? `u-${id}` },
});

const MAIN = '11111111-1111-4111-8111-111111111111';
const PUG = '22222222-2222-4222-8222-222222222222';

/** A fake over one guild's simulations, flags and roster. */
const serviceFor = ({
  simulations = [] as any[],
  flags = [
    { id: MAIN, name: 'Main' },
    { id: PUG, name: 'PuG' },
  ],
  roster = [] as any[],
} = {}) => {
  const writes: any[] = [];
  const prisma = {
    rosterSimulation: {
      findMany: async () => simulations,
      findFirst: async (args: any) =>
        simulations.find((s) => s.id === args.where.id && s.guildId === args.where.guildId) ?? null,
      findUnique: async (args: any) => simulations.find((s) => s.id === args.where.id) ?? null,
      count: async () => simulations.length,
      create: async (args: any) => {
        writes.push(args.data);
        const row = { id: 'new', ...args.data };
        simulations.push(row);
        return row;
      },
      updateMany: async (args: any) => {
        writes.push(args);
        const row = simulations.find(
          (s) => s.id === args.where.id && s.guildId === args.where.guildId,
        );
        if (!row) return { count: 0 };
        Object.assign(row, args.data);
        return { count: 1 };
      },
      deleteMany: async (args: any) => {
        const before = simulations.length;
        const left = simulations.filter(
          (s) => !(s.id === args.where.id && s.guildId === args.where.guildId),
        );
        simulations.length = 0;
        simulations.push(...left);
        return { count: before - simulations.length };
      },
    },
    guildAttribute: { findMany: async () => flags },
    character: { findMany: async () => roster },
  } as unknown as PrismaService;
  return { service: new RosterSimulationsService(prisma), writes, simulations };
};

/** A stored simulation row. */
const simulation = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  guildId: 'g1',
  name: 'Ideal 40',
  raidSize: 40,
  minLevel: null,
  allowedAttributeIds: [],
  excludedAttributeIds: [],
  placements: null,
  createdById: null,
  createdAt: new Date('2026-12-19T10:00:00Z'),
  updatedAt: new Date('2026-12-19T10:00:00Z'),
  ...over,
});

describe('the bench of a Roster Simulator', () => {
  it('is every character of the roster when it has no filters', async () => {
    const { service } = serviceFor({
      simulations: [simulation()],
      roster: [character('Aela'), character('Brann')],
    });
    const found = await service.find('g1', 's1');
    assert.deepEqual(
      found.characters.map((c) => c.name),
      ['Aela', 'Brann'],
    );
    assert.equal(found.filterText, '');
    assert.equal(found.benchCount, 2);
  });

  it('leaves out the flags it excludes, and keeps everyone else', async () => {
    const { service } = serviceFor({
      simulations: [simulation({ excludedAttributeIds: [PUG] })],
      roster: [
        character('Aela', { attributeIds: [MAIN] }),
        character('Brann', { attributeIds: [PUG] }),
        character('Cael'),
      ],
    });
    const found = await service.find('g1', 's1');
    assert.deepEqual(
      found.characters.map((c) => c.name),
      ['Aela', 'Cael'],
    );
    assert.equal(found.filterText, 'not PuG');
  });

  it('keeps only the flags it asks for, and only above its minimum level', async () => {
    const { service } = serviceFor({
      simulations: [simulation({ allowedAttributeIds: [MAIN], minLevel: 60 })],
      roster: [
        character('Aela', { attributeIds: [MAIN] }),
        character('Brann', { attributeIds: [MAIN], level: 58 }),
        character('Cael', { attributeIds: [PUG] }),
      ],
    });
    const found = await service.find('g1', 's1');
    assert.deepEqual(
      found.characters.map((c) => c.name),
      ['Aela'],
    );
    assert.equal(found.filterText, 'Main, level 60 or higher');
  });

  it('ignores a flag the guild has deleted since, rather than letting it filter', async () => {
    const gone = '33333333-3333-4333-8333-333333333333';
    const { service } = serviceFor({
      simulations: [simulation({ allowedAttributeIds: [gone] })],
      roster: [character('Aela')],
    });
    const found = await service.find('g1', 's1');
    assert.deepEqual(
      found.characters.map((c) => c.name),
      ['Aela'],
    );
    assert.equal(found.filterText, '');
  });

  it('gives each character the roles and main spec it has in THIS guild', async () => {
    const { service } = serviceFor({
      simulations: [simulation()],
      roster: [
        // The character can tank, heal or melee; this guild never plays it as a tank, and the tank
        // spec it mains elsewhere is not one of the roles it has here.
        character('Aela', {
          roles: ['TANK', 'HEALER', 'MELEE_DPS'],
          inGuild: ['HEALER', 'MELEE_DPS'],
          mainSpec: 'TANK',
        }),
        // This guild has said nothing: the character's own roles, and the main spec it has here.
        character('Brann', { roles: ['TANK', 'HEALER'], mainSpec: 'TANK' }),
        // One role here, so it mains it although nobody has said.
        character('Cael', { roles: ['TANK', 'HEALER'], inGuild: ['HEALER'] }),
      ],
    });
    const found = await service.find('g1', 's1');
    assert.deepEqual(found.characters[0].roles, ['HEALER', 'MELEE_DPS']);
    // Its stored main spec is not one of the roles it plays here, so it reads as none.
    assert.equal(found.characters[0].mainSpec, null);
    assert.deepEqual(found.characters[1].roles, ['TANK', 'HEALER']);
    assert.equal(found.characters[1].mainSpec, 'TANK');
    assert.equal(found.characters[2].mainSpec, 'HEALER');
  });

  it('takes an unclaimed character too: it still counts for a composition', async () => {
    const { service } = serviceFor({
      simulations: [simulation()],
      roster: [character('Aela', { discordUserId: null })],
    });
    const found = await service.find('g1', 's1');
    assert.deepEqual(
      found.characters.map((c) => ({ name: c.name, discordUserId: c.discordUserId })),
      [{ name: 'Aela', discordUserId: null }],
    );
  });
});

describe('a Roster Simulator’s arrangement', () => {
  it('drops a character that no longer passes the filters, without rewriting anything', async () => {
    const { service } = serviceFor({
      simulations: [
        simulation({
          excludedAttributeIds: [PUG],
          placements: { Aela: { group: 1, slot: 0 }, Brann: { group: 1, slot: 1 } },
        }),
      ],
      // Brann has been flagged PuG since it was placed.
      roster: [character('Aela'), character('Brann', { attributeIds: [PUG] })],
    });
    const found = await service.find('g1', 's1');
    assert.deepEqual(found.placements, { Aela: { group: 1, slot: 0 } });
    assert.equal(found.placedCount, 1);
    assert.equal(found.benchCount, 1);
  });

  it('is read leniently: anything that is not a place is ignored', () => {
    assert.deepEqual(placementsOf(null), {});
    assert.deepEqual(placementsOf('nonsense'), {});
    assert.deepEqual(placementsOf([1, 2]), {});
    assert.deepEqual(placementsOf({ a: { group: 1, slot: 0 }, b: 'no', c: { group: 1 } }), {
      a: { group: 1, slot: 0 },
    });
  });

  it('is checked when it is saved, so a bad one is refused rather than stored', () => {
    assert.deepEqual(parsePlacements({ a: { group: 2, slot: 3 } }), { a: { group: 2, slot: 3 } });
    assert.throws(() => parsePlacements([]), BadRequestException);
    assert.throws(() => parsePlacements({ a: 'no' }), BadRequestException);
    assert.throws(() => parsePlacements({ a: { group: 0, slot: 0 } }), BadRequestException);
    assert.throws(() => parsePlacements({ a: { group: 1, slot: -1 } }), BadRequestException);
  });
});

describe('keeping Roster Simulators', () => {
  it('creates one with its filters and size, and gives back its bench', async () => {
    const { service, writes } = serviceFor({ roster: [character('Aela')] });
    const made = await service.create('g1', 'me', {
      name: '  Ideal 20  ',
      raidSize: 20,
      excludedAttributeIds: [PUG],
    });
    assert.equal(writes[0].name, 'Ideal 20');
    assert.equal(writes[0].raidSize, 20);
    assert.deepEqual(writes[0].excludedAttributeIds, [PUG]);
    assert.equal(made.benchCount, 1);
  });

  it('refuses a name that is empty, and a size that is not one of the raid sizes', async () => {
    const { service } = serviceFor();
    await assert.rejects(service.create('g1', 'me', { name: '   ' }), BadRequestException);
    await assert.rejects(
      service.create('g1', 'me', { name: 'x', raidSize: 7 }),
      BadRequestException,
    );
  });

  it('refuses a flag that is not the guild’s', async () => {
    const { service } = serviceFor();
    await assert.rejects(
      service.create('g1', 'me', {
        name: 'x',
        allowedAttributeIds: ['44444444-4444-4444-8444-444444444444'],
      }),
      BadRequestException,
    );
  });

  it('changes only what the body asks for, keeping the arrangement when it is left out', async () => {
    const { service, simulations } = serviceFor({
      simulations: [simulation({ placements: { Aela: { group: 1, slot: 0 } } })],
      roster: [character('Aela')],
    });
    await service.update('g1', 's1', { raidSize: 10 });
    assert.equal(simulations[0].raidSize, 10);
    assert.deepEqual(simulations[0].placements, { Aela: { group: 1, slot: 0 } });
    assert.equal(simulations[0].name, 'Ideal 40');
  });

  it('saves a new arrangement over the old one', async () => {
    const { service, simulations } = serviceFor({
      simulations: [simulation({ placements: { Aela: { group: 1, slot: 0 } } })],
      roster: [character('Aela'), character('Brann')],
    });
    await service.update('g1', 's1', { placements: { Brann: { group: 2, slot: 4 } } });
    assert.deepEqual(simulations[0].placements, { Brann: { group: 2, slot: 4 } });
  });

  it('is not-found for another guild’s simulation, on reading, changing or deleting', async () => {
    const { service } = serviceFor({ simulations: [simulation()] });
    await assert.rejects(service.find('other', 's1'), NotFoundException);
    await assert.rejects(service.update('other', 's1', { raidSize: 10 }), NotFoundException);
    await assert.rejects(service.remove('other', 's1'), NotFoundException);
  });

  it('deletes one, and says so when it is already gone', async () => {
    const { service, simulations } = serviceFor({ simulations: [simulation()] });
    await service.remove('g1', 's1');
    assert.deepEqual(simulations, []);
    await assert.rejects(service.remove('g1', 's1'), NotFoundException);
  });
});
