import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, it } from 'node:test';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { GuildAccessService } from '../auth/guild-access.service';
import type { PrismaService } from '../database/prisma.service';
import { RaidAuditService } from './raid-audit.service';

/**
 * A short but real Forever log: the header with advanced logging on, one boss with a comma in its
 * name, two raiders, and a kill. The ids are the ones the real log carried; the players are made
 * up.
 */
const GEAR =
  '[(22407,61,(),(),()),(12103,63,(8218,0,0),(),()),(280999,70,(),(),()),(0,0,(),(),()),' +
  '(278307,65,(8492,0,0),(),()),(278204,65,(),(),()),(252486,61,(8492,0,0),(),()),' +
  '(13101,59,(8492,0,0),(),()),(278542,68,(7665,0,0),(),()),(278941,70,(8492,0,0),(),()),' +
  '(22433,63,(),(),()),(17045,61,(),(),()),(22268,63,(),(),()),(270276,51,(),(),()),' +
  '(272411,65,(),(),()),(13952,57,(1900,2627,0),(),()),(11904,56,(),(),()),' +
  '(272430,65,(),(),()),(5976,1,(),(),())]';
const combatant = (guid: string, auras: string) =>
  `COMBATANT_INFO,${guid},1,132,173,326,347,227,0,0,0,49,49,49,0,0,10,10,10,0,0,0,0,0,6495,1484,` +
  `[(104927,129587,2)],(0,0,0,0),${GEAR},[${auras}],1,0,0,0`;

const LOG = [
  '12/23/2026 13:36:18.8860  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,1.60.1,PROJECT_ID,18',
  '12/23/2026 19:05:11.6510  ENCOUNTER_START,3337,"Bandalar, Summit Guardian",242,20,2981',
  `12/23/2026 19:05:11.6510  ${combatant('Player-1-1', 'Player-1-1,17628,1,Player-1-1,19710,1')}`,
  `12/23/2026 19:05:11.6510  ${combatant('Player-1-2', 'Player-1-2,17538,1')}`,
  '12/23/2026 19:05:20.0000  SPELL_AURA_APPLIED,Player-1-1,"Shivan-Darkwhisp-Roleplay-EU",0x518,0x0,' +
    'Player-1-1,"Shivan-Darkwhisp-Roleplay-EU",0x518,0x0,17540,"Greater Stoneshield",0x1,BUFF',
  '12/23/2026 19:05:21.0000  SPELL_AURA_APPLIED,Player-1-2,"Nefrod-Forever-Roleplay-EU",0x518,0x0,' +
    'Player-1-2,"Nefrod-Forever-Roleplay-EU",0x518,0x0,17538,"Elixir of the Mongoose",0x1,BUFF',
  '12/23/2026 19:07:34.2090  ENCOUNTER_END,3337,"Bandalar, Summit Guardian",242,20,1,142544',
].join('\r\n');

const membership = (id: string, firstName: string, lastName: string, hidden = false) => ({
  roles: [],
  mainSpec: 'TANK' as const,
  character: {
    id,
    firstName,
    lastName,
    class: 'Warrior',
    roles: ['TANK'],
    player: { discordDisplayName: 'Someone', discordUsername: 'someone' },
    attributes: hidden ? [{ attribute: { name: 'PuG', hidden: true } }] : [],
  },
});

/** An Officer of the guild, and a raider who is in it but is not one. */
const OFFICER = { id: 'u1', discordId: 'officer#1' };
const MEMBER = { id: 'u2', discordId: 'raider#1' };

describe('RaidAuditService', () => {
  let access: { isAdmin: boolean; isOfficer: boolean } | null;
  /** The characters the asking user owns on this roster, as `character.findMany` returns them. */
  let own: { id: string }[];
  let guild: { gameVersion: string } | null;
  let memberships: ReturnType<typeof membership>[];
  let stored: Record<string, unknown>[];
  let rows: Record<string, unknown>[];
  let service: RaidAuditService;

  const row = (overrides: Record<string, unknown> = {}) => ({
    id: 'audit-1',
    guildId: 'g1',
    raidName: 'Hyjal Summit',
    raidedAt: new Date('2026-12-23T19:05:11.651Z'),
    raidSize: 20,
    bosses: 1,
    kills: 1,
    wipes: 0,
    raiderCount: 2,
    percent: 75,
    report: { raid: 'Hyjal Summit', raiders: [] },
    fileName: 'WoWCombatLog-122326_133618.txt',
    createdAt: new Date('2026-12-23T22:00:00.000Z'),
    updatedAt: new Date('2026-12-23T22:00:00.000Z'),
    ...overrides,
  });

  beforeEach(() => {
    access = { isAdmin: false, isOfficer: true };
    guild = { gameVersion: 'Forever' };
    own = [{ id: 'c1' }];
    memberships = [membership('c1', 'Shivan', 'Darkwhisp'), membership('c2', 'Nefrod', 'Forever')];
    stored = [];
    rows = [];
    const prisma = {
      guild: { findUnique: async () => guild },
      characterGuildMembership: { findMany: async () => memberships },
      character: { findMany: async () => own },
      raidAudit: {
        findMany: async () => rows,
        findFirst: async ({ where }: { where: { id: string } }) =>
          rows.find((one) => one.id === where.id) ?? null,
        deleteMany: async ({ where }: { where: { id: string } }) => {
          const before = rows.length;
          rows = rows.filter((one) => one.id !== where.id);
          return { count: before - rows.length };
        },
        upsert: async ({ create }: { create: Record<string, unknown> }) => {
          stored.push(create);
          return row({ ...create, id: 'audit-new' });
        },
      },
    } as unknown as PrismaService;
    service = new RaidAuditService(
      { find: async () => access } as unknown as GuildAccessService,
      prisma,
    );
  });

  it('refuses anyone who is not in the guild at all', async () => {
    access = null;
    await assert.rejects(() => service.upload(MEMBER, 'g1', { log: LOG }), ForbiddenException);
    await assert.rejects(() => service.list(MEMBER, 'g1'), ForbiddenException);
    await assert.rejects(() => service.get(MEMBER, 'g1', 'audit-1'), ForbiddenException);
    await assert.rejects(() => service.trends(MEMBER, 'g1'), ForbiddenException);
    await assert.rejects(() => service.remove(MEMBER, 'g1', 'audit-1'), ForbiddenException);
  });

  it('lets only an Officer upload a log or forget a night', async () => {
    access = { isAdmin: false, isOfficer: false };
    rows = [row()];
    await assert.rejects(() => service.upload(MEMBER, 'g1', { log: LOG }), ForbiddenException);
    await assert.rejects(() => service.remove(MEMBER, 'g1', 'audit-1'), ForbiddenException);
    assert.equal(rows.length, 1);
  });

  it('reads a log and scores the raid against the roster', async () => {
    const audit = await service.upload(OFFICER, 'g1', { log: LOG, fileName: 'log.txt' });
    assert.equal(audit.raidName, 'Hyjal Summit');
    assert.equal(audit.raidSize, 20);
    assert.equal(audit.bosses, 1);
    assert.equal(audit.kills, 1);
    assert.equal(audit.report.raiders.length, 2);
    assert.deepEqual(
      audit.report.raiders.map((raider) => [raider.firstName, raider.characterId]),
      [
        ['Nefrod', 'c2'],
        ['Shivan', 'c1'],
      ],
    );
  });

  it('reads the gear, so the enchants are the ones worn at the pull', async () => {
    const audit = await service.upload(OFFICER, 'g1', { log: LOG });
    const shivan = audit.report.raiders.find((raider) => raider.firstName === 'Shivan');
    const mainHand = shivan?.enchants?.slots.find((slot) => slot.slot === 'MAIN_HAND');
    assert.equal(mainHand?.enchant, 'Crusader');
    assert.equal(mainHand?.verdict, 'good');
    // The off hand is a caster's held item, so it is not counted against them.
    assert.equal(shivan?.enchants?.slots.find((slot) => slot.slot === 'OFF_HAND')?.verdict, 'none');
  });

  it('reads a gzipped log, which is how the backoffice sends one', async () => {
    const gzip = gzipSync(Buffer.from(LOG, 'utf8')).toString('base64');
    const audit = await service.upload(OFFICER, 'g1', { gzip, fileName: 'log.txt' });
    assert.equal(audit.report.raiders.length, 2);
  });

  it('says so when the upload is not gzip at all', async () => {
    await assert.rejects(
      () => service.upload(OFFICER, 'g1', { gzip: 'bm90IGd6aXA=' }),
      BadRequestException,
    );
  });

  it('keeps the night under its first pull, so uploading it twice replaces it', async () => {
    await service.upload(OFFICER, 'g1', { log: LOG });
    assert.equal(stored.length, 1);
    assert.deepEqual(stored[0].raidedAt, new Date('2026-12-23T19:05:11.651Z'));
    assert.equal(stored[0].uploadedById, 'u1');
  });

  it('leaves a hidden attribute out of the raid total', async () => {
    memberships = [
      membership('c1', 'Shivan', 'Darkwhisp'),
      membership('c2', 'Nefrod', 'Forever', true),
    ];
    const audit = await service.upload(OFFICER, 'g1', { log: LOG });
    const totals = audit.report.totals;
    assert.ok(totals);
    assert.equal(totals.counted, 1);
    assert.equal(totals.hiddenCount, 1);
    assert.equal(audit.report.raiders.length, 2);
  });

  it('turns down something that is not a combat log', async () => {
    await assert.rejects(
      () => service.upload(OFFICER, 'g1', { log: 'hello, this is not a log' }),
      BadRequestException,
    );
  });

  it('turns down a log with no boss fights in it', async () => {
    await assert.rejects(
      () =>
        service.upload(OFFICER, 'g1', {
          log: '12/23/2026 13:36:18.8860  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,1.60.1,PROJECT_ID,18',
        }),
      BadRequestException,
    );
  });

  it('turns down an empty upload', async () => {
    await assert.rejects(() => service.upload(OFFICER, 'g1', {}), BadRequestException);
  });

  it('says a version whose game data is not in the assistant cannot have a log read', async () => {
    guild = { gameVersion: 'Classic Era' };
    await assert.rejects(
      () => service.upload(OFFICER, 'g1', { log: LOG }),
      ServiceUnavailableException,
    );
  });

  it('lists the nights, and reads one back', async () => {
    rows = [row()];
    const list = await service.list(OFFICER, 'g1');
    assert.deepEqual(
      list.map((one) => [one.id, one.raidName, one.percent]),
      [['audit-1', 'Hyjal Summit', 75]],
    );
    const one = await service.get(OFFICER, 'g1', 'audit-1');
    assert.equal(one.report.raid, 'Hyjal Summit');
  });

  it('is a not-found for a night that does not exist', async () => {
    await assert.rejects(() => service.get(OFFICER, 'g1', 'nope'), NotFoundException);
    await assert.rejects(() => service.remove(OFFICER, 'g1', 'nope'), NotFoundException);
  });

  it('forgets a night', async () => {
    rows = [row()];
    await service.remove(OFFICER, 'g1', 'audit-1');
    assert.deepEqual(rows, []);
  });

  describe('trends', () => {
    /** One raider on one night, as a stored report holds them. */
    const scored = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
      guid: 'Player-1',
      logName: 'Shivan-Darkwhisp-Roleplay-EU',
      firstName: 'Shivan',
      lastName: 'Darkwhisp',
      characterId: 'c1',
      playerName: null,
      className: 'Mage',
      mainSpec: 'ranged',
      roles: ['ranged'],
      attributes: [],
      unknown: false,
      hidden: false,
      pulls: 14,
      perPull: [],
      consumables: { points: 50, max: 56, percent: 89 },
      enchants: { points: 20, max: 24, percent: 83 },
      percent: 86,
      grade: 'A',
      ...overrides,
    });

    /** The rows come back newest first, as the query asks for them. */
    const nights = (...reports: Record<string, unknown>[]) =>
      reports.map((report, index) =>
        row({
          id: `audit-${reports.length - index}`,
          raidedAt: new Date(Date.UTC(2026, 11, 23 - index)),
          report,
        }),
      );

    it('is empty before any night has been audited', async () => {
      const trends = await service.trends(OFFICER, 'g1');
      assert.deepEqual(trends, { nights: [], raiders: [] });
    });

    it('puts the nights oldest first, so a series reads the way time runs', async () => {
      rows = nights({ raiders: [scored({ percent: 90 })] }, { raiders: [scored({ percent: 70 })] });
      const trends = await service.trends(OFFICER, 'g1');
      assert.deepEqual(
        trends.nights.map((night) => night.id),
        ['audit-1', 'audit-2'],
      );
      assert.deepEqual(
        trends.raiders[0].points.map((point) => point.percent),
        [70, 90],
      );
    });

    it('averages a raider over the nights they were there for, and says which way they moved', async () => {
      rows = nights({ raiders: [scored({ percent: 90 })] }, { raiders: [scored({ percent: 70 })] });
      const [raider] = await service.trends(OFFICER, 'g1').then((one) => one.raiders);
      assert.equal(raider.average, 80);
      // Oldest first means the latest night is the last point: 90 after 70 is twenty up.
      assert.equal(raider.change, 20);
      assert.equal(raider.points.length, 2);
    });

    it('leaves the change unsaid until a raider has two nights', async () => {
      rows = nights({ raiders: [scored()] });
      const [raider] = await service.trends(OFFICER, 'g1').then((one) => one.raiders);
      assert.equal(raider.change, null);
      assert.equal(raider.average, 86);
    });

    it('ties a raider together by their roster character, through a rename', async () => {
      rows = nights(
        { raiders: [scored({ logName: 'Shivan-Darkwhisp-Roleplay-EU', percent: 90 })] },
        { raiders: [scored({ logName: 'Shivan-Oldname-Roleplay-EU', percent: 70 })] },
      );
      const trends = await service.trends(OFFICER, 'g1');
      assert.equal(trends.raiders.length, 1);
      assert.equal(trends.raiders[0].points.length, 2);
    });

    it('keeps a raider the roster does not know apart, by the name the log gave them', async () => {
      rows = nights({
        raiders: [
          scored(),
          scored({
            guid: 'Player-9',
            characterId: null,
            logName: 'Pug-One-Roleplay-EU',
            unknown: true,
          }),
        ],
      });
      const trends = await service.trends(OFFICER, 'g1');
      assert.equal(trends.raiders.length, 2);
      assert.deepEqual(
        trends.raiders.map((one) => one.key),
        ['c1', 'Pug-One-Roleplay-EU'],
      );
    });

    it('sorts worst average first and leaves anyone off the roster last', async () => {
      rows = nights({
        raiders: [
          scored({ guid: 'a', characterId: 'c1', firstName: 'Good', percent: 95 }),
          scored({ guid: 'b', characterId: 'c2', firstName: 'Poor', percent: 30 }),
          scored({
            guid: 'c',
            characterId: null,
            logName: 'Pug-One-Roleplay-EU',
            firstName: 'Pug',
            percent: 10,
            unknown: true,
          }),
        ],
      });
      const trends = await service.trends(OFFICER, 'g1');
      assert.deepEqual(
        trends.raiders.map((one) => one.firstName),
        ['Poor', 'Good', 'Pug'],
      );
    });

    it('takes a night whose report holds no raiders without falling over', async () => {
      rows = nights({ raid: 'Hyjal Summit' }, { raiders: [scored()] });
      const trends = await service.trends(OFFICER, 'g1');
      assert.equal(trends.nights.length, 2);
      assert.equal(trends.raiders.length, 1);
      assert.equal(trends.raiders[0].points.length, 1);
    });

    it('carries the enchant score through, and says when a night had no gear', async () => {
      rows = nights({ raiders: [scored({ enchants: null })] });
      const [raider] = await service.trends(OFFICER, 'g1').then((one) => one.raiders);
      assert.equal(raider.points[0].enchants, null);
    });
  });

  /**
   * What a raider who is not an Officer is shown: their own characters' rows, on the nights they
   * were at, and nothing that belongs to the rest of the raid.
   */
  describe('a raider of the guild who is not an Officer', () => {
    /** One raider in a stored report; `c1` is the member's own character in these tests. */
    const raider = (characterId: string | null, firstName: string, guid = firstName) => ({
      guid,
      logName: `${firstName}-Darkwhisp-Roleplay-EU`,
      firstName,
      lastName: 'Darkwhisp',
      characterId,
      playerName: null,
      className: 'Mage',
      mainSpec: 'ranged',
      roles: ['ranged'],
      attributes: [],
      unknown: characterId === null,
      hidden: false,
      pulls: 3,
      perPull: [{ pull: 0, consumables: {}, used: [], points: 3, max: 4 }],
      consumables: { points: 3, max: 4, percent: 75 },
      enchants: { points: 20, max: 24, percent: 83 },
      percent: 79,
      grade: 'B',
    });

    /** A night with the member in it, and one without. */
    const theirs = () => ({
      raid: 'Hyjal Summit',
      pulls: [{ encounterId: 1, name: 'Bandalar', attempt: 1, kill: true, raiders: 20 }],
      raiders: [raider('c1', 'Shivan'), raider('c9', 'Someone'), raider(null, 'Pug')],
      totals: { points: 100, max: 160, percent: 63, counted: 19, hiddenCount: 2 },
      notes: ['Advanced combat logging was off for part of the night.'],
    });
    const withoutThem = () => ({
      raid: 'Hyjal Summit',
      pulls: [],
      raiders: [raider('c9', 'Someone')],
      totals: { points: 80, max: 160, percent: 50, counted: 19, hiddenCount: 0 },
      notes: [],
    });

    beforeEach(() => {
      access = { isAdmin: false, isOfficer: false };
      own = [{ id: 'c1' }];
    });

    it('lists only the nights one of their characters was at, without the raid’s figures', async () => {
      rows = [
        row({ id: 'theirs', report: theirs() }),
        row({ id: 'not-theirs', report: withoutThem() }),
      ];
      const list = await service.list(MEMBER, 'g1');
      assert.deepEqual(
        list.map((one) => one.id),
        ['theirs'],
      );
      // The night itself is theirs to see; how the raid as a whole did is not.
      assert.equal(list[0].raidName, 'Hyjal Summit');
      assert.equal(list[0].bosses, 1);
      assert.equal(list[0].percent, null);
      assert.equal(list[0].raiderCount, null);
      assert.equal(list[0].fileName, null);
    });

    it('cuts a night down to their own rows, with no totals and no notes', async () => {
      rows = [row({ id: 'theirs', report: theirs() })];
      const one = await service.get(MEMBER, 'g1', 'theirs');
      assert.deepEqual(
        one.report.raiders.map((each) => each.characterId),
        ['c1'],
      );
      // Their own report is whole: the pulls, and what they had up at each.
      assert.equal(one.report.raiders[0].perPull.length, 1);
      assert.equal(one.report.pulls.length, 1);
      assert.equal(one.report.totals, null);
      assert.deepEqual(one.report.notes, []);
      assert.equal(one.percent, null);
      assert.equal(one.raiderCount, null);
    });

    it('is a not-found for a night none of their characters was at', async () => {
      rows = [row({ id: 'not-theirs', report: withoutThem() })];
      await assert.rejects(() => service.get(MEMBER, 'g1', 'not-theirs'), NotFoundException);
    });

    it('shows nothing to someone with no character on the roster', async () => {
      own = [];
      rows = [row({ id: 'theirs', report: theirs() })];
      assert.deepEqual(await service.list(MEMBER, 'g1'), []);
      await assert.rejects(() => service.get(MEMBER, 'g1', 'theirs'), NotFoundException);
      assert.deepEqual(await service.trends(MEMBER, 'g1'), { nights: [], raiders: [] });
    });

    it('trends only their own characters, over the nights they were at', async () => {
      rows = [
        row({ id: 'theirs', raidedAt: new Date(Date.UTC(2026, 11, 23)), report: theirs() }),
        row({
          id: 'not-theirs',
          raidedAt: new Date(Date.UTC(2026, 11, 20)),
          report: withoutThem(),
        }),
      ];
      const trends = await service.trends(MEMBER, 'g1');
      assert.deepEqual(
        trends.raiders.map((each) => each.characterId),
        ['c1'],
      );
      assert.deepEqual(
        trends.nights.map((night) => night.id),
        ['theirs'],
      );
      assert.equal(trends.nights[0].percent, null);
      assert.equal(trends.nights[0].raiderCount, null);
    });

    it('still sees their own rows on a night they share with an Officer’s view', async () => {
      rows = [row({ id: 'theirs', report: theirs() })];
      access = { isAdmin: false, isOfficer: true };
      const asOfficer = await service.get(OFFICER, 'g1', 'theirs');
      assert.equal(asOfficer.report.raiders.length, 3);
      assert.equal(asOfficer.report.totals?.percent, 63);
      assert.equal(asOfficer.report.notes.length, 1);
      assert.equal(asOfficer.percent, 75);
    });
  });
});
