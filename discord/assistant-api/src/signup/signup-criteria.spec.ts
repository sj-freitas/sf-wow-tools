import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  criteriaOf,
  describeCriteria,
  flagList,
  isUnrestricted,
  meetsCriteria,
  parseCriteria,
  reasonFor,
  type CriteriaFlag,
} from './signup-criteria';

const MAIN: CriteriaFlag = { id: 'a1', name: 'Main' };
const SWITCHER: CriteriaFlag = { id: 'a2', name: 'Switcher' };
const ALT: CriteriaFlag = { id: 'a3', name: 'Alt' };
const PUG: CriteriaFlag = { id: 'a4', name: 'PuG' };
const FLAGS = [MAIN, SWITCHER, ALT, PUG];

/** The criteria as the event stores them, read against the guild's flags. */
const criteria = (
  minLevel: number | null,
  allowed: CriteriaFlag[],
  excluded: CriteriaFlag[] = [],
  flags = FLAGS,
) =>
  criteriaOf(
    {
      minLevel,
      allowedAttributeIds: allowed.map((flag) => flag.id),
      excludedAttributeIds: excluded.map((flag) => flag.id),
    },
    flags,
  );

const character = (level: number, flags: CriteriaFlag[] = []) => ({
  level,
  attributeIds: flags.map((flag) => flag.id),
});

describe('criteriaOf', () => {
  it('nothing set is no restriction', () => {
    const none = criteria(null, []);
    assert.equal(isUnrestricted(none), true);
    assert.equal(reasonFor(none, character(1)), null);
    assert.equal(reasonFor(none, character(60, [ALT])), null);
  });

  it('drops a flag the guild has deleted, and the order is the guild’s', () => {
    const gone = criteriaOf({ minLevel: null, allowedAttributeIds: ['a2', 'gone', 'a1'] }, FLAGS);
    assert.deepEqual(
      gone.allowedFlags.map((flag) => flag.name),
      ['Main', 'Switcher'],
    );
  });

  it('an event whose every chosen flag is gone has no flag restriction left', () => {
    const all = criteriaOf({ minLevel: null, allowedAttributeIds: ['gone'] }, FLAGS);
    assert.equal(isUnrestricted(all), true);
    assert.equal(reasonFor(all, character(60)), null);
  });
});

describe('reasonFor: level', () => {
  it('a character below the minimum is refused, with its level and the minimum', () => {
    assert.equal(
      reasonFor(criteria(60, []), character(58)),
      'level 58, and the event needs level 60',
    );
  });

  it('exactly the minimum, and above it, meet it', () => {
    assert.equal(meetsCriteria(criteria(60, []), character(60)), true);
    assert.equal(meetsCriteria(criteria(60, []), character(61)), true);
    assert.equal(meetsCriteria(criteria(60, []), character(59)), false);
  });
});

describe('reasonFor: flags', () => {
  it('one of the allowed flags is enough', () => {
    const only = criteria(null, [MAIN, SWITCHER]);
    assert.equal(meetsCriteria(only, character(60, [MAIN])), true);
    assert.equal(meetsCriteria(only, character(60, [SWITCHER, ALT])), true);
  });

  it('names the character’s own flags and what was asked for', () => {
    assert.equal(
      reasonFor(criteria(null, [MAIN]), character(60, [ALT])),
      'flagged Alt, and the event needs Main',
    );
    assert.equal(
      reasonFor(criteria(null, [MAIN, SWITCHER]), character(60, [ALT])),
      'flagged Alt, and the event needs Main or Switcher',
    );
  });

  it('a character with no flags is refused when flags are asked for', () => {
    assert.equal(
      reasonFor(criteria(null, [MAIN]), character(60)),
      'not flagged, and the event needs Main',
    );
  });

  it('a flag the guild deleted off a character is not named', () => {
    // The character still carries an id the guild no longer has: it counts for nothing.
    assert.equal(
      reasonFor(criteria(null, [MAIN]), { level: 60, attributeIds: ['gone'] }),
      'not flagged, and the event needs Main',
    );
  });
});

describe('reasonFor: flags left out', () => {
  it('only flags to leave out: everyone else meets them', () => {
    const notPug = criteria(null, [], [PUG]);
    assert.equal(isUnrestricted(notPug), false);
    assert.equal(meetsCriteria(notPug, character(60)), true);
    assert.equal(meetsCriteria(notPug, character(60, [MAIN, ALT])), true);
    assert.equal(
      reasonFor(notPug, character(60, [MAIN, PUG])),
      'flagged Main, PuG, and the event doesn’t take PuG',
    );
  });

  it('Main but not PuG: needs one of the asked-for flags and none of the left-out ones', () => {
    const mainNotPug = criteria(null, [MAIN], [PUG]);
    assert.equal(meetsCriteria(mainNotPug, character(60, [MAIN])), true);
    assert.equal(meetsCriteria(mainNotPug, character(60, [MAIN, ALT])), true);
    assert.equal(
      reasonFor(mainNotPug, character(60, [MAIN, PUG])),
      'flagged Main, PuG, and the event doesn’t take PuG',
    );
    assert.equal(
      reasonFor(mainNotPug, character(60, [ALT])),
      'flagged Alt, and the event needs Main',
    );
    assert.equal(
      reasonFor(mainNotPug, character(60, [PUG])),
      'flagged PuG, and the event needs Main and doesn’t take PuG',
    );
  });

  it('several asked-for flags still take any one of them', () => {
    const either = criteria(null, [MAIN, SWITCHER], [PUG]);
    assert.equal(meetsCriteria(either, character(60, [SWITCHER])), true);
    assert.equal(meetsCriteria(either, character(60, [SWITCHER, PUG])), false);
  });

  it('names only the left-out flags the character has', () => {
    assert.equal(
      reasonFor(criteria(null, [], [PUG, ALT]), character(60, [ALT])),
      'flagged Alt, and the event doesn’t take Alt',
    );
  });

  it('a left-out flag the guild deleted is ignored', () => {
    const gone = criteriaOf(
      { minLevel: null, allowedAttributeIds: [], excludedAttributeIds: ['gone'] },
      FLAGS,
    );
    assert.equal(isUnrestricted(gone), true);
    assert.equal(reasonFor(gone, { level: 60, attributeIds: ['gone'] }), null);
  });

  it('criteria saved before flags could be left out leave none out', () => {
    const old = criteriaOf({ minLevel: null, allowedAttributeIds: [MAIN.id] }, FLAGS);
    assert.deepEqual(old.excludedFlags, []);
    assert.equal(meetsCriteria(old, character(60, [MAIN, PUG])), true);
  });
});

describe('reasonFor: both', () => {
  it('says both when both fail', () => {
    assert.equal(
      reasonFor(criteria(60, [MAIN]), character(58, [ALT])),
      'level 58, and the event needs level 60; flagged Alt, and the event needs Main',
    );
  });

  it('says only the one that failed', () => {
    assert.equal(
      reasonFor(criteria(60, [MAIN]), character(58, [MAIN])),
      'level 58, and the event needs level 60',
    );
    assert.equal(
      reasonFor(criteria(60, [MAIN]), character(60, [ALT])),
      'flagged Alt, and the event needs Main',
    );
    assert.equal(reasonFor(criteria(60, [MAIN]), character(60, [MAIN])), null);
  });
});

describe('flagList and describeCriteria', () => {
  it('lists flags in English', () => {
    assert.equal(flagList([]), '');
    assert.equal(flagList([MAIN]), 'Main');
    assert.equal(flagList([MAIN, SWITCHER]), 'Main or Switcher');
    assert.equal(flagList([MAIN, SWITCHER, ALT]), 'Main, Switcher or Alt');
  });

  it('describes what an event asks for', () => {
    assert.equal(describeCriteria(criteria(null, [])), '');
    assert.equal(describeCriteria(criteria(60, [])), 'level 60 or higher');
    assert.equal(describeCriteria(criteria(null, [MAIN])), 'Main');
    assert.equal(
      describeCriteria(criteria(60, [MAIN, SWITCHER])),
      'Main or Switcher, level 60 or higher',
    );
    assert.equal(describeCriteria(criteria(null, [MAIN], [PUG])), 'Main, not PuG');
    assert.equal(describeCriteria(criteria(null, [], [PUG, ALT])), 'not Alt or PuG');
    assert.equal(
      describeCriteria(criteria(60, [MAIN], [PUG])),
      'Main, not PuG, level 60 or higher',
    );
  });
});

describe('parseCriteria', () => {
  it('nothing sent is no restriction', () => {
    assert.deepEqual(parseCriteria({}, FLAGS), {
      minLevel: null,
      allowedAttributeIds: [],
      excludedAttributeIds: [],
    });
    assert.deepEqual(parseCriteria({ minLevel: '', allowedAttributeIds: [] }, FLAGS), {
      minLevel: null,
      allowedAttributeIds: [],
      excludedAttributeIds: [],
    });
    assert.deepEqual(parseCriteria({ minLevel: null, allowedAttributeIds: null }, FLAGS), {
      minLevel: null,
      allowedAttributeIds: [],
      excludedAttributeIds: [],
    });
  });

  it('takes a level as a number or a string, and drops duplicate flags', () => {
    assert.deepEqual(parseCriteria({ minLevel: 60 }, FLAGS), {
      minLevel: 60,
      allowedAttributeIds: [],
      excludedAttributeIds: [],
    });
    assert.deepEqual(parseCriteria({ minLevel: '60' }, FLAGS), {
      minLevel: 60,
      allowedAttributeIds: [],
      excludedAttributeIds: [],
    });
    assert.deepEqual(parseCriteria({ allowedAttributeIds: ['a1', 'a1', 'a2'] }, FLAGS), {
      minLevel: null,
      allowedAttributeIds: ['a1', 'a2'],
      excludedAttributeIds: [],
    });
  });

  it('refuses a level that is not a whole number in range', () => {
    for (const minLevel of [0, -1, 256, 1.5, 'sixty']) {
      assert.throws(() => parseCriteria({ minLevel }, FLAGS), /whole number from 1 to 255/);
    }
  });

  it('refuses a flag that is not one of the guild’s, and a list that isn’t one', () => {
    assert.throws(
      () => parseCriteria({ allowedAttributeIds: ['a1', 'someone-elses'] }, FLAGS),
      /not one of the guild/,
    );
    assert.throws(() => parseCriteria({ allowedAttributeIds: 'a1' }, FLAGS), /must be a list/);
    assert.throws(
      () => parseCriteria({ excludedAttributeIds: ['someone-elses'] }, FLAGS),
      /excluded flags is not one of the guild/,
    );
    assert.throws(() => parseCriteria({ excludedAttributeIds: 'a4' }, FLAGS), /must be a list/);
  });

  it('takes the flags to leave out, without duplicates', () => {
    assert.deepEqual(
      parseCriteria({ allowedAttributeIds: ['a1'], excludedAttributeIds: ['a4', 'a4'] }, FLAGS),
      { minLevel: null, allowedAttributeIds: ['a1'], excludedAttributeIds: ['a4'] },
    );
  });

  it('refuses a flag both asked for and left out', () => {
    assert.throws(
      () => parseCriteria({ allowedAttributeIds: ['a1'], excludedAttributeIds: ['a1'] }, FLAGS),
      /both asked for and left out/,
    );
  });
});
