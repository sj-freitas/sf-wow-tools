import { BadRequestException } from '@nestjs/common';
import type { RaidConfig } from '../game/game-config';
import { raidOf } from '../game/raid-scripts/raid-assignments';
import { DEFAULT_RAID_SIZE, parseRaidSize, type RaidSize } from './raid-size';
import type { EventRow } from './signup-events.service';
import { parseLootLink, type LootLink } from './loot/loot-rules';
import { MAX_LOCATION_LENGTH } from './signup-rules';
import { MAX_TEAMS } from './teams';

/**
 * Several raids on one event (Sérgio, 2026-12-31: "a Sunday Raid where I do Onyxia first with 20+
 * people then split the raid with 2x10 teams, but … I want to do SRs for Onyxia", "different loot
 * systems per raid"). They share the sign-ups and the date; each has its own place, raid size,
 * Loot System, teams (`teams.ts`), groups, raid roles, Pally Power and assignments, so the same
 * person can be in Onyxia's groups and then in one of Barrow Deeps' teams.
 *
 * The first raid is the event's own fields, as every event's only raid was before there could be
 * more; each later one is a `SignupRaid`. `eventOfRaid` gives the event as one of its raids sees
 * it, in the same shape, so the setup, the teams and the assignments work on any raid as they do
 * on an event with one.
 */

/** The most raids an event can have. */
export const MAX_RAIDS = 4;

/** The event's first raid, or its only one. */
export const FIRST_RAID = 1;

/** Which raid an event is seen as (`eventOfRaid`); as loaded, its first. */
export const raidNumberOf = (event: { raid?: number }): number => event.raid ?? FIRST_RAID;

type WithRaids = { raids?: readonly { number: number; location: string }[] };

/** Every raid's number, in the order they are run in. */
export const raidNumbers = (event: WithRaids): number[] => [
  FIRST_RAID,
  ...[...(event.raids ?? [])].map((raid) => raid.number).sort((a, b) => a - b),
];

export const hasSeveralRaids = (event: WithRaids): boolean => (event.raids ?? []).length > 0;

/**
 * The event as one of its raids sees it: its place, raid size, loot, setup post, raid roles,
 * Pally Power and everyone's place in its groups instead of the first raid's. The first raid, or
 * the only one, is the event as it is. Null when it has no such raid (any more). `event` is as
 * loaded: seen as one raid, it no longer has where people are in the others.
 */
export function findRaid(event: EventRow, number: number): EventRow | null {
  if (event.raid !== undefined) {
    if (event.raid === number) return event;
    throw new Error(`Event ${event.id} is already seen as its raid ${event.raid}.`);
  }
  if (number === FIRST_RAID) {
    return { ...event, raid: FIRST_RAID, raidName: raidLabel(event, FIRST_RAID) };
  }
  const raid = (event.raids ?? []).find((candidate) => candidate.number === number);
  if (!raid) return null;
  const places = new Map(raid.places.map((place) => [place.entryId, place]));
  return {
    ...event,
    raid: number,
    raidName: raidLabel(event, number),
    location: raid.location,
    raidSize: raid.raidSize,
    lootPluginId: raid.lootPluginId,
    lootSheetId: raid.lootSheetId,
    lootSheet: raid.lootSheet,
    lootUrl: raid.lootUrl,
    lootUrlText: raid.lootUrlText,
    lootReminderMessageId: raid.lootReminderMessageId,
    lootReminderContent: raid.lootReminderContent,
    lootReminderFinal: raid.lootReminderFinal,
    setupMessageId: raid.setupMessageId,
    setupMentions: raid.setupMentions,
    setupShowsBench: raid.setupShowsBench,
    // Whoever leads the first raid leads this one too, until someone else is picked.
    leaderDiscordUserId: raid.leaderDiscordUserId ?? event.leaderDiscordUserId,
    masterLooterDiscordUserId: raid.masterLooterDiscordUserId,
    blessings: raid.blessings,
    entries: event.entries.map((entry) => {
      const place = places.get(entry.id);
      return {
        ...entry,
        groupNumber: place?.groupNumber ?? null,
        groupSlot: place?.groupSlot ?? null,
        team: place?.team ?? 1,
      };
    }),
  };
}

/** `findRaid`, for a raid someone named: throws when the event has no such raid. */
export function eventOfRaid(event: EventRow, number: number): EventRow {
  const seen = findRaid(event, number);
  if (!seen) throw new BadRequestException('That raid is no longer in the event. Reload the page.');
  return seen;
}

/** Every raid of the event, in order, each as `eventOfRaid` gives it. */
export const raidsOf = (event: EventRow): EventRow[] =>
  raidNumbers(event).map((number) => eventOfRaid(event, number));

/**
 * What a raid of the event (as loaded) is called where the event has several ("Barrow Deeps"; "Barrow Deeps (2)" when an
 * earlier one is in the same place); '' where it has one, which needs no name.
 */
export function raidLabel(event: WithRaids & { location: string }, number: number): string {
  if (!hasSeveralRaids(event)) return '';
  const raids = [
    { number: FIRST_RAID, location: event.location },
    ...[...(event.raids ?? [])].sort((a, b) => a.number - b.number),
  ];
  const raid = raids.find((candidate) => candidate.number === number);
  if (!raid) return '';
  const place = raid.location.trim() || `Raid ${number}`;
  const same = raids
    .slice(0, raids.indexOf(raid))
    .filter((other) => other.location.trim().toLowerCase() === place.toLowerCase()).length;
  return same === 0 ? place : `${place} (${same + 1})`;
}

/**
 * The game's raid that one of the event's raids is: from its place, then (when it is the only
 * one) the event's name. An event with several is named after all of them ("Onyxia + Barrow
 * Deeps"), so its name says nothing about any one.
 */
export const gameRaidOf = (
  raids: readonly RaidConfig[] | undefined,
  event: WithRaids & { location: string; title: string },
): RaidConfig | null =>
  raidOf(raids, event.location, ...(hasSeveralRaids(event) ? [] : [event.title]));

/** A raid as an event is made with it, or changed to. */
export interface RaidInput {
  /** One the event has already, by its number; left out: a new one. */
  raid?: number;
  location: string;
  raidSize: RaidSize;
  /** How many teams it starts with; for one the event has already, they are changed one by one. */
  teams: number;
  lootPluginId: string | null;
  /** Its own link to its loot, instead of a Loot System (never both); missing or null: none. */
  lootLink?: LootLink | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A number of teams from a form or a tool; undefined when left out, the problem when wrong. */
export function parseTeams(value: unknown): number | undefined | string {
  if (value === undefined || value === null || value === '') return undefined;
  const teams = typeof value === 'string' ? Number(value) : value;
  return typeof teams === 'number' && Number.isInteger(teams) && teams >= 1 && teams <= MAX_TEAMS
    ? teams
    : `A raid can have 1 to ${MAX_TEAMS} teams.`;
}

/**
 * The raids after the first, from a form or a tool: `[{ raid?, location, raidSize?, teams?,
 * lootPluginId?, lootLink? }]`. Undefined when left out; the problem, as a sentence, when something is wrong.
 * Whether each Loot System is the guild's is checked when they are saved.
 */
export function parseRaids(value: unknown): RaidInput[] | undefined | string {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) return 'Send the event’s raids as a list.';
  if (value.length > MAX_RAIDS - 1) return `An event can have ${MAX_RAIDS} raids at most.`;
  const raids: RaidInput[] = [];
  for (const item of value as unknown[]) {
    const raid = (item ?? {}) as Record<string, unknown>;
    const location = typeof raid.location === 'string' ? raid.location.trim() : '';
    if (location === '') return NAME_EVERY_RAID;
    if (location.length > MAX_LOCATION_LENGTH) {
      return `The location can be at most ${MAX_LOCATION_LENGTH} characters.`;
    }
    const raidSize = parseRaidSize(raid.raidSize);
    if (typeof raidSize === 'string') return raidSize;
    const teams = parseTeams(raid.teams);
    if (typeof teams === 'string') return teams;
    const lootPluginId = raid.lootPluginId ?? null;
    if (lootPluginId !== null && (typeof lootPluginId !== 'string' || !UUID.test(lootPluginId))) {
      return 'Pick one of the guild’s Loot Systems, or none.';
    }
    const lootLink = parseLootLink(raid.lootLink);
    if (typeof lootLink === 'string') return lootLink;
    const number = raid.raid ?? undefined;
    if (
      number !== undefined &&
      (typeof number !== 'number' || !Number.isInteger(number) || number <= FIRST_RAID)
    ) {
      return 'That raid is no longer in the event. Reload the page.';
    }
    if (number !== undefined && raids.some((other) => other.raid === number)) {
      return 'A raid is in the list twice.';
    }
    raids.push({
      ...(number === undefined ? {} : { raid: number }),
      location,
      raidSize: raidSize ?? DEFAULT_RAID_SIZE,
      teams: teams ?? 1,
      // Its own link takes the place of a Loot System.
      lootPluginId: lootLink ? null : lootPluginId,
      ...(lootLink ? { lootLink } : {}),
    });
  }
  return raids;
}

/** Several raids are told apart by where they are, so none can be left without a place. */
export const NAME_EVERY_RAID = 'Say where each raid is (its Location), the first one too.';
