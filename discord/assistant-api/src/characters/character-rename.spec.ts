import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Prisma } from '@prisma/client';
import { replaceName, replaceNameInJson, rewriteMentions } from './character-rename';

const zya = { firstName: 'Zya', lastName: 'Milfred' };
const cassian = { firstName: 'Cassian', lastName: 'Sanctiel' };

describe('replaceName', () => {
  it('replaces the whole name, as shown and as typed for the bot', () => {
    assert.equal(
      replaceName('Tanks: Zya Milfred. Heals: **Zya Milfred**, Zya-Milfred.', zya, cassian),
      'Tanks: Cassian Sanctiel. Heals: **Cassian Sanctiel**, Cassian-Sanctiel.',
    );
  });

  it('leaves a first name alone, and a longer name that starts with the same letters', () => {
    const text = 'Zya, Zya Milfreda, Zyan Milfred, Zya Milfredson and Zya Bank';
    assert.equal(replaceName(text, zya, cassian), text);
  });

  it('replaces a first name when the game has no last names', () => {
    const arthas = { firstName: 'Arthas', lastName: '' };
    assert.equal(
      replaceName('Arthas tanks, Arthasx does not', arthas, { firstName: 'Uther', lastName: '' }),
      'Uther tanks, Arthasx does not',
    );
  });

  it('replaces names with accents as whole names too', () => {
    const before = { firstName: 'Zoë', lastName: 'Ñandú' };
    assert.equal(
      replaceName('Zoë Ñandú, Zoë Ñandúa', before, cassian),
      'Cassian Sanctiel, Zoë Ñandúa',
    );
  });
});

describe('replaceNameInJson', () => {
  it('replaces the name in every string, keys and the rest left as they are', () => {
    const config = {
      content: 'Thanks Zya Milfred!',
      parts: [{ text: 'Zya Milfred leads', channelId: '123' }, 'Zya-Milfred'],
      'Zya Milfred': 1,
      count: 2,
      on: true,
      none: null,
    };
    assert.deepEqual(replaceNameInJson(config, zya, cassian), {
      content: 'Thanks Cassian Sanctiel!',
      parts: [{ text: 'Cassian Sanctiel leads', channelId: '123' }, 'Cassian-Sanctiel'],
      'Zya Milfred': 1,
      count: 2,
      on: true,
      none: null,
    });
  });
});

describe('rewriteMentions', () => {
  /** A transaction holding some rows per model; records the queries and the updates. */
  function fakeTx(rows: Record<string, Record<string, unknown>[]>) {
    const queries: Record<string, any> = {};
    const updates: { model: string; id: string; data: Record<string, unknown> }[] = [];
    const tx = Object.fromEntries(
      Object.entries(rows).map(([model, list]) => [
        model,
        {
          findMany: async (args: any) => {
            queries[model] = args.where;
            return list;
          },
          update: async (args: any) =>
            void updates.push({ model, id: args.where.id, data: args.data }),
        },
      ]),
    );
    return { tx: tx as unknown as Prisma.TransactionClient, queries, updates };
  }

  it("rewrites the name in the character's guilds' texts, and leaves the rest untouched", async () => {
    const { tx, queries, updates } = fakeTx({
      character: [
        { id: 'c', bio: 'I am Zya Milfred.' },
        { id: 'other', bio: 'My friend Zya, not her full name' },
      ],
      characterOfficerNote: [{ id: 'n', markdown: 'Zya Milfred: great healer' }],
      guild: [{ id: 'g', homeMarkdown: 'Raid leader: Zya Milfred' }],
      scheduledTask: [
        { id: 'p', config: { content: 'Ask Zya-Milfred' } },
        { id: 'q', config: { content: 'Nothing here' } },
      ],
      guildPlugin: [{ id: 'pl', config: { description: 'Led by Zya Milfred' } }],
      signupEvent: [{ id: 'e', title: 'Zya Milfred’s birthday', description: '' }],
      signupEntry: [{ id: 's', note: 'Late, ask Zya Milfred' }],
      signupAssignment: [
        {
          id: 'a',
          title: 'Tanks',
          lines: [{ entryIds: ['x'], task: 'helps Zya Milfred', target: null }],
        },
        { id: 'b', title: 'Heals', lines: [] },
      ],
    });
    assert.equal(await rewriteMentions(tx, 'c', ['g', 'h'], zya, cassian), 8);
    assert.deepEqual(updates, [
      { model: 'character', id: 'c', data: { bio: 'I am Cassian Sanctiel.' } },
      {
        model: 'characterOfficerNote',
        id: 'n',
        data: { markdown: 'Cassian Sanctiel: great healer' },
      },
      { model: 'guild', id: 'g', data: { homeMarkdown: 'Raid leader: Cassian Sanctiel' } },
      { model: 'scheduledTask', id: 'p', data: { config: { content: 'Ask Cassian-Sanctiel' } } },
      {
        model: 'guildPlugin',
        id: 'pl',
        data: { config: { description: 'Led by Cassian Sanctiel' } },
      },
      {
        model: 'signupEvent',
        id: 'e',
        data: { title: 'Cassian Sanctiel’s birthday', description: '' },
      },
      { model: 'signupEntry', id: 's', data: { note: 'Late, ask Cassian Sanctiel' } },
      {
        model: 'signupAssignment',
        id: 'a',
        data: {
          title: 'Tanks',
          lines: [{ entryIds: ['x'], task: 'helps Cassian Sanctiel', target: null }],
        },
      },
    ]);
    // Only the character's guilds, and its own bio wherever it is.
    const inGuilds = { in: ['g', 'h'] };
    assert.deepEqual(queries.character.OR, [
      { id: 'c' },
      { guilds: { some: { guildId: inGuilds } } },
    ]);
    assert.deepEqual(queries.characterOfficerNote.guildId, inGuilds);
    assert.deepEqual(queries.guild.id, inGuilds);
    assert.deepEqual(queries.scheduledTask, { guildId: inGuilds });
    assert.deepEqual(queries.guildPlugin, { guildId: inGuilds });
    assert.deepEqual(queries.signupEvent.guildId, inGuilds);
    assert.deepEqual(queries.signupEntry.event, { guildId: inGuilds });
    assert.deepEqual(queries.signupAssignment, { event: { guildId: inGuilds } });
  });
});
