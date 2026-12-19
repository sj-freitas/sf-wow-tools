import { request } from '../api';
import type { Role } from '../types';

/** Roster Simulator (API: /api/guilds/:guildId/roster-simulations, /api/roster-simulations/:id). */

/** Where one character sits in the groups; everyone else is on the bench. */
export interface Placement {
  group: number;
  slot: number;
}

/** One character of the bench, as the grid shows it. */
export interface SimulationCharacter {
  id: string;
  name: string;
  class: string;
  /** The roles it plays in this guild: what the grid can switch it to. */
  roles: Role[];
  /** The one of `roles` it mainly plays here; null when nobody has said and it plays several. */
  mainSpec: Role | null;
  level: number;
  /** Null for an unclaimed character, which still counts for a composition. */
  discordUserId: string | null;
}

export interface RosterSimulation {
  id: string;
  name: string;
  raidSize: number;
  minLevel: number | null;
  allowedAttributeIds: string[];
  excludedAttributeIds: string[];
  /** The filters in one phrase ("Main, not PuG"); '' when it takes the whole roster. */
  filterText: string;
  benchCount: number;
  placedCount: number;
}

/** One simulation with the roster it is working on. */
export interface RosterSimulationDetail extends RosterSimulation {
  characters: SimulationCharacter[];
  /** Character id -> where it sits; only characters that are in `characters`. */
  placements: Record<string, Placement>;
}

export interface SimulationInput {
  name?: string;
  raidSize?: number;
  minLevel?: number | null;
  allowedAttributeIds?: string[];
  excludedAttributeIds?: string[];
  placements?: Record<string, Placement>;
}

export const fetchSimulations = (guildId: string): Promise<RosterSimulation[]> =>
  request('GET', `/api/guilds/${guildId}/roster-simulations`);

export const fetchSimulation = (id: string): Promise<RosterSimulationDetail> =>
  request('GET', `/api/roster-simulations/${id}`);

export const createSimulation = (
  guildId: string,
  input: SimulationInput,
): Promise<RosterSimulationDetail> =>
  request('POST', `/api/guilds/${guildId}/roster-simulations`, input);

export const updateSimulation = (
  id: string,
  input: SimulationInput,
): Promise<RosterSimulationDetail> => request('PATCH', `/api/roster-simulations/${id}`, input);

export const deleteSimulation = (id: string): Promise<void> =>
  request('DELETE', `/api/roster-simulations/${id}`);
