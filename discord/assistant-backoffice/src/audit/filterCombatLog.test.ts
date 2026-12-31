import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { keepLine } from './filterCombatLog.ts';

/**
 * Real lines from a Forever log (Relic Hunters' Hyjal clear, 2026-12-23), shortened where the rest
 * of the line does not matter. What this decides is what the API ever sees, so a line wrongly
 * dropped here is a hole in the report that nothing downstream can fill.
 */
const line = (body: string) => `12/23/2026 19:05:11.6510  ${body}`;

const SELF = 'Player-6944-001685FD,"Shivan-Darkwhisp-Roleplay-EU",0x518,0x0';
const OTHER = 'Player-6944-002B65BF,"Wwolf-Grimm-Roleplay-EU",0x518,0x0';

describe('keepLine', () => {
  it('keeps the header, the pulls and the gear', () => {
    for (const body of [
      'COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,1.60.1,PROJECT_ID,18',
      'ENCOUNTER_START,3337,"Bandalar, Summit Guardian",242,20,2981',
      'ENCOUNTER_END,3337,"Bandalar, Summit Guardian",242,20,1,142544',
      'COMBATANT_INFO,Player-6952-0053B66E,1,132,173,326,347,227,0,0,0',
    ]) {
      assert.equal(keepLine(line(body)), true, body);
    }
  });

  it('keeps a buff a raider put on themselves, which is what a consumable is', () => {
    assert.equal(
      keepLine(line(`SPELL_AURA_APPLIED,${SELF},${SELF},17628,"Supreme Power",0x1,BUFF`)),
      true,
    );
    assert.equal(
      keepLine(line(`SPELL_CAST_SUCCESS,${SELF},${SELF},17540,"Greater Stoneshield",0x1`)),
      true,
    );
  });

  it('keeps a raider\u2019s own buff being renewed and coming off, which says when it was up', () => {
    // The game leaves some elixirs out of COMBATANT_INFO, so the report follows them itself.
    for (const event of ['SPELL_AURA_REFRESH', 'SPELL_AURA_REMOVED']) {
      assert.equal(
        keepLine(line(`${event},${SELF},${SELF},1250948,"Greater Mageblood Elixir",0x1,BUFF`)),
        true,
        event,
      );
      assert.equal(
        keepLine(line(`${event},${OTHER},${SELF},25898,"Greater Blessing of Kings",0x2,BUFF`)),
        false,
        event,
      );
    }
  });

  it('keeps a potion, which the game logs as cast at nobody', () => {
    const nobody = '0000000000000000,nil,0x80000000,0x80000000';
    assert.equal(
      keepLine(line(`SPELL_CAST_SUCCESS,${SELF},${nobody},17531,"Restore Mana",0x1`)),
      true,
    );
    const boss = 'Creature-0-1-2-3-4-5,"Bandalar",0xa48,0x0';
    assert.equal(keepLine(line(`SPELL_CAST_SUCCESS,${boss},${nobody},999,"Roar",0x1`)), false);
  });

  it('drops a buff someone else cast, so the raid\u2019s blessings are left behind', () => {
    assert.equal(
      keepLine(
        line(`SPELL_AURA_APPLIED,${OTHER},${SELF},25898,"Greater Blessing of Kings",0x2,BUFF`),
      ),
      false,
    );
  });

  it('drops the damage, which is nearly the whole file', () => {
    for (const body of [
      `SPELL_DAMAGE,${SELF},Creature-0-1-2-3-4-5,"Bandalar",0xa48,0x0,1234,"Cleave",0x1`,
      `SWING_DAMAGE,${SELF},Creature-0-1-2-3-4-5,"Bandalar",0xa48,0x0,500,0,1`,
      'ZONE_CHANGE,0,"Ironforge",0',
      `SPELL_PERIODIC_DAMAGE,${SELF},${SELF},1234,"Rend",0x1`,
      'MAP_CHANGE,1455,"Ironforge",-4569.2,-5096.8,-713.5,-1504.2',
    ]) {
      assert.equal(keepLine(line(body)), false, body);
    }
  });

  it('drops a line that is not a log line at all', () => {
    assert.equal(keepLine('nonsense'), false);
    assert.equal(keepLine(''), false);
  });

  it('keeps a self-cast even when the spell name holds a comma', () => {
    // A boss name with a comma is what breaks naive parsing; a spell name can hold one too, and the
    // fields this reads all come before it.
    assert.equal(
      keepLine(line(`SPELL_AURA_APPLIED,${SELF},${SELF},999,"Something, Odd",0x1,BUFF`)),
      true,
    );
  });

  it('is not fooled by a pet or an NPC casting on itself', () => {
    const pet = 'Pet-0-1-2-3-4-5,"Imp",0x1111,0x0';
    assert.equal(
      keepLine(line(`SPELL_AURA_APPLIED,${pet},${pet},999,"Something",0x1,BUFF`)),
      false,
    );
  });
});
