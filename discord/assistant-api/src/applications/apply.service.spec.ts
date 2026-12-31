import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BadGatewayException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { ArmoryEquipmentService } from '../armory/armory-equipment.service';
import type { ArmoryLookupService } from '../armory/armory-lookup.service';
import type { CharacterLogService } from '../characters/character-log.service';
import type { CharactersService, NewCharacter } from '../characters/characters.service';
import type { GuildAttributesService } from '../characters/guild-attributes.service';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import type { ProblemsService } from '../problems/problems.service';
import type { RealtimeService } from '../realtime/realtime.service';
import type {
  ApplicationSettingsDto,
  ApplicationSettingsService,
} from './application-settings.service';
import { ApplyService, type ApplicationDraft } from './apply.service';

const GUILD = {
  id: 'g1',
  name: 'Relic Hunters',
  gameVersion: 'Forever',
  region: 'EU',
  realm: 'RP',
};
const DRAFT: ApplicationDraft = {
  guildId: 'g1',
  applicant: { discordUserId: 'user-1', username: 'ana', displayName: 'Ana' },
  name: { firstName: 'Shivan', lastName: 'Darkwhisp' },
  primaryRole: 'HEALER',
  optionalRole: null,
  referral: 'Bo',
  introduction: null,
  isPrivate: false,
};

describe('ApplyService', () => {
  let settings: ApplicationSettingsDto;
  let found: any;
  let equipment: () => Promise<any>;
  let addResult: string;
  let openApplications: number;
  let postFails: Error | null;
  let threadFails: Error | null;
  /** Everything it did, in order. */
  let did: string[];
  let added: NewCharacter[];
  let embeds: any[];
  let rows: any[];
  let changes: any[];
  let service: ApplyService;

  beforeEach(() => {
    settings = {
      publicChannel: { serverId: 's1', channelId: 'forum' },
      privateChannel: { serverId: 's1', channelId: 'text' },
      applicantAttributeId: 'applicant',
      rejectedAttributeId: 'rejected',
    };
    found = {
      name: 'Shivan Darkwhisp',
      class: 'Priest',
      race: 'Night Elf',
      level: 60,
      faction: 'Alliance',
      realm: 'Roleplay',
      talents: null,
      specs: {
        main: { spec: 'Holy', role: 'HEALER', talentTree: 'Holy', points: 31, guessed: false },
        secondary: null,
        roles: ['HEALER'],
      },
    };
    equipment = async () => ({ status: 'not-found' });
    addResult = 'created';
    openApplications = 0;
    postFails = null;
    threadFails = null;
    did = [];
    added = [];
    embeds = [];
    rows = [];
    changes = [];
    const prisma = {
      guild: { findUnique: async () => GUILD, findFirst: async () => GUILD },
      character: { findFirst: async () => ({ id: 'char-1' }) },
      guildApplication: {
        count: async () => openApplications,
        create: async ({ data }: any) => void (did.push('row'), rows.push(data)),
      },
    } as unknown as PrismaService;
    const characters = {
      addToGuild: async (_g: string, _u: string, character: NewCharacter) => {
        did.push('add');
        added.push(character);
        return addResult;
      },
      setMainSpec: async (_g: string, _c: string, role: string) => void did.push(`main ${role}`),
      removeFromGuild: async () => void did.push('remove'),
    } as unknown as CharactersService;
    const bot = {
      createForumPost: async (channel: string, name: string, embed: unknown) => {
        if (postFails) throw postFails;
        did.push(`forum ${channel} ${name}`);
        embeds.push(embed);
        return 'thread-1';
      },
      postEmbed: async (channel: string, embed: unknown) => {
        if (postFails) throw postFails;
        did.push(`message ${channel}`);
        embeds.push(embed);
        return 'message-1';
      },
      startThread: async (_c: string, message: string, name: string) => {
        if (threadFails) throw threadFails;
        did.push(`thread ${message} ${name}`);
        return 'thread-2';
      },
      deleteMessage: async (_c: string, message: string) => void did.push(`delete ${message}`),
    } as unknown as DiscordBotService;
    const log = {
      track: (_g: string, _w: unknown, _by: string, work: () => Promise<unknown>) => work(),
      record: async (_g: string, _c: string, line: { text: string }, by: string) =>
        void did.push(`log ${line.text} by ${by}`),
    } as unknown as CharacterLogService;
    const problems = {
      report: async (task: { id: string; use: string }) =>
        void did.push(`problem ${task.id} ${task.use}`),
      clear: async () => undefined,
    } as unknown as ProblemsService;
    service = new ApplyService(
      { get: () => undefined } as unknown as ConfigService,
      prisma,
      { get: async () => settings } as unknown as ApplicationSettingsService,
      {
        forVersion: async () => {
          if (found instanceof Error) throw found;
          return found;
        },
      } as unknown as ArmoryLookupService,
      { fresh: () => equipment() } as unknown as ArmoryEquipmentService,
      characters,
      {
        change: async (_g: string, _c: string, change: unknown) => void changes.push(change),
      } as unknown as GuildAttributesService,
      bot,
      { publish: (_g: string, type: string) => void did.push(type) } as unknown as RealtimeService,
      log,
      problems,
    );
  });

  const refusal = async (draft: ApplicationDraft = DRAFT) => {
    const result = await service.send(draft);
    assert.ok(!result.sent);
    return result;
  };

  it('adds the character, posts it in the forum and tags it', async () => {
    const result = await service.send(DRAFT);
    assert.ok(result.sent);
    assert.match(result.summary, /https:\/\/discord\.com\/channels\/s1\/thread-1/);
    assert.deepEqual(did, [
      'add',
      'main HEALER',
      'forum forum Shivan Darkwhisp (Healer)',
      'row',
      'log Applied to the guild as Healer by Ana',
      'applications',
    ]);
    assert.deepEqual(added[0], {
      firstName: 'Shivan',
      lastName: 'Darkwhisp',
      class: 'Priest',
      race: 'Night Elf',
      roles: ['HEALER'],
      level: 60,
    });
    assert.deepEqual(changes, [{ add: 'applicant', remove: ['rejected'] }]);
    assert.equal(
      embeds[0].url,
      'https://guildassistant.app/forever/eu/rp/characters/Shivan-Darkwhisp',
    );
    const { characterId, isPrivate, messageId, threadId, channelId, applicantName } = rows[0];
    assert.deepEqual(
      { characterId, isPrivate, messageId, threadId, channelId, applicantName },
      {
        characterId: 'char-1',
        isPrivate: false,
        messageId: 'thread-1',
        threadId: 'thread-1',
        channelId: 'forum',
        applicantName: 'Ana',
      },
    );
  });

  it('posts a private one in the text channel, with a thread on it', async () => {
    const result = await service.send({ ...DRAFT, isPrivate: true });
    assert.ok(result.sent);
    // No link: the applicant may not see that channel.
    assert.doesNotMatch(result.summary, /https/);
    assert.ok(did.includes('message text'));
    assert.ok(did.includes('thread message-1 Shivan Darkwhisp (Healer)'));
    assert.deepEqual([rows[0].messageId, rows[0].threadId], ['message-1', 'thread-2']);
  });

  it('lets a character already on the roster apply, leaving its roles alone', async () => {
    addResult = 'already-member';
    assert.ok((await service.send(DRAFT)).sent);
    assert.ok(!did.some((step) => step.startsWith('main')));
    assert.deepEqual(changes, [{ add: 'applicant', remove: ['rejected'] }]);
  });

  it('gives one it knows from elsewhere, new to this roster, its main spec here', async () => {
    addResult = 'joined';
    assert.ok((await service.send(DRAFT)).sent);
    assert.ok(did.includes('main HEALER'));
  });

  it('keeps and posts what it was logged out in, its picture and the introduction', async () => {
    const item = (slot: string, name: string, id: number) => ({
      slot,
      slotName: slot,
      id,
      name,
      quality: 'epic',
      icon: null,
      link: `https://www.wowhead.com/forever/item=${id}`,
      enchant: 'Crusader',
      lines: [{ text: 'Binds when picked up' }],
    });
    equipment = async () => ({
      status: 'ok',
      specs: [
        {
          items: [
            item('MAIN_HAND', 'Mace', 2),
            item('TABARD', 'Tabard', 3),
            item('HEAD', 'Hat', 1),
          ],
        },
        { items: [item('HEAD', 'Old hat', 9)] },
      ],
      media: { portrait: null, render: 'https://render.example/body.png' },
    });
    await service.send({ ...DRAFT, introduction: 'Hello!' });
    assert.deepEqual(
      rows[0].equipment.map(({ name }: any) => name),
      ['Hat', 'Mace'],
    );
    assert.deepEqual(Object.keys(rows[0].equipment[0]).sort(), [
      'icon',
      'id',
      'link',
      'name',
      'quality',
      'slot',
      'slotName',
    ]);
    assert.equal(rows[0].renderUrl, 'https://render.example/body.png');
    assert.equal(rows[0].introduction, 'Hello!');
    assert.deepEqual(embeds[0].image, { url: 'https://render.example/body.png' });
    assert.match(embeds[0].description, /\n\nHello!$/);
  });

  it('still takes an application when the armory has no gear, or is down', async () => {
    assert.ok((await service.send(DRAFT)).sent);
    equipment = async () => {
      throw new BadGatewayException('The armory is down');
    };
    assert.ok((await service.send(DRAFT)).sent);
    for (const row of rows) assert.deepEqual([row.equipment, row.renderUrl], [undefined, null]);
  });

  it('puts the roster back when the post fails, and tells the officers', async () => {
    postFails = new Error('Missing Permissions');
    const result = await refusal();
    assert.ok(result.retry);
    assert.match(result.problem, /could not be posted/);
    assert.deepEqual(did, ['add', 'main HEALER', 'remove', 'problem public application-forum']);
    assert.deepEqual([rows, changes], [[], []]);
  });

  it('never takes a member off the roster because the post failed', async () => {
    addResult = 'already-member';
    postFails = new Error('Missing Permissions');
    await refusal();
    assert.ok(!did.includes('remove'));
  });

  it('leaves no message behind when its thread cannot be started', async () => {
    threadFails = new Error('Missing Permissions');
    await refusal({ ...DRAFT, isPrivate: true });
    assert.ok(did.includes('delete message-1'));
    assert.ok(did.includes('problem private application'));
    assert.deepEqual(rows, []);
  });

  it('refuses, before touching anything, what cannot be an application', async () => {
    openApplications = 1;
    assert.match((await refusal()).problem, /already has an open application/);
    openApplications = 0;
    assert.match((await refusal({ ...DRAFT, optionalRole: 'HEALER' })).problem, /same as your/);
    assert.match((await refusal({ ...DRAFT, primaryRole: 'TANK' })).problem, /Priest.*Tank/);
    assert.match((await refusal({ ...DRAFT, optionalRole: 'TANK' })).problem, /Priest.*Tank/);
    const name = { firstName: 'Shivan', lastName: '' };
    assert.match((await refusal({ ...DRAFT, name })).problem, /first and a last name/);
    settings.publicChannel = null;
    assert.match((await refusal()).problem, /no public applications yet/);
    settings.privateChannel = null;
    assert.match(
      (await refusal({ ...DRAFT, isPrivate: true })).problem,
      /no private applications yet/,
    );
    assert.deepEqual(did, []);
  });

  it('refuses a character the armory does not have, or has on another server', async () => {
    found.realm = 'Normal';
    const elsewhere = await refusal();
    assert.match(elsewhere.problem, /on Normal, not on RP/);
    assert.ok(!elsewhere.retry);
    found = new NotFoundException('The armory has no such character.');
    const unknown = await refusal();
    assert.equal(unknown.problem, 'The armory has no such character.');
    assert.ok(unknown.retry);
    assert.deepEqual(did, []);
  });

  it('refuses someone else’s character, the other faction and anything it does not know', async () => {
    addResult = 'duplicate';
    assert.match((await refusal()).problem, /someone else's character/);
    addResult = 'wrong-faction';
    assert.match((await refusal()).problem, /other faction/);
    addResult = 'something-new';
    assert.match((await refusal()).problem, /doesn't fit/);
    assert.deepEqual([rows, embeds], [[], []]);
  });
});
