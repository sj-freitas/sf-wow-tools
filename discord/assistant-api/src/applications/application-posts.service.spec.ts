import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { DiscordAPIError } from '@discordjs/rest';
import type { CharacterLogService } from '../characters/character-log.service';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import type { RealtimeService } from '../realtime/realtime.service';
import { ApplicationPostsService } from './application-posts.service';

const discordError = (code: number) =>
  new DiscordAPIError({ code, message: 'no' }, code, 404, 'GET', 'url', {});

const application = (id: string, changed: object = {}) => ({
  id,
  guildId: 'g1',
  characterId: `char-${id}`,
  status: 'PENDING',
  isPrivate: false,
  channelId: 'forum',
  threadId: `post-${id}`,
  messageId: `post-${id}`,
  ...changed,
});

describe('An application whose post is deleted in Discord', () => {
  let rows: any[];
  let untagged: any[];
  let logged: string[];
  let published: string[];
  /** What Discord answers for a message ("channel/message") or a channel; else it is there. */
  let discord: Record<string, Error>;
  let asked: string[];
  let service: ApplicationPostsService;

  beforeEach(() => {
    rows = [
      application('open'),
      application('decided', { status: 'APPROVED' }),
      // A thread started on a message has the message's id.
      application('private', {
        isPrivate: true,
        channelId: 'text',
        threadId: 'message-1',
        messageId: 'message-1',
      }),
    ];
    untagged = [];
    logged = [];
    published = [];
    discord = {};
    asked = [];
    const matches = (row: any, where: object) =>
      Object.entries(where).every(([key, value]) => row[key] === value);
    const prisma = {
      guildApplication: {
        findMany: async () => [...rows],
        findFirst: async ({ where }: any) => rows.find((row) => matches(row, where)) ?? null,
        deleteMany: async ({ where }: any) => {
          const before = rows.length;
          rows = rows.filter((row) => !matches(row, where));
          return { count: before - rows.length };
        },
      },
      applicationSettings: { findUnique: async () => ({ applicantAttributeId: 'applicant' }) },
      characterAttribute: { deleteMany: async ({ where }: any) => void untagged.push(where) },
    } as unknown as PrismaService;
    const answer = async (key: string) => {
      asked.push(key);
      if (discord[key]) throw discord[key];
    };
    service = new ApplicationPostsService(
      prisma,
      {
        getChannelServerId: (channel: string) => answer(channel).then(() => 's1'),
        assertCanReadMessage: (channel: string, message: string) => answer(`${channel}/${message}`),
      } as unknown as DiscordBotService,
      {
        track: (_g: string, _w: unknown, _by: unknown, work: () => Promise<unknown>) => work(),
        record: async (_g: string, id: string, line: { text: string }) =>
          void logged.push(`${id}: ${line.text}`),
      } as unknown as CharacterLogService,
      {
        publish: (_g: string, type: string) => void published.push(type),
      } as unknown as RealtimeService,
    );
  });

  const left = () => rows.map(({ id }) => id);

  it('goes with its forum post, and its character loses the Applicant tag', async () => {
    await service.onThreadDeleted('post-open');
    assert.deepEqual(left(), ['decided', 'private']);
    assert.deepEqual(untagged, [{ characterId: 'char-open', attributeId: 'applicant' }]);
    assert.deepEqual(logged, ['char-open: Application deleted in Discord']);
    assert.deepEqual(published, ['characters', 'applications']);
  });

  it('goes once decided too, leaving the tags as they are', async () => {
    await service.onThreadDeleted('post-decided');
    assert.deepEqual(left(), ['open', 'private']);
    assert.deepEqual(untagged, []);
  });

  it('goes with a private one’s message, but not with only the thread on it', async () => {
    await service.onThreadDeleted('message-1');
    assert.equal(rows.length, 3);
    await service.onMessageDeleted('message-1');
    assert.deepEqual(left(), ['open', 'decided']);
  });

  it('leaves everything alone for any other message or thread', async () => {
    await service.onMessageDeleted('something-else');
    await service.onThreadDeleted('something-else');
    assert.equal(rows.length, 3);
    assert.deepEqual([logged, published], [[], []]);
  });

  it('finds the posts deleted while the bot was away', async () => {
    discord['post-open/post-open'] = discordError(10003);
    discord['text/message-1'] = discordError(10008);
    await service.catchUp();
    assert.deepEqual(left(), ['decided']);
    // Each channel is asked for once.
    assert.equal(asked.filter((key) => key === 'forum').length, 1);
  });

  it('keeps those it cannot see, those of a deleted channel, and all when Discord is down', async () => {
    discord['post-open/post-open'] = discordError(50001);
    discord['post-decided/post-decided'] = new Error('ECONNRESET');
    discord.text = discordError(10003);
    discord['text/message-1'] = discordError(10003);
    await service.catchUp();
    assert.equal(rows.length, 3);
  });
});
