import { Injectable, Logger } from '@nestjs/common';
import type { Prisma, Role } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { getGame } from '../game/games';
import type { EquipmentResponse } from './armory-equipment';
import type { StatisticsResponse } from './armory-statistics';
import { ArmoryError, ArmoryService, type ArmoryQuery } from './armory.service';
import { inferSpecs, type SpecInference, type TalentBuild } from './spec-roles';

/** How many snapshots a character keeps; the oldest beyond this go (`prune`). */
export const KEEP_PER_CHARACTER = 30;

/** What the armory said, before any of it is worked out: one snapshot's worth. */
export interface ArmoryGearAnswer {
  equipment: EquipmentResponse;
  /** Null when the armory gave the gear but not the stats; the gear is still kept. */
  statistics: StatisticsResponse | null;
  /** The talent builds, for the spec this gear was worn in; null when the armory gave none. */
  talents: TalentBuild[] | null;
}

/** A snapshot read back: the gear and stats as they were, and the spec they were worn in. */
export interface GearSnapshot {
  id: string;
  /** The spec, as the game's config names it; null when the armory gave no talents. */
  spec: string | null;
  specRole: Role | null;
  specs: SpecInference | null;
  equipment: EquipmentResponse;
  statistics: StatisticsResponse | null;
  /** Lifted out of `statistics` (effective values); null when there were none. */
  defense: number | null;
  health: number | null;
  armor: number | null;
  /** When this gear was first seen, and when it was last confirmed still worn. */
  takenAt: Date;
  lastSeenAt: Date;
}

/** The character fields a snapshot is taken against. */
export interface SnapshotCharacter {
  id: string;
  gameVersion: string;
  class: string;
}

const COLUMNS = {
  id: true,
  spec: true,
  specRole: true,
  specs: true,
  equipment: true,
  statistics: true,
  defense: true,
  health: true,
  armor: true,
  takenAt: true,
  lastSeenAt: true,
} as const;

const whole = (value: number | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null;

/**
 * What makes one snapshot different from the next: the equipped items (slot, item and permanent
 * enchantment) and the talent builds (each tree and its points). Deliberately not a hash of the
 * whole answer — Blizzard rewords tooltips and reorders fields, which would write a new row every
 * pass without the character having changed a thing.
 */
export function gearHash(answer: ArmoryGearAnswer): string {
  const items = (answer.equipment.equipped_items ?? [])
    .map((item) =>
      [
        item.slot?.type ?? '',
        item.item?.id ?? '',
        item.enchantments?.map((e) => e.display_string ?? '').join(',') ?? '',
      ].join(':'),
    )
    .sort();
  const builds = (answer.talents ?? []).map((build) =>
    [
      build.active ? 'active' : 'other',
      ...build.trees.map((tree) => `${tree.name}=${tree.points}`).sort(),
    ].join(':'),
  );
  return createHash('sha256').update(JSON.stringify({ items, builds })).digest('hex');
}

/**
 * A character's gear and specs over time, as dated snapshots.
 *
 * The background sync writes one for every character it looks up (`record`), and so does a view of
 * a character's page, so the newest snapshot is never far behind what the armory says. A row is
 * only written when the gear or the talents actually changed (`gearHash`): an unchanged pass moves
 * `lastSeenAt` on the newest row instead, so a character that wears the same set for a month is one
 * row, dated from when it was first seen in it, not four a day.
 *
 * Reading them (`latest`, `latestPerSpec`) is what lets the server see a character's gear at all:
 * before this, every stat was computed live from Blizzard on each view, so nothing server-side —
 * ranking the tanks by defense, say — could read gear or stats. `latestPerSpec` is the character
 * page's tabs: one per spec the character has been seen in, each the newest snapshot of that spec.
 */
@Injectable()
export class ArmorySnapshotService {
  private readonly logger = new Logger(ArmorySnapshotService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly armory: ArmoryService,
  ) {}

  /**
   * Keep what the armory said about a character. Returns whether it was new gear (a row written)
   * or the same as last time (`lastSeenAt` moved). Never throws: a snapshot is worth nothing if it
   * costs the caller its own work, so a failure is logged and the caller carries on.
   */
  async record(
    character: SnapshotCharacter,
    answer: ArmoryGearAnswer,
    now: Date = new Date(),
  ): Promise<{ changed: boolean } | null> {
    try {
      const hash = gearHash(answer);
      const newest = await this.prisma.characterGearSnapshot.findFirst({
        where: { characterId: character.id },
        orderBy: { takenAt: 'desc' },
        select: { id: true, hash: true },
      });
      if (newest?.hash === hash) {
        await this.prisma.characterGearSnapshot.update({
          where: { id: newest.id },
          data: { lastSeenAt: now },
        });
        return { changed: false };
      }
      const specs = inferSpecs(getGame(character.gameVersion), character.class, answer.talents);
      const statistics = answer.statistics;
      await this.prisma.characterGearSnapshot.create({
        data: {
          characterId: character.id,
          spec: specs.main?.spec ?? null,
          specRole: specs.main?.role ?? null,
          specs: specs as unknown as Prisma.InputJsonValue,
          equipment: answer.equipment as unknown as Prisma.InputJsonValue,
          statistics: (statistics ?? undefined) as Prisma.InputJsonValue | undefined,
          defense: whole(statistics?.defense?.effective),
          health: whole(statistics?.health),
          armor: whole(statistics?.armor?.effective),
          hash,
          takenAt: now,
          lastSeenAt: now,
        },
      });
      await this.prune(character.id);
      return { changed: true };
    } catch (error) {
      this.logger.warn(`Keeping a gear snapshot failed: ${String(error)}`);
      return null;
    }
  }

  /**
   * Ask the armory for a character's gear, stats and talents, and keep them. The stats are extra
   * (a snapshot without them is still gear); a character the armory doesn't have is skipped.
   */
  async recordFromArmory(
    character: SnapshotCharacter,
    query: ArmoryQuery,
    talents: TalentBuild[] | null,
    now: Date = new Date(),
  ): Promise<{ changed: boolean } | null> {
    try {
      const [equipment, statistics] = await Promise.all([
        this.armory.equipmentResponse(query),
        this.armory.statistics(query).catch(() => null),
      ]);
      return await this.record(character, { equipment, statistics, talents }, now);
    } catch (error) {
      // Not there, or Blizzard is down: nothing to keep, and the caller's own work is unaffected.
      if (!(error instanceof ArmoryError)) {
        this.logger.warn(`Reading a character's gear for a snapshot failed: ${String(error)}`);
      }
      return null;
    }
  }

  /** The newest snapshot of a character, whatever spec it was in; null when it has none yet. */
  async latest(characterId: string): Promise<GearSnapshot | null> {
    const row = await this.prisma.characterGearSnapshot.findFirst({
      where: { characterId },
      orderBy: { takenAt: 'desc' },
      select: COLUMNS,
    });
    return row ? toSnapshot(row) : null;
  }

  /**
   * The newest snapshot of each spec the character has been seen in, newest spec first: the
   * character page's tabs. A character whose talents the armory never gave has one entry with a
   * null `spec`.
   */
  async latestPerSpec(characterId: string): Promise<GearSnapshot[]> {
    // Dated ids first (small rows), so only the snapshots actually shown are read with their JSON.
    const dates = await this.prisma.characterGearSnapshot.findMany({
      where: { characterId },
      orderBy: { takenAt: 'desc' },
      select: { id: true, spec: true },
    });
    const seen = new Set<string | null>();
    const wanted: string[] = [];
    for (const row of dates) {
      if (seen.has(row.spec)) continue;
      seen.add(row.spec);
      wanted.push(row.id);
    }
    if (wanted.length === 0) return [];
    const rows = await this.prisma.characterGearSnapshot.findMany({
      where: { id: { in: wanted } },
      orderBy: { takenAt: 'desc' },
      select: COLUMNS,
    });
    return rows.map(toSnapshot);
  }

  /**
   * The most health each of these characters has been seen with **in a tank spec** (`tankHealthOf`).
   */
  tankHealth(characterIds: readonly string[]): Promise<Map<string, number>> {
    return tankHealthOf(this.prisma, characterIds);
  }

  /**
   * Drop a character's oldest snapshots beyond `KEEP_PER_CHARACTER`, except the newest of each
   * spec: those are its tabs, and a spec played rarely would otherwise lose its only snapshot and
   * disappear from the page.
   */
  private async prune(characterId: string): Promise<void> {
    const rows = await this.prisma.characterGearSnapshot.findMany({
      where: { characterId },
      orderBy: { takenAt: 'desc' },
      select: { id: true, spec: true },
    });
    if (rows.length <= KEEP_PER_CHARACTER) return;
    const newestOfSpec = new Set<string>();
    const specs = new Set<string | null>();
    for (const row of rows) {
      if (specs.has(row.spec)) continue;
      specs.add(row.spec);
      newestOfSpec.add(row.id);
    }
    const old = rows
      .slice(KEEP_PER_CHARACTER)
      .filter((row) => !newestOfSpec.has(row.id))
      .map((row) => row.id);
    if (old.length > 0) {
      await this.prisma.characterGearSnapshot.deleteMany({ where: { id: { in: old } } });
    }
  }
}

/** A row as the database holds it, back into a snapshot (its JSON columns are `unknown`). */
function toSnapshot(row: {
  id: string;
  spec: string | null;
  specRole: Role | null;
  specs: unknown;
  equipment: unknown;
  statistics: unknown;
  defense: number | null;
  health: number | null;
  armor: number | null;
  takenAt: Date;
  lastSeenAt: Date;
}): GearSnapshot {
  return {
    id: row.id,
    spec: row.spec,
    specRole: row.specRole,
    specs: (row.specs as SpecInference | null) ?? null,
    equipment: (row.equipment as EquipmentResponse | null) ?? {},
    statistics: (row.statistics as StatisticsResponse | null) ?? null,
    defense: row.defense,
    health: row.health,
    armor: row.armor,
    takenAt: row.takenAt,
    lastSeenAt: row.lastSeenAt,
  };
}

/**
 * The most health each of these characters has been seen with **in a tank spec**: their best
 * tanking set rather than whatever they last logged out in, which may well be a DPS one. Keyed by
 * character id; a character with no tank snapshot, or none whose stats the armory gave, is left
 * out, and the caller treats that as "no health known" rather than as nothing.
 *
 * This is what the raid setup ranks tanks by: the Council of Thorns gives Lady Starsong the
 * beefiest tank after the first (Sérgio, 2026-12-24). The figure is the character sheet's, so it
 * carries no raid buffs. A plain function rather than only a method, so the raid setup can ask
 * without taking the armory's module on.
 */
export async function tankHealthOf(
  prisma: PrismaService,
  characterIds: readonly string[],
): Promise<Map<string, number>> {
  if (characterIds.length === 0) return new Map();
  const rows = await prisma.characterGearSnapshot.groupBy({
    by: ['characterId'],
    where: { characterId: { in: [...characterIds] }, specRole: 'TANK', health: { not: null } },
    _max: { health: true },
  });
  const health = new Map<string, number>();
  for (const row of rows) {
    if (row._max.health !== null) health.set(row.characterId, row._max.health);
  }
  return health;
}
