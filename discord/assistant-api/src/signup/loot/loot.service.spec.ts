import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../../database/prisma.service';
import type { DiscordBotService, RichMessage } from '../../discord/discord-bot.service';
import type { SignupEventsService } from '../signup-events.service';
import { LootService } from './loot.service';
import type { SoftresClient, SoftresReserve, SoftresSheetInput } from './softres-client';

type Row = Record<string, unknown>;

/** The bits of Prisma's filters the loot service uses, over plain rows. */
function matches(row: Row, where: Row | undefined): boolean {
  for (const [key, condition] of Object.entries(where ?? {})) {
    if (key === 'OR') {
      if (!(condition as Row[]).some((w) => matches(row, w))) return false;
      continue;
    }
    const value = row[key];
    if (condition === null) {
      if (value !== null && value !== undefined) return false;
    } else if (condition instanceof Date) {
      if (!(value instanceof Date) || value.getTime() !== condition.getTime()) return false;
    } else if (typeof condition === 'object') {
      const c = condition as Row;
      // A list relation's filter (`raids: { some: … }`).
      if ('some' in c) {
        if (!((value as Row[]) ?? []).some((item) => matches(item, c.some as Row))) return false;
        continue;
      }
      const operator = ['gt', 'lte', 'in', 'not'].some((op) => op in c);
      if ('gt' in c && !((value as Date) > (c.gt as Date))) return false;
      if ('lte' in c && !((value as Date) <= (c.lte as Date))) return false;
      if ('in' in c && !(c.in as unknown[]).includes(value)) return false;
      if (
        'not' in c &&
        (c.not === null ? value === null || value === undefined : value === c.not)
      ) {
        return false;
      }
      // A relation's filter (`lootSheet: { externalId: … }`).
      if (!operator && (!value || !matches(value as Row, c))) return false;
    } else if (value !== condition) {
      return false;
    }
  }
  return true;
}

const GUILD = {
  id: 'guild-1',
  name: 'Relic Hunters',
  gameVersion: 'Forever',
  region: 'EU',
  realm: 'RP',
  faction: 'ALLIANCE',
  officerRoleId: null,
  servers: [{ discordId: 'server-1', isMain: true }],
};

// Wed 23 Dec 2026, 20:00 in Paris; the lockout reset that morning at 05:00 (04:00Z).
const WEDNESDAY = new Date('2026-12-23T19:00:00Z');
const at = (iso: string) => new Date(`2026-12-23T${iso}:00Z`);

describe('LootService (the Loot System plugin’s work)', () => {
  let events: Row[];
  let sheets: Row[];
  let plugins: Row[];
  // An EU guild: its lockouts reset on Wednesday at 05:00 server time.
  let guild: typeof GUILD;
  let runs: Row[];
  let sent: { channelId: string; message: RichMessage }[];
  let edited: { messageId: string; content: string }[];
  let refreshed: string[];
  let made: SoftresSheetInput[];
  let reserves: SoftresReserve[];
  let service: LootService;

  const event = (id: string, over: Row = {}): Row => ({
    id,
    guildId: GUILD.id,
    kind: 'CHARACTERS',
    title: 'Hyjal Summit Progression',
    location: 'Hyjal Summit',
    startsAt: WEDNESDAY,
    archivedAt: null,
    publishAt: null,
    channelId: 'channel-1',
    messageId: `post-${id}`,
    lootPluginId: 'main',
    lootSheetId: null,
    lootReminderMessageId: null,
    lootReminderContent: null,
    lootReminderFinal: false,
    entries: [
      entry('111', 'AVAILABLE', 1, 'Shivan', 'Darkwhisp'),
      entry('222', 'AVAILABLE', null, 'Tearyn', 'Vale'),
      entry('333', 'LATE', 2, 'Merric', 'Stone'),
      // Late on the bench, tentative and absent: not asked.
      entry('444', 'LATE', null, 'Ana', 'Bell'),
      entry('555', 'ABSENT', null, null, null),
    ],
    ...over,
  });
  const entry = (
    discordUserId: string,
    status: string,
    groupNumber: number | null,
    firstName: string | null,
    lastName: string | null,
  ) => ({
    discordUserId,
    status,
    groupNumber,
    character: firstName ? { firstName, lastName } : null,
  });

  /** A Loot System plugin, on unless said otherwise. */
  const lootSystem = (id: string, name: string, config: Row, enabled = true): Row => ({
    id,
    guildId: GUILD.id,
    kind: 'LOOT_SYSTEM',
    name,
    enabled,
    config: { lootSystem: 'SOFTRES', remindMinutes: 60, ...config },
  });

  /** An event with its sheet joined, as Prisma's include gives it. */
  const joined = (row: Row): Row => ({
    ...row,
    lootSheet: sheets.find((sheet) => sheet.id === row.lootSheetId) ?? null,
    raids: ((row.raids as Row[]) ?? []).map(joined),
  });

  /** A raid after the event's first (a `SignupRaid`). */
  const laterRaid = (id: string, location: string, lootPluginId: string | null): Row => ({
    id,
    number: 2,
    location,
    lootPluginId,
    lootSheetId: null,
    lootReminderMessageId: null,
    lootReminderContent: null,
    lootReminderFinal: false,
    places: [],
  });
  const raidRows = () => events.flatMap((e) => (e.raids as Row[]) ?? []);

  beforeEach(() => {
    events = [event('wed')];
    guild = GUILD;
    sheets = [];
    runs = [];
    sent = [];
    edited = [];
    refreshed = [];
    made = [];
    reserves = [];
    // The guild's Loot Systems: the main raid's, with its own settings.
    plugins = [lootSystem('main', 'Main raid', { softReserves: 3, closeMinutes: 5 })];
    const prisma = {
      guildPlugin: {
        findMany: ({ where }: { where: Row }) =>
          Promise.resolve(plugins.filter((p) => matches(p, where))),
        update: () => Promise.resolve({}),
      },
      pluginRun: {
        create: ({ data }: { data: Row }) => {
          runs.push(data);
          return Promise.resolve(data);
        },
      },
      guild: { findUnique: () => Promise.resolve(guild) },
      signupEvent: {
        findMany: ({ where }: { where: Row }) =>
          Promise.resolve(events.map(joined).filter((e) => matches(e, where))),
        update: ({ where, data }: { where: { id: string }; data: Row }) => {
          Object.assign(
            events.find((e) => e.id === where.id)!,
            data,
          );
          return Promise.resolve({});
        },
        updateMany: ({ where, data }: { where: Row; data: Row }) => {
          const hit = events.filter((e) => matches(e, where));
          hit.forEach((e) => Object.assign(e, data));
          return Promise.resolve({ count: hit.length });
        },
      },
      signupRaid: {
        update: ({ where, data }: { where: { id: string }; data: Row }) => {
          Object.assign(
            raidRows().find((raid) => raid.id === where.id)!,
            data,
          );
          return Promise.resolve({});
        },
        updateMany: ({ where, data }: { where: Row; data: Row }) => {
          const hit = raidRows().filter((raid) => matches(raid, where));
          hit.forEach((raid) => Object.assign(raid, data));
          return Promise.resolve({ count: hit.length });
        },
      },
      signupLootSheet: {
        upsert: ({
          where,
          create,
        }: {
          where: { pluginId_raidName_lockoutStartsAt: Row };
          create: Row;
        }) => {
          const key = where.pluginId_raidName_lockoutStartsAt;
          let sheet = sheets.find((s) => matches(s, key));
          if (!sheet) {
            sheet = {
              id: `sheet-${sheets.length + 1}`,
              externalId: null,
              adminToken: null,
              closedShown: false,
              error: null,
              updatedAt: new Date(0),
              ...create,
            };
            sheets.push(sheet);
          }
          return Promise.resolve(sheet);
        },
        findMany: ({ where }: { where: Row }) =>
          Promise.resolve(sheets.filter((s) => matches(s, where)).map((s) => ({ ...s }))),
        update: ({ where, data }: { where: { id: string }; data: Row }) => {
          Object.assign(
            sheets.find((s) => s.id === where.id)!,
            data,
          );
          return Promise.resolve({});
        },
        updateMany: ({ where, data }: { where: Row; data: Row }) => {
          const hit = sheets.filter((s) => matches(s, where));
          hit.forEach((s) => Object.assign(s, data));
          return Promise.resolve({ count: hit.length });
        },
      },
      character: {
        // Tearyn's other character, which she reserves with below.
        findMany: () =>
          Promise.resolve([
            { firstName: 'Tearyn', lastName: 'Vale', player: { discordUserId: '222' } },
            { firstName: 'Lyra', lastName: 'Moon', player: { discordUserId: '222' } },
          ]),
      },
    } as unknown as PrismaService;
    const discord = {
      sendRichMessage: (channelId: string, message: RichMessage) => {
        sent.push({ channelId, message });
        return Promise.resolve('reminder-1');
      },
      editRichMessage: (_channel: string, messageId: string, message: RichMessage) => {
        edited.push({ messageId, content: message.content ?? '' });
        return Promise.resolve();
      },
    } as unknown as DiscordBotService;
    const signupEvents = {
      refresh: (id: string) => refreshed.push(id),
      settled: () => Promise.resolve(),
    } as unknown as SignupEventsService;
    service = new LootService(prisma, discord, signupEvents, {
      get: () => 'bot-app-id',
    } as unknown as ConfigService);
    service.softres = {
      create: (input: SoftresSheetInput) => {
        made.push(input);
        return Promise.resolve({ id: 'abc123', adminToken: 'tok123' });
      },
      get: (id: string) => Promise.resolve({ id, locked: false, reserves: [...reserves] }),
      setCloseTime: () => Promise.resolve(),
    } as unknown as SoftresClient;
  });

  it('makes one sheet for the lockout, closing before the raid, and links the event', async () => {
    await service.tick(at('12:00'));
    assert.equal(sheets.length, 1);
    assert.equal(sheets[0].externalId, 'abc123');
    assert.deepEqual(sheets[0].lockoutStartsAt, new Date('2026-12-23T04:00:00Z'));
    assert.deepEqual(sheets[0].closesAt, at('18:55'));
    assert.equal(events[0].lootSheetId, sheets[0].id);
    // Its posts link it as the Loot System's name.
    assert.equal(sheets[0].linkText, 'Main raid');
    assert.deepEqual(made, [
      {
        edition: 'forever',
        instanceId: 68,
        faction: 'alliance',
        reserves: 3,
        closesAt: at('18:55'),
        ownerDiscordId: 'bot-app-id',
        note: 'Relic Hunters · Main raid · Hyjal Summit · lockout of Wed 23 Dec',
      },
    ]);
    // Its post shows the link; no reminder yet (an hour before).
    assert.ok(refreshed.includes('wed'));
    assert.equal(sent.length, 0);
    assert.match(String(runs[0].result), /Made the Hyjal Summit soft-reserve sheet/);
    assert.equal(runs[0].pluginId, 'main');
  });

  it('starts a US guild’s lockout on Tuesday at 08:00 Pacific', async () => {
    guild = { ...GUILD, region: 'US' };
    await service.tick(at('12:00'));
    assert.deepEqual(sheets[0].lockoutStartsAt, new Date('2026-12-22T16:00:00Z'));
  });

  it('shows a new link text on the posts once the Loot System’s changes', async () => {
    await service.tick(at('12:00'));
    refreshed = [];
    await service.tick(at('12:01'));
    assert.deepEqual(refreshed, []);
    (plugins[0].config as Row).linkText = 'Hyjal SRs';
    await service.tick(at('12:02'));
    assert.equal(sheets[0].linkText, 'Hyjal SRs');
    assert.deepEqual(refreshed, ['wed']);
  });

  it('shares the sheet with the Sunday raid of the same lockout', async () => {
    events.push(event('sun', { startsAt: new Date('2026-12-27T19:00:00Z') }));
    await service.tick(at('12:00'));
    assert.equal(sheets.length, 1);
    assert.equal(events[1].lootSheetId, sheets[0].id);
    // It closes before the first raid of the lockout.
    assert.deepEqual(sheets[0].closesAt, at('18:55'));
  });

  it('keeps an alt raid’s sheet apart from the main raid’s, in the same instance and lockout', async () => {
    plugins.push(lootSystem('alt', 'Alt raid', { softReserves: 2, closeMinutes: 10 }));
    // Tuesday 29 Dec, the day before the next reset: the same lockout as Wednesday 23.
    events.push(event('tue', { lootPluginId: 'alt', startsAt: new Date('2026-12-29T19:00:00Z') }));
    await service.tick(at('12:00'));
    assert.equal(sheets.length, 2);
    const alt = sheets.find((sheet) => sheet.pluginId === 'alt')!;
    assert.equal(events[1].lootSheetId, alt.id);
    assert.notEqual(events[0].lootSheetId, alt.id);
    assert.equal(alt.softReserves, 2);
    assert.deepEqual(alt.closesAt, new Date('2026-12-29T18:50:00Z'));
    assert.equal(made[1].note, 'Relic Hunters · Alt raid · Hyjal Summit · lockout of Wed 23 Dec');
    // Each plugin logs its own sheet.
    assert.deepEqual(
      runs.map((run) => run.pluginId),
      ['main', 'alt'],
    );
  });

  it('makes each raid of an event its own sheet, from its own Loot System, and reminds for each', async () => {
    plugins.push(lootSystem('alt', 'Alt raid', { softReserves: 2, closeMinutes: 5 }));
    const barrow = laterRaid('raid-2', 'Barrow Deeps', 'alt');
    // Named after both: only their places say which raid each is.
    events = [
      event('sun', {
        title: 'Onyxia + Barrow Deeps',
        location: 'Onyxia’s Lair',
        raids: [barrow],
        entries: [{ ...entry('444', 'LATE', null, 'Ana', 'Bell'), id: 'ana' }],
      }),
    ];
    // Ana is late: in the second raid's groups, not in the first's.
    barrow.places = [{ entryId: 'ana', groupNumber: 1 }];
    await service.tick(at('12:00'));
    assert.deepEqual(
      sheets.map((sheet) => [sheet.pluginId, sheet.raidName, sheet.softReserves]),
      [
        ['main', "Onyxia's Lair", 3],
        ['alt', 'Barrow Deeps', 2],
      ],
    );
    assert.equal(events[0].lootSheetId, sheets[0].id);
    assert.equal(barrow.lootSheetId, sheets[1].id);
    assert.ok(refreshed.includes('sun'));

    await service.tick(at('18:00'));
    assert.equal(sent.length, 2);
    assert.match(sent[0].message.content!, /^## Soft-reserves for Onyxia's Lair\n/);
    assert.doesNotMatch(sent[0].message.content!, /<@444>/);
    assert.match(sent[1].message.content!, /^## Soft-reserves for Barrow Deeps\n/);
    assert.match(sent[1].message.content!, /Still to reserve \(1\): <@444>$/);
    assert.equal(barrow.lootReminderMessageId, 'reminder-1');

    await service.tick(at('18:56'));
    assert.equal(events[0].lootReminderFinal, true);
    assert.equal(barrow.lootReminderFinal, true);
  });

  it('makes a sheet for a later raid when the first one has no Loot System', async () => {
    events = [
      event('sun', {
        title: 'Sunday Raid',
        location: 'Onyxia’s Lair',
        lootPluginId: null,
        raids: [laterRaid('raid-2', 'Barrow Deeps', 'main')],
      }),
    ];
    await service.tick(at('12:00'));
    assert.deepEqual(
      sheets.map((sheet) => sheet.raidName),
      ['Barrow Deeps'],
    );
    assert.equal(events[0].lootSheetId, null);
    assert.ok(refreshed.includes('sun'));
  });

  it('leaves alone an event that isn’t a raid, uses no Loot System, or a paused one', async () => {
    plugins.push(lootSystem('paused', 'Paused', { softReserves: 1, closeMinutes: 5 }, false));
    events = [
      event('meeting', { title: 'Guild meeting', location: 'Goldshire inn' }),
      event('none', { lootPluginId: null }),
      event('paused', { lootPluginId: 'paused' }),
    ];
    await service.tick(at('12:00'));
    assert.deepEqual(sheets, []);
    assert.ok(events.every((e) => e.lootSheetId === null));
  });

  it('reminds who hasn’t reserved, keeps it up to date, and closes it', async () => {
    await service.tick(at('12:00'));
    // Shivan reserved with his Discord account.
    reserves = [{ name: 'Someone', discordId: '111' }];
    await service.tick(at('17:59'));
    assert.equal(sent.length, 0);

    await service.tick(at('18:00'));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].message.replyTo, 'post-wed');
    assert.equal(sent[0].message.mention, true);
    // Tearyn (on the bench) and Merric (late, in a group); not Ana (late, bench) nor the absent.
    assert.match(sent[0].message.content!, /Still to reserve \(2\): <@222> <@333>$/);
    assert.equal(events[0].lootReminderMessageId, 'reminder-1');

    // Tearyn reserves on her other character, typed her own way.
    reserves.push({ name: 'lyra moon', discordId: null });
    await service.tick(at('18:10'));
    assert.equal(edited.length, 1);
    assert.match(edited[0].content, /Still to reserve \(1\): <@333>$/);

    // Nothing changed: no edit.
    await service.tick(at('18:20'));
    assert.equal(edited.length, 1);

    reserves.push({ name: 'Merric Stone', discordId: null });
    await service.tick(at('18:30'));
    assert.match(edited[1].content, /All soft-reserves are in/);

    await service.tick(at('18:56'));
    assert.equal(sheets[0].closedShown, true);
    assert.match(
      edited[2].content,
      /^## Soft-reserves for Hyjal Summit\n\[Main raid\]\(.*\) · closed\nEveryone reserved/,
    );
    assert.equal(events[0].lootReminderFinal, true);
    assert.ok(runs.some((run) => /Closed the Hyjal Summit soft-reserves/.test(String(run.result))));

    await service.tick(at('18:58'));
    assert.equal(edited.length, 3);
    assert.equal(sent.length, 1);
  });

  it('never posts the reminder once the sheet has closed', async () => {
    await service.tick(at('12:00'));
    await service.tick(at('18:56'));
    assert.equal(sent.length, 0);
  });

  it('tries a sheet softres.it refused again after five minutes, logging it once', async () => {
    let fails = true;
    service.softres = {
      create: () =>
        fails
          ? Promise.reject(new Error('softres.it refused the sheet (500)'))
          : Promise.resolve({ id: 'abc123', adminToken: 'tok123' }),
      get: (id: string) => Promise.resolve({ id, locked: false, reserves: [] }),
      setCloseTime: () => Promise.resolve(),
    } as unknown as SoftresClient;
    await service.tick(at('12:00'));
    assert.equal(sheets[0].error, 'softres.it refused the sheet (500)');
    await service.tick(at('12:01'));
    await service.tick(at('12:06'));
    assert.equal(runs.filter((run) => run.status === 'FAILED').length, 1);
    fails = false;
    await service.tick(at('12:12'));
    assert.equal(sheets[0].externalId, 'abc123');
    assert.equal(sheets[0].error, null);
  });
});
