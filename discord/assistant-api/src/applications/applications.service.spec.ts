import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { DiscordAPIError } from '@discordjs/rest';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/auth.types';
import type { GuildAccessService } from '../auth/guild-access.service';
import type { CharacterLogService } from '../characters/character-log.service';
import type { GuildAttributesService } from '../characters/guild-attributes.service';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import type { ProblemsService } from '../problems/problems.service';
import type { RealtimeService } from '../realtime/realtime.service';
import type { ApplicationSettingsService } from './application-settings.service';
import { ApplicationsController } from './applications.controller';
import { ApplicationsService, MAX_APPROVAL_MESSAGE } from './applications.service';

const GUILD = '0b6f3c2e-5d4a-4f1b-9c8d-7e6f5a4b3c2d';
const PUBLIC = 'f0e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f';
const PRIVATE = 'a1e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f';
const DECIDED = 'b1e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f';

const discordError = (code: number, message: string) =>
  new DiscordAPIError({ code, message }, code, 403, 'PATCH', 'url', {});

describe('Applications on the website', () => {
  let rows: any[];
  let threads: Record<string, string>;
  let lockFails: Error | null;
  let dmFails: boolean;
  let dms: string[][];
  let changes: any[];
  let logged: string[];
  let reported: string[];
  let published: string[];
  let service: ApplicationsService;
  let controller: ApplicationsController;

  const application = (id: string, changed: object = {}) => ({
    id,
    guildId: GUILD,
    guild: { name: 'Relic Hunters' },
    characterId: `char-${id}`,
    character: {
      id: `char-${id}`,
      firstName: 'Shivan',
      lastName: 'Darkwhisp',
      guilds: [{ id: 'm' }],
    },
    characterName: 'Shivan Darkwhisp',
    characterClass: 'Priest',
    characterLevel: 60,
    applicantDiscordId: 'user-1',
    applicantName: 'Ana',
    primaryRole: 'HEALER',
    optionalRole: null,
    referral: null,
    isPrivate: false,
    introduction: 'Hello!',
    equipment: [{ slot: 'HEAD', name: 'Hat' }],
    renderUrl: 'https://render.example/body.png',
    status: 'PENDING',
    serverId: 's1',
    channelId: 'c1',
    messageId: `t-${id}`,
    threadId: `t-${id}`,
    decidedAt: null,
    decidedByName: null,
    createdAt: new Date('2026-12-30T10:00:00Z'),
    ...changed,
  });

  beforeEach(() => {
    rows = [
      application(DECIDED, {
        status: 'REJECTED',
        decidedByName: 'Officer Bo',
        decidedAt: new Date(),
        introduction: null,
        equipment: null,
        renderUrl: null,
        character: null,
        characterId: null,
      }),
      application(PRIVATE, { isPrivate: true }),
      application(PUBLIC),
    ];
    threads = {
      [`t-${PUBLIC}`]: 'Shivan Darkwhisp (Healer)',
      [`t-${PRIVATE}`]: 'Shivan Darkwhisp (Healer)',
    };
    lockFails = null;
    dmFails = false;
    dms = [];
    changes = [];
    logged = [];
    reported = [];
    published = [];
    const prisma = {
      guildApplication: {
        findMany: async ({ where }: any) =>
          rows.filter((row) => where.isPrivate === undefined || row.isPrivate === where.isPrivate),
        findFirst: async ({ where }: any) =>
          rows.find((row) => row.id === where.id && row.guildId === where.guildId) ?? null,
        updateMany: async ({ where, data }: any) => {
          const matching = rows.filter(
            (row) => row.id === where.id && (!where.status || row.status === where.status),
          );
          for (const row of matching) Object.assign(row, data);
          return { count: matching.length };
        },
      },
    } as unknown as PrismaService;
    const bot = {
      lockThread: async (id: string, rename: (name: string) => string) => {
        if (lockFails) throw lockFails;
        threads[id] = `${rename(threads[id])} [locked]`;
      },
      sendDirectText: async (user: string, text: string) => {
        if (dmFails) throw discordError(50007, 'Cannot send messages to this user');
        dms.push([user, text]);
      },
    } as unknown as DiscordBotService;
    service = new ApplicationsService(
      prisma,
      {
        get: async () => ({ applicantAttributeId: 'applicant', rejectedAttributeId: 'rejected' }),
      } as unknown as ApplicationSettingsService,
      {
        change: async (_g: string, characterId: string, change: object) =>
          void changes.push({ characterId, ...change }),
      } as unknown as GuildAttributesService,
      bot,
      {
        publish: (_g: string, type: string) => void published.push(type),
      } as unknown as RealtimeService,
      {
        track: (_g: string, _w: unknown, _by: string, work: () => Promise<unknown>) => work(),
        record: async (_g: string, _c: string, line: { text: string }, by: string) =>
          void logged.push(`${line.text} by ${by}`),
      } as unknown as CharacterLogService,
      {
        report: async (task: { id: string }) => void reported.push(task.id),
        clear: async () => undefined,
      } as unknown as ProblemsService,
    );
    const guildAccess = {
      find: async (userId: string) =>
        userId === 'stranger' ? null : { isAdmin: false, isOfficer: userId === 'officer' },
      assertOfficer: async (userId: string) => {
        if (userId !== 'officer') throw new ForbiddenException('Officers only');
      },
    } as unknown as GuildAccessService;
    controller = new ApplicationsController(
      service,
      {
        get: async () => ({}),
        save: async () => undefined,
      } as unknown as ApplicationSettingsService,
      guildAccess,
    );
  });

  const req = (id: string) => ({ user: { id, displayName: `Name ${id}` } }) as AuthenticatedRequest;

  it('shows members the public ones, and Officers all, open ones first', async () => {
    const seen = async (id: string) => (await controller.list(req(id), GUILD)).applications;
    assert.deepEqual(
      (await seen('officer')).map(({ id }) => id),
      [PRIVATE, PUBLIC, DECIDED],
    );
    assert.deepEqual(
      (await seen('member')).map(({ id }) => id),
      [PUBLIC, DECIDED],
    );
    await assert.rejects(controller.list(req('stranger'), GUILD), ForbiddenException);
    // Who decided is for Officers.
    assert.equal((await seen('officer'))[2].decidedByName, 'Officer Bo');
    assert.equal((await seen('member'))[1].decidedByName, null);
    const [open, decided] = await seen('member');
    assert.deepEqual(open.equipment, [{ slot: 'HEAD', name: 'Hat' }]);
    assert.equal(open.introduction, 'Hello!');
    assert.equal(open.renderUrl, 'https://render.example/body.png');
    assert.equal(open.discordUrl, `https://discord.com/channels/s1/t-${PUBLIC}`);
    assert.deepEqual([decided.equipment, decided.character], [null, null]);
  });

  it('lets only Officers decide or see the settings', async () => {
    const member = req('member');
    await assert.rejects(controller.approve(member, GUILD, PUBLIC, {}), ForbiddenException);
    await assert.rejects(controller.reject(member, GUILD, PUBLIC), ForbiddenException);
    await assert.rejects(controller.getSettings(member, GUILD), ForbiddenException);
    await assert.rejects(controller.saveSettings(member, GUILD, {}), ForbiddenException);
    assert.equal(rows[2].status, 'PENDING');
  });

  it('approves: a check on the post, locked, and no more Applicant tag', async () => {
    assert.deepEqual(await controller.approve(req('officer'), GUILD, PUBLIC, {}), {
      dmDelivered: null,
    });
    assert.equal(threads[`t-${PUBLIC}`], '✅ Shivan Darkwhisp (Healer) [locked]');
    assert.deepEqual(changes, [
      { characterId: `char-${PUBLIC}`, add: null, remove: ['applicant'] },
    ]);
    assert.deepEqual([rows[2].status, rows[2].decidedByName], ['APPROVED', 'Name officer']);
    assert.deepEqual(logged, ['Application approved by Name officer']);
    assert.deepEqual(published, ['applications']);
    assert.deepEqual(dms, []);
  });

  it('rejects: a cross on the post, locked, and the Rejected tag', async () => {
    await controller.reject(req('officer'), GUILD, PRIVATE);
    assert.equal(threads[`t-${PRIVATE}`], '❌ Shivan Darkwhisp (Healer) [locked]');
    assert.deepEqual(changes, [
      { characterId: `char-${PRIVATE}`, add: 'rejected', remove: ['applicant'] },
    ]);
    assert.equal(rows[1].status, 'REJECTED');
    assert.deepEqual(dms, []);
  });

  it('tells the applicant only when asked, with the Officer’s words if there are any', async () => {
    const approve = (body: object) =>
      controller.approve(req('officer'), GUILD, PUBLIC, body as Record<string, unknown>);
    // Words without the checkbox are not sent.
    await approve({ message: 'Welcome!' });
    assert.deepEqual(dms, []);
    rows[2].status = 'PENDING';
    assert.deepEqual(await approve({ sendMessage: true, message: ' Welcome! ' }), {
      dmDelivered: true,
    });
    rows[2].status = 'PENDING';
    await approve({ sendMessage: true });
    const lead = 'Your application to **Relic Hunters** with **Shivan Darkwhisp** was approved.';
    assert.deepEqual(dms, [
      ['user-1', `${lead}\n\nWelcome!`],
      ['user-1', lead],
    ]);
  });

  it('approves even if the applicant takes no messages, and says so', async () => {
    dmFails = true;
    assert.deepEqual(
      await controller.approve(req('officer'), GUILD, PUBLIC, { sendMessage: true }),
      { dmDelivered: false },
    );
    assert.equal(rows[2].status, 'APPROVED');
  });

  it('decides nothing when the post cannot be changed', async () => {
    lockFails = discordError(50013, 'Missing Permissions');
    await assert.rejects(controller.reject(req('officer'), GUILD, PUBLIC), BadGatewayException);
    assert.deepEqual([rows[2].status, rows[2].decidedByName], ['PENDING', null]);
    assert.deepEqual([changes, logged, published], [[], [], []]);
    assert.deepEqual(reported, ['public']);
  });

  it('is not stopped by a post someone deleted', async () => {
    lockFails = discordError(10003, 'Unknown Channel');
    await controller.reject(req('officer'), GUILD, PUBLIC);
    assert.equal(rows[2].status, 'REJECTED');
    assert.equal(changes.length, 1);
  });

  it('decides each application once, and only this guild’s', async () => {
    await controller.approve(req('officer'), GUILD, PUBLIC, {});
    await assert.rejects(controller.reject(req('officer'), GUILD, PUBLIC), ConflictException);
    assert.equal(rows[2].status, 'APPROVED');
    await assert.rejects(controller.reject(req('officer'), GUILD, 'nope'), NotFoundException);
    await assert.rejects(controller.reject(req('officer'), PUBLIC, PRIVATE), NotFoundException);
  });

  it('refuses a message Discord would not take, before deciding', async () => {
    const message = 'x'.repeat(MAX_APPROVAL_MESSAGE + 1);
    await assert.rejects(
      controller.approve(req('officer'), GUILD, PUBLIC, { sendMessage: true, message }),
      BadRequestException,
    );
    assert.equal(rows[2].status, 'PENDING');
  });
});
