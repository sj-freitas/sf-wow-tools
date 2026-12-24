import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PullSummary, RaiderAudit, RaiderPullAudit } from './auditApi.ts';
import { consumableBreakdown, elixirPointsOf, pointsLost } from './consumableBreakdown.ts';

const boss = (name: string, overrides: Partial<PullSummary> = {}): PullSummary => ({
  encounterId: 1,
  name,
  attempt: 1,
  kill: true,
  startedAt: '2026-12-23T19:05:11.651Z',
  durationMs: 120_000,
  raiders: 20,
  ...overrides,
});

const at = (
  pull: number,
  consumables: Partial<RaiderPullAudit['consumables']> = {},
  used: RaiderPullAudit['used'] = [],
): RaiderPullAudit => ({
  pull,
  consumables: { flask: null, elixirs: [], fed: false, weapon: null, others: [], ...consumables },
  used,
  points: 0,
  max: 4,
});

const raiderWith = (perPull: RaiderPullAudit[]): RaiderAudit =>
  ({
    guid: 'Player-1',
    logName: 'Shivan-Darkwhisp-Roleplay-EU',
    firstName: 'Shivan',
    lastName: 'Darkwhisp',
    characterId: 'c1',
    playerName: null,
    className: 'Mage',
    mainSpec: null,
    roles: [],
    attributes: [],
    unknown: false,
    hidden: false,
    pulls: perPull.length,
    perPull,
    consumables: { points: 0, max: 0, percent: 0 },
    enchants: null,
    percent: 0,
    grade: 'F',
  }) as unknown as RaiderAudit;

describe('consumableBreakdown', () => {
  const pulls = [boss('Rage Winterchill'), boss('Anetheron'), boss('Kaz\u2019rogal')];

  it('names the fights a consumable was missing at', () => {
    const raider = raiderWith([
      at(0, { flask: 'Flask of Supreme Power', fed: true, weapon: 'Wizard Oil' }),
      at(1, { flask: 'Flask of Supreme Power', weapon: 'Wizard Oil' }),
      at(2, { fed: true }),
    ]);
    const { slots } = consumableBreakdown(raider, pulls);
    const food = slots.find((slot) => slot.key === 'food');
    assert.deepEqual(
      food?.missing.map((one) => one.boss),
      ['Anetheron'],
    );
    const elixir = slots.find((slot) => slot.key === 'elixir');
    assert.deepEqual(
      elixir?.missing.map((one) => one.boss),
      ['Kaz\u2019rogal'],
    );
  });

  it('counts a flask as both elixir points, and an elixir as one each', () => {
    const flasked = consumableBreakdown(
      raiderWith([at(0, { flask: 'Flask of Supreme Power' })]),
      pulls,
    );
    const elixired = consumableBreakdown(
      raiderWith([at(0, { elixirs: ['Elixir of the Mongoose', 'Elixir of Superior Defense'] })]),
      pulls,
    );
    const slotOf = (one: ReturnType<typeof consumableBreakdown>) =>
      one.slots.find((slot) => slot.key === 'elixir');
    assert.equal(slotOf(flasked)?.points, 2);
    assert.equal(slotOf(flasked)?.max, 2);
    assert.equal(slotOf(elixired)?.points, 2);
  });

  it('calls a slot short, not missing, when it was there for half marks', () => {
    // One elixir at every pull: up the whole night, and still only half the slot.
    const { slots } = consumableBreakdown(
      raiderWith([
        at(0, { elixirs: ['Elixir of the Mongoose'] }),
        at(1, { elixirs: ['Elixir of the Mongoose'] }),
      ]),
      pulls,
    );
    const elixir = slots.find((slot) => slot.key === 'elixir');
    assert.equal(elixir?.had, 2);
    assert.deepEqual(elixir?.missing, []);
    assert.equal(elixir?.short.length, 2);
    // And so it must not read as a slot that was satisfied.
    assert.equal(elixir?.full, false);
    assert.equal(elixir?.points, 2);
    assert.equal(elixir?.max, 4);
  });

  it('is full only when every pull earned every point', () => {
    const flasked = consumableBreakdown(
      raiderWith([at(0, { flask: 'Flask of Supreme Power', fed: true, weapon: 'Wizard Oil' })]),
      pulls,
    );
    assert.deepEqual(
      flasked.slots.map((slot) => slot.full),
      [true, true, true],
    );
    const half = consumableBreakdown(
      raiderWith([
        at(0, { flask: 'Flask of Supreme Power', fed: true, weapon: 'Wizard Oil' }),
        at(1),
      ]),
      pulls,
    );
    assert.deepEqual(
      half.slots.map((slot) => slot.full),
      [false, false, false],
    );
  });

  it('is never full for a raider who was logged at no pull', () => {
    const { slots } = consumableBreakdown(raiderWith([]), pulls);
    assert.deepEqual(
      slots.map((slot) => slot.full),
      [false, false, false],
    );
  });

  it('has nothing short in the slots that are a point or nothing', () => {
    const { slots } = consumableBreakdown(raiderWith([at(0), at(1, { fed: true })]), pulls);
    assert.deepEqual(slots.find((slot) => slot.key === 'food')?.short, []);
    assert.deepEqual(slots.find((slot) => slot.key === 'weapon')?.short, []);
  });

  it('never gives a third elixir a third point', () => {
    const { slots } = consumableBreakdown(
      raiderWith([at(0, { elixirs: ['One', 'Two', 'Three'] })]),
      pulls,
    );
    assert.equal(slots.find((slot) => slot.key === 'elixir')?.points, 2);
  });

  it('reads a slot as a percentage of the pulls they were actually there for', () => {
    // Three pulls on the night, but they were only logged at two of them.
    const { slots } = consumableBreakdown(
      raiderWith([at(0, { fed: true }), at(1, { fed: false })]),
      pulls,
    );
    const food = slots.find((slot) => slot.key === 'food');
    assert.equal(food?.total, 2);
    assert.equal(food?.percent, 50);
  });

  it('tallies what was up by item, most pulls first', () => {
    const { had } = consumableBreakdown(
      raiderWith([
        at(0, { flask: 'Flask of Supreme Power', fed: true }),
        at(1, { flask: 'Flask of Supreme Power' }),
        at(2, { elixirs: ['Elixir of the Mongoose'] }),
      ]),
      pulls,
    );
    assert.deepEqual(
      had.map((one) => [one.item, one.pulls]),
      [
        ['Flask of Supreme Power', 2],
        ['Elixir of the Mongoose', 1],
        ['Well Fed', 1],
      ],
    );
  });

  it('tallies what was drunk mid-fight, by times and by pulls', () => {
    const { used } = consumableBreakdown(
      raiderWith([
        at(0, {}, [{ item: 'Mighty Rage Potion', kind: 'potion', times: 2 }]),
        at(1, {}, [{ item: 'Mighty Rage Potion', kind: 'potion', times: 1 }]),
      ]),
      pulls,
    );
    assert.deepEqual(
      used.map((one) => [one.item, one.times, one.pulls]),
      [['Mighty Rage Potion', 3, 2]],
    );
  });

  it('calls out the pulls where they had nothing at all', () => {
    const { empty } = consumableBreakdown(
      raiderWith([at(0, { fed: true }), at(1), at(2, { others: ['Juju Might'] })]),
      pulls,
    );
    assert.deepEqual(
      empty.map((one) => one.boss),
      ['Anetheron'],
    );
  });

  it('says which try it was, so two goes at one boss can be told apart', () => {
    const wiped = [
      boss('Council of Thorns', { attempt: 1, kill: false }),
      boss('Council of Thorns', { attempt: 2 }),
    ];
    const { slots } = consumableBreakdown(raiderWith([at(0), at(1, { fed: true })]), wiped);
    const food = slots.find((slot) => slot.key === 'food');
    assert.deepEqual(food?.missing, [
      { pull: 0, boss: 'Council of Thorns', attempt: 1, kill: false },
    ]);
  });

  it('is empty, not broken, for a raider who was logged at no pull', () => {
    const { slots, had, used, empty } = consumableBreakdown(raiderWith([]), pulls);
    assert.deepEqual(had, []);
    assert.deepEqual(used, []);
    assert.deepEqual(empty, []);
    assert.deepEqual(
      slots.map((slot) => [slot.had, slot.total, slot.percent, slot.max]),
      [
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ],
    );
  });

  it('names a pull the report has no boss for rather than going blank', () => {
    const { slots } = consumableBreakdown(raiderWith([at(7)]), pulls);
    assert.equal(slots[0].missing[0].boss, 'Unknown boss');
  });
});

describe('pointsLost', () => {
  it('says nothing when a pull earned every point', () => {
    assert.deepEqual(
      pointsLost(at(0, { flask: 'Flask of Supreme Power', fed: true, weapon: 'Wizard Oil' })),
      [],
    );
  });

  it('names a tick that only earned half, which is the confusing one', () => {
    // Two ticks and a cross beside "2/4" looks like arithmetic gone wrong until this says why.
    const pull = at(0, { elixirs: ['Elixir of the Mongoose'], fed: true });
    assert.equal(pull.consumables.elixirs.length, 1);
    assert.deepEqual(pointsLost(pull), ['only one elixir', 'no weapon oil']);
  });

  it('tells an empty elixir slot apart from a half-filled one', () => {
    assert.deepEqual(pointsLost(at(0, { fed: true, weapon: 'Wizard Oil' })), [
      'no flask or elixir',
    ]);
  });

  it('counts a flask as the whole slot, never as short', () => {
    assert.deepEqual(
      pointsLost(at(0, { flask: 'Flask of the Titans', fed: true, weapon: 'Wizard Oil' })),
      [],
    );
  });

  it('counts two elixirs as the whole slot', () => {
    assert.deepEqual(
      pointsLost(at(0, { elixirs: ['One', 'Two'], fed: true, weapon: 'Wizard Oil' })),
      [],
    );
  });

  it('lists everything a bare pull lost, in the order the marks sit in', () => {
    assert.deepEqual(pointsLost(at(0)), ['no flask or elixir', 'no food', 'no weapon oil']);
  });
});

describe('elixirPointsOf', () => {
  it('gives a flask both points and never more than two for elixirs', () => {
    assert.equal(elixirPointsOf(at(0, { flask: 'Flask of the Titans' })), 2);
    assert.equal(elixirPointsOf(at(0, { elixirs: ['One'] })), 1);
    assert.equal(elixirPointsOf(at(0, { elixirs: ['One', 'Two', 'Three'] })), 2);
    assert.equal(elixirPointsOf(at(0)), 0);
  });
});
