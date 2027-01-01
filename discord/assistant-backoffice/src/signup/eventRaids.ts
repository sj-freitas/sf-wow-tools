import type { GameConfig, RaidConfig } from '../types';
import { raidOf } from './raids.ts';
import type { Assignment, EventRaid, LootLink, RaidSize, SignupEvent } from './signupApi';

/**
 * Several raids on one event (the API's raids.ts): they share the sign-ups and the date, and each
 * has its own place, raid size, Loot System, teams, groups, raid roles, Pally Power and
 * assignments. An event with one works as it always did.
 */

/** The most raids an event can have (the API's `MAX_RAIDS`). */
export const MAX_RAIDS = 4;

/** An event as one of its raids sees it (`eventOfRaid`). */
export interface RaidEvent extends SignupEvent {
  /** Which of its raids; 1 when it has one. */
  raid: number;
  /** What that raid is called, "Barrow Deeps"; '' when it is the only one. */
  raidName: string;
}

/**
 * The event as one of its raids sees it: that raid's place, size, layout, loot, teams, Pally Power
 * and everyone's place in its groups, so the setup and the assignments work on it as on an event
 * with one raid. The first raid when it has no such one (any more). `assignments` stay the whole
 * event's (`assignmentsOf` has a team's): their order is kept for all of them together.
 */
export function eventOfRaid(event: SignupEvent, number: number): RaidEvent {
  const raid = event.raids.find((candidate) => candidate.raid === number) ?? event.raids[0];
  const places = new Map(raid.places.map((place) => [place.entryId, place]));
  return {
    ...event,
    raid: raid.raid,
    raidName: raid.name,
    location: raid.location,
    raidSize: raid.raidSize,
    layout: raid.layout,
    lootPluginId: raid.lootPluginId,
    loot: raid.loot,
    teams: raid.teams,
    blessings: raid.blessings,
    leaderDiscordUserId: raid.teams[0].leaderDiscordUserId ?? event.leaderDiscordUserId,
    masterLooterDiscordUserId: raid.teams[0].masterLooterDiscordUserId,
    entries: event.entries.map((entry) => {
      const place = places.get(entry.id);
      return {
        ...entry,
        team: place?.team ?? 1,
        groupNumber: place?.group ?? null,
        groupSlot: place?.slot ?? null,
      };
    }),
  };
}

/** The assignments of one team of the raid the event is seen as. */
export const assignmentsOf = (event: RaidEvent, team: number): Assignment[] =>
  event.assignments.filter((a) => a.raid === event.raid && a.team === team);

/**
 * The game's raid that this one is: from its place, then (when it is the event's only one) the
 * event's name, as the API's `gameRaidOf`. An event with several is named after all of them.
 */
export const gameRaidOf = (
  games: readonly GameConfig[],
  gameVersion: string,
  event: Pick<SignupEvent, 'location' | 'title' | 'raids'>,
): RaidConfig | null =>
  raidOf(games, gameVersion, event.location, ...(event.raids.length > 1 ? [] : [event.title]));

/** A raid as the event form and the Recurring Event form hold it. */
export interface RaidValue {
  /** One the event has already, by its number; left out for a new one. */
  raid?: number;
  location: string;
  raidSize: RaidSize;
  /** How many teams it starts with; one the event has already is split in its raid setup. */
  teams: number;
  /** Its Loot System plugin; null for none. */
  lootPluginId: string | null;
  /** Its own loot link instead ("Add Loot URL"), on an event; missing or null: none. */
  lootLink?: LootLink | null;
}

export const newRaid = (): RaidValue => ({
  location: '',
  raidSize: 40,
  teams: 1,
  lootPluginId: null,
});

/** An event's raids, as its form edits them. */
export const raidValuesOf = (raids: readonly EventRaid[]): RaidValue[] =>
  raids.map((raid) => ({
    raid: raid.raid,
    location: raid.location,
    raidSize: raid.raidSize,
    teams: raid.teams.length,
    lootPluginId: raid.lootPluginId,
    lootLink: raid.lootLink,
  }));

/**
 * What the API takes for a form's raids: the first one's fields are the event's own, the later
 * ones are its `raids`. A members event has only a place.
 */
export function raidsInput(values: readonly RaidValue[], usesCharacters: boolean) {
  const [first, ...later] = values;
  return usesCharacters
    ? {
        location: first.location,
        raidSize: first.raidSize,
        teams: first.teams,
        lootPluginId: first.lootPluginId,
        lootLink: first.lootLink ?? null,
        raids: later,
      }
    : { location: first.location };
}
