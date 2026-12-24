import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  defineConsumables,
  defineEnchants,
  type GameDataConfig,
  type RaidConfig,
} from '../../game/game-config';
import type { LoggedCombatant, LoggedPull, ParsedCombatLog } from './parse-combat-log';
import { GEAR_SLOTS } from './parse-combat-log';
import {
  gradeOf,
  POINTS_PER_PULL,
  type RaidRosterCharacter,
  scoreRaid,
  splitLogName,
} from './score-raid';

/** A small stand-in for Forever's generated data, with one of each kind. */
const GAME_DATA: GameDataConfig = {
  enchantNames: {
    1900: 'Crusader',
    2627: 'Wizard Oil',
    2563: 'Strength +15',
    7665: '+16 Spell Power',
  },
  consumables: defineConsumables({
    17628: { kind: 'flask', item: 'Flask of Supreme Power' },
    17538: { kind: 'elixir', item: 'Elixir of the Mongoose' },
    11405: { kind: 'elixir', item: 'Elixir of Greater Strength' },
    25804: { kind: 'food', item: 'Rumsey Rum Black Label' },
    17540: { kind: 'potion', item: 'Greater Stoneshield Potion' },
    16323: { kind: 'other', item: 'Juju Power' },
  }),
  wellFed: new Set([19710]),
  heldInOffHand: new Set([11904]),
};

const ENCHANTS = defineEnchants([
  { slot: 'MAIN_HAND', good: ['Crusader'] },
  { slot: 'OFF_HAND', inventoryTypes: ['SHIELD'], good: ['Strength +15'] },
  { slot: 'HEAD' },
]);

const RAIDS: readonly RaidConfig[] = [
  { name: 'Hyjal Summit', bosses: [{ name: 'Bandalar' }, { name: 'The Wild King' }] },
  { name: "Onyxia's Lair", bosses: [{ name: 'Onyxia' }] },
];

/** A raider's gear: every slot empty but the ones named. */
const gear = (
  worn: Record<string, { itemId: number; enchant?: number; temporaryEnchant?: number }>,
): LoggedCombatant['items'] =>
  GEAR_SLOTS.map((slot) => ({
    slot,
    itemId: worn[slot]?.itemId ?? 0,
    itemLevel: worn[slot] ? 60 : 0,
    enchant: worn[slot]?.enchant ?? null,
    temporaryEnchant: worn[slot]?.temporaryEnchant ?? null,
  }));

const combatant = (
  guid: string,
  auras: number[],
  worn: Record<string, { itemId: number; enchant?: number; temporaryEnchant?: number }> = {},
): LoggedCombatant => ({ guid, auras, items: gear(worn) });

const pull = (options: Partial<LoggedPull> & { combatants: LoggedCombatant[] }): LoggedPull => ({
  encounterId: 3337,
  name: 'Bandalar, Summit Guardian',
  difficultyId: 242,
  size: 20,
  attempt: 1,
  startedAt: new Date('2026-12-23T19:05:11.651Z'),
  endedAt: new Date('2026-12-23T19:07:34.209Z'),
  kill: true,
  castsByGuid: {},
  ...options,
});

const log = (options: Partial<ParsedCombatLog> = {}): ParsedCombatLog => ({
  version: 22,
  advanced: true,
  buildVersion: '1.60.1',
  startedAt: new Date('2026-12-23T13:36:18.886Z'),
  pulls: [],
  names: {},
  skipped: 0,
  ...options,
});

const character = (
  first: string,
  last: string,
  extra: Partial<RaidRosterCharacter> = {},
): RaidRosterCharacter => ({
  id: `id-${first}`,
  firstName: first,
  lastName: last,
  className: 'Warrior',
  mainSpec: 'TANK',
  roles: ['TANK'],
  playerName: first,
  attributes: [],
  hidden: false,
  ...extra,
});

const audit = (options: {
  pulls: LoggedPull[];
  names?: Record<string, string>;
  roster?: RaidRosterCharacter[];
  advanced?: boolean;
}) =>
  scoreRaid({
    log: log({
      pulls: options.pulls,
      names: options.names ?? {},
      advanced: options.advanced ?? true,
    }),
    gameData: GAME_DATA,
    enchants: ENCHANTS,
    raids: RAIDS,
    roster: options.roster ?? [],
  });

describe('splitLogName', () => {
  it('takes the first and last name out of what a log writes', () => {
    assert.deepEqual(splitLogName('Shivan-Darkwhisp-Roleplay-EU'), {
      firstName: 'Shivan',
      lastName: 'Darkwhisp',
    });
  });

  it('is not confused by a realm with a hyphen in it', () => {
    assert.deepEqual(splitLogName('Thora-Deepdelve-Role-Play-EU'), {
      firstName: 'Thora',
      lastName: 'Deepdelve',
    });
  });

  it('copes with a name that has no last name at all', () => {
    assert.deepEqual(splitLogName('Shivan'), { firstName: 'Shivan', lastName: null });
  });
});

describe('gradeOf', () => {
  it('grades on the bands', () => {
    assert.deepEqual([100, 85, 84, 70, 55, 40, 39, 0].map(gradeOf), [
      'A',
      'A',
      'B',
      'B',
      'C',
      'D',
      'F',
      'F',
    ]);
  });
});

describe('scoreRaid', () => {
  it('scores a raider who brought everything', () => {
    const report = audit({
      pulls: [
        pull({
          combatants: [
            combatant('Player-1-1', [17628, 17538, 19710], {
              MAIN_HAND: { itemId: 100, enchant: 1900, temporaryEnchant: 2627 },
            }),
          ],
        }),
      ],
    });
    const raider = report.raiders[0];
    assert.equal(raider.consumables.points, POINTS_PER_PULL);
    assert.equal(raider.consumables.percent, 100);
    assert.deepEqual(raider.perPull[0].consumables, {
      flask: 'Flask of Supreme Power',
      elixirs: ['Elixir of the Mongoose'],
      fed: true,
      weapon: 'Wizard Oil',
      others: [],
    });
  });

  it('gives a flask both elixir points, so bringing one never scores worse', () => {
    const withFlask = audit({
      pulls: [pull({ combatants: [combatant('Player-1-1', [17628])] })],
    }).raiders[0];
    const withTwoElixirs = audit({
      pulls: [pull({ combatants: [combatant('Player-1-1', [17538, 11405])] })],
    }).raiders[0];
    const withOneElixir = audit({
      pulls: [pull({ combatants: [combatant('Player-1-1', [17538])] })],
    }).raiders[0];
    assert.equal(withFlask.consumables.points, 2);
    assert.equal(withTwoElixirs.consumables.points, 2);
    assert.equal(withOneElixir.consumables.points, 1);
  });

  it('counts a drink the game classes as food as being fed', () => {
    const report = audit({ pulls: [pull({ combatants: [combatant('Player-1-1', [25804])] })] });
    assert.equal(report.raiders[0].perPull[0].consumables.fed, true);
  });

  it('lists a potion that was already up without scoring it', () => {
    const report = audit({
      pulls: [pull({ combatants: [combatant('Player-1-1', [17540, 16323])] })],
    });
    const first = report.raiders[0].perPull[0];
    assert.deepEqual(first.consumables.others, ['Greater Stoneshield Potion', 'Juju Power']);
    assert.equal(first.points, 0);
  });

  it('counts what was drunk during the pull, with repeats', () => {
    const report = audit({
      pulls: [
        pull({
          combatants: [combatant('Player-1-1', [])],
          castsByGuid: { 'Player-1-1': [17540, 17540, 16323, 999999] },
        }),
      ],
    });
    assert.deepEqual(report.raiders[0].perPull[0].used, [
      { item: 'Greater Stoneshield Potion', kind: 'potion', times: 2 },
      { item: 'Juju Power', kind: 'other', times: 1 },
    ]);
  });

  it('scores the enchants of the first pull a raider was logged at', () => {
    const report = audit({
      pulls: [
        pull({
          combatants: [
            combatant('Player-1-1', [], {
              MAIN_HAND: { itemId: 100, enchant: 1900 },
              HEAD: { itemId: 7 },
            }),
          ],
        }),
        pull({
          encounterId: 3349,
          name: 'The Wild King',
          combatants: [combatant('Player-1-1', [], { MAIN_HAND: { itemId: 100 } })],
        }),
      ],
    });
    const slots = report.raiders[0].enchants?.slots ?? [];
    // Crusader on the main hand is a good one: two points. The head is worn and bare: one on offer.
    assert.equal(slots.find((slot) => slot.slot === 'MAIN_HAND')?.verdict, 'good');
    assert.equal(slots.find((slot) => slot.slot === 'HEAD')?.verdict, 'bare');
    assert.equal(report.raiders[0].enchants?.points, 2);
  });

  it('never marks down an off hand that cannot be enchanted', () => {
    const report = audit({
      pulls: [pull({ combatants: [combatant('Player-1-1', [], { OFF_HAND: { itemId: 11904 } })] })],
    });
    const offHand = report.raiders[0].enchants?.slots.find((slot) => slot.slot === 'OFF_HAND');
    assert.equal(offHand?.verdict, 'none');
    assert.equal(offHand?.maxPoints, 0);
  });

  it('counts an off hand that does take one', () => {
    const report = audit({
      pulls: [
        pull({
          combatants: [combatant('Player-1-1', [], { OFF_HAND: { itemId: 555, enchant: 2563 } })],
        }),
      ],
    });
    const offHand = report.raiders[0].enchants?.slots.find((slot) => slot.slot === 'OFF_HAND');
    assert.equal(offHand?.verdict, 'good');
    assert.equal(offHand?.enchant, 'Strength +15');
  });

  it('still gives the point for an enchant the game data cannot name', () => {
    const report = audit({
      pulls: [
        pull({
          combatants: [combatant('Player-1-1', [], { HEAD: { itemId: 7, enchant: 424242 } })],
        }),
      ],
    });
    const head = report.raiders[0].enchants?.slots.find((slot) => slot.slot === 'HEAD');
    assert.equal(head?.verdict, 'enchanted');
    assert.equal(head?.enchant, 'Enchant 424242');
  });

  it('ties a raider to the roster by first and last name', () => {
    const report = audit({
      pulls: [pull({ combatants: [combatant('Player-1-1', [])] })],
      names: { 'Player-1-1': 'Shivan-Darkwhisp-Roleplay-EU' },
      roster: [character('shivan', 'DARKWHISP', { playerName: 'Shivan', className: 'Warrior' })],
    });
    assert.equal(report.raiders[0].characterId, 'id-shivan');
    assert.equal(report.raiders[0].className, 'Warrior');
    assert.equal(report.raiders[0].unknown, false);
  });

  it('marks a raider the roster does not know, and puts them last', () => {
    const report = audit({
      pulls: [
        pull({
          combatants: [
            combatant('Player-1-1', [17628, 17538, 19710], {
              MAIN_HAND: { itemId: 1, enchant: 1900, temporaryEnchant: 2627 },
            }),
            combatant('Player-1-2', []),
          ],
        }),
      ],
      names: {
        'Player-1-1': 'Known-Raider-Roleplay-EU',
        'Player-1-2': 'Some-Pug-Roleplay-EU',
      },
      roster: [character('Known', 'Raider')],
    });
    // The PuG scored 0 and the raider 100, and worst would normally come first.
    assert.deepEqual(
      report.raiders.map((raider) => [raider.logName, raider.unknown]),
      [
        ['Known-Raider-Roleplay-EU', false],
        ['Some-Pug-Roleplay-EU', true],
      ],
    );
  });

  it('leaves a hidden attribute out of the raid total but keeps its row', () => {
    const report = audit({
      pulls: [
        pull({
          combatants: [combatant('Player-1-1', [17628, 19710]), combatant('Player-1-2', [])],
        }),
      ],
      names: {
        'Player-1-1': 'Main-Raider-Roleplay-EU',
        'Player-1-2': 'Alt-Raider-Roleplay-EU',
      },
      roster: [
        character('Main', 'Raider'),
        character('Alt', 'Raider', { hidden: true, attributes: ['Alt'] }),
      ],
    });
    assert.equal(report.raiders.length, 2);
    assert.equal(report.totals.counted, 1);
    assert.equal(report.totals.hiddenCount, 1);
    // Only the main's 3 of 4 counts.
    assert.deepEqual([report.totals.points, report.totals.max], [3, POINTS_PER_PULL]);
  });

  it('names the raid from the bosses that were pulled', () => {
    const report = audit({ pulls: [pull({ combatants: [] })] });
    assert.equal(report.raid, 'Hyjal Summit');
  });

  it('counts the bosses, the kills and the wipes', () => {
    const report = audit({
      pulls: [
        pull({ combatants: [], kill: false }),
        pull({ combatants: [], attempt: 2 }),
        pull({ encounterId: 3349, name: 'The Wild King', combatants: [] }),
      ],
    });
    assert.deepEqual([report.bosses, report.kills, report.wipes], [2, 2, 1]);
  });

  it('only counts the pulls a raider was actually there for', () => {
    const report = audit({
      pulls: [
        pull({ combatants: [combatant('Player-1-1', [17628, 19710])] }),
        pull({ encounterId: 3349, name: 'The Wild King', combatants: [] }),
      ],
    });
    assert.equal(report.raiders[0].pulls, 1);
    assert.equal(report.raiders[0].consumables.max, POINTS_PER_PULL);
  });

  it('says so, and leaves gear out, when the log had no advanced logging', () => {
    const report = audit({
      advanced: false,
      pulls: [pull({ combatants: [combatant('Player-1-1', [17628])] })],
    });
    assert.equal(report.raiders[0].enchants, null);
    assert.match(report.notes.join(' '), /advanced combat logging/);
  });

  it('says so when no boss was pulled', () => {
    const report = audit({ pulls: [] });
    assert.match(report.notes.join(' '), /No boss was pulled/);
    assert.deepEqual(report.raiders, []);
    assert.equal(report.totals.percent, 0);
  });
});
