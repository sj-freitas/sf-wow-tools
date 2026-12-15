import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_CHAT, chatBytes, raidWarnings, warningLine } from './raidWarning.ts';
import type { Assignment, AssignmentLine, Entry } from './signupApi.ts';

const person = (id: string, characterName: string): Entry => ({
  id,
  discordUserId: `discord-${id}`,
  discordName: `discord-${id}`,
  characterId: `character-${id}`,
  characterName,
  characterPath: null,
  characterClass: null,
  armoryLink: null,
  role: 'HEALER',
  characterRoles: [],
  status: 'AVAILABLE',
  note: null,
  groupNumber: null,
  groupSlot: null,
  assist: false,
  criteriaReason: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
});

const ENTRIES = [
  person('wwolf', 'Wwolf Grimm'),
  person('effe', 'Effe Ill'),
  person('kumen', 'Kumen Lunaris'),
  person('dat', 'Dat Otus'),
  person('mirel', 'Mírel Moonsorrow'),
];

const boss = (
  lines: AssignmentLine[],
): Pick<Assignment, 'scope' | 'scopeLabel' | 'title' | 'lines'> => ({
  scope: 'BOSS',
  scopeLabel: 'Kathris the Haunted',
  title: 'Interrupts, curses',
  lines,
});

const line = (
  entryIds: string[],
  task: string,
  marker: AssignmentLine['marker'] = null,
): AssignmentLine => ({
  entryIds,
  task,
  target: null,
  marker,
});

describe('raid warnings', () => {
  it('puts a boss’s jobs in one warning, each behind its marker, after the boss’s name', () => {
    assert.deepEqual(
      raidWarnings(
        boss([
          line(['wwolf', 'effe'], 'interrupt Shriek', 'CROSS'),
          line(['kumen', 'dat'], 'remove Tortured Mind (curse)', 'DIAMOND'),
        ]),
        ENTRIES,
      ),
      [
        'Kathris the Haunted: {cross} Wwolf Grimm, Effe Ill interrupt Shriek {diamond} Kumen Lunaris, Dat Otus remove Tortured Mind (curse)',
      ],
    );
  });

  it('starts everyone’s with its title, and sets a line without a marker apart', () => {
    assert.deepEqual(
      raidWarnings(
        {
          scope: 'GLOBAL',
          scopeLabel: '',
          title: 'Buffs',
          lines: [
            line(['kumen'], 'buffs Gift of the Wild (groups 1–2)', 'CIRCLE'),
            line(['dat'], 'stacks'),
          ],
        },
        ENTRIES,
      ),
      ['Buffs: {circle} Kumen Lunaris buffs Gift of the Wild (groups 1-2) / Dat Otus stacks'],
    );
  });

  it('writes a target marker as its code and a target player by name, leaving out who left', () => {
    assert.equal(
      warningLine(
        { entryIds: ['wwolf', 'gone'], task: 'tanks', target: { kind: 'marker', marker: 'SKULL' } },
        ENTRIES,
      ),
      'Wwolf Grimm tanks {skull}',
    );
    assert.equal(
      warningLine(
        { entryIds: ['effe'], task: 'heals', target: { kind: 'player', entryId: 'dat' } },
        ENTRIES,
      ),
      'Effe Ill heals Dat Otus',
    );
    assert.equal(warningLine(line(['gone'], ''), ENTRIES), null);
  });

  it('makes the text plain for the game: dashes, quotes, and never a "|"', () => {
    assert.equal(
      warningLine(line(['dat'], 'moves left — “not right” … a|b'), ENTRIES),
      'Dat Otus moves left - "not right" ... a/b',
    );
  });

  it('goes on in another warning, between lines, when one would pass 255 bytes', () => {
    const long = 'removes Lunar and Umbral Mark (magic) once they have moved out, anticlockwise';
    const warnings = raidWarnings(
      boss([
        line(['wwolf', 'effe', 'kumen'], long, 'SQUARE'),
        line(['dat', 'mirel'], long, 'SQUARE'),
        line(['effe'], long, 'SQUARE'),
      ]),
      ENTRIES,
    );
    assert.equal(warnings.length, 2);
    assert.ok(warnings.every((w) => w.startsWith('Kathris the Haunted: {square} ')));
    assert.ok(
      warnings.every((w) => chatBytes(w) <= MAX_CHAT),
      warnings.map(chatBytes).join(', '),
    );
  });

  it('counts bytes as the chat does, and cuts a line too long on its own between words', () => {
    assert.equal(chatBytes('Mírel'), 6);
    const warnings = raidWarnings(
      boss([line(['mirel'], 'stands '.repeat(60).trim(), 'STAR')]),
      ENTRIES,
    );
    assert.ok(warnings.length > 1);
    assert.ok(
      warnings.every((w) => chatBytes(w) <= MAX_CHAT && w.startsWith('Kathris the Haunted: ')),
    );
    assert.ok(warnings.every((w) => !w.endsWith(' ') && !/stand$|stan$/.test(w)));
  });

  it('says nothing for an assignment with nothing left to say', () => {
    assert.deepEqual(raidWarnings(boss([line(['gone'], '')]), ENTRIES), []);
  });
});
