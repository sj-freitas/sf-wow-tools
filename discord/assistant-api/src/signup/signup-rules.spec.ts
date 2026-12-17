import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EVENT_KINDS, layoutOf } from './event-kinds';
import {
  canCreateEvents,
  canActForOthers,
  canManageEvent,
  canOrganizeEvent,
  canPostIn,
  isClosed,
  validatePlacements,
  type Placement,
  type SignupViewer,
} from './signup-rules';

const NOW = new Date('2026-10-20T18:00:00Z');
const later = new Date('2026-10-21T18:00:00Z');
const earlier = new Date('2026-10-19T18:00:00Z');

const member: SignupViewer = { discordId: 'm', isOfficer: false, isEventCreator: false };
const creator: SignupViewer = { discordId: 'c', isOfficer: false, isEventCreator: true };
const officer: SignupViewer = { discordId: 'o', isOfficer: true, isEventCreator: true };

describe('isClosed', () => {
  it('AUTO closes once the event has started', () => {
    assert.equal(isClosed({ lockMode: 'AUTO', startsAt: later }, NOW), false);
    assert.equal(isClosed({ lockMode: 'AUTO', startsAt: earlier }, NOW), true);
    assert.equal(isClosed({ lockMode: 'AUTO', startsAt: NOW }, NOW), true);
  });

  it('an archived event is closed, even when unlocked', () => {
    assert.equal(isClosed({ lockMode: 'UNLOCKED', startsAt: later, archivedAt: NOW }, NOW), true);
    assert.equal(isClosed({ lockMode: 'UNLOCKED', startsAt: later, archivedAt: null }, NOW), false);
  });

  it('a scheduled event (not posted yet) is closed', () => {
    assert.equal(isClosed({ lockMode: 'UNLOCKED', startsAt: later, publishAt: later }, NOW), true);
  });

  it('LOCKED and UNLOCKED ignore the time', () => {
    assert.equal(isClosed({ lockMode: 'LOCKED', startsAt: later }, NOW), true);
    assert.equal(isClosed({ lockMode: 'UNLOCKED', startsAt: earlier }, NOW), false);
  });
});

describe('permissions', () => {
  const event = { createdByDiscordId: 'c' };
  const othersEvent = { createdByDiscordId: 'someone-else' };

  it('lets Officers and EventCreators create events', () => {
    assert.equal(canCreateEvents(member), false);
    assert.equal(canCreateEvents(creator), true);
    assert.equal(canCreateEvents(officer), true);
  });

  it('lets the owner and Officers manage an event', () => {
    assert.equal(canManageEvent(creator, event), true);
    assert.equal(canManageEvent(creator, othersEvent), false);
    assert.equal(canManageEvent(officer, othersEvent), true);
    assert.equal(canManageEvent(member, othersEvent), false);
  });

  it("lets EventCreators organise only their own events, Officers anyone's", () => {
    assert.equal(canOrganizeEvent(creator, event), true);
    assert.equal(canOrganizeEvent(creator, othersEvent), false);
    assert.equal(canOrganizeEvent(officer, othersEvent), true);
    assert.equal(canOrganizeEvent(member, othersEvent), false);
  });

  it('lets only Officers act for others (sign them up, remind them), even on their own event', () => {
    assert.equal(canActForOthers(officer), true);
    assert.equal(canActForOthers(creator), false, 'the owner of the event, but not an Officer');
    assert.equal(canActForOthers(member), false);
  });

  it('keeps EventCreators to the event channel', () => {
    assert.equal(canPostIn(creator, 'events', 'events'), true);
    assert.equal(canPostIn(creator, 'events', 'general'), false);
    assert.equal(canPostIn(creator, null, 'general'), false);
    assert.equal(canPostIn(officer, 'events', 'general'), true);
  });
});

const validatePlacementsFor = (
  placements: Placement[],
  entries: Parameters<typeof validatePlacements>[1],
) => validatePlacements(placements, entries, EVENT_KINDS.CHARACTERS);

describe('validatePlacements', () => {
  const entries = [
    { id: 'a', status: 'AVAILABLE' as const },
    { id: 'b', status: 'LATE' as const },
    { id: 'x', status: 'ABSENT' as const },
  ];

  it('accepts groups, places and the bench', () => {
    assert.equal(
      validatePlacementsFor(
        [
          { entryId: 'a', group: 1, slot: 0 },
          { entryId: 'b', group: 8, slot: 4 },
          { entryId: 'x', group: null, slot: null },
        ],
        entries,
      ),
      null,
    );
  });

  it('refuses unknown people, duplicates, taken places and impossible groups', () => {
    assert.match(
      validatePlacementsFor([{ entryId: 'z', group: 1, slot: 0 }], entries)!,
      /no longer/,
    );
    assert.match(
      validatePlacementsFor(
        [
          { entryId: 'a', group: 1, slot: 0 },
          { entryId: 'a', group: 2, slot: 0 },
        ],
        entries,
      )!,
      /twice/,
    );
    assert.match(
      validatePlacementsFor(
        [
          { entryId: 'a', group: 1, slot: 0 },
          { entryId: 'b', group: 1, slot: 0 },
        ],
        entries,
      )!,
      /same place/,
    );
    assert.match(validatePlacementsFor([{ entryId: 'a', group: 9, slot: 0 }], entries)!, /1 to 8/);
    assert.match(
      validatePlacementsFor([{ entryId: 'a', group: 1, slot: 5 }], entries)!,
      /5 places/,
    );
  });

  it('keeps absent people out of groups', () => {
    assert.match(validatePlacementsFor([{ entryId: 'x', group: 1, slot: 0 }], entries)!, /absent/);
  });

  it('has only the groups the raid size takes: 4 for a 20-man raid', () => {
    const twenty = layoutOf({ kind: 'CHARACTERS', raidSize: 20 });
    assert.equal(validatePlacements([{ entryId: 'a', group: 4, slot: 4 }], entries, twenty), null);
    assert.match(
      validatePlacements([{ entryId: 'a', group: 5, slot: 0 }], entries, twenty)!,
      /1 to 4/,
    );
  });

  it('places someone in one team only; each team has its own groups', () => {
    const ten = layoutOf({ kind: 'CHARACTERS', raidSize: 10 });
    // The same place in two teams is two places.
    assert.equal(
      validatePlacements(
        [
          { entryId: 'a', team: 1, group: 1, slot: 0 },
          { entryId: 'b', team: 2, group: 1, slot: 0 },
        ],
        entries,
        ten,
        2,
      ),
      null,
    );
    assert.match(
      validatePlacements(
        [
          { entryId: 'a', team: 1, group: 1, slot: 0 },
          { entryId: 'a', team: 2, group: 1, slot: 1 },
        ],
        entries,
        ten,
        2,
      )!,
      /twice/,
    );
    assert.match(
      validatePlacements([{ entryId: 'a', team: 3, group: 1, slot: 0 }], entries, ten, 2)!,
      /1 to 2/,
    );
    assert.match(
      validatePlacements([{ entryId: 'a', team: 2, group: 1, slot: 0 }], entries, ten)!,
      /isn’t split/,
    );
  });
});

describe('validatePlacements for a Members event (one unlimited group)', () => {
  const entries = Array.from({ length: 12 }, (_, i) => ({
    id: `e${i}`,
    status: 'AVAILABLE' as const,
  }));

  it('takes any number of people in its single group', () => {
    const placements = entries.map((entry, slot) => ({ entryId: entry.id, group: 1, slot }));
    assert.equal(validatePlacements(placements, entries, EVENT_KINDS.MEMBERS), null);
  });

  it('has no second group', () => {
    assert.match(
      validatePlacements([{ entryId: 'e0', group: 2, slot: 0 }], entries, EVENT_KINDS.MEMBERS)!,
      /only one group/,
    );
  });
});
