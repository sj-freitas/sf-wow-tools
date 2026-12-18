import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { DiscordAPIError } from '@discordjs/rest';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import { hashReactors, parseDynamicTokens, parseLinkTokens } from './dynamic-content';
import type { ClassEmojiService } from '../discord/class-emojis.service';
import { TrackingService } from './tracking.service';

const POST = '11111111-2222-3333-4444-555555555555';
const BOT = 'bot-1';
/** A character row, as the roster stores it. */
const character = (
  firstName: string,
  lastName = '',
  over: Partial<{
    class: string;
    race: string;
    roles: string[];
    level: number;
    guilds: { roles?: string[]; mainSpec: string | null }[];
  }> = {},
) => ({
  firstName,
  lastName,
  class: 'Warrior',
  race: '',
  roles: ['TANK'],
  level: 60,
  // Its number for short links to its page.
  shortId: 42,
  // The guild attributes it has, as the roster query returns them.
  attributes: [] as { attribute: { name: string } }[],
  // The guild's membership, as the roster query returns it: the roles and main spec it plays
  // here. No roles of its own means the character's own are read.
  guilds: [{ roles: [], mainSpec: 'TANK' }],
  ...over,
});

const ana = { id: '1', name: 'Ana' };
const bruno = { id: '2', name: 'Bruno' };

const PART = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
/** The message a post has in Discord. */
const liveMessage = (over: Record<string, unknown> = {}) => ({
  partId: PART,
  messageId: 'm1',
  channelId: 'c1',
  serverId: 's1',
  postedAt: '2026-10-01T18:00:00.000Z',
  renderedContent: undefined as unknown,
  imageIds: [] as string[],
  embedLinks: true,
  ...over,
});
const post = (over: Record<string, unknown> = {}): any => ({
  id: POST,
  guildId: 'g1',
  name: 'Raid signup',
  config: {
    serverId: 's1',
    channelId: 'c1',
    parts: [
      {
        id: PART,
        content: `Going: {{reactions sourcePost="Raid signup" emoji=👍 show="reactions.map(r => r.name)"}}`,
        seedReactions: [] as string[],
        embedLinks: true,
        delaySeconds: 0,
        imageIds: [] as string[],
      },
    ],
  },
  state: { messages: [liveMessage()] },
  ...over,
});

describe('TrackingService', () => {
  let tasks: Record<string, any>;
  let rows: any[];
  let reactors: Record<string, { id: string; name: string }[]>;
  let readFails: Error | null;
  let edits: any[][];
  let created: any[];
  let deletedRows: string[];
  let taskUpdates: any[];
  let roster: Record<string, ReturnType<typeof character>[]>;
  let rosterTaskIds: string[];
  let linkTaskIds: string[];
  let events: any[];
  let serverRoles: { id: string; name: string }[];
  let members: { id: string; nick: string | null; name: string; roles: string[] }[];
  let membersIntentOff: boolean;
  let memberCalls: string[];
  let mainServer: boolean;
  let playerNames: Record<string, { username?: string; display?: string }>;
  let servers: string[];
  let channelServer: string | null;
  let unreadable: boolean;
  let nicknames: Record<string, string>;
  let nicknameLookups: string[];
  let channelList: string[];
  let messageLives: Record<string, string>;
  let probed: string[];
  let service: TrackingService;

  beforeEach(() => {
    tasks = { [POST]: post() };
    rows = [];
    reactors = { '👍': [ana, bruno, { id: BOT, name: 'Guild Assistant' }] };
    readFails = null;
    edits = [];
    created = [];
    deletedRows = [];
    taskUpdates = [];
    roster = {};
    rosterTaskIds = [];
    linkTaskIds = [];
    events = [];
    serverRoles = [];
    members = [];
    membersIntentOff = false;
    memberCalls = [];
    mainServer = true;
    playerNames = {};
    servers = ['s1'];
    channelServer = 's1';
    unreadable = false;
    channelList = [];
    nicknames = {};
    nicknameLookups = [];
    messageLives = {};
    probed = [];
    const prisma = {
      // The posts with roster tags, or with link tags, that are in Discord.
      $queryRaw: async (sql: TemplateStringsArray) =>
        (sql.join('').includes('link') ? linkTaskIds : rosterTaskIds).map((id) => ({ id })),
      guild: { findUnique: async () => ({ gameVersion: 'Forever', region: 'EU', realm: 'PVE' }) },
      scheduledTask: {
        findMany: async (args: any) =>
          Object.values(tasks).filter(
            (t: any) =>
              t.guildId === args.where.guildId &&
              (!args.where.id || args.where.id.in.includes(t.id)) &&
              (!args.where.name || t.name.toLowerCase() === args.where.name.equals.toLowerCase()),
          ),
        findUnique: async (args: any) => tasks[args.where.id] ?? null,
        update: async (args: any) => void taskUpdates.push(args.data),
      },
      // Events, as the query asks for them: the guild's, by id, not archived, in Discord.
      signupEvent: {
        findMany: async ({ where }: any) =>
          events.filter(
            (e) =>
              e.guildId === where.guildId &&
              where.id.in.includes(e.id) &&
              (where.archivedAt !== null || e.archivedAt === null) &&
              (where.messageId?.not !== null || e.messageId !== null),
          ),
      },
      discordServer: {
        findMany: async () => servers.map((discordId) => ({ discordId })),
        findFirst: async (args: any) => {
          if (args.where.isMain) return mainServer ? { discordId: 'main-server' } : null;
          return servers.includes(args.where.discordId) ? { id: 'x' } : null;
        },
      },
      player: {
        findMany: async (args: any) =>
          (args.where.discordUserId?.in ?? Object.keys(roster))
            .filter((id: string) => id in roster)
            .map((id: string) => ({
              discordUserId: id,
              discordUsername: playerNames[id]?.username ?? null,
              discordDisplayName: playerNames[id]?.display ?? null,
              characters: roster[id],
            })),
      },
      postTracking: {
        findMany: async (args: any) =>
          args?.where?.taskId
            ? rows.filter((r) => r.taskId === args.where.taskId)
            : rows.map((r) => ({ ...r, task: tasks[r.taskId], sourceTask: tasks[r.sourceTaskId] })),
        deleteMany: async (args: any) => void deletedRows.push(...args.where.id.in),
        create: async (args: any) => void created.push(args.data),
        update: async (args: any) => {
          Object.assign(
            rows.find((r) => r.id === args.where.id),
            args.data,
          );
        },
      },
    } as unknown as PrismaService;
    const bot = {
      getBotUserId: async () => BOT,
      getReactionUsers: async (_c: string, _m: string, emoji: string) => {
        if (readFails) throw readFails;
        return reactors[emoji] ?? [];
      },
      editMessage: async (...args: unknown[]) => void edits.push(args),
      listTextChannels: async () => channelList.map((id) => ({ id, name: id })),
      messageExists: async (channelId: string, messageId: string) => {
        probed.push(channelId);
        return messageLives[channelId] === messageId;
      },
      getChannelServerId: async () => channelServer,
      listRoles: async () => serverRoles,
      listGuildMembers: async () => {
        memberCalls.push('list');
        if (membersIntentOff) throw new Error('Missing Access');
        return members;
      },
      getGuildMember: async (_server: string, id: string) => {
        memberCalls.push(`get:${id}`);
        return members.find((m) => m.id === id) ?? null;
      },
      getMemberDisplayName: async (_server: string, userId: string) => {
        nicknameLookups.push(userId);
        return nicknames[userId] ?? null;
      },
      assertCanReadMessage: async () => {
        if (unreadable) throw new Error('Missing Access');
      },
    } as unknown as DiscordBotService;
    // The bot's emojis: a Warrior icon and a Tank icon, nothing else.
    const emojis = {
      forGame: () =>
        Promise.resolve((className: string | null) =>
          className === 'Warrior' ? { name: 'i_warrior_1', id: '11' } : null,
        ),
      rolesFor: () =>
        Promise.resolve((role: string) =>
          role === 'Tank' ? { name: 'r_tank_1', id: '12' } : null,
        ),
    } as unknown as ClassEmojiService;
    const config = {
      get: (key: string) => (key === 'SITE_URL' ? 'https://guildassistant.app' : undefined),
    } as unknown as ConfigService;
    service = new TrackingService(prisma, bot, emojis, config);
  });

  const trackingRow = (over: Record<string, unknown> = {}) => ({
    id: 'r1',
    taskId: POST,
    sourceTaskId: POST,
    sourceChannelId: null,
    sourceMessageId: null,
    postRef: 'name:raid signup#1',
    emoji: '👍',
    type: 'names',
    lastHash: null,
    lastUsers: [],
    ...over,
  });

  describe('finding the posts a text points at', () => {
    const resolve = (text: string, guild = 'g1', self?: string) =>
      service.resolveSources(guild, parseDynamicTokens(text), self);

    it('finds a post by its name, but only in the same guild', async () => {
      const sources = await resolve('{{reactions sourcePost="Raid signup" emoji=👍}}');
      assert.deepEqual(sources.get('name:raid signup#1'), { taskId: POST, part: 1 });
      await assert.rejects(
        resolve('{{reactions sourcePost="Raid signup" emoji=👍}}', 'other-guild'),
        /no post named/,
      );
    });

    it('finds a post by its name, whatever the letter case', async () => {
      const sources = await resolve('{{reactions sourcePost="RAID SIGNUP" emoji=👍}}');
      assert.deepEqual(sources.get('name:raid signup#1'), { taskId: POST, part: 1 });
    });

    it('finds the message of a post the bot made by its Discord message id', async () => {
      tasks[POST].state = {
        messages: [
          liveMessage({ messageId: '900000000000000001', channelId: '800000000000000001' }),
        ],
      };
      const sources = await resolve('{{reactions sourcePost=900000000000000001 emoji=👍}}');
      assert.deepEqual(sources.get('msgid:900000000000000001'), {
        message: { channelId: '800000000000000001', messageId: '900000000000000001' },
      });
    });

    describe('a bare message id of any message', () => {
      const id = '900000000000000009';

      it("is looked for in the guild's channels and remembered as channel + message", async () => {
        channelList = Array.from(
          { length: 20 },
          (_, i) => `80000000000000${String(i).padStart(4, '0')}`,
        );
        messageLives = { [channelList[13]]: id };
        const sources = await resolve(`{{reactions sourcePost=${id} emoji=👍}}`);
        assert.deepEqual(sources.get(`msgid:${id}`), {
          message: { channelId: channelList[13], messageId: id },
        });
        assert.ok(probed.length <= 16, 'stops asking once it is found');
      });

      it('prefers a post the bot made, without asking any channel', async () => {
        tasks[POST].state = {
          messages: [liveMessage({ messageId: id, channelId: '800000000000000001' })],
        };
        channelList = ['800000000000000002'];
        await resolve(`{{reactions sourcePost=${id} emoji=👍}}`);
        assert.deepEqual(probed, []);
      });

      it('is refused, saying where it looked, when no channel has it', async () => {
        channelList = ['800000000000000002', '800000000000000003'];
        await assert.rejects(
          resolve(`{{reactions sourcePost=${id} emoji=👍}}`),
          /No message with the id .* was found.*Read Message History/,
        );
        assert.equal(probed.length, 2);
      });
    });

    describe("a message link (any message, not only the bot's)", () => {
      const link = 'https://discord.com/channels/s1/800000000000000002/900000000000000002';
      const numericLink =
        'https://discord.com/channels/100000000000000001/800000000000000002/900000000000000002';
      beforeEach(() => {
        servers = ['100000000000000001'];
        channelServer = '100000000000000001';
      });

      it('is accepted when its server belongs to the guild and the bot can read it', async () => {
        const sources = await resolve(`{{reactions sourcePost="${numericLink}" emoji=👍}}`);
        assert.deepEqual(sources.get('msg:800000000000000002/900000000000000002'), {
          message: { channelId: '800000000000000002', messageId: '900000000000000002' },
        });
        assert.ok(link);
      });

      it('is refused for a server of another guild', async () => {
        servers = [];
        await assert.rejects(
          resolve(`{{reactions sourcePost="${numericLink}" emoji=👍}}`),
          /not part of this guild/,
        );
      });

      it('is refused when the channel is not in that server (an edited link)', async () => {
        channelServer = '199999999999999999';
        await assert.rejects(
          resolve(`{{reactions sourcePost="${numericLink}" emoji=👍}}`),
          /does not point at a channel of that server/,
        );
      });

      it('is refused, with the reason, when the bot cannot read the message', async () => {
        unreadable = true;
        await assert.rejects(
          resolve(`{{reactions sourcePost="${numericLink}" emoji=👍}}`),
          /bot cannot read.*Missing Access/,
        );
      });

      it('reads its reactions, and keeps the message as the row source', async () => {
        const tokens = parseDynamicTokens(`{{reactions sourcePost="${numericLink}" emoji=👍}}`);
        const sources = await resolve(`{{reactions sourcePost="${numericLink}" emoji=👍}}`);
        const people = await service.fetchPeople('g1', tokens, sources);
        assert.deepEqual(people.get(`${tokens[0].ref}|👍`), [
          { ...ana, characters: [], displayName: 'Ana' },
          { ...bruno, characters: [], displayName: 'Bruno' },
        ]);
        await service.syncTracking(POST, tokens, sources);
        assert.deepEqual(
          [created[0].sourceTaskId, created[0].sourceChannelId, created[0].sourceMessageId],
          [null, '800000000000000002', '900000000000000002'],
        );
      });
    });

    it('refuses a name nobody has, and a name two posts share', async () => {
      await assert.rejects(
        resolve('{{reactions sourcePost="Nope" emoji=👍}}'),
        /no post named "Nope"/,
      );
      tasks['22222222-2222-3333-4444-555555555555'] = post({
        id: '22222222-2222-3333-4444-555555555555',
      });
      await assert.rejects(
        resolve('{{reactions sourcePost="raid signup" emoji=👍}}'),
        /2 posts are named/,
      );
    });

    it('lets a post point at itself, once it has an id', async () => {
      assert.equal((await resolve('{{reactions emoji=👍}}')).size, 0);
      assert.deepEqual((await resolve('{{reactions emoji=👍}}', 'g1', POST)).get('self#1'), {
        taskId: POST,
        part: 1,
      });
    });

    it('keeps what was found on save, so renaming the other post breaks nothing', async () => {
      rows = [trackingRow({ postRef: 'name:old name#1' })];
      const tokens = parseDynamicTokens('{{reactions sourcePost="Old name" emoji=👍}}');
      const sources = await service.sourceMap(POST, 'g1', tokens);
      assert.deepEqual(sources.get('name:old name#1'), { taskId: POST, part: 1 });
    });

    it('shows nobody for a tag that points nowhere when posting', async () => {
      const tokens = parseDynamicTokens('{{reactions sourcePost="Gone" emoji=👍}}');
      const sources = await service.sourceMap(POST, 'g1', tokens);
      assert.equal(sources.size, 0);
      const people = await service.fetchPeople('g1', tokens, sources);
      assert.deepEqual(people.get('name:gone#1|👍'), []);
    });
  });

  describe('saving', () => {
    const sync = (text: string, people?: Map<string, any>) => {
      const tokens = parseDynamicTokens(text);
      return service.syncTracking(
        POST,
        tokens,
        new Map(tokens.map((t) => [t.ref, { taskId: POST }])),
        people,
      );
    };

    it('adds a row per tag, and removes rows whose tag is gone', async () => {
      rows = [trackingRow({ id: 'old', emoji: '🔥' })];
      await sync(
        `{{reactions sourcePost="Raid signup" emoji=👍 show="reactions.map(r => r.name)"}}`,
      );
      assert.deepEqual(deletedRows, ['old']);
      assert.deepEqual(
        created.map((c) => [c.taskId, c.sourceTaskId, c.postRef, c.emoji, c.type]),
        [[POST, POST, 'name:raid signup#1', '👍', 'custom']],
      );
    });

    it('keeps a row that is still in the text and seeds new rows so nothing looks changed', async () => {
      rows = [trackingRow()];
      const people = new Map([[`name:raid signup#1|🔥`, [ana]]]);
      await sync(
        `{{reactions sourcePost="Raid signup" emoji=👍 show="reactions.map(r => r.name)"}} {{reactions sourcePost="Raid signup" emoji=🔥 show="reactions.length"}}`,
        people,
      );
      assert.deepEqual(deletedRows, []);
      assert.equal(created.length, 1);
      assert.equal(created[0].lastHash, hashReactors([ana]));
    });

    it('stores tags that point at a post by name with that name as the reference', async () => {
      await sync(
        '{{reactions sourcePost="Raid signup" emoji=🔥 show="reactions.map(r => r.tag)"}}',
      );
      assert.equal(created[0].postRef, 'name:raid signup#1');
    });

    it('removes every row when the tags are removed from the text', async () => {
      rows = [trackingRow()];
      await sync('No tags');
      assert.deepEqual(deletedRows, ['r1']);
    });
  });

  describe('reading reactions', () => {
    it('leaves the bot out', async () => {
      assert.deepEqual(await service.readReactors(service.locationOfTask(tasks[POST]), '👍'), [
        ana,
        bruno,
      ]);
    });

    it('finds nobody for a post that is not in Discord', async () => {
      tasks[POST].state = {};
      assert.deepEqual(await service.readReactors(service.locationOfTask(tasks[POST]), '👍'), []);
      assert.deepEqual(await service.readReactors(null, '👍'), []);
      tasks[POST].state = { messages: [liveMessage({ deleted: true })] };
      assert.equal(service.locationOfTask(tasks[POST]), null);
    });

    it('finds nobody when the message was deleted, but reports other Discord errors', async () => {
      readFails = new DiscordAPIError(
        { code: 10008, message: 'Unknown Message' },
        10008,
        404,
        'GET',
        '',
        {},
      );
      assert.deepEqual(await service.readReactors(service.locationOfTask(tasks[POST]), '👍'), []);
      readFails = new Error('rate limited');
      await assert.rejects(
        service.readReactors(service.locationOfTask(tasks[POST]), '👍'),
        /rate limited/,
      );
    });
  });

  describe('characters', () => {
    const tag = `{{reactions sourcePost="Raid signup" emoji=👍 show="reactions.flatMap(r => r.characters.map(c => c.name))"}}`;
    const fetch = async () => {
      const [token] = parseDynamicTokens(tag);
      const people = await service.fetchPeople(
        'g1',
        [token],
        new Map([[token.ref, { taskId: POST }]]),
      );
      return people.get('name:raid signup#1|👍') ?? [];
    };

    it('gives each person their characters, or an empty list when they have none', async () => {
      roster = { [ana.id]: [character('Merric', 'Stone', { roles: ['TANK', 'MELEE_DPS'] })] };
      const [first, second] = await fetch();
      assert.deepEqual(first.characters, [
        {
          name: 'Merric Stone',
          firstName: 'Merric',
          lastName: 'Stone',
          attributes: [],
          class: 'Warrior',
          race: '',
          roles: ['Tank', 'Melee DPS'],
          // The main spec the guild gave it, written for people like `roles`.
          mainSpec: 'Tank',
          level: 60,
          // Icons as emoji text; '' for Melee, which has none here.
          classIcon: '<:i_warrior_1:11>',
          roleIcons: ['<:r_tank_1:12>', ''],
        },
      ]);
      assert.deepEqual(second.characters, []);
    });

    it('lists every character, with its own attributes, class and roles', async () => {
      roster = {
        [ana.id]: [
          {
            ...character('Merric'),
            attributes: [{ attribute: { name: 'Switcher' } }, { attribute: { name: 'Main' } }],
          },
          character('Olga', '', { class: 'Priest', roles: ['HEALER'] }),
        ],
      };
      const [first] = await fetch();
      assert.deepEqual(
        first.characters?.map((c) => [c.name, c.attributes, c.class, c.roles]),
        [
          // A guild's "Main" is just one of its attributes now, sorted with the rest.
          ['Merric', ['Main', 'Switcher'], 'Warrior', ['Tank']],
          ['Olga', [], 'Priest', ['Healer']],
        ],
      );
    });

    it('updates the post when a character changes, even if the reactions did not', async () => {
      tasks[POST].config.parts[0].content = `Going: ${tag}`;
      rows = [trackingRow()];
      await service.refreshDue();
      assert.equal(edits[0][2], 'Going: ');
      tasks[POST].state.messages[0].renderedContent = 'Going: ';
      roster = { [ana.id]: [character('Merric')] };
      assert.equal(await service.refreshDue(), 1);
      assert.equal(edits[1][2], 'Going: Merric');
    });
  });

  describe('server nicknames (displayName)', () => {
    const token = () =>
      parseDynamicTokens(
        '{{reactions sourcePost="Raid signup" emoji=👍 show="reactions.length"}}',
      )[0];

    it("gives each person their nickname in the message's server, else their Discord name", async () => {
      nicknames = { [ana.id]: 'Ana (Tank)' };
      const people = await service.fetchPeople(
        'g1',
        [token()],
        new Map([[token().ref, { taskId: POST }]]),
      );
      assert.deepEqual(
        people.get(`name:raid signup#1|👍`)?.map((p) => p.displayName),
        ['Ana (Tank)', 'Bruno'],
      );
    });

    it('asks Discord for the nickname only once the reactions changed, and only for new people', async () => {
      tasks[POST].config.parts[0].content =
        'Going: {{reactions sourcePost="Raid signup" emoji=👍 show="reactions.map(r => r.displayName)"}}';
      nicknames = { [ana.id]: 'Ana (Tank)', [bruno.id]: 'Bruno (Heal)' };
      rows = [
        trackingRow({
          lastHash: hashReactors([{ ...ana, characters: [] }]),
          lastUsers: [{ ...ana, characters: [], displayName: 'Ana (Tank)' }],
        }),
      ];
      await service.refreshDue();
      assert.deepEqual(nicknameLookups, [bruno.id]);
      assert.equal(edits[0][2], 'Going: Ana (Tank), Bruno (Heal)');
    });

    it('does not ask at all while nothing changed', async () => {
      rows = [
        trackingRow({
          lastHash: hashReactors([
            { ...ana, characters: [] },
            { ...bruno, characters: [] },
          ]),
        }),
      ];
      await service.refreshDue();
      assert.deepEqual(nicknameLookups, []);
    });

    it('is the Discord name for someone who is not in the server any more', async () => {
      const people = await service.fetchPeople(
        'g1',
        [token()],
        new Map([[token().ref, { taskId: POST }]]),
      );
      assert.deepEqual(
        people.get(`name:raid signup#1|👍`)?.map((p) => p.displayName),
        ['Ana', 'Bruno'],
      );
    });
  });

  describe('custom emoji', () => {
    it('reads reactions of a server emoji written as <:name:id> or <a:name:id>', async () => {
      reactors['raid:123456789012345678'] = [ana];
      for (const written of ['<:raid:123456789012345678>', '<a:raid:123456789012345678>']) {
        const [token] = parseDynamicTokens(
          `{{reactions sourcePost="Raid signup" emoji=${written} show="reactions.map(r => r.name)"}}`,
        );
        assert.equal(token.emoji, 'raid:123456789012345678');
        const people = await service.fetchPeople(
          'g1',
          [token],
          new Map([[token.ref, { taskId: POST }]]),
        );
        assert.deepEqual(people.get(`name:raid signup#1|raid:123456789012345678`), [
          { ...ana, characters: [], displayName: 'Ana' },
        ]);
      }
    });
  });

  describe('a post with several messages', () => {
    const PART_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const partOf = (id: string, content: string) => ({
      id,
      content,
      seedReactions: [] as string[],
      embedLinks: true,
      delaySeconds: 0,
      imageIds: [] as string[],
    });

    beforeEach(() => {
      tasks[POST].config.parts = [
        partOf(PART, 'First: {{reactions emoji=👍 show="reactions.length"}}'),
        partOf(PART_B, 'Second: {{reactions emoji=👍 show="reactions.map(r => r.name)"}}'),
      ];
      tasks[POST].state = {
        messages: [liveMessage(), liveMessage({ partId: PART_B, messageId: 'm2' })],
      };
    });

    it('finds the message of the part a tag asks for', () => {
      assert.deepEqual(service.locationOfTask(tasks[POST], 1), {
        channelId: 'c1',
        messageId: 'm1',
      });
      assert.deepEqual(service.locationOfTask(tasks[POST], 2), {
        channelId: 'c1',
        messageId: 'm2',
      });
      assert.equal(service.locationOfTask(tasks[POST], 3), null);
    });

    it('reads the reactions of the second message of another post', async () => {
      const tokens = parseDynamicTokens('{{reactions sourcePost="Raid signup" part=2 emoji=👍}}');
      const sources = await service.resolveSources('g1', tokens);
      assert.deepEqual(sources.get('name:raid signup#2'), { taskId: POST, part: 2 });
      readFails = null;
      const people = await service.fetchPeople('g1', tokens, sources);
      assert.equal(people.get('name:raid signup#2|👍')?.length, 2);
    });

    it('keeps which message a row reads in its reference', async () => {
      rows = [trackingRow({ postRef: 'name:raid signup#2' })];
      const tokens = parseDynamicTokens('{{reactions sourcePost="Raid signup" part=2 emoji=👍}}');
      const sources = await service.sourceMap(POST, 'g1', tokens);
      assert.deepEqual(sources.get('name:raid signup#2'), { taskId: POST, part: 2 });
    });

    it('edits each message of the post whose text changed, and only those', async () => {
      // Each tag reads its own message (no sourcePost); the first one shows a count.
      rows = [trackingRow({ postRef: 'self#1', sourceTaskId: POST })];
      tasks[POST].config.parts[0].content = 'First: {{reactions emoji=👍 show="reactions.length"}}';
      tasks[POST].config.parts[1].content = 'Second, no tags';
      assert.equal(await service.refreshDue(), 1);
      assert.deepEqual(
        edits.map((e) => [e[1], e[2]]),
        [['m1', 'First: 2']],
      );
    });

    it('marks only the message that is gone when Discord says so', async () => {
      rows = [trackingRow({ postRef: 'self#1', sourceTaskId: POST })];
      tasks[POST].config.parts[0].content = 'First: {{reactions emoji=👍 show="reactions.length"}}';
      tasks[POST].config.parts[1].content = 'Second, no tags';
      const bot = (service as any).bot;
      bot.editMessage = async () => {
        throw new DiscordAPIError(
          { code: 10008, message: 'Unknown Message' },
          10008,
          404,
          'PATCH',
          '',
          {},
        );
      };
      await service.refreshDue();
      const saved = taskUpdates.at(-1).state.messages;
      assert.deepEqual(
        saved.map((m: any) => [m.messageId, m.deleted]),
        [
          ['m1', true],
          ['m2', undefined],
        ],
      );
    });
  });

  describe('the guild roster ({{roster …}})', () => {
    const rosterTag =
      'Tanks: {{roster show="roster.filter(c => c.roles.includes(\'Tank\')).map(c => c.name)"}}';

    beforeEach(() => {
      rosterTaskIds = [POST];
      tasks[POST].config.parts[0].content = rosterTag;
      tasks[POST].state.messages[0].renderedContent = 'Tanks: ';
      roster = {};
    });

    it('gives every character an armory link from the game version, or none', async () => {
      roster = { '10': [character('Merric', 'Stone')] };
      const [entry] = await service.loadRoster('g1');
      assert.equal(
        entry.armoryLink,
        'https://worldofwarcraft.blizzard.com/forever/eu/armory/character/merric-stone',
      );
    });

    it('gives every character a short link to its page on the site', async () => {
      roster = { '10': [character('Merric', 'Stone')] };
      const [entry] = await service.loadRoster('g1');
      assert.equal(entry.shortLink, 'https://guildassistant.app/short?c=xGty8');
    });

    it('gives every character its class and role icons, ready to post', async () => {
      roster = { '10': [character('Merric', 'Stone')] };
      const [entry] = await service.loadRoster('g1');
      assert.equal(entry.classIcon, '<:i_warrior_1:11>');
      assert.deepEqual(entry.roleIcons, ['<:r_tank_1:12>']);
    });

    it('gives every character its guild attributes, as names A–Z', async () => {
      roster = {
        '10': [
          character('Merric', 'Stone', {
            attributes: [{ attribute: { name: 'Switcher' } }, { attribute: { name: 'Bank' } }],
          } as never),
          character('Zed', ''),
        ],
      };
      const entries = await service.loadRoster('g1');
      assert.deepEqual(
        entries.map((entry) => [entry.firstName, entry.attributes]),
        [
          ['Merric', ['Bank', 'Switcher']],
          ['Zed', []],
        ],
      );
    });

    it('gives every character the main spec this guild set, written for people', async () => {
      roster = {
        '10': [
          character('Merric', 'Stone', {
            roles: ['TANK', 'MELEE_DPS'],
            guilds: [{ mainSpec: 'MELEE_DPS' }],
          }),
          // Nobody said, and it plays two roles: null, not an empty string, so an expression can
          // tell.
          character('Zed', '', { roles: ['TANK', 'HEALER'], guilds: [{ mainSpec: null }] }),
          // Nobody said either, but it plays one role: that role.
          character('Nym', '', { roles: ['HEALER'], guilds: [{ mainSpec: null }] }),
        ],
      };
      const entries = await service.loadRoster('g1');
      assert.deepEqual(
        entries.map((entry) => [entry.firstName, entry.mainSpec]),
        [
          ['Merric', 'Melee DPS'],
          ['Nym', 'Healer'],
          ['Zed', null],
        ],
      );
    });

    it('gives the roles this guild plays it as, not the character’s own', async () => {
      roster = {
        '10': [
          // The character can tank or heal; this guild only ever plays it as a healer, and its
          // main spec here follows from that one role.
          character('Merric', 'Stone', {
            roles: ['TANK', 'HEALER'],
            guilds: [{ roles: ['HEALER'], mainSpec: null }],
          }),
          // This guild has said nothing: the character's own roles.
          character('Zed', '', {
            roles: ['TANK', 'HEALER'],
            guilds: [{ roles: [], mainSpec: null }],
          }),
        ],
      };
      const entries = await service.loadRoster('g1');
      assert.deepEqual(
        entries.map((entry) => [entry.firstName, entry.roles, entry.mainSpec]),
        [
          ['Merric', ['Healer'], 'Healer'],
          ['Zed', ['Tank', 'Healer'], null],
        ],
      );
    });

    it('carries the race through, empty when it is unknown', async () => {
      roster = {
        '10': [character('Merric', 'Stone', { race: 'Human' }), character('Zed', '')],
      };
      const entries = await service.loadRoster('g1');
      // Sorted by name: "Merric Stone" before "Zed".
      assert.deepEqual(
        entries.map((e) => e.race),
        ['Human', ''],
      );
    });

    it('lists every character of the guild with who plays it, sorted by name', async () => {
      roster = {
        '20': [character('Zed', '', { class: 'Rogue', roles: ['MELEE_DPS'] })],
        '10': [
          character('Merric', 'Stone'),
          character('Olga', '', { class: 'Priest', roles: ['HEALER'] }),
        ],
      };
      playerNames = { '10': { username: 'ana', display: 'Ana' }, '20': { username: 'zoe' } };
      const entries = await service.loadRoster('g1');
      assert.deepEqual(
        entries.map((e) => [
          e.name,
          e.class,
          e.roles,
          e.attributes,
          e.discordUser.id,
          e.discordUser.name,
        ]),
        [
          ['Merric Stone', 'Warrior', ['Tank'], [], '10', 'Ana'],
          ['Olga', 'Priest', ['Healer'], [], '10', 'Ana'],
          ['Zed', 'Rogue', ['Melee DPS'], [], '20', 'zoe'],
        ],
      );
    });

    describe('the Discord user of each character (nickname and roles)', () => {
      beforeEach(() => {
        roster = { '10': [character('Merric')], '20': [character('Zed')] };
        playerNames = { '10': { username: 'ana', display: 'Ana' } };
        serverRoles = [
          { id: 'r1', name: 'Officer' },
          { id: 'r2', name: 'Raider' },
          { id: 'r3', name: 'Unused' },
        ];
        members = [{ id: '10', nick: 'Ana (Tank)', name: 'Ana', roles: ['r1', 'r2', 'gone'] }];
      });

      it('gives their nickname in the main server and the names of their Discord roles', async () => {
        const [merric, zed] = await service.loadRoster('g1');
        assert.deepEqual(merric.discordUser, {
          id: '10',
          tag: '<@10>',
          name: 'Ana',
          displayName: 'Ana (Tank)',
          roles: ['Officer', 'Raider'],
        });
        // Not in the member list: their Discord name and no roles.
        assert.deepEqual([zed.discordUser.displayName, zed.discordUser.roles], ['20', []]);
      });

      it('uses the Discord name as the display name when they have no nickname', async () => {
        members = [{ id: '10', nick: null, name: 'Ana', roles: [] }];
        assert.equal((await service.loadRoster('g1'))[0].discordUser.displayName, 'Ana');
      });

      it('looks members up one by one when the Server Members Intent is off', async () => {
        membersIntentOff = true;
        const [merric] = await service.loadRoster('g1');
        assert.deepEqual(memberCalls, ['list', 'get:10', 'get:20']);
        assert.deepEqual(merric.discordUser.roles, ['Officer', 'Raider']);
      });

      it('keeps what it found for a few minutes instead of asking Discord every minute', async () => {
        await service.loadRoster('g1');
        await service.loadRoster('g1');
        assert.deepEqual(memberCalls, ['list']);
      });

      it('shows no roles, and does not remember it, when Discord cannot be reached', async () => {
        serverRoles = null as never;
        const [merric] = await service.loadRoster('g1');
        assert.deepEqual([merric.discordUser.displayName, merric.discordUser.roles], ['Ana', []]);
        serverRoles = [{ id: 'r1', name: 'Officer' }];
        assert.deepEqual((await service.loadRoster('g1'))[0].discordUser.roles, ['Officer']);
      });

      it('does not ask Discord for a guild without a main server or without characters', async () => {
        mainServer = false;
        await service.loadRoster('g1');
        roster = {};
        mainServer = true;
        await service.loadRoster('g1');
        assert.deepEqual(memberCalls, []);
      });
    });

    it('falls back to the Discord id when no name is known', async () => {
      roster = { '30': [character('Kim')] };
      assert.equal((await service.loadRoster('g1'))[0].discordUser.name, '30');
    });

    it('only loads the roster for text that has roster tags, once per guild', async () => {
      roster = { '10': [character('Merric')] };
      const cache = new Map();
      assert.equal(await service.rosterOf('g1', 'No tags here', cache), undefined);
      assert.equal(cache.size, 0);
      const first = await service.rosterOf('g1', rosterTag, cache);
      const second = await service.rosterOf('g1', rosterTag, cache);
      assert.equal(first?.tokens.length, 1);
      assert.equal(first?.entries, second?.entries);
    });

    it('writes the post again when the roster is not the one it was written from, and remembers it', async () => {
      roster = { '10': [character('Merric')] };
      assert.equal(await service.refreshDue(), 1);
      assert.deepEqual(edits, [
        ['c1', 'm1', 'Tanks: Merric', { suppressEmbeds: false, quiet: true }],
      ]);
      const saved = taskUpdates.at(-1).state;
      assert.equal(saved.messages[0].renderedContent, 'Tanks: Merric');
      assert.match(saved.rosterHash, /^[0-9a-f]{64}$/);
    });

    it('does nothing more while the roster hash is the same', async () => {
      roster = { '10': [character('Merric')] };
      await service.refreshDue();
      const remembered = taskUpdates.at(-1).state;
      tasks[POST].state = remembered;
      edits.length = 0;
      taskUpdates.length = 0;
      assert.equal(await service.refreshDue(), 0);
      assert.deepEqual([edits, taskUpdates], [[], []]);
    });

    it('updates again when a character joins, leaves or changes', async () => {
      roster = { '10': [character('Merric')] };
      await service.refreshDue();
      tasks[POST].state = taskUpdates.at(-1).state;
      roster = { '10': [character('Merric'), character('Bolt')] };
      assert.equal(await service.refreshDue(), 1);
      assert.equal(edits.at(-1)?.[2], 'Tanks: Bolt, Merric');
      tasks[POST].state = taskUpdates.at(-1).state;
      roster = {
        '10': [character('Merric', '', { roles: ['HEALER'] }), character('Bolt')],
      };
      await service.refreshDue();
      assert.equal(edits.at(-1)?.[2], 'Tanks: Bolt');
    });

    it('remembers the new hash even when the text does not change, without editing', async () => {
      roster = {};
      assert.equal(await service.refreshDue(), 0);
      assert.deepEqual(edits, []);
      assert.match(taskUpdates.at(-1).state.rosterHash, /^[0-9a-f]{64}$/);
    });

    it('skips posts that are not in Discord', async () => {
      tasks[POST].state = { messages: [liveMessage({ deleted: true })] };
      roster = { '10': [character('Merric')] };
      assert.equal(await service.refreshDue(), 0);
      assert.deepEqual(edits, []);
    });

    it('fills in reactions and the roster in the same message', async () => {
      tasks[POST].config.parts[0].content =
        'Going {{reactions emoji=👍 show="reactions.length"}} of {{roster show="roster.length"}}';
      roster = { '10': [character('Merric'), character('Olga')] };
      rows = [trackingRow({ postRef: 'self#1', sourceTaskId: POST })];
      await service.refreshDue();
      assert.equal(edits[0][2], 'Going 2 of 2');
    });
  });

  describe('links to posts and events ({{link …}})', () => {
    const GUIDE = '22222222-3333-4444-8555-666666666666';
    const EVENT = '33333333-4444-4555-8666-777777777777';
    const ELSEWHERE = '44444444-5555-4666-8777-888888888888';
    const PART2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const partOf = (id: string) => ({
      id,
      content: 'Read me',
      seedReactions: [],
      embedLinks: true,
      delaySeconds: 0,
      imageIds: [],
    });
    /** A post of two messages, in channel c2: both in Discord unless said otherwise. */
    const guide = (over: Record<string, unknown> = {}) =>
      post({
        id: GUIDE,
        name: 'Guide',
        config: { serverId: 's1', channelId: 'c2', parts: [partOf(PART), partOf(PART2)] },
        state: {
          messages: [
            liveMessage({ messageId: 'g1', channelId: 'c2' }),
            liveMessage({ partId: PART2, messageId: 'g2', channelId: 'c2' }),
          ],
        },
        ...over,
      });
    const event = (over: Record<string, unknown> = {}) => ({
      id: EVENT,
      guildId: 'g1',
      serverId: 's1',
      channelId: 'c3',
      messageId: 'e1',
      archivedAt: null,
      ...over,
    });
    const resolve = async (text: string) =>
      Object.fromEntries(await service.resolveLinks('g1', parseLinkTokens(text)));

    beforeEach(() => {
      tasks[GUIDE] = guide();
      events = [event()];
    });

    it("links a post to its first message, or the one part names, in the post's own server", async () => {
      assert.deepEqual(await resolve(`{{link id=${GUIDE}}} {{link id=${GUIDE} part=2}}`), {
        [`${GUIDE}#1`]: 'https://discord.com/channels/s1/c2/g1',
        [`${GUIDE}#2`]: 'https://discord.com/channels/s1/c2/g2',
      });
    });

    it('links an event to its sign-up post, which is its only message', async () => {
      assert.deepEqual(await resolve(`{{link id=${EVENT}}} {{link id=${EVENT} part=2}}`), {
        [`${EVENT}#1`]: 'https://discord.com/channels/s1/c3/e1',
      });
    });

    it('finds nothing for an id that is neither a post nor an event', async () => {
      assert.deepEqual(await resolve(`{{link id=${ELSEWHERE}}}`), {});
    });

    it('finds nothing for a post or event that is not in Discord (yet, or any more)', async () => {
      tasks[GUIDE] = guide({ state: {} });
      events = [event({ messageId: null })];
      assert.deepEqual(await resolve(`{{link id=${GUIDE}}} {{link id=${EVENT}}}`), {});
      // A message deleted in Discord, a part that has none, and an archived event.
      tasks[GUIDE] = guide({
        state: { messages: [liveMessage({ messageId: 'g1', channelId: 'c2', deleted: true })] },
      });
      events = [event({ archivedAt: new Date() })];
      assert.deepEqual(
        await resolve(`{{link id=${GUIDE}}} {{link id=${GUIDE} part=2}} {{link id=${EVENT}}}`),
        {},
      );
    });

    it("finds nothing for another guild's post or event, even when it is in Discord", async () => {
      tasks[GUIDE] = guide({ guildId: 'g2' });
      events = [event({ guildId: 'g2' })];
      assert.deepEqual(await resolve(`{{link id=${GUIDE}}} {{link id=${EVENT}}}`), {});
    });

    it('does not ask the database anything for a text without link tags', async () => {
      assert.equal(await service.linksOf('g1', ['Plain text', '{{roster}}']), undefined);
    });

    it('leaves a tag written wrongly as it is, rather than stop the post', async () => {
      // Saving refuses it; text saved before link tags existed may still have one.
      const links = await service.linksOf('g1', ['{{link id=nope}}', `{{link id=${GUIDE}}}`]);
      assert.deepEqual(
        links?.tokens.map((token) => token.id),
        [GUIDE],
      );
    });

    describe('kept up to date by the worker', () => {
      beforeEach(() => {
        linkTaskIds = [POST];
        tasks[GUIDE] = guide({ state: {} });
        tasks[POST].config.parts[0].content = `Read {{link id=${GUIDE} text="the guide"}} first`;
        tasks[POST].state.messages[0].renderedContent = 'Read  first';
      });

      it('remembers where the links point without editing while that changes nothing', async () => {
        assert.equal(await service.refreshDue(), 0);
        assert.deepEqual(edits, []);
        assert.match(taskUpdates.at(-1).state.linksHash, /^[0-9a-f]{64}$/);
        tasks[POST].state = taskUpdates.at(-1).state;
        taskUpdates.length = 0;
        assert.equal(await service.refreshDue(), 0);
        assert.deepEqual(taskUpdates, [], 'the same links: nothing written');
      });

      it('puts the link in once the post it points at is sent, and takes it out when deleted', async () => {
        await service.refreshDue();
        tasks[POST].state = taskUpdates.at(-1).state;
        tasks[GUIDE] = guide();
        assert.equal(await service.refreshDue(), 1);
        assert.deepEqual(edits, [
          [
            'c1',
            'm1',
            'Read [the guide](https://discord.com/channels/s1/c2/g1) first',
            { suppressEmbeds: false, quiet: true },
          ],
        ]);
        tasks[POST].state = taskUpdates.at(-1).state;
        assert.equal(
          tasks[POST].state.messages[0].renderedContent,
          'Read [the guide](https://discord.com/channels/s1/c2/g1) first',
        );
        tasks[GUIDE] = guide({ state: {} });
        assert.equal(await service.refreshDue(), 1);
        assert.equal(edits.at(-1)?.[2], 'Read  first');
      });

      it('skips posts that are not in Discord', async () => {
        tasks[POST].state = { messages: [liveMessage({ deleted: true })] };
        tasks[GUIDE] = guide();
        assert.equal(await service.refreshDue(), 0);
        assert.deepEqual(edits, []);
      });

      it('fills links in when reactions change too', async () => {
        tasks[GUIDE] = guide();
        tasks[POST].config.parts[0].content =
          `{{reactions emoji=👍 show="reactions.length"}} read {{link id=${GUIDE}}}`;
        rows = [trackingRow({ postRef: 'self#1', sourceTaskId: POST })];
        linkTaskIds = [];
        await service.refreshDue();
        assert.equal(edits[0][2], '2 read https://discord.com/channels/s1/c2/g1');
      });
    });
  });

  describe('the worker pass', () => {
    it('edits the post when reactions changed, quietly, and remembers what it wrote', async () => {
      rows = [trackingRow()];
      assert.equal(await service.refreshDue(), 1);
      assert.deepEqual(edits, [
        ['c1', 'm1', 'Going: Ana, Bruno', { suppressEmbeds: false, quiet: true }],
      ]);
      assert.equal(taskUpdates[0].state.messages[0].renderedContent, 'Going: Ana, Bruno');
      assert.equal(rows[0].lastHash, hashReactors([ana, bruno]));
    });

    it('does nothing more when the hash of who reacted is unchanged', async () => {
      rows = [trackingRow({ lastHash: hashReactors([ana, bruno]), lastUsers: [ana, bruno] })];
      assert.equal(await service.refreshDue(), 0);
      assert.deepEqual([edits, taskUpdates], [[], []]);
    });

    it('updates again when someone un-reacts', async () => {
      rows = [trackingRow()];
      await service.refreshDue();
      tasks[POST].state.messages[0].renderedContent = 'Going: Ana, Bruno';
      reactors['👍'] = [ana];
      assert.equal(await service.refreshDue(), 1);
      assert.equal(edits[1][2], 'Going: Ana');
    });

    it('skips posts that are not in Discord', async () => {
      tasks[POST].state = { messages: [liveMessage({ deleted: true })] };
      rows = [trackingRow()];
      assert.equal(await service.refreshDue(), 0);
      assert.deepEqual(edits, []);
    });

    it('keeps going and leaves the post alone when Discord fails for a moment', async () => {
      rows = [trackingRow()];
      readFails = new Error('Discord is down');
      assert.equal(await service.refreshDue(), 0);
      assert.deepEqual(edits, []);
    });

    it("shows another post's reactions in this post", async () => {
      const source = '99999999-2222-3333-4444-555555555555';
      tasks[source] = post({
        id: source,
        name: 'Roster',
        state: { messages: [liveMessage({ messageId: 'm9', channelId: 'c9' })] },
      });
      tasks[POST].config.parts[0].content =
        `Signed up: {{reactions sourcePost="Roster" emoji=👍 show="reactions.length"}}`;
      rows = [trackingRow({ sourceTaskId: source, postRef: 'name:roster#1', type: 'number' })];
      await service.refreshDue();
      assert.equal(edits[0][0], 'c1');
      assert.equal(edits[0][2], 'Signed up: 2');
    });
  });
});
