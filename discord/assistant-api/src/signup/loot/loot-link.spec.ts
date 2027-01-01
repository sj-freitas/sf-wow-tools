import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../../database/prisma.service';
import type { ClassEmojiService } from '../../discord/class-emojis.service';
import type { DiscordBotService } from '../../discord/discord-bot.service';
import type { RealtimeService } from '../../realtime/realtime.service';
import type { SignupAccessService } from '../signup-access.service';
import type { SignupAssignmentsService } from '../signup-assignments.service';
import type { SignupEntriesService } from '../signup-entries.service';
import {
  SignupEventsService,
  type EventInput,
  type EventRow,
  type SignupGuild,
} from '../signup-events.service';
import { SignupUserEventsService } from '../signup-user-events.service';
import { eventLootView } from './loot-view';

/** A raid's own loot link ("Add Loot URL"), from the form to the event's row. */

const MAIN = 'bbbbbbbb-0000-4000-8000-000000000001';
const LINK = { url: 'https://softres.it/raid/abc123', text: 'Guild SR' };

describe('what an event shows of its loot', () => {
  const sheet = {
    externalId: 'sheet1',
    raidName: 'Hyjal Summit',
    linkText: 'Main raid',
    softReserves: 3,
    closesAt: new Date('2027-01-06T18:55:00Z'),
    closedShown: false,
  } as unknown as EventRow['lootSheet'];
  const now = new Date('2027-01-06T12:00:00Z');

  it('is its own link, called after the site when it has no text', () => {
    const own = { lootPluginId: null, lootSheet: null, lootUrl: LINK.url };
    const view = eventLootView({ ...own, lootUrlText: 'Guild SR' }, now);
    assert.deepEqual(view, {
      raidName: null,
      url: LINK.url,
      linkText: 'Guild SR',
      softReserves: null,
      closesAt: null,
      closed: false,
    });
    assert.equal(eventLootView({ ...own, lootUrlText: '' }, now)?.linkText, 'softres.it');
  });

  it('is its Loot System’s sheet without one, or nothing', () => {
    const none = { lootUrl: null, lootUrlText: '' };
    const view = eventLootView({ lootPluginId: MAIN, lootSheet: sheet, ...none }, now);
    assert.equal(view?.url, 'https://softres.it/raid/sheet1');
    assert.equal(view?.softReserves, 3);
    assert.equal(eventLootView({ lootPluginId: null, lootSheet: null, ...none }, now), null);
  });
});

describe('the loot a form sends', () => {
  // Reading a form without criteria needs none of them.
  const service = new SignupUserEventsService(
    {} as PrismaService,
    {} as RealtimeService,
    {} as SignupAccessService,
    {} as SignupEventsService,
    {} as SignupEntriesService,
    {} as SignupAssignmentsService,
  );
  const lootOf = async (body: Record<string, unknown>) => {
    const input = await service.eventInput({ id: 'g', region: 'EU' } as unknown as SignupGuild, {
      title: 'Raid',
      date: '2027-01-06',
      time: '20:00',
      ...body,
    });
    return [input.lootPluginId, input.lootLink];
  };

  it('is a Loot System or a link, never both', async () => {
    assert.deepEqual(await lootOf({ lootPluginId: MAIN, lootLink: LINK }), [null, LINK]);
    assert.deepEqual(await lootOf({ lootLink: LINK }), [null, LINK]);
    // Picking a Loot System, or none, drops the link.
    assert.deepEqual(await lootOf({ lootPluginId: MAIN }), [MAIN, null]);
    assert.deepEqual(await lootOf({ lootPluginId: null }), [null, null]);
  });

  it('is left unchanged when left out', async () => {
    assert.deepEqual(await lootOf({}), [undefined, undefined]);
  });

  it('is refused when it isn’t a web address', async () => {
    await assert.rejects(lootOf({ lootLink: { url: 'nope' } }), /doesn’t look right/);
  });
});

describe('changing an event’s loot', () => {
  let saved: Record<string, unknown>[];
  let savedRaids: Record<string, unknown>[];
  let deleted: string[];
  let service: SignupEventsService;

  /** Two raids on a Loot System, each with its reminder already in Discord. */
  const event = {
    id: 'event-1',
    guildId: 'g',
    kind: 'CHARACTERS',
    channelId: 'channel-1',
    raidSize: 20,
    lootPluginId: MAIN,
    lootUrl: null,
    lootUrlText: '',
    lootReminderMessageId: 'reminder',
    teams: [],
    raids: [
      {
        id: 'raid-2',
        number: 2,
        location: 'Barrow Deeps',
        raidSize: 20,
        lootPluginId: MAIN,
        lootUrl: null,
        lootUrlText: '',
        lootReminderMessageId: 'raid2-reminder',
      },
    ],
  } as unknown as EventRow;
  const input = (loot: Partial<EventInput>): EventInput => ({
    title: 'Raid',
    description: '',
    location: 'Hyjal Summit',
    startsAt: new Date('2099-01-06T19:00:00Z'),
    timezone: 'Europe/Paris',
    ...loot,
  });

  beforeEach(() => {
    saved = [];
    savedRaids = [];
    deleted = [];
    const prisma = {
      guildPlugin: { count: async () => 1 },
      signupEvent: {
        update: async ({ data }: { data: Record<string, unknown> }) => saved.push(data),
      },
      signupRaid: {
        update: async ({ data }: { data: Record<string, unknown> }) => savedRaids.push(data),
      },
    } as unknown as PrismaService;
    const discord = {
      deleteMessage: async (_channel: string, messageId: string) => deleted.push(messageId),
    } as unknown as DiscordBotService;
    service = new SignupEventsService(
      prisma,
      discord,
      {} as ClassEmojiService,
      {
        get: () => undefined,
      } as unknown as ConfigService,
    );
    // Drawing the post again isn't what is tested here.
    service.refresh = () => undefined;
  });

  it('swaps a Loot System for a link, and takes its reminder out of Discord', async () => {
    await service.update(event, input({ lootPluginId: null, lootLink: LINK }));
    assert.equal(saved[0].lootPluginId, null);
    assert.equal(saved[0].lootSheetId, null);
    assert.equal(saved[0].lootUrl, LINK.url);
    assert.equal(saved[0].lootUrlText, 'Guild SR');
    assert.equal(saved[0].lootReminderMessageId, null);
    assert.deepEqual(deleted, ['reminder']);
    // The raids it didn't mention stay as they are.
    assert.deepEqual(savedRaids, []);
  });

  it('does the same for a later raid', async () => {
    const raid = { raid: 2, location: 'Barrow Deeps', raidSize: 20 as const, teams: 1 };
    await service.update(
      event,
      input({ raids: [{ ...raid, lootPluginId: null, lootLink: LINK }] }),
    );
    assert.equal(savedRaids[0].lootUrl, LINK.url);
    assert.equal(savedRaids[0].lootPluginId, null);
    assert.deepEqual(deleted, ['raid2-reminder']);
    assert.equal('lootUrl' in saved[0], false);
  });

  it('leaves the loot and its reminder alone when nothing about it changed', async () => {
    await service.update(event, input({ lootPluginId: MAIN, lootLink: null }));
    assert.equal('lootPluginId' in saved[0], false);
    assert.equal('lootReminderMessageId' in saved[0], false);
    assert.equal(saved[0].lootUrl, null);
    assert.deepEqual(deleted, []);
  });
});
