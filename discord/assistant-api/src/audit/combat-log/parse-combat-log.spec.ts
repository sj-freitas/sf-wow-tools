import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GEAR_SLOTS, parseCombatLog, splitFields, timestamp } from './parse-combat-log';

/**
 * The lines below are the real shape of a Forever log, taken from Relic Hunters' Hyjal clear of
 * 2026-12-23 (`COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1`): the header, a boss whose name holds
 * a comma, a `COMBATANT_INFO` with its three bracketed groups, a self-cast and a pull that ends in
 * a kill. The item, enchant and spell ids are the ones the log really carried; the players are
 * made up, so nobody's name is in the repo.
 */
const GEAR =
  '[(22407,61,(),(),()),(12103,63,(8218,0,0),(),()),(280999,70,(2486,0,0),(),()),' +
  '(0,0,(),(),()),(278307,65,(8492,0,0),(),()),(278204,65,(),(),()),(252486,61,(8492,0,0),(),()),' +
  '(13101,59,(8492,0,0),(),()),(278542,68,(7665,0,0),(),()),(278941,70,(8492,0,0),(),()),' +
  '(22433,63,(),(),()),(17045,61,(),(),()),(22268,63,(),(),()),(270276,51,(),(),()),' +
  '(272411,65,(),(),()),(11922,57,(8217,2627,0),(),()),(11904,56,(),(),()),' +
  '(272430,65,(),(),()),(5976,1,(),(),())]';
const TALENTS = '[(104927,129587,2),(104920,129580,3),(104922,129582,5)]';
const AURAS =
  '[Player-6944-00000002,23028,1,Player-6944-00000001,17628,1,Player-6944-00000001,19710,1]';
const COMBATANT = (guid: string) =>
  `COMBATANT_INFO,${guid},1,132,173,326,347,227,0,0,0,49,49,49,0,0,10,10,10,0,0,0,0,0,6495,1484,` +
  `${TALENTS},(0,0,0,0),${GEAR},${AURAS},1,0,0,0`;

const LOG = [
  '12/23/2026 13:36:18.8860  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,1.60.1,PROJECT_ID,18',
  '12/23/2026 13:36:18.8870  ZONE_CHANGE,0,"Ironforge",0',
  '12/23/2026 19:05:11.6510  ENCOUNTER_START,3337,"Bandalar, Summit Guardian",242,20,2981',
  `12/23/2026 19:05:11.6510  ${COMBATANT('Player-6944-00000001')}`,
  `12/23/2026 19:05:11.6510  ${COMBATANT('Player-6944-00000002')}`,
  '12/23/2026 19:05:20.1000  SPELL_AURA_APPLIED,Player-6944-00000001,"Thora-Deepdelve-Roleplay-EU",0x518,0x0,' +
    'Player-6944-00000001,"Thora-Deepdelve-Roleplay-EU",0x518,0x0,17540,"Greater Stoneshield",0x1,BUFF',
  '12/23/2026 19:05:25.1000  SPELL_DAMAGE,Player-6944-00000001,"Thora-Deepdelve-Roleplay-EU",0x518,0x0,' +
    'Creature-0-1-2-3-4-5,"Bandalar",0xa48,0x0,1234,"Cleave",0x1,Creature-0-1-2-3-4-5,0,0,0,0',
  '12/23/2026 19:07:34.2090  ENCOUNTER_END,3337,"Bandalar, Summit Guardian",242,20,1,142544',
  '12/23/2026 20:45:39.5650  ENCOUNTER_START,3347,"Council of Thorns",242,20,2981',
  `12/23/2026 20:45:39.5650  ${COMBATANT('Player-6944-00000001')}`,
  '12/23/2026 20:48:23.9410  ENCOUNTER_END,3347,"Council of Thorns",242,20,0,164370',
  '12/23/2026 20:49:46.0630  ENCOUNTER_START,3347,"Council of Thorns",242,20,2981',
  `12/23/2026 20:49:46.0630  ${COMBATANT('Player-6944-00000001')}`,
  '12/23/2026 20:55:53.4510  ENCOUNTER_END,3347,"Council of Thorns",242,20,1,367390',
].join('\n');

describe('splitFields', () => {
  it('leaves a comma inside quotes alone, which is what a boss name needs', () => {
    assert.deepEqual(splitFields('ENCOUNTER_START,3337,"Bandalar, Summit Guardian",242,20,2981'), [
      'ENCOUNTER_START',
      '3337',
      '"Bandalar, Summit Guardian"',
      '242',
      '20',
      '2981',
    ]);
  });

  it('keeps brackets and parentheses whole', () => {
    assert.deepEqual(splitFields('a,[(1,2),(3,4)],b'), ['a', '[(1,2),(3,4)]', 'b']);
  });

  it('returns the one field of a line with no commas', () => {
    assert.deepEqual(splitFields('ZONE_CHANGE'), ['ZONE_CHANGE']);
  });
});

describe('timestamp', () => {
  it('reads the clock as written, so formatting it back as UTC shows the same time', () => {
    const at = timestamp('12/23/2026 19:05:11.6510');
    assert.equal(at?.toISOString(), '2026-12-23T19:05:11.651Z');
  });

  it('is null for anything that is not a log time', () => {
    assert.equal(timestamp('not a time'), null);
  });
});

describe('parseCombatLog', () => {
  const log = parseCombatLog(LOG);

  it('reads the header, and says advanced logging was on', () => {
    assert.equal(log.version, 22);
    assert.equal(log.advanced, true);
    assert.equal(log.buildVersion, '1.60.1');
    assert.equal(log.startedAt?.toISOString(), '2026-12-23T13:36:18.886Z');
  });

  it('keeps a boss name that holds a comma, and reads the kill flag after it', () => {
    assert.equal(log.pulls[0].name, 'Bandalar, Summit Guardian');
    assert.equal(log.pulls[0].kill, true);
    assert.equal(log.pulls[0].size, 20);
    assert.equal(log.pulls[0].difficultyId, 242);
  });

  it('numbers the tries at one boss, and remembers which was the wipe', () => {
    const council = log.pulls.filter((pull) => pull.encounterId === 3347);
    assert.deepEqual(
      council.map((pull) => [pull.attempt, pull.kill]),
      [
        [1, false],
        [2, true],
      ],
    );
  });

  it('times a pull from its own start and end', () => {
    assert.equal(log.pulls[0].startedAt.toISOString(), '2026-12-23T19:05:11.651Z');
    assert.equal(log.pulls[0].endedAt?.toISOString(), '2026-12-23T19:07:34.209Z');
  });

  it('puts each raider on the pull they were logged at', () => {
    assert.deepEqual(
      log.pulls.map((pull) => pull.combatants.length),
      [2, 1, 1],
    );
  });

  it('learns names from the events around COMBATANT_INFO, which carries none', () => {
    assert.equal(log.names['Player-6944-00000001'], 'Thora-Deepdelve-Roleplay-EU');
  });

  it('reads the gear in slot order, with its enchants', () => {
    const items = log.pulls[0].combatants[0].items;
    assert.equal(items.length, GEAR_SLOTS.length);
    const bySlot = new Map(items.map((item) => [item.slot, item]));
    assert.deepEqual(bySlot.get('NECK'), {
      slot: 'NECK',
      itemId: 12103,
      itemLevel: 63,
      enchant: 8218,
      temporaryEnchant: null,
    });
    // An empty shirt is an item id of 0 and no enchant, not a missing slot.
    assert.deepEqual(bySlot.get('SHIRT'), {
      slot: 'SHIRT',
      itemId: 0,
      itemLevel: 0,
      enchant: null,
      temporaryEnchant: null,
    });
    // The head has an item but nothing on it.
    assert.equal(bySlot.get('HEAD')?.itemId, 22407);
    assert.equal(bySlot.get('HEAD')?.enchant, null);
  });

  it('tells a weapon oil from the enchant under it', () => {
    const main = log.pulls[0].combatants[0].items.find((item) => item.slot === 'MAIN_HAND');
    assert.equal(main?.enchant, 8217);
    assert.equal(main?.temporaryEnchant, 2627);
  });

  it('reads every aura up at the pull, whoever cast it', () => {
    assert.deepEqual(log.pulls[0].combatants[0].auras, [23028, 17628, 19710]);
  });

  it('keeps what a raider cast on themselves inside the pull, and nothing else', () => {
    assert.deepEqual(log.pulls[0].castsByGuid, { 'Player-6944-00000001': [17540] });
  });

  it('ignores a spell cast on somebody else', () => {
    const onSomeoneElse =
      '12/23/2026 19:05:30.0000  SPELL_CAST_SUCCESS,Player-6944-00000001,"Thora-Deepdelve-Roleplay-EU",' +
      '0x518,0x0,Player-6944-00000002,"Brakk-Stonehide-Roleplay-EU",0x518,0x0,25898,"Greater Blessing of Kings",0x2';
    const one = parseCombatLog(
      [
        '12/23/2026 19:05:11.6510  ENCOUNTER_START,3337,"Bandalar",242,20,2981',
        onSomeoneElse,
        '12/23/2026 19:07:34.2090  ENCOUNTER_END,3337,"Bandalar",242,20,1,142544',
      ].join('\n'),
    );
    assert.deepEqual(one.pulls[0].castsByGuid, {});
  });

  it('leaves a pull open when the log stops in the middle of it', () => {
    const cut = parseCombatLog(
      '12/23/2026 21:13:18.4950  ENCOUNTER_START,3349,"The Wild King",242,20,2981',
    );
    assert.equal(cut.pulls[0].endedAt, null);
    assert.equal(cut.pulls[0].kill, null);
  });

  it('does not let one boss end another boss pull', () => {
    const crossed = parseCombatLog(
      [
        '12/23/2026 19:05:11.6510  ENCOUNTER_START,3337,"Bandalar",242,20,2981',
        '12/23/2026 19:07:34.2090  ENCOUNTER_END,9999,"Someone Else",242,20,1,1',
      ].join('\n'),
    );
    assert.equal(crossed.pulls[0].endedAt, null);
  });

  it('counts the lines it could not read', () => {
    const noisy = parseCombatLog(['nonsense', '', 'also nonsense'].join('\n'));
    assert.equal(noisy.skipped, 2);
    assert.deepEqual(noisy.pulls, []);
  });

  it('reads the file as the game writes it, with CRLF line endings', () => {
    // The game ends every line with \r\n. JavaScript's `.` never matches a \r, so a parser that
    // splits on "\n" alone reads nothing at all — every line of the real file was skipped until
    // this was fixed.
    const crlf = parseCombatLog(LOG.replaceAll('\n', '\r\n'));
    assert.equal(crlf.skipped, 0);
    assert.equal(crlf.version, 22);
    assert.equal(crlf.advanced, true);
    assert.equal(crlf.pulls.length, 3);
    assert.equal(crlf.pulls[0].kill, true);
  });

  it('reads a log with advanced logging off, and says so', () => {
    const plain = parseCombatLog(
      '12/23/2026 13:36:18.8860  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,0,BUILD_VERSION,1.60.1,PROJECT_ID,18',
    );
    assert.equal(plain.advanced, false);
  });
});
