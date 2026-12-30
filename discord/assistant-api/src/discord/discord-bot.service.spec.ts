import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DiscordAPIError } from '@discordjs/rest';
import type { ConfigService } from '@nestjs/config';
import type { APIReaction } from 'discord-api-types/v10';
import type { CacheService } from '../cache/cache.service';
import { DiscordBotService, humanReactions } from './discord-bot.service';

const reaction = (
  overrides: Partial<APIReaction> & { name?: string; id?: string | null },
): APIReaction => ({
  count: 1,
  me: false,
  me_burst: false,
  count_details: { burst: 0, normal: 1 },
  burst_colors: [],
  emoji: { id: overrides.id ?? null, name: overrides.name ?? '👍' },
  ...overrides,
});

describe('humanReactions', () => {
  it('leaves out the bot’s own vote', () => {
    assert.deepEqual(humanReactions([reaction({ count: 4, me: true })]), [
      { emoji: '👍', emojiId: null, count: 3 },
    ]);
  });

  it('keeps counts as they are when the bot did not react', () => {
    assert.equal(humanReactions([reaction({ count: 4, me: false })])[0].count, 4);
  });

  it('keeps an option the bot seeded even when nobody else voted yet', () => {
    assert.deepEqual(humanReactions([reaction({ count: 1, me: true, name: '👎' })]), [
      { emoji: '👎', emojiId: null, count: 0 },
    ]);
  });

  it('handles custom emoji', () => {
    const [result] = humanReactions([
      reaction({ count: 2, me: true, name: 'pepe', id: '123456789012345678' }),
    ]);
    assert.deepEqual(result, {
      emoji: 'pepe:123456789012345678',
      emojiId: '123456789012345678',
      count: 1,
    });
  });

  it('is empty without reactions', () => {
    assert.deepEqual(humanReactions([]), []);
  });
});

describe('sendDirectText', () => {
  /** A bot whose Discord answers are `post`'s: every POST is recorded as "path". */
  function bot(post: (path: string) => unknown) {
    const calls: string[] = [];
    const service = new DiscordBotService(
      { get: () => undefined, getOrThrow: () => 'token' } as unknown as ConfigService,
      {} as CacheService,
    );
    (service as unknown as { rest: unknown }).rest = {
      post: async (path: string) => {
        calls.push(path);
        return post(path);
      },
    };
    return { service, calls };
  }

  it('opens a person’s DM channel once and reuses it', async () => {
    const { service, calls } = bot((path) =>
      path === '/users/@me/channels' ? { id: 'dm-1' } : {},
    );
    await service.sendDirectText('u1', 'one');
    await service.sendDirectText('u1', 'two');
    assert.deepEqual(calls, [
      '/users/@me/channels',
      '/channels/dm-1/messages',
      '/channels/dm-1/messages',
    ]);
  });

  it('opens it again when Discord forgot it', async () => {
    let gone = false;
    const { service, calls } = bot((path) => {
      if (path === '/users/@me/channels') return { id: gone ? 'dm-2' : 'dm-1' };
      if (path === '/channels/dm-1/messages' && gone) {
        throw new DiscordAPIError(
          { message: 'Unknown Channel', code: 10003 },
          10003,
          404,
          'POST',
          'u',
          {},
        );
      }
      return {};
    });
    await service.sendDirectText('u1', 'one');
    gone = true;
    await service.sendDirectText('u1', 'two');
    assert.deepEqual(calls.slice(2), [
      '/channels/dm-1/messages',
      '/users/@me/channels',
      '/channels/dm-2/messages',
    ]);
  });
});

describe('forum posts and threads', () => {
  /** A bot that records every call as [method, path, body] and answers with `answer`'s. */
  function bot(answer: (method: string, path: string) => unknown) {
    const calls: [string, string, unknown?][] = [];
    const service = new DiscordBotService(
      { get: () => undefined, getOrThrow: () => 'token' } as unknown as ConfigService,
      {
        getOrLoad: (_key: string, _ttl: number, load: () => unknown) => load(),
      } as unknown as CacheService,
    );
    const call = (method: string) => async (path: string, options?: { body?: unknown }) => {
      calls.push(options?.body === undefined ? [method, path] : [method, path, options.body]);
      return answer(method, path);
    };
    (service as unknown as { rest: unknown }).rest = {
      get: call('GET'),
      post: call('POST'),
      patch: call('PATCH'),
    };
    return { service, calls };
  }

  it('lists forum and text channels apart, and which forums want a tag', async () => {
    const { service } = bot(() => [
      { id: '1', name: 'general', type: 0 },
      { id: '2', name: 'news', type: 5 },
      { id: '3', name: 'ideas', type: 15, flags: 16 },
      { id: '4', name: 'applications', type: 15, flags: 0 },
      { id: '5', name: 'Voice', type: 2 },
    ]);
    assert.deepEqual(await service.listTextChannels('s'), [
      { id: '1', name: 'general' },
      { id: '2', name: 'news' },
    ]);
    assert.deepEqual(await service.listForumChannels('s'), [
      { id: '4', name: 'applications', requiresTag: false },
      { id: '3', name: 'ideas', requiresTag: true },
    ]);
  });

  it('posts in a forum, and starts a thread on a message, pinging nobody', async () => {
    const { service, calls } = bot(() => ({ id: 'thread' }));
    assert.equal(await service.createForumPost('forum', 'Ana', { title: 'Ana' }), 'thread');
    assert.equal(await service.startThread('text', 'message', 'x'.repeat(120)), 'thread');
    assert.deepEqual(calls, [
      [
        'POST',
        '/channels/forum/threads',
        {
          name: 'Ana',
          auto_archive_duration: 10080,
          message: { embeds: [{ title: 'Ana' }], allowed_mentions: { parse: [] } },
        },
      ],
      [
        'POST',
        '/channels/text/messages/message/threads',
        { name: 'x'.repeat(100), auto_archive_duration: 10080 },
      ],
    ]);
  });

  it('renames a thread from the name it has now, and locks it', async () => {
    const { service, calls } = bot(() => ({ id: 'thread', name: 'Ana (Tank)' }));
    await service.lockThread('thread', (name) => `✅ ${name}`);
    assert.deepEqual(calls, [
      ['GET', '/channels/thread'],
      ['PATCH', '/channels/thread', { name: '✅ Ana (Tank)', archived: false, locked: true }],
    ]);
  });
});
