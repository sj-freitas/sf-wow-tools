import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Role, type RosterSimulation } from '@prisma/client';
import { formatCharacterName } from '../characters/character-name';
import { playableMainSpec, rolesInGuild } from '../characters/role-labels';
import { PrismaService } from '../database/prisma.service';
import {
  criteriaOf,
  describeCriteria,
  meetsCriteria,
  parseCriteria,
  type CriteriaFlag,
} from '../signup/signup-criteria';
import { DEFAULT_RAID_SIZE, parseRaidSize, type RaidSize } from '../signup/raid-size';

/** The most simulations one guild can keep, so the Plugins page stays a page. */
export const MAX_SIMULATIONS = 20;
const MAX_NAME_LENGTH = 80;

/** Where one character sits in the groups; everyone else is on the bench. */
export interface Placement {
  group: number;
  slot: number;
}

/** One character of the bench, as the simulator's grid shows it. */
export interface SimulationCharacterDto {
  id: string;
  /** `First Last`, as the roster shows it. */
  name: string;
  class: string;
  /** The roles it plays in THIS guild (`rolesInGuild`): what the grid can switch it to. */
  roles: Role[];
  /** The one of `roles` it mainly plays here; null when no one has said and it plays several. */
  mainSpec: Role | null;
  level: number;
  /** Null for an unclaimed character: it still counts for a composition. */
  discordUserId: string | null;
}

export interface RosterSimulationDto {
  id: string;
  name: string;
  raidSize: RaidSize;
  minLevel: number | null;
  allowedAttributeIds: string[];
  excludedAttributeIds: string[];
  /** The filters in one phrase, as the plugin's card shows them; '' when it takes everyone. */
  filterText: string;
  /** How many characters pass the filters right now. */
  benchCount: number;
  /** How many of them are in a group. */
  placedCount: number;
}

/** One simulation with the roster it is working on: what its own page loads. */
export interface RosterSimulationDetailDto extends RosterSimulationDto {
  /** Every character of the roster that passes the filters, by name. */
  characters: SimulationCharacterDto[];
  /** Character id -> where it sits. Only characters that are in `characters`. */
  placements: Record<string, Placement>;
}

/** A simulation's fields as `parse` leaves them: only what the body asked to change. */
interface SimulationFields {
  name?: string;
  raidSize?: RaidSize;
  minLevel?: number | null;
  allowedAttributeIds?: string[];
  excludedAttributeIds?: string[];
  placements?: Record<string, Placement>;
}

export interface RosterSimulationInput {
  name?: unknown;
  raidSize?: unknown;
  minLevel?: unknown;
  allowedAttributeIds?: unknown;
  excludedAttributeIds?: unknown;
  /** The arrangement, replacing the one stored; left out keeps it. */
  placements?: unknown;
}

/**
 * Roster Simulator: a raid setup with nobody signing up. Each simulation holds its filters, how
 * many people it is for, and where the characters have been put; its bench is read from the
 * guild's roster every time it is opened, so it follows the roster rather than freezing a copy of
 * it. Officers only (`RosterSimulationsController`), and nothing it does reaches Discord.
 *
 * The filters are an event's sign-up criteria in every respect (`src/signup/signup-criteria.ts`):
 * a minimum level, the guild flags one of which a character needs, and the flags it must have none
 * of. A flag the guild has since deleted is ignored, as it is for an event.
 */
@Injectable()
export class RosterSimulationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(guildId: string): Promise<RosterSimulationDto[]> {
    const [simulations, flags, characters] = await Promise.all([
      this.prisma.rosterSimulation.findMany({ where: { guildId }, orderBy: { createdAt: 'asc' } }),
      this.guildFlags(guildId),
      this.rosterOf(guildId),
    ]);
    return simulations.map((simulation) => {
      const bench = this.benchOf(simulation, flags, characters);
      return this.toDto(simulation, flags, bench);
    });
  }

  /** One simulation with its bench; 'not-found' when the guild has no such simulation. */
  async find(guildId: string, id: string): Promise<RosterSimulationDetailDto> {
    const simulation = await this.prisma.rosterSimulation.findFirst({ where: { id, guildId } });
    if (!simulation) throw new NotFoundException('That simulation no longer exists.');
    const [flags, characters] = await Promise.all([
      this.guildFlags(guildId),
      this.rosterOf(guildId),
    ]);
    const bench = this.benchOf(simulation, flags, characters);
    const here = new Set(bench.map((character) => character.id));
    const stored = placementsOf(simulation.placements);
    return {
      ...this.toDto(simulation, flags, bench),
      characters: bench,
      // A character that has left the roster, or no longer passes the filters, is dropped as it is
      // read: nothing has to rewrite the stored arrangement when the roster changes.
      placements: Object.fromEntries(
        Object.entries(stored).filter(([characterId]) => here.has(characterId)),
      ),
    };
  }

  async create(
    guildId: string,
    createdById: string,
    body: RosterSimulationInput,
  ): Promise<RosterSimulationDetailDto> {
    const count = await this.prisma.rosterSimulation.count({ where: { guildId } });
    if (count >= MAX_SIMULATIONS) {
      throw new BadRequestException(
        `A guild can keep ${MAX_SIMULATIONS} simulations; delete one to add another.`,
      );
    }
    const fields = await this.parse(guildId, body, { partial: false });
    const created = await this.prisma.rosterSimulation.create({
      data: {
        guildId,
        createdById,
        ...fields,
        name: fields.name ?? 'Simulation',
        placements: (fields.placements ?? {}) as unknown as Prisma.InputJsonValue,
      },
    });
    return this.find(guildId, created.id);
  }

  async update(
    guildId: string,
    id: string,
    body: RosterSimulationInput,
  ): Promise<RosterSimulationDetailDto> {
    const { placements, ...fields } = await this.parse(guildId, body, { partial: true });
    const { count } = await this.prisma.rosterSimulation.updateMany({
      where: { id, guildId },
      data: {
        ...fields,
        ...(placements === undefined
          ? {}
          : { placements: placements as unknown as Prisma.InputJsonValue }),
      },
    });
    if (count === 0) throw new NotFoundException('That simulation no longer exists.');
    return this.find(guildId, id);
  }

  async remove(guildId: string, id: string): Promise<void> {
    const { count } = await this.prisma.rosterSimulation.deleteMany({ where: { id, guildId } });
    if (count === 0) throw new NotFoundException('That simulation no longer exists.');
  }

  /** The guild a simulation belongs to, for the permission check; throws when there is no such one. */
  async guildIdOf(id: string): Promise<string> {
    const simulation = await this.prisma.rosterSimulation.findUnique({
      where: { id },
      select: { guildId: true },
    });
    if (!simulation) throw new NotFoundException('That simulation no longer exists.');
    return simulation.guildId;
  }

  /** What the backoffice sent, checked; `partial` leaves out what the body doesn't mention. */
  private async parse(
    guildId: string,
    body: RosterSimulationInput,
    { partial }: { partial: boolean },
  ): Promise<SimulationFields> {
    const fields: SimulationFields = {};

    if (body.name !== undefined) {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (name === '' || name.length > MAX_NAME_LENGTH) {
        throw new BadRequestException(`A name is 1 to ${MAX_NAME_LENGTH} characters.`);
      }
      fields.name = name;
    } else if (!partial) {
      throw new BadRequestException('A name is needed.');
    }

    const size = parseRaidSize(body.raidSize);
    if (typeof size === 'string') throw new BadRequestException(size);
    if (size !== undefined) fields.raidSize = size;
    else if (!partial) fields.raidSize = DEFAULT_RAID_SIZE;

    // The filters, in an event's own vocabulary: `parseCriteria` refuses an id that is not one of
    // the guild's flags, and a flag both asked for and left out.
    if (
      body.minLevel !== undefined ||
      body.allowedAttributeIds !== undefined ||
      body.excludedAttributeIds !== undefined ||
      !partial
    ) {
      const criteria = parseCriteria(body, await this.guildFlags(guildId));
      fields.minLevel = criteria.minLevel;
      fields.allowedAttributeIds = [...criteria.allowedAttributeIds];
      fields.excludedAttributeIds = [...criteria.excludedAttributeIds];
    }

    if (body.placements !== undefined) fields.placements = parsePlacements(body.placements);
    return fields;
  }

  /** The guild's flags, as the criteria name them. */
  private async guildFlags(guildId: string): Promise<CriteriaFlag[]> {
    return this.prisma.guildAttribute.findMany({
      where: { guildId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
  }

  /**
   * Every character on the guild's roster, with the flags it holds, the roles it plays in THIS
   * guild and the spec it mains here — what a simulation judges and arranges.
   */
  private async rosterOf(guildId: string) {
    const characters = await this.prisma.character.findMany({
      where: { guilds: { some: { guildId } } },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        class: true,
        roles: true,
        level: true,
        attributes: { where: { attribute: { guildId } }, select: { attributeId: true } },
        guilds: { where: { guildId }, select: { roles: true, mainSpec: true } },
        player: { select: { discordUserId: true } },
      },
    });
    return characters.map((character) => {
      const roles = rolesInGuild(character.roles, character.guilds[0]?.roles);
      return {
        id: character.id,
        name: formatCharacterName(character),
        class: character.class,
        roles,
        mainSpec: playableMainSpec(roles, character.guilds[0]?.mainSpec ?? null),
        level: character.level,
        discordUserId: character.player?.discordUserId ?? null,
        attributeIds: character.attributes.map((held) => held.attributeId),
      };
    });
  }

  /** The characters of the roster this simulation's filters let through. */
  private benchOf(
    simulation: RosterSimulation,
    flags: readonly CriteriaFlag[],
    characters: Awaited<ReturnType<RosterSimulationsService['rosterOf']>>,
  ): SimulationCharacterDto[] {
    const criteria = criteriaOf(
      {
        minLevel: simulation.minLevel,
        allowedAttributeIds: simulation.allowedAttributeIds,
        excludedAttributeIds: simulation.excludedAttributeIds,
      },
      flags,
    );
    return characters.filter((character) => meetsCriteria(criteria, character)).map(benchRow);
  }

  private toDto(
    simulation: RosterSimulation,
    flags: readonly CriteriaFlag[],
    bench: readonly SimulationCharacterDto[],
  ): RosterSimulationDto {
    const here = new Set(bench.map((character) => character.id));
    const placed = Object.keys(placementsOf(simulation.placements)).filter((id) => here.has(id));
    return {
      id: simulation.id,
      name: simulation.name,
      raidSize: (simulation.raidSize as RaidSize) ?? DEFAULT_RAID_SIZE,
      minLevel: simulation.minLevel,
      allowedAttributeIds: simulation.allowedAttributeIds,
      excludedAttributeIds: simulation.excludedAttributeIds,
      filterText: describeCriteria(
        criteriaOf(
          {
            minLevel: simulation.minLevel,
            allowedAttributeIds: simulation.allowedAttributeIds,
            excludedAttributeIds: simulation.excludedAttributeIds,
          },
          flags,
        ),
      ),
      benchCount: bench.length,
      placedCount: placed.length,
    };
  }
}

/** A roster row as the grid gets it: its flags are the simulation's business, not the grid's. */
const benchRow = (character: {
  id: string;
  name: string;
  class: string;
  roles: Role[];
  mainSpec: Role | null;
  level: number;
  discordUserId: string | null;
}): SimulationCharacterDto => ({
  id: character.id,
  name: character.name,
  class: character.class,
  roles: character.roles,
  mainSpec: character.mainSpec,
  level: character.level,
  discordUserId: character.discordUserId,
});

/** The stored arrangement, ignoring anything that isn't a place (the column is free-form JSON). */
export function placementsOf(stored: unknown): Record<string, Placement> {
  if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) return {};
  const places: Record<string, Placement> = {};
  for (const [characterId, value] of Object.entries(stored as Record<string, unknown>)) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) continue;
    const { group, slot } = value as { group?: unknown; slot?: unknown };
    if (Number.isInteger(group) && Number.isInteger(slot)) {
      places[characterId] = { group: group as number, slot: slot as number };
    }
  }
  return places;
}

/**
 * The arrangement a save sends: `{ "<characterId>": { group, slot } }`, with whole numbers from 1
 * (the group) and 0 (its place). Which characters those are is not checked: one that has left the
 * roster is simply not read back (`find`), the way an event's Pally Power config works.
 */
export function parsePlacements(input: unknown): Record<string, Placement> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException('The arrangement must be an object of character ids.');
  }
  const places: Record<string, Placement> = {};
  for (const [characterId, value] of Object.entries(input as Record<string, unknown>)) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new BadRequestException(`${characterId} has no place.`);
    }
    const { group, slot } = value as { group?: unknown; slot?: unknown };
    if (!Number.isInteger(group) || (group as number) < 1) {
      throw new BadRequestException(`${characterId} has no group.`);
    }
    if (!Number.isInteger(slot) || (slot as number) < 0) {
      throw new BadRequestException(`${characterId} has no place in its group.`);
    }
    places[characterId] = { group: group as number, slot: slot as number };
  }
  return places;
}
