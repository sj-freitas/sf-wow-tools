import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import { describeChanges, type LoggedState } from './character-log';
import { CharacterLogService, tracked } from './character-log.service';

const GUILD = '0b6f3c2e-5d4a-4f1b-9c8d-7e6f5a4b3c2d';
const CHARACTER = 'f0e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f';
const OTHER = 'a1e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f';

const state = (changes: Partial<LoggedState> = {}): LoggedState => ({
  onRoster: true,
  name: 'Shivan Darkwhisp',
  class: 'Priest',
  race: 'Night Elf',
  faction: 'ALLIANCE',
  roles: ['HEALER'],
  mainSpec: null,
  tags: [],
  player: { id: 'p1', name: 'Ana' },
  ...changes,
});
const texts = (before: LoggedState | null, after: LoggedState) =>
  describeChanges(before, after).map(({ kind, text }) => `${kind} ${text}`);

describe('describeChanges', () => {
  it('says nothing when nothing changed, a player’s new Discord name included', () => {
    assert.deepEqual(texts(state(), state()), []);
    assert.deepEqual(texts(state(), state({ player: { id: 'p1', name: 'Ana B' } })), []);
  });

  it('tells roles, main spec and tags apart, roles always in the same order', () => {
    assert.deepEqual(
      texts(
        state({ tags: ['PuG', 'Switcher'] }),
        state({ roles: ['HEALER', 'TANK'], mainSpec: 'HEALER', tags: ['Applicant', 'Switcher'] }),
      ),
      [
        'ROLES Roles: Healer → Tank, Healer',
        'ROLES Main spec: none → Healer',
        'TAGS Tag added: Applicant',
        'TAGS Tag removed: PuG',
      ],
    );
  });

  it('tells what the character is and who plays it', () => {
    assert.deepEqual(
      texts(state(), state({ name: 'Shiva Darkwhisp', faction: 'HORDE', player: null })),
      [
        'DETAILS Name: Shivan Darkwhisp → Shiva Darkwhisp',
        'DETAILS Faction: Alliance → Horde',
        'DETAILS Player: Ana → no one',
      ],
    );
  });

  it('tells a new character’s place and tags, not what it was made with', () => {
    assert.deepEqual(texts(null, state({ tags: ['PuG'] })), [
      'ROSTER Added to the roster',
      'TAGS Tag added: PuG',
    ]);
  });

  it('does not call another guild’s roles a change when it joins or leaves', () => {
    const away = state({ onRoster: false, roles: ['TANK'] });
    assert.deepEqual(texts(away, state()), ['ROSTER Added to the roster']);
    assert.deepEqual(texts(state(), away), ['ROSTER Taken off the roster']);
  });
});

describe('CharacterLogService', () => {
  let characters: Record<string, any>;
  let written: any[];
  let writeFails: boolean;
  let log: CharacterLogService;

  beforeEach(() => {
    written = [];
    writeFails = false;
    characters = {
      [CHARACTER]: {
        id: CHARACTER,
        firstName: 'Shivan',
        lastName: 'Darkwhisp',
        class: 'Priest',
        race: 'Night Elf',
        faction: 'ALLIANCE',
        roles: ['HEALER'],
        guilds: [{ roles: [], mainSpec: null }],
        attributes: [],
        player: {
          id: 'p1',
          discordUserId: 'd1',
          discordUsername: 'ana',
          discordDisplayName: null,
        },
      },
    };
    const prisma = {
      guild: {
        findUnique: async () => ({ gameVersion: 'Forever', region: 'EU', realm: 'RP' }),
      },
      character: {
        findFirst: async ({ where }: any) =>
          structuredClone(
            where.id
              ? (characters[where.id] ?? null)
              : (Object.values(characters).find(
                  (c) =>
                    where.realm === 'RP' &&
                    c.firstName === where.firstName &&
                    c.lastName === where.lastName,
                ) ?? null),
          ),
      },
      characterGuildMembership: {
        findUnique: async ({ where }: any) =>
          characters[where.characterId_guildId.characterId]?.guilds.length ? { id: 'm' } : null,
      },
      characterLogEntry: {
        createMany: async ({ data }: any) => {
          if (writeFails) throw new Error('database down');
          written.push(...data);
        },
        findMany: async () => written.map((row, index) => ({ id: String(index), ...row })),
      },
    } as unknown as PrismaService;
    log = new CharacterLogService(prisma);
  });

  const lines = () => written.map(({ text, byName }) => [text, byName]);

  it('records what the work changed, by whom, and gives back what the work answered', async () => {
    const answer = await log.track(GUILD, CHARACTER, 'Officer Bo', async () => {
      characters[CHARACTER].guilds = [{ roles: ['HEALER', 'RANGED_DPS'], mainSpec: null }];
      characters[CHARACTER].attributes = [{ attribute: { name: 'Applicant' } }];
      return 'set';
    });
    assert.equal(answer, 'set');
    assert.deepEqual(lines(), [
      ['Roles: Healer → Healer, Ranged DPS', 'Officer Bo'],
      ['Tag added: Applicant', 'Officer Bo'],
    ]);
    // Newest first reads them in the order they were told.
    assert.ok(written[0].createdAt > written[1].createdAt);
    assert.deepEqual(
      [written[0].guildId, written[0].characterId, written[0].kind],
      [GUILD, CHARACTER, 'ROLES'],
    );
  });

  it('follows a character that did not exist by its name', async () => {
    const made = characters[CHARACTER];
    characters = {};
    await log.track(
      GUILD,
      { firstName: 'Shivan', lastName: 'Darkwhisp' },
      'Ana',
      async () => void (characters[CHARACTER] = made),
    );
    assert.deepEqual(lines(), [['Added to the roster', 'Ana']]);
  });

  it('follows a merged character into the one it became', async () => {
    characters[OTHER] = { ...characters[CHARACTER], id: OTHER, firstName: 'Shiva' };
    await log.track(
      GUILD,
      CHARACTER,
      'Ana',
      async () => {
        delete characters[CHARACTER];
      },
      { becomes: OTHER },
    );
    assert.deepEqual(lines(), [['Name: Shivan Darkwhisp → Shiva Darkwhisp', 'Ana']]);
    assert.equal(written[0].characterId, OTHER);
  });

  it('records what was done before the work failed, and still fails', async () => {
    await assert.rejects(
      log.track(GUILD, CHARACTER, 'Ana', async () => {
        characters[CHARACTER].class = 'Druid';
        throw new Error('no such role');
      }),
      /no such role/,
    );
    assert.deepEqual(lines(), [['Class: Priest → Druid', 'Ana']]);
  });

  it('never stops the change when the log cannot be written', async () => {
    writeFails = true;
    const answer = await log.track(GUILD, CHARACTER, 'Ana', async () => {
      characters[CHARACTER].class = 'Druid';
      return 'done';
    });
    assert.equal(answer, 'done');
    await log.record(GUILD, CHARACTER, { kind: 'NOTE', text: 'Officer note changed' }, 'Ana');
  });

  it('writes nothing for a character that is gone or did not change', async () => {
    await log.track(GUILD, CHARACTER, 'Ana', async () => undefined);
    await log.track(GUILD, CHARACTER, 'Ana', async () => {
      delete characters[CHARACTER];
    });
    assert.deepEqual(written, []);
  });

  it('is only read for a character on the roster', async () => {
    await log.record(GUILD, CHARACTER, { kind: 'NOTE', text: 'Officer note changed' }, null);
    const [entry] = await log.list(GUILD, CHARACTER);
    assert.deepEqual([entry.text, entry.byName], ['Officer note changed', null]);
    characters[CHARACTER].guilds = [];
    await assert.rejects(log.list(GUILD, CHARACTER), NotFoundException);
    await assert.rejects(log.list(GUILD, 'nope'), NotFoundException);
  });

  it('just does the work where there is no log', async () => {
    assert.equal(await tracked(undefined, GUILD, CHARACTER, 'Ana', async () => 7), 7);
  });
});
