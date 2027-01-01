import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GameConfig } from '../types';
import {
  assignmentsOf,
  eventOfRaid,
  gameRaidOf,
  newRaid,
  raidValuesOf,
  raidsInput,
} from './eventRaids.ts';
import type { EventRaid, SignupEvent, Team } from './signupApi';

const team = (number: number, leader: string | null): Team => ({
  team: number,
  setupPostUrl: null,
  setupMentions: true,
  setupShowsBench: false,
  leaderDiscordUserId: leader,
  masterLooterDiscordUserId: null,
});

const onyxia = {
  raid: 1,
  name: "Onyxia's Lair",
  location: "Onyxia's Lair",
  raidSize: 20,
  layout: { groupCount: 4 },
  lootPluginId: 'loot-ony',
  lootLink: null,
  loot: null,
  teams: [team(1, 'ana')],
  blessings: {},
  places: [
    { entryId: 'e1', team: 1, group: 1, slot: 0 },
    { entryId: 'e2', team: 1, group: 2, slot: 3 },
  ],
} as unknown as EventRaid;
const barrow = {
  raid: 3,
  name: 'Barrow Deeps',
  location: 'Barrow Deeps',
  raidSize: 10,
  layout: { groupCount: 2 },
  lootPluginId: null,
  lootLink: { url: 'https://softres.it/raid/abc123', text: 'Barrow SR' },
  loot: null,
  teams: [team(1, 'bo'), team(2, null)],
  blessings: { e2: { group: 1 } },
  places: [{ entryId: 'e2', team: 2, group: 1, slot: 4 }],
} as unknown as EventRaid;

const event = {
  title: 'Onyxia + Barrow Deeps',
  location: "Onyxia's Lair",
  raidSize: 20,
  leaderDiscordUserId: 'ana',
  teams: onyxia.teams,
  entries: [
    { id: 'e1', team: 1, groupNumber: 1, groupSlot: 0 },
    { id: 'e2', team: 1, groupNumber: 2, groupSlot: 3 },
  ],
  raids: [onyxia, barrow],
  assignments: [
    { id: 'a1', raid: 1, team: 1 },
    { id: 'a2', raid: 3, team: 1 },
    { id: 'a3', raid: 3, team: 2 },
  ],
} as unknown as SignupEvent;

const placesOf = (seen: SignupEvent) =>
  seen.entries.map((entry) => [entry.id, entry.team, entry.groupNumber, entry.groupSlot]);

describe('eventOfRaid', () => {
  it('gives a later raid its own place, size, teams, loot and groups', () => {
    const seen = eventOfRaid(event, 3);
    assert.equal(seen.raidName, 'Barrow Deeps');
    assert.equal(seen.location, 'Barrow Deeps');
    assert.equal(seen.raidSize, 10);
    assert.equal(seen.layout.groupCount, 2);
    assert.equal(seen.teams.length, 2);
    assert.equal(seen.leaderDiscordUserId, 'bo');
    assert.equal(seen.lootPluginId, null);
    assert.deepEqual(seen.blessings, { e2: { group: 1 } });
    // In the first raid's groups, and on this one's bench.
    assert.deepEqual(placesOf(seen), [
      ['e1', 1, null, null],
      ['e2', 2, 1, 4],
    ]);
  });

  it('leaves the first raid as it is, and falls back to it for one that is gone', () => {
    assert.deepEqual(placesOf(eventOfRaid(event, 1)), placesOf(event));
    assert.equal(eventOfRaid(event, 2).raid, 1);
  });

  it('lists the assignments of its own teams', () => {
    const ids = (raid: number, number: number) =>
      assignmentsOf(eventOfRaid(event, raid), number).map((a) => a.id);
    assert.deepEqual(ids(1, 1), ['a1']);
    assert.deepEqual(ids(3, 1), ['a2']);
    assert.deepEqual(ids(3, 2), ['a3']);
  });
});

describe('gameRaidOf', () => {
  const games = [
    {
      gameVersion: 'Forever',
      raids: [{ name: 'Barrow Deeps' }, { name: "Onyxia's Lair", aliases: ['Onyxia'] }],
    },
  ] as unknown as GameConfig[];
  const nameOf = (seen: Pick<SignupEvent, 'location' | 'title' | 'raids'>) =>
    gameRaidOf(games, 'Forever', seen)?.name ?? null;

  it('reads the name of an event with one raid, never of one with several', () => {
    assert.equal(nameOf(eventOfRaid(event, 3)), 'Barrow Deeps');
    assert.equal(nameOf({ location: '', title: 'Onyxia', raids: [onyxia] }), "Onyxia's Lair");
    assert.equal(nameOf({ location: 'Somewhere', title: 'Onyxia', raids: [onyxia, barrow] }), null);
  });
});

describe('raidsInput', () => {
  it('sends the first raid as the event’s own fields and the later ones as its raids', () => {
    const added = { ...newRaid(), location: 'Hyjal Summit' };
    assert.deepEqual(raidsInput([...raidValuesOf(event.raids), added], true), {
      location: "Onyxia's Lair",
      raidSize: 20,
      teams: 1,
      lootPluginId: 'loot-ony',
      lootLink: null,
      raids: [
        {
          raid: 3,
          location: 'Barrow Deeps',
          raidSize: 10,
          teams: 2,
          lootPluginId: null,
          lootLink: { url: 'https://softres.it/raid/abc123', text: 'Barrow SR' },
        },
        { location: 'Hyjal Summit', raidSize: 40, teams: 1, lootPluginId: null },
      ],
    });
  });

  it('sends only the place of a members event', () => {
    assert.deepEqual(raidsInput([{ ...newRaid(), location: 'Goldshire' }], false), {
      location: 'Goldshire',
    });
  });
});
