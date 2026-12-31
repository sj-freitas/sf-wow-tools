import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import type { ClassEmojiService } from '../discord/class-emojis.service';
import { SignupEventsService } from './signup-events.service';

/** A stored event, as far as archiving is concerned. */
interface Row {
  id: string;
  title: string;
  channelId: string;
  messageId: string | null;
  setupMessageId: string | null;
  lootReminderMessageId: string | null;
  archivedAt: Date | null;
}

/** Every message it has in Discord: the event's, its teams', its second raid's, the assignments'. */
const MESSAGES = [
  'post',
  'setup',
  'raid2-setup',
  'setup2',
  'a1',
  'a2',
  'reminder',
  'raid2-reminder',
];

describe('archiving events', () => {
  let event: Row;
  let assignmentMessages: (string | null)[];
  // Team 2's setup post (the event is split into two teams).
  let teamSetup: string | null;
  // The event's second raid: its own setup post and soft-reserve reminder.
  let raid: { setupMessageId: string | null; lootReminderMessageId: string | null };
  let deleted: string[];
  let service: SignupEventsService;

  beforeEach(() => {
    event = {
      id: 'event-1',
      title: 'Naxx',
      channelId: 'channel-1',
      messageId: 'post',
      setupMessageId: 'setup',
      // The soft-reserve reminder replying to the post (loot/).
      lootReminderMessageId: 'reminder',
      archivedAt: null,
    };
    assignmentMessages = ['a1', null, 'a2'];
    teamSetup = 'setup2';
    raid = { setupMessageId: 'raid2-setup', lootReminderMessageId: 'raid2-reminder' };
    deleted = [];
    const matches = (where: { id?: string; messageId?: string; archivedAt?: null }) =>
      (where.id === undefined || where.id === event.id) &&
      (where.messageId === undefined || where.messageId === event.messageId) &&
      (where.archivedAt === undefined || event.archivedAt === null);
    const prisma = {
      signupEvent: {
        updateMany: ({
          where,
          data,
        }: {
          where: { id: string; archivedAt: null };
          data: Partial<Row>;
        }) => {
          if (!matches(where)) return Promise.resolve({ count: 0 });
          Object.assign(event, data);
          return Promise.resolve({ count: 1 });
        },
        update: ({ data }: { data: Partial<Row> }) => {
          Object.assign(event, data);
          return Promise.resolve(event);
        },
        findUniqueOrThrow: () => Promise.resolve({ ...event }),
        findFirst: ({ where }: { where: { messageId: string; archivedAt: null } }) =>
          Promise.resolve(matches(where) ? { id: event.id, title: event.title } : null),
      },
      signupRaid: {
        findMany: () => Promise.resolve([{ ...raid }]),
        updateMany: ({ data }: { data: Partial<typeof raid> }) => {
          Object.assign(raid, data);
          return Promise.resolve({ count: 1 });
        },
      },
      signupTeam: {
        findMany: () => Promise.resolve(teamSetup === null ? [] : [{ setupMessageId: teamSetup }]),
        updateMany: () => {
          teamSetup = null;
          return Promise.resolve({ count: 1 });
        },
      },
      signupAssignment: {
        findMany: () =>
          Promise.resolve(
            assignmentMessages.filter((id) => id !== null).map((messageId) => ({ messageId })),
          ),
        updateMany: () => {
          assignmentMessages = assignmentMessages.map(() => null);
          return Promise.resolve({ count: 3 });
        },
      },
      $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
    } as unknown as PrismaService;
    const discord = {
      deleteMessage: (_channel: string, messageId: string) => {
        deleted.push(messageId);
        return Promise.resolve();
      },
    } as unknown as DiscordBotService;
    service = new SignupEventsService(
      prisma,
      discord,
      {} as ClassEmojiService,
      { get: () => undefined } as unknown as ConfigService,
    );
  });

  it('removes every message of the event from Discord and keeps the event, archived', async () => {
    await service.archive('event-1');
    assert.deepEqual(deleted, MESSAGES);
    assert.equal(raid.setupMessageId, null);
    assert.equal(raid.lootReminderMessageId, null);
    assert.ok(event.archivedAt instanceof Date);
    assert.equal(event.messageId, null);
    assert.equal(event.setupMessageId, null);
    assert.equal(event.lootReminderMessageId, null);
    assert.equal(teamSetup, null);
    assert.deepEqual(assignmentMessages, [null, null, null]);
  });

  it('does nothing the second time', async () => {
    await service.archive('event-1');
    deleted = [];
    await service.archive('event-1');
    assert.deepEqual(deleted, []);
  });

  it('archives the event whose post was deleted in Discord, removing its other messages', async () => {
    await service.onMessageDeleted('post');
    assert.ok(event.archivedAt instanceof Date);
    assert.deepEqual(deleted, MESSAGES);
  });

  it('ignores other deleted messages', async () => {
    await service.onMessageDeleted('someone-elses-message');
    assert.equal(event.archivedAt, null);
    assert.deepEqual(deleted, []);
  });
});
