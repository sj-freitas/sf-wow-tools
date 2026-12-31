import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import type { GuildPlugin } from '@prisma/client';
import { DateTime } from 'luxon';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import { PluginKindRegistry, type PluginContext } from '../plugins/plugin-kinds';
import { RecurringEventPlugin, type RecurringEventConfig } from './recurring-event.plugin';
import type { SignupEventsService } from './signup-events.service';

const SERVER = '111111111111111111';
const CHANNEL = '222222222222222222';

// Wednesday 22 October 2025, 23:00 in Paris (summer time: 21:00 UTC).
const NOW = Date.UTC(2025, 9, 22, 21, 0);

/** As a plugin saved before flags could be left out has it: no `excludedAttributeIds`. */
const CONFIG: RecurringEventConfig = {
  serverId: SERVER,
  channelId: CHANNEL,
  kind: 'CHARACTERS',
  title: 'Naxxramas',
  description: 'Bring flasks.',
  location: 'Naxxramas',
  weekday: 3,
  time: '20:00',
  timezone: 'ST',
  minLevel: null,
  allowedAttributeIds: [],
  raidSize: 40,
};

/** What a config without several raids, teams or a Loot System is saved with. */
const ONE_RAID = { teams: 1, lootPluginId: null, raids: [] };

/** The guild's flags the criteria are checked against (see signup-criteria.ts). */
const FLAGS = [
  { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Main' },
  { id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Switcher' },
  { id: 'aaaaaaaa-0000-4000-8000-000000000003', name: 'PuG' },
];

/** A message id (snowflake) from an hour before NOW, so Discord would bulk-delete it. */
const messageId = (n: number) =>
  ((BigInt(NOW - 3_600_000 - n * 1000) - 1_420_070_400_000n) << 22n).toString();

interface FakeMessage {
  id: string;
  pinned: boolean;
  bot: boolean;
}

function setup(
  openEvents: string[] = ['old-1'],
  successfulRuns = 1,
  messages: FakeMessage[] = [],
  lootSystems: { id: string }[] = [],
) {
  const archived: string[] = [];
  const created: { creator: unknown; input: Record<string, unknown>; channel: unknown }[] = [];
  const events = {
    findGuild: async () => ({ id: 'g1', region: 'EU' }),
    criteriaFlags: async () => FLAGS,
    assertLootPlugins: async (_guildId: string, ids: (string | null)[]) => {
      if (ids.some((id) => id?.endsWith('ffff'))) {
        throw new BadRequestException('Pick one of the guild’s Loot Systems, or none.');
      }
    },
    archive: async (id: string) => void archived.push(id),
    create: async (
      _guild: unknown,
      creator: unknown,
      input: Record<string, unknown>,
      channel: unknown,
    ) => {
      created.push({ creator, input, channel });
      return { id: 'new-1', title: input.title };
    },
  } as unknown as SignupEventsService;
  const prisma = {
    signupEvent: { findMany: async () => openEvents.map((id) => ({ id })) },
    pluginRun: { count: async () => successfulRuns },
    // The guild's Loot System plugins (loot/), oldest first.
    guildPlugin: { findMany: async () => lootSystems },
    user: {
      findUnique: async () => ({ discordId: 'officer-1', username: 'sam', displayName: 'Sam' }),
    },
  } as unknown as PrismaService;
  const registry = new PluginKindRegistry();
  const plugin = new RecurringEventPlugin(registry, events, prisma);
  plugin.onModuleInit();
  // The channel, newest first, read two messages at a time.
  const deletedMessages: string[] = [];
  const bot = {
    listTextChannels: async () => [{ id: CHANNEL, name: 'wednesday-raid' }],
    listMessages: async (_channel: string, before?: string) => {
      const from = before ? messages.findIndex((m) => m.id === before) + 1 : 0;
      return messages.slice(from, from + 2);
    },
    bulkDeleteMessages: async (_channel: string, ids: string[]) =>
      void deletedMessages.push(...ids),
    deleteMessage: async (_channel: string, id: string) => void deletedMessages.push(id),
  } as unknown as DiscordBotService;
  const context: PluginContext = { bot, guildId: 'g1', serverIds: [SERVER], clock: () => NOW };
  const run = (
    state: Record<string, unknown> = {},
    deadline = NOW + 60_000,
    config: RecurringEventConfig = CONFIG,
  ) =>
    plugin.def.run(
      {
        id: 'p1',
        guildId: 'g1',
        createdById: 'u1',
        name: 'Wednesday raid',
        config,
        state,
      } as Omit<GuildPlugin, 'config'> & { config: RecurringEventConfig },
      context,
      deadline,
    );
  return { registry, plugin, context, run, archived, created, deletedMessages };
}

describe('RecurringEventPlugin', () => {
  it('adds itself to the plugin kinds', () => {
    const { registry } = setup();
    assert.deepEqual(
      registry.all().map((def) => def.kind),
      ['CHANNEL_CLEANUP', 'RECURRING_EVENT'],
    );
  });

  it("archives the channel's open events and posts next week's, owned by the plugin's Officer", async () => {
    const { run, archived, created } = setup(['old-1', 'old-2']);
    const outcome = await run();
    assert.deepEqual(archived, ['old-1', 'old-2']);
    assert.equal(created.length, 1);
    const [{ creator, input, channel }] = created;
    assert.deepEqual(creator, { discordId: 'officer-1', name: 'Sam' });
    assert.deepEqual(channel, { serverId: SERVER, channelId: CHANNEL });
    assert.equal(input.title, 'Naxxramas');
    assert.equal(input.timezone, 'Europe/Paris');
    // The next Wednesday 20:00 in server time, a week after the one that just ended.
    const local = DateTime.fromJSDate(input.startsAt as Date, { zone: 'Europe/Paris' });
    assert.equal(local.toFormat('yyyy-MM-dd HH:mm'), '2025-10-29 20:00');
    assert.match(outcome.result, /^Archived 2 events; posted “Naxxramas” for Wed 29 Oct, 20:00\.$/);
    assert.deepEqual(outcome.state, { lastEventId: 'new-1' });
  });

  it("deletes all the channel's messages before posting, pinned and bots' too", async () => {
    const messages = [
      { id: messageId(1), pinned: false, bot: false },
      { id: messageId(2), pinned: true, bot: false },
      { id: messageId(3), pinned: false, bot: true },
      { id: messageId(4), pinned: false, bot: false },
    ];
    const { run, deletedMessages, created } = setup(['old-1'], 1, messages);
    const outcome = await run();
    assert.deepEqual([...deletedMessages].sort(), messages.map((m) => m.id).sort());
    assert.equal(created.length, 1);
    assert.match(outcome.result, /^Archived 1 event, deleted 4 messages; posted “Naxxramas”/);
  });

  it('carries on clearing a big channel over several runs, then posts', async () => {
    const messages = [1, 2, 3].map((n) => ({ id: messageId(n), pinned: false, bot: false }));
    const { run, created, deletedMessages } = setup(['old-1'], 1, messages);
    // Out of time at once: nothing posted yet, and it asks to carry on.
    const first = await run({}, NOW);
    assert.equal(first.more, true);
    assert.equal(created.length, 0);
    const second = await run(first.state);
    assert.equal(second.more, undefined);
    assert.equal(deletedMessages.length, 3);
    assert.equal(created.length, 1);
  });

  it('archives and deletes nothing on its first post', async () => {
    const messages = [{ id: messageId(1), pinned: false, bot: false }];
    const { run, archived, created, deletedMessages } = setup(['manual-1'], 0, messages);
    const outcome = await run();
    assert.deepEqual(archived, []);
    assert.deepEqual(deletedMessages, []);
    assert.equal(created.length, 1);
    assert.match(outcome.result, /^Posted “Naxxramas” for Wed 29 Oct, 20:00\.$/);
  });

  it('just posts when the channel has no open event', async () => {
    const { run, archived } = setup([]);
    const outcome = await run();
    assert.deepEqual(archived, []);
    assert.match(outcome.result, /^Posted “Naxxramas”/);
  });

  it('checks the form: channel, name, day, time and timezone', async () => {
    const { plugin, context } = setup();
    const parse = (changes: Record<string, unknown>) =>
      plugin.def.parseConfig({ ...CONFIG, ...changes }, context);
    assert.deepEqual(await parse({ title: '  Naxxramas  ', kind: 'nonsense' }), {
      ...CONFIG,
      kind: 'CHARACTERS',
      excludedAttributeIds: [],
      inviteTime: '',
      ...ONE_RAID,
    });
    await assert.rejects(parse({ channelId: '333333333333333333' }), /not a text channel/);
    await assert.rejects(parse({ title: ' ' }), /Give the event a name/);
    await assert.rejects(parse({ weekday: 8 }), /day of the week/);
    await assert.rejects(parse({ time: '25:00' }), /HH:mm/);
    await assert.rejects(parse({ timezone: 'Mars/Olympus' }), /Unknown timezone/);
  });

  it('takes the sign-up criteria, and refuses a level or a flag it can’t use', async () => {
    const { plugin, context } = setup();
    const parse = (changes: Record<string, unknown>) =>
      plugin.def.parseConfig({ ...CONFIG, ...changes }, context);
    assert.deepEqual(await parse({ minLevel: '60', allowedAttributeIds: [FLAGS[0].id] }), {
      ...CONFIG,
      minLevel: 60,
      allowedAttributeIds: [FLAGS[0].id],
      excludedAttributeIds: [],
      inviteTime: '',
      ...ONE_RAID,
    });
    // Main but not PuG.
    assert.deepEqual(
      await parse({ allowedAttributeIds: [FLAGS[0].id], excludedAttributeIds: [FLAGS[2].id] }),
      {
        ...CONFIG,
        allowedAttributeIds: [FLAGS[0].id],
        excludedAttributeIds: [FLAGS[2].id],
        inviteTime: '',
        ...ONE_RAID,
      },
    );
    await assert.rejects(parse({ minLevel: 0 }), /whole number/);
    await assert.rejects(
      parse({ allowedAttributeIds: ['aaaaaaaa-0000-4000-8000-00000000ffff'] }),
      /not one of the guild/,
    );
    await assert.rejects(
      parse({ excludedAttributeIds: ['aaaaaaaa-0000-4000-8000-00000000ffff'] }),
      /not one of the guild/,
    );
    await assert.rejects(
      parse({ allowedAttributeIds: [FLAGS[2].id], excludedAttributeIds: [FLAGS[2].id] }),
      /both asked for and left out/,
    );
  });

  it('takes a raid size of 5, 10, 20 or 40, and 40 when the config has none', async () => {
    const { plugin, context } = setup();
    const parse = (changes: Record<string, unknown>) =>
      plugin.def.parseConfig({ ...CONFIG, ...changes }, context);
    assert.equal((await parse({ raidSize: 10 })).raidSize, 10);
    assert.equal((await parse({ raidSize: '20' })).raidSize, 20);
    assert.equal((await parse({ raidSize: undefined })).raidSize, 40);
    await assert.rejects(parse({ raidSize: 25 }), /5, 10, 20, 40/);
  });

  it('gives every event it posts the raid size from its form (40 for a config from before sizes)', async () => {
    const sized = setup([]);
    await sized.run({}, NOW + 60_000, { ...CONFIG, raidSize: 10 });
    assert.equal(sized.created[0].input.raidSize, 10);
    const older = setup([]);
    await older.run({}, NOW + 60_000, { ...CONFIG, raidSize: undefined });
    assert.equal(older.created[0].input.raidSize, 40);
  });

  it('gives every event it posts the criteria from its form', async () => {
    const { run, created } = setup([]);
    await run({}, NOW + 60_000, {
      ...CONFIG,
      minLevel: 60,
      allowedAttributeIds: [FLAGS[1].id],
      excludedAttributeIds: [FLAGS[2].id],
    });
    assert.deepEqual(created[0].input.criteria, {
      minLevel: 60,
      allowedAttributeIds: [FLAGS[1].id],
      excludedAttributeIds: [FLAGS[2].id],
    });
  });

  it('leaves no flag out of the events a plugin saved before exclusions posts', async () => {
    const { run, created } = setup([]);
    await run({}, NOW + 60_000, { ...CONFIG, allowedAttributeIds: [FLAGS[0].id] });
    assert.deepEqual(created[0].input.criteria, {
      minLevel: null,
      allowedAttributeIds: [FLAGS[0].id],
      excludedAttributeIds: [],
    });
  });

  it('takes an invite time as HH:mm, or none at all', async () => {
    const { plugin, context } = setup();
    const parse = (changes: Record<string, unknown>) =>
      plugin.def.parseConfig({ ...CONFIG, ...changes }, context);
    assert.equal((await parse({ inviteTime: '19:45' })).inviteTime, '19:45');
    // None: the form's field left empty, and a plugin saved before invite times.
    assert.equal((await parse({ inviteTime: '' })).inviteTime, '');
    assert.equal((await parse({ inviteTime: undefined })).inviteTime, '');
    await assert.rejects(parse({ inviteTime: '25:00' }), /HH:mm/);
    await assert.rejects(parse({ inviteTime: 'at seven' }), /HH:mm/);
  });

  it('gives every event it posts the invite time from its form, and says so', async () => {
    const { run, created } = setup([]);
    const outcome = await run({}, NOW + 60_000, { ...CONFIG, inviteTime: '19:45' });
    const invitesAt = created[0].input.invitesAt as Date;
    const local = DateTime.fromJSDate(invitesAt, { zone: 'Europe/Paris' });
    // Quarter of an hour before the event it just posted (Wednesday 29 October, 20:00).
    assert.equal(local.toFormat('yyyy-MM-dd HH:mm'), '2025-10-29 19:45');
    assert.match(outcome.result, /“Naxxramas” for Wed 29 Oct, 20:00, invites from 19:45\.$/);
  });

  it('puts invites the evening before when they would start after the event', async () => {
    const { run, created } = setup([]);
    await run({}, NOW + 60_000, { ...CONFIG, inviteTime: '21:00' });
    const local = DateTime.fromJSDate(created[0].input.invitesAt as Date, {
      zone: 'Europe/Paris',
    });
    assert.equal(local.toFormat('yyyy-MM-dd HH:mm'), '2025-10-28 21:00');
  });

  it('posts without an invite time when its form has none', async () => {
    const { run, created } = setup([]);
    await run({}, NOW + 60_000, { ...CONFIG, inviteTime: '' });
    assert.equal(created[0].input.invitesAt, null);
    const older = setup([]);
    await older.run({}, NOW + 60_000, { ...CONFIG, inviteTime: undefined });
    assert.equal(older.created[0].input.invitesAt, null);
  });

  const MAIN = 'bbbbbbbb-0000-4000-8000-000000000001';
  const ALT = 'bbbbbbbb-0000-4000-8000-000000000002';
  const lootSystems = [{ id: MAIN }, { id: ALT }];
  /** Onyxia with everyone, then Barrow Deeps in two teams of 10 with the alt reserves. */
  const barrowDeeps = {
    location: 'Barrow Deeps',
    raidSize: 10 as const,
    teams: 2,
    lootPluginId: ALT,
  };

  it('gives every event it posts its Loot System, or none once that one was removed', async () => {
    const { run, created } = setup([], 1, [], lootSystems);
    await run({}, NOW + 60_000, { ...CONFIG, lootPluginId: MAIN });
    assert.equal(created[0].input.lootPluginId, MAIN);
    assert.deepEqual(created[0].input.raids, []);
    // Saved before it had one.
    await run({}, NOW + 60_000);
    assert.equal(created[1].input.lootPluginId, null);
    const gone = setup([], 1, [], [{ id: ALT }]);
    await gone.run({}, NOW + 60_000, { ...CONFIG, lootPluginId: MAIN });
    assert.equal(gone.created[0].input.lootPluginId, null);
  });

  it('posts a night with several raids, each with its size, teams and Loot System', async () => {
    const { run, created } = setup([], 1, [], lootSystems);
    await run({}, NOW + 60_000, {
      ...CONFIG,
      location: 'Onyxia’s Lair',
      raidSize: 20,
      teams: 1,
      lootPluginId: MAIN,
      raids: [barrowDeeps],
    });
    const { input } = created[0];
    assert.deepEqual([input.raidSize, input.teams, input.lootPluginId], [20, 1, MAIN]);
    assert.deepEqual(input.raids, [barrowDeeps]);
  });

  it('checks the raids after the first, and wants a place for every one', async () => {
    const { plugin, context } = setup();
    const parse = (changes: Record<string, unknown>) =>
      plugin.def.parseConfig({ ...CONFIG, ...changes }, context);
    const night = { location: 'Onyxia’s Lair', raids: [barrowDeeps] };
    assert.deepEqual((await parse(night)).raids, [barrowDeeps]);
    assert.deepEqual((await parse({})).raids, []);
    assert.equal((await parse({ teams: 2 })).teams, 2);
    await assert.rejects(parse({ ...night, location: '' }), /where each raid is/);
    await assert.rejects(
      parse({ ...night, raids: [{ ...barrowDeeps, location: ' ' }] }),
      /where each raid is/,
    );
    await assert.rejects(parse({ teams: 5 }), /1 to 4 teams/);
    await assert.rejects(
      parse({ ...night, lootPluginId: 'bbbbbbbb-0000-4000-8000-00000000ffff' }),
      /Loot Systems/,
    );
    // A members event has no raids.
    assert.deepEqual((await parse({ ...night, kind: 'MEMBERS' })).raids, []);
  });
});
