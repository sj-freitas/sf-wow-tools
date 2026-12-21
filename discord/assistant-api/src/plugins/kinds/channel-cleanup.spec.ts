import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GuildPlugin } from '@prisma/client';
import type { DiscordBotService } from '../../discord/discord-bot.service';
import type { PluginContext } from '../plugin-kinds';
import { CHANNEL_CLEANUP, type ChannelCleanupConfig } from './channel-cleanup';

const SERVER = '111111111111111111';
const CHANNEL = '222222222222222222';

/**
 * A message id from a day ago (young enough for Discord's bulk delete); `n` keeps ids apart. The
 * moment is read once, when this file loads: an id built later in the test would differ by the
 * milliseconds in between, and no longer be the id the fake channel holds.
 */
const DAY_AGO = Date.now() - 24 * 60 * 60 * 1000;
const messageId = (n: number): string =>
  String(((BigInt(DAY_AGO) - 1_420_070_400_000n) << 22n) + BigInt(n));

type Message = { id: string; pinned: boolean; bot: boolean };

/** The channel, read a page at a time, and what the plugin deleted from it. */
function setup(messages: Message[]) {
  const deleted: string[] = [];
  const bot = {
    listTextChannels: async () => [{ id: CHANNEL, name: 'wednesday-signup' }],
    listMessages: async (_channel: string, before?: string) => {
      const from = before ? messages.findIndex((m) => m.id === before) + 1 : 0;
      return messages.slice(from, from + 2);
    },
    bulkDeleteMessages: async (_channel: string, ids: string[]) => void deleted.push(...ids),
    deleteMessage: async (_channel: string, id: string) => void deleted.push(id),
  } as unknown as DiscordBotService;
  const context: PluginContext = {
    bot,
    guildId: 'g1',
    serverIds: [SERVER],
    clock: () => Date.now(),
  };
  const run = (config: ChannelCleanupConfig) =>
    CHANNEL_CLEANUP.run(
      { id: 'p1', guildId: 'g1', createdById: 'u1', name: 'Clean up', config, state: {} } as Omit<
        GuildPlugin,
        'config'
      > & { config: ChannelCleanupConfig },
      context,
      Date.now() + 60_000,
    );
  return { context, run, deleted };
}

const message = (n: number, extra: Partial<Message> = {}): Message => ({
  id: messageId(n),
  pinned: false,
  bot: false,
  ...extra,
});

describe('Channel Clean Up', () => {
  it('keeps pinned messages and bots’ by default, and keeps what the form switched on', async () => {
    const { context } = setup([]);
    const parse = (config: Record<string, unknown>) =>
      CHANNEL_CLEANUP.parseConfig({ serverId: SERVER, channelId: CHANNEL, ...config }, context);
    // A plugin saved before either switch existed keeps both.
    assert.deepEqual(await parse({}), {
      serverId: SERVER,
      channelId: CHANNEL,
      keepBotMessages: true,
      keepPinned: true,
    });
    assert.equal((await parse({ keepPinned: false })).keepPinned, false);
    assert.equal((await parse({ keepBotMessages: false })).keepBotMessages, false);
    // A plugin saved before pins could go keeps them, whatever it says about bots.
    assert.equal((await parse({ keepBotMessages: false, keepPinned: undefined })).keepPinned, true);
  });

  it('leaves the pinned messages alone', async () => {
    const messages = [message(1), message(2, { pinned: true }), message(3)];
    const { run, deleted } = setup(messages);
    const outcome = await run({
      serverId: SERVER,
      channelId: CHANNEL,
      keepBotMessages: false,
      keepPinned: true,
    });
    assert.deepEqual(deleted, [messageId(1), messageId(3)]);
    assert.equal(outcome.result, 'Deleted 2 messages.');
  });

  it('empties the channel, pins and all, when the pinned switch is off', async () => {
    const messages = [message(1), message(2, { pinned: true }), message(3, { bot: true })];
    const { run, deleted } = setup(messages);
    const outcome = await run({
      serverId: SERVER,
      channelId: CHANNEL,
      keepBotMessages: false,
      keepPinned: false,
    });
    assert.deepEqual(deleted.sort(), [messageId(1), messageId(2), messageId(3)].sort());
    assert.equal(outcome.result, 'Deleted 3 messages.');
  });

  it('keeps pinned messages for a plugin saved before the switch', async () => {
    const messages = [message(1, { pinned: true }), message(2)];
    const { run, deleted } = setup(messages);
    await run({ serverId: SERVER, channelId: CHANNEL, keepBotMessages: true });
    assert.deepEqual(deleted, [messageId(2)]);
  });
});
