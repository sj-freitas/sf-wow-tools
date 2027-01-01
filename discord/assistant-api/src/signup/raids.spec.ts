import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RaidConfig } from '../game/game-config';
import {
  eventOfRaid,
  gameRaidOf,
  parseRaids,
  parseTeams,
  raidLabel,
  raidNumbers,
  raidsOf,
} from './raids';
import type { EventRow } from './signup-events.service';
import { teamCount, teamsOf } from './teams';

const entry = (id: string, groupNumber: number | null, team = 1) => ({
  id,
  groupNumber,
  groupSlot: groupNumber === null ? null : 0,
  team,
});

/** Onyxia with everyone, then Barrow Deeps in two teams (raid 3: the second one was removed). */
const EVENT = {
  id: 'event-1',
  title: 'Sunday Raid',
  location: 'Onyxia’s Lair',
  raidSize: 20,
  lootPluginId: 'main',
  lootSheetId: null,
  lootSheet: null,
  setupMessageId: 'setup-1',
  setupMentions: false,
  setupShowsBench: false,
  leaderDiscordUserId: 'sam',
  masterLooterDiscordUserId: 'mia',
  createdByDiscordId: 'owner',
  blessings: { a: 1 },
  entries: [entry('a', 1), entry('b', 2), entry('c', null)],
  teams: [{ raid: 3, number: 2, setupMessageId: 'setup-3-2', leaderDiscordUserId: null }],
  raids: [
    {
      id: 'raid-3',
      number: 3,
      location: 'Barrow Deeps',
      raidSize: 10,
      lootPluginId: 'alt',
      lootSheetId: null,
      lootSheet: null,
      lootUrl: 'https://softres.it/raid/abc123',
      lootUrlText: 'Barrow SR',
      setupMessageId: null,
      setupMentions: true,
      setupShowsBench: true,
      leaderDiscordUserId: null,
      masterLooterDiscordUserId: null,
      blessings: null,
      places: [
        { entryId: 'b', team: 2, groupNumber: 1, groupSlot: 3 },
        { entryId: 'c', team: 1, groupNumber: 2, groupSlot: 0 },
      ],
    },
  ],
} as unknown as EventRow;

describe('an event with several raids', () => {
  it('is, as its first raid sees it, the event itself', () => {
    const first = eventOfRaid(EVENT, 1);
    assert.deepEqual(
      { ...first, raid: undefined, raidName: undefined },
      {
        ...EVENT,
        raid: undefined,
        raidName: undefined,
      },
    );
    assert.equal(first.raidName, 'Onyxia’s Lair');
    assert.equal(teamCount(first), 1);
  });

  it('has a later raid’s place, size, loot, setup and groups, as that one sees it', () => {
    const later = eventOfRaid(EVENT, 3);
    assert.deepEqual(
      [later.location, later.raidSize, later.lootPluginId, later.setupMessageId, later.raidName],
      ['Barrow Deeps', 10, 'alt', null, 'Barrow Deeps'],
    );
    assert.deepEqual(
      [later.lootUrl, later.lootUrlText],
      ['https://softres.it/raid/abc123', 'Barrow SR'],
    );
    assert.deepEqual(
      later.entries.map((e) => [e.id, e.team, e.groupNumber, e.groupSlot]),
      [
        ['a', 1, null, null],
        ['b', 2, 1, 3],
        ['c', 1, 2, 0],
      ],
    );
    // Its own teams; whoever leads the first raid leads it until someone is picked.
    assert.deepEqual(
      teamsOf(later).map((team) => [team.number, team.setupMessageId, team.leaderDiscordUserId]),
      [
        [1, null, 'sam'],
        [2, 'setup-3-2', null],
      ],
    );
    assert.equal(later.masterLooterDiscordUserId, null);
    assert.equal(later.blessings, null);
  });

  it('lists its raids in order, and refuses one it hasn’t', () => {
    assert.deepEqual(raidNumbers(EVENT), [1, 3]);
    assert.deepEqual(
      raidsOf(EVENT).map((raid) => raid.location),
      ['Onyxia’s Lair', 'Barrow Deeps'],
    );
    assert.throws(() => eventOfRaid(EVENT, 2), /no longer in the event/);
    // Already seen as one raid, it has lost where people are in the others.
    assert.throws(() => eventOfRaid(eventOfRaid(EVENT, 3), 1), /already seen/);
  });

  it('names its raids by their place, the same place twice with a number', () => {
    const night = {
      location: 'Barrow Deeps',
      raids: [
        { number: 2, location: 'Onyxia’s Lair' },
        { number: 3, location: 'barrow deeps' },
      ],
    };
    assert.deepEqual(
      [1, 2, 3].map((number) => raidLabel(night, number)),
      ['Barrow Deeps', 'Onyxia’s Lair', 'barrow deeps (2)'],
    );
    // The only raid needs no name.
    assert.equal(raidLabel({ location: 'Barrow Deeps', raids: [] }, 1), '');
  });

  it('knows the game’s raid from the event’s name only when it has one raid', () => {
    const raids = [{ name: "Onyxia's Lair" }, { name: 'Barrow Deeps' }] as RaidConfig[];
    const title = 'Onyxia + Barrow Deeps';
    const alone = { location: '', title: 'Barrow Deeps progress' };
    assert.equal(gameRaidOf(raids, alone)?.name, 'Barrow Deeps');
    const several = { title, location: 'Somewhere', raids: [{ number: 2, location: 'Elsewhere' }] };
    assert.equal(gameRaidOf(raids, several), null);
    assert.equal(gameRaidOf(raids, { ...several, location: 'Barrow Deeps' })?.name, 'Barrow Deeps');
  });
});

describe('the raids a form sends', () => {
  const LOOT = 'bbbbbbbb-0000-4000-8000-000000000001';

  it('reads each one, with 40 people, one team and no loot when left out', () => {
    assert.equal(parseRaids(undefined), undefined);
    assert.deepEqual(parseRaids([]), []);
    assert.deepEqual(
      parseRaids([
        { raid: 2, location: ' Barrow Deeps ', raidSize: 10, teams: 2, lootPluginId: LOOT },
        { location: 'Hyjal Summit' },
      ]),
      [
        { raid: 2, location: 'Barrow Deeps', raidSize: 10, teams: 2, lootPluginId: LOOT },
        { location: 'Hyjal Summit', raidSize: 40, teams: 1, lootPluginId: null },
      ],
    );
  });

  it('takes a raid’s own loot link instead of a Loot System', () => {
    const lootLink = { url: 'https://softres.it/raid/abc123', text: 'Barrow SR' };
    assert.deepEqual(parseRaids([{ location: 'Barrow Deeps', lootPluginId: LOOT, lootLink }]), [
      { location: 'Barrow Deeps', raidSize: 40, teams: 1, lootPluginId: null, lootLink },
    ]);
  });

  it('says what is wrong', () => {
    const problem = (...raids: unknown[]) => {
      const parsed = parseRaids(raids);
      return typeof parsed === 'string' ? parsed : 'nothing';
    };
    assert.match(problem({ location: '' }), /where each raid is/);
    assert.match(problem({ location: 'x', raidSize: 15 }), /raid size is one of/);
    assert.match(problem({ location: 'x', teams: 0 }), /1 to 4 teams/);
    assert.match(problem({ location: 'x', lootPluginId: 'main' }), /Loot Systems/);
    assert.match(problem({ location: 'x', lootLink: { url: 'none' } }), /loot URL/);
    assert.match(problem({ location: 'x', raid: 1 }), /no longer in the event/);
    assert.match(problem({ location: 'x', raid: 2 }, { location: 'y', raid: 2 }), /twice/);
    assert.match(problem(...Array.from({ length: 4 }, () => ({ location: 'x' }))), /4 raids/);
  });

  it('takes a number of teams as a number or its text', () => {
    assert.deepEqual(['2', 3, undefined, ''].map(parseTeams), [2, 3, undefined, undefined]);
  });
});
