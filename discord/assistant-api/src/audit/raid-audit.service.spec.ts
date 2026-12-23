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

describe('RaidAuditService', () => {
  let access: { isAdmin: boolean; isOfficer: boolean } | null;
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
    memberships = [membership('c1', 'Shivan', 'Darkwhisp'), membership('c2', 'Nefrod', 'Forever')];
    stored = [];
    rows = [];
    const prisma = {
      guild: { findUnique: async () => guild },
      characterGuildMembership: { findMany: async () => memberships },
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

  it('refuses anyone who is not an Officer', async () => {
    access = { isAdmin: false, isOfficer: false };
    await assert.rejects(() => service.upload('u1', 'g1', { log: LOG }), ForbiddenException);
    await assert.rejects(() => service.list('u1', 'g1'), ForbiddenException);
    await assert.rejects(() => service.get('u1', 'g1', 'audit-1'), ForbiddenException);
    await assert.rejects(() => service.remove('u1', 'g1', 'audit-1'), ForbiddenException);
  });

  it('reads a log and scores the raid against the roster', async () => {
    const audit = await service.upload('u1', 'g1', { log: LOG, fileName: 'log.txt' });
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
    const audit = await service.upload('u1', 'g1', { log: LOG });
    const shivan = audit.report.raiders.find((raider) => raider.firstName === 'Shivan');
    const mainHand = shivan?.enchants?.slots.find((slot) => slot.slot === 'MAIN_HAND');
    assert.equal(mainHand?.enchant, 'Crusader');
    assert.equal(mainHand?.verdict, 'good');
    // The off hand is a caster's held item, so it is not counted against them.
    assert.equal(shivan?.enchants?.slots.find((slot) => slot.slot === 'OFF_HAND')?.verdict, 'none');
  });

  it('reads a gzipped log, which is how the backoffice sends one', async () => {
    const gzip = gzipSync(Buffer.from(LOG, 'utf8')).toString('base64');
    const audit = await service.upload('u1', 'g1', { gzip, fileName: 'log.txt' });
    assert.equal(audit.report.raiders.length, 2);
  });

  it('says so when the upload is not gzip at all', async () => {
    await assert.rejects(
      () => service.upload('u1', 'g1', { gzip: 'bm90IGd6aXA=' }),
      BadRequestException,
    );
  });

  it('keeps the night under its first pull, so uploading it twice replaces it', async () => {
    await service.upload('u1', 'g1', { log: LOG });
    assert.equal(stored.length, 1);
    assert.deepEqual(stored[0].raidedAt, new Date('2026-12-23T19:05:11.651Z'));
    assert.equal(stored[0].uploadedById, 'u1');
  });

  it('leaves a hidden attribute out of the raid total', async () => {
    memberships = [
      membership('c1', 'Shivan', 'Darkwhisp'),
      membership('c2', 'Nefrod', 'Forever', true),
    ];
    const audit = await service.upload('u1', 'g1', { log: LOG });
    assert.equal(audit.report.totals.counted, 1);
    assert.equal(audit.report.totals.hiddenCount, 1);
    assert.equal(audit.report.raiders.length, 2);
  });

  it('turns down something that is not a combat log', async () => {
    await assert.rejects(
      () => service.upload('u1', 'g1', { log: 'hello, this is not a log' }),
      BadRequestException,
    );
  });

  it('turns down a log with no boss fights in it', async () => {
    await assert.rejects(
      () =>
        service.upload('u1', 'g1', {
          log: '12/23/2026 13:36:18.8860  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,1.60.1,PROJECT_ID,18',
        }),
      BadRequestException,
    );
  });

  it('turns down an empty upload', async () => {
    await assert.rejects(() => service.upload('u1', 'g1', {}), BadRequestException);
  });

  it('says a version whose game data is not in the assistant cannot have a log read', async () => {
    guild = { gameVersion: 'Classic Era' };
    await assert.rejects(
      () => service.upload('u1', 'g1', { log: LOG }),
      ServiceUnavailableException,
    );
  });

  it('lists the nights, and reads one back', async () => {
    rows = [row()];
    const list = await service.list('u1', 'g1');
    assert.deepEqual(
      list.map((one) => [one.id, one.raidName, one.percent]),
      [['audit-1', 'Hyjal Summit', 75]],
    );
    const one = await service.get('u1', 'g1', 'audit-1');
    assert.equal(one.report.raid, 'Hyjal Summit');
  });

  it('is a not-found for a night that does not exist', async () => {
    await assert.rejects(() => service.get('u1', 'g1', 'nope'), NotFoundException);
    await assert.rejects(() => service.remove('u1', 'g1', 'nope'), NotFoundException);
  });

  it('forgets a night', async () => {
    rows = [row()];
    await service.remove('u1', 'g1', 'audit-1');
    assert.deepEqual(rows, []);
  });
});
