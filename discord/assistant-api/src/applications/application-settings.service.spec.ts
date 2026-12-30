import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import { ApplicationSettingsService } from './application-settings.service';

const GUILD = '0b6f3c2e-5d4a-4f1b-9c8d-7e6f5a4b3c2d';
const APPLICANT = 'f0e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f';
const REJECTED = 'a1e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f';
const SERVER = '111111111111111111';
const FORUM = '222222222222222222';
const TAGGED_FORUM = '333333333333333333';
const TEXT = '444444444444444444';

const NOTHING = {
  publicChannel: null,
  privateChannel: null,
  applicantAttributeId: null,
  rejectedAttributeId: null,
};

describe('ApplicationSettingsService', () => {
  let row: any;
  let service: ApplicationSettingsService;

  beforeEach(() => {
    row = null;
    const prisma = {
      applicationSettings: {
        findUnique: async () => row,
        upsert: async ({ create }: any) => void (row = create),
      },
      guildAttribute: {
        count: async ({ where }: any) =>
          where.id.in.filter((id: string) => [APPLICANT, REJECTED].includes(id)).length,
      },
      discordServer: {
        findFirst: async ({ where }: any) => (where.discordId === SERVER ? { id: 's' } : null),
      },
    } as unknown as PrismaService;
    const bot = {
      listForumChannels: async () => [
        { id: FORUM, name: 'applications', requiresTag: false },
        { id: TAGGED_FORUM, name: 'ideas', requiresTag: true },
      ],
      listTextChannels: async () => [{ id: TEXT, name: 'private-applications' }],
    } as unknown as DiscordBotService;
    service = new ApplicationSettingsService(prisma, bot);
  });

  it('has nothing set to begin with', async () => {
    assert.deepEqual(await service.get(GUILD), NOTHING);
  });

  it('keeps the two channels and the two tags, and clears what is left out', async () => {
    const all = {
      publicChannel: { serverId: SERVER, channelId: FORUM },
      privateChannel: { serverId: SERVER, channelId: TEXT },
      applicantAttributeId: APPLICANT,
      rejectedAttributeId: REJECTED,
    };
    await service.save(GUILD, all);
    assert.deepEqual(await service.get(GUILD), all);
    await service.save(GUILD, { privateChannel: all.privateChannel });
    assert.deepEqual(await service.get(GUILD), { ...NOTHING, privateChannel: all.privateChannel });
  });

  const refuses = (what: string, input: Record<string, unknown>, message: RegExp) =>
    it(`refuses ${what}`, async () => {
      await assert.rejects(service.save(GUILD, input), (error: Error) => {
        assert.ok(error instanceof BadRequestException);
        assert.match(error.message, message);
        return true;
      });
      assert.equal(row, null);
    });

  refuses(
    'a text channel for public applications',
    { publicChannel: { serverId: SERVER, channelId: TEXT } },
    /forum channel/,
  );
  refuses(
    'a forum that wants a tag on every post',
    { publicChannel: { serverId: SERVER, channelId: TAGGED_FORUM } },
    /Require people to select tags/,
  );
  refuses(
    'a forum for private applications',
    { privateChannel: { serverId: SERVER, channelId: FORUM } },
    /text channel/,
  );
  refuses(
    'a server of another guild',
    { publicChannel: { serverId: '999999999999999999', channelId: FORUM } },
    /not part of this guild/,
  );
  refuses(
    'the same tag twice',
    { applicantAttributeId: APPLICANT, rejectedAttributeId: APPLICANT },
    /two different tags/,
  );
  refuses(
    'a tag that is not the guild’s',
    { applicantAttributeId: 'b1e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f' },
    /no longer exists/,
  );
  refuses('something that is no channel', { publicChannel: 'general' }, /Pick a channel/);
});
