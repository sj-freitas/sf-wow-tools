import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { PrismaService } from '../database/prisma.service';
import type { EquipmentResponse } from './armory-equipment';
import FIXTURE from './armory-equipment.fixture.json';
import {
  ArmorySnapshotService,
  gearHash,
  KEEP_PER_CHARACTER,
  tankHealthOf,
  type ArmoryGearAnswer,
} from './armory-snapshot.service';
import STATISTICS from './armory-statistics.fixture.json';
import type { StatisticsResponse } from './armory-statistics';
import { ArmoryError, type ArmoryService } from './armory.service';
import type { TalentBuild } from './spec-roles';

const BODY = FIXTURE as EquipmentResponse;
const STATS = STATISTICS as StatisticsResponse;

const protection: TalentBuild[] = [
  {
    active: true,
    trees: [
      { name: 'Protection', points: 31 },
      { name: 'Arms', points: 20 },
    ],
  },
];
const fury: TalentBuild[] = [
  {
    active: true,
    trees: [
      { name: 'Fury', points: 31 },
      { name: 'Arms', points: 20 },
    ],
  },
];

const answerOf = (over: Partial<ArmoryGearAnswer> = {}): ArmoryGearAnswer => ({
  equipment: BODY,
  statistics: STATS,
  talents: protection,
  ...over,
});

/** One item swapped for another: the gear changed. */
const withOtherHead = (): EquipmentResponse => ({
  equipped_items: (BODY.equipped_items ?? []).map((item, index) =>
    index === 0 ? { ...item, item: { id: 999 } } : item,
  ),
});

describe('gearHash', () => {
  it('is the same for the same gear and talents, however the answer is ordered', () => {
    const reversed: EquipmentResponse = {
      equipped_items: [...(BODY.equipped_items ?? [])].reverse(),
    };
    assert.equal(gearHash(answerOf()), gearHash(answerOf({ equipment: reversed })));
  });

  it('ignores everything but the items, their enchantments and the talents', () => {
    // A reworded tooltip is not a change: it would otherwise write a row every pass.
    const reworded: EquipmentResponse = {
      equipped_items: (BODY.equipped_items ?? []).map((item) => ({
        ...item,
        name: 'Renamed by Blizzard',
        durability: { display_string: 'Durability 1 / 100' },
      })),
    };
    assert.equal(gearHash(answerOf()), gearHash(answerOf({ equipment: reworded })));
    // The stats aren't in it either: they follow from the gear and the talents.
    assert.equal(gearHash(answerOf()), gearHash(answerOf({ statistics: null })));
  });

  it('changes when an item, an enchantment or the talents change', () => {
    const base = gearHash(answerOf());
    assert.notEqual(base, gearHash(answerOf({ equipment: withOtherHead() })));
    assert.notEqual(base, gearHash(answerOf({ talents: fury })));
    const enchanted: EquipmentResponse = {
      equipped_items: (BODY.equipped_items ?? []).map((item, index) =>
        index === 0 ? { ...item, enchantments: [{ display_string: 'Enchanted: Crusader' }] } : item,
      ),
    };
    assert.notEqual(base, gearHash(answerOf({ equipment: enchanted })));
  });
});

describe('ArmorySnapshotService', () => {
  const character = { id: 'c1', gameVersion: 'Forever', class: 'Warrior' };
  const now = new Date('2026-12-21T12:00:00Z');
  /** The table, newest last. */
  let rows: any[];
  let deleted: string[];
  let armoryEquipment: () => Promise<EquipmentResponse>;
  let armoryStatistics: () => Promise<StatisticsResponse>;
  let service: ArmorySnapshotService;

  beforeEach(() => {
    rows = [];
    deleted = [];
    armoryEquipment = async () => BODY;
    armoryStatistics = async () => STATS;
    let next = 0;
    const sorted = (characterId: string) =>
      rows
        .filter((row) => row.characterId === characterId)
        .sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime());
    const prisma = {
      characterGearSnapshot: {
        findFirst: async ({ where }: any) => sorted(where.characterId)[0] ?? null,
        findMany: async ({ where }: any) =>
          where.id?.in
            ? (where.id.in as string[])
                .map((id) => rows.find((row) => row.id === id))
                .sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime())
            : sorted(where.characterId),
        create: async ({ data }: any) => void rows.push({ ...data, id: `s${++next}` }),
        update: async ({ where, data }: any) =>
          void Object.assign(
            rows.find((row) => row.id === where.id),
            data,
          ),
        deleteMany: async ({ where }: any) => {
          for (const id of where.id.in as string[]) deleted.push(id);
          rows = rows.filter((row) => !(where.id.in as string[]).includes(row.id));
        },
      },
    } as unknown as PrismaService;
    const armory = {
      equipmentResponse: () => armoryEquipment(),
      statistics: () => armoryStatistics(),
    } as unknown as ArmoryService;
    service = new ArmorySnapshotService(prisma, armory);
  });

  it('writes a snapshot with its spec, and the stats worth sorting on', async () => {
    assert.deepEqual(await service.record(character, answerOf(), now), { changed: true });
    assert.equal(rows.length, 1);
    const [row] = rows;
    assert.equal(row.spec, 'Protection');
    assert.equal(row.specRole, 'TANK');
    assert.deepEqual(row.takenAt, now);
    assert.deepEqual(row.lastSeenAt, now);
    // Lifted out of the stats so a query can sort on them without opening the JSON.
    assert.equal(row.defense, Math.round(STATS.defense!.effective!));
    assert.equal(row.health, STATS.health);
    assert.equal(row.armor, Math.round(STATS.armor!.effective!));
  });

  it('moves lastSeenAt instead of writing a row when nothing changed', async () => {
    await service.record(character, answerOf(), now);
    const later = new Date('2026-12-21T18:00:00Z');
    assert.deepEqual(await service.record(character, answerOf(), later), { changed: false });
    assert.equal(rows.length, 1, 'the same gear is one row');
    assert.deepEqual(rows[0].takenAt, now, 'dated from when the gear was first seen');
    assert.deepEqual(rows[0].lastSeenAt, later, 'and known to have lasted until now');
  });

  it('writes a new row when the gear or the spec changed', async () => {
    await service.record(character, answerOf(), now);
    const later = new Date('2026-12-22T12:00:00Z');
    assert.deepEqual(await service.record(character, answerOf({ talents: fury }), later), {
      changed: true,
    });
    assert.equal(rows.length, 2);
    assert.deepEqual(
      rows.map((row) => row.spec),
      ['Protection', 'Fury'],
    );
  });

  it('keeps the gear even when the armory gave no stats', async () => {
    await service.record(character, answerOf({ statistics: null }), now);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].statistics, undefined);
    assert.equal(rows[0].defense, null);
  });

  it('is never the caller’s problem when writing fails', async () => {
    rows = null as never;
    assert.equal(await service.record(character, answerOf(), now), null);
  });

  it('gives back the newest snapshot of each spec, newest first', async () => {
    const at = (iso: string) => new Date(iso);
    await service.record(character, answerOf(), at('2026-12-01T12:00:00Z'));
    await service.record(character, answerOf({ talents: fury }), at('2026-12-05T12:00:00Z'));
    // Back in Protection, in different gear: the newer Protection snapshot.
    await service.record(
      character,
      answerOf({ equipment: withOtherHead() }),
      at('2026-12-10T12:00:00Z'),
    );
    const perSpec = await service.latestPerSpec('c1');
    assert.deepEqual(
      perSpec.map(({ spec, takenAt }) => ({ spec, takenAt: takenAt.toISOString() })),
      [
        { spec: 'Protection', takenAt: '2026-12-10T12:00:00.000Z' },
        { spec: 'Fury', takenAt: '2026-12-05T12:00:00.000Z' },
      ],
    );
    assert.equal((await service.latest('c1'))?.spec, 'Protection');
    assert.equal(await service.latest('nobody'), null);
  });

  it('prunes the oldest beyond the cap, but never a spec’s only snapshot', async () => {
    const day = (n: number) => new Date(Date.UTC(2026, 0, n, 12));
    // One Fury snapshot, oldest of all, then enough Protection ones to go over the cap.
    await service.record(character, answerOf({ talents: fury }), day(1));
    for (let i = 0; i <= KEEP_PER_CHARACTER; i++) {
      await service.record(
        character,
        answerOf({
          equipment: {
            equipped_items: (BODY.equipped_items ?? []).map((item, index) =>
              index === 0 ? { ...item, item: { id: 1000 + i } } : item,
            ),
          },
        }),
        day(i + 2),
      );
    }
    assert.equal(rows.length, KEEP_PER_CHARACTER + 1, 'the cap, plus the kept Fury snapshot');
    const specs = rows.map((row) => row.spec);
    assert.equal(specs.filter((spec: string) => spec === 'Fury').length, 1, 'its tab survives');
    // What went is the oldest Protection gear, not the Fury one.
    assert.ok(deleted.length > 0);
    assert.deepEqual(
      (await service.latestPerSpec('c1')).map((snapshot) => snapshot.spec),
      ['Protection', 'Fury'],
    );
  });

  it('asks the armory for the gear itself, and shrugs when it isn’t there', async () => {
    assert.deepEqual(await service.recordFromArmory(character, QUERY, protection, now), {
      changed: true,
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].spec, 'Protection');

    // The stats are extra: the gear is still kept.
    armoryStatistics = () => Promise.reject(new ArmoryError('unavailable', 'down'));
    assert.deepEqual(
      await service.recordFromArmory(character, QUERY, fury, new Date('2026-12-22T12:00:00Z')),
      { changed: true },
    );
    assert.equal(rows.length, 2);
    assert.equal(rows[1].statistics, undefined);

    // Not in the armory, or Blizzard down: nothing kept, and the caller carries on.
    armoryEquipment = () => Promise.reject(new ArmoryError('not-found', 'not there'));
    assert.equal(await service.recordFromArmory(character, QUERY, null, now), null);
    assert.equal(rows.length, 2);
  });
});

const QUERY = {
  namespace: 'profile-forever-eu',
  region: 'EU',
  name: 'Shivan',
  lastName: 'Darkwhisp',
};

describe('tankHealthOf', () => {
  // What the table holds; the fake reads the query rather than taking it on trust, since the
  // whole point is which rows are asked for.
  const rows: { characterId: string; specRole: string; health: number | null }[] = [
    { characterId: 'a', specRole: 'TANK', health: 6100 },
    { characterId: 'a', specRole: 'TANK', health: 7400 },
    // A DPS set, and the beefiest they own: not what they tank in.
    { characterId: 'a', specRole: 'MELEE_DPS', health: 9900 },
    // Seen tanking, but the armory gave no stats that pass.
    { characterId: 'b', specRole: 'TANK', health: null },
    { characterId: 'c', specRole: 'HEALER', health: 5000 },
  ];
  const prisma = {
    characterGearSnapshot: {
      groupBy: async ({ by, where, _max }: any) => {
        assert.deepEqual(by, ['characterId']);
        assert.equal(where.specRole, 'TANK');
        assert.deepEqual(where.health, { not: null });
        assert.deepEqual(_max, { health: true });
        const best = new Map<string, number>();
        for (const row of rows) {
          if (!(where.characterId.in as string[]).includes(row.characterId)) continue;
          if (row.specRole !== where.specRole || row.health === null) continue;
          best.set(row.characterId, Math.max(best.get(row.characterId) ?? 0, row.health));
        }
        return [...best].map(([characterId, health]) => ({ characterId, _max: { health } }));
      },
    },
  } as unknown as PrismaService;

  it('is the most health a character has been seen with in a tank spec', async () => {
    // b was seen tanking but has no figure, c has never tanked, d has no snapshot at all: all
    // three are left out, which the raid setup reads as "nothing known".
    assert.deepEqual([...(await tankHealthOf(prisma, ['a', 'b', 'c', 'd']))], [['a', 7400]]);
  });

  it('asks nothing when there is nobody to ask about', async () => {
    assert.equal((await tankHealthOf({} as PrismaService, [])).size, 0);
  });
});
