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
  team: 1,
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
  marker: Assignment['marker'] = 'DIAMOND',
): Pick<Assignment, 'scope' | 'scopeLabel' | 'title' | 'marker' | 'lines'> => ({
  scope: 'BOSS',
  scopeLabel: 'Kathris the Haunted',
  title: 'Interrupts, curses',
  marker,
  lines,
});

const line = (entryIds: string[], task: string): AssignmentLine => ({
  entryIds,
  task,
  target: null,
});

describe('raid warnings', () => {
  it('puts a boss’s jobs in one warning: the boss in brackets, its marker, then job: who', () => {
    assert.deepEqual(
      raidWarnings(
        boss([
          line(['wwolf', 'effe'], 'Interrupt (Shriek)'),
          line(['dat', 'kumen'], 'Dispel Curse'),
        ]),
        ENTRIES,
      ),
      [
        '[Kathris the Haunted] {diamond} Interrupt (Shriek): Wwolf Grimm, Effe Ill / Dispel Curse: Dat Otus, Kumen Lunaris',
      ],
    );
  });

  it('starts everyone’s with its title, and leaves the marker out when it has none', () => {
    const totems = {
      scope: 'GLOBAL' as const,
      scopeLabel: '',
      title: 'Totems',
      lines: [line(['kumen'], 'Windfury Totem'), line(['dat'], 'Grace of Air Totem')],
    };
    assert.deepEqual(raidWarnings({ ...totems, marker: 'SQUARE' }, ENTRIES), [
      '[Totems] {square} Windfury Totem: Kumen Lunaris / Grace of Air Totem: Dat Otus',
    ]);
    assert.deepEqual(raidWarnings({ ...totems, marker: null }, ENTRIES), [
      '[Totems] Windfury Totem: Kumen Lunaris / Grace of Air Totem: Dat Otus',
    ]);
  });

  it('writes a target marker as its code and a target player by name, leaving out who left', () => {
    assert.equal(
      warningLine(
        {
          entryIds: ['wwolf', 'gone'],
          task: 'Tank Bandalar',
          target: { kind: 'marker', marker: 'SKULL' },
        },
        ENTRIES,
      ),
      'Tank Bandalar {skull}: Wwolf Grimm',
    );
    assert.equal(
      warningLine(
        { entryIds: ['effe'], task: 'heal', target: { kind: 'player', entryId: 'dat' } },
        ENTRIES,
      ),
      'Heal Dat Otus: Effe Ill',
    );
    assert.equal(warningLine(line([], 'everyone stacks'), ENTRIES), 'Everyone stacks');
    assert.equal(warningLine(line(['gone'], ''), ENTRIES), null);
  });

  it('makes the text plain for the game: dashes, quotes, and never a "|"', () => {
    assert.equal(
      warningLine(line(['dat'], 'move left — “not right” … a|b'), ENTRIES),
      'Move left - "not right" ... a/b: Dat Otus',
    );
  });

  it('goes on in another warning, between lines, when one would pass 255 bytes', () => {
    const long = 'Dispel Magic (Lunar and Umbral Mark) once they have moved out, anticlockwise';
    const warnings = raidWarnings(
      boss(
        [
          line(['wwolf', 'effe', 'kumen'], long),
          line(['dat', 'mirel'], long),
          line(['effe'], long),
        ],
        'MOON',
      ),
      ENTRIES,
    );
    assert.equal(warnings.length, 2);
    assert.ok(warnings.every((w) => w.startsWith('[Kathris the Haunted] {moon} Dispel Magic')));
    assert.ok(
      warnings.every((w) => chatBytes(w) <= MAX_CHAT),
      warnings.map(chatBytes).join(', '),
    );
  });

  it('counts bytes as the chat does, and cuts a line too long on its own between words', () => {
    assert.equal(chatBytes('Mírel'), 6);
    const warnings = raidWarnings(boss([line(['mirel'], 'stand '.repeat(60).trim())]), ENTRIES);
    assert.ok(warnings.length > 1);
    assert.ok(
      warnings.every(
        (w) => chatBytes(w) <= MAX_CHAT && w.startsWith('[Kathris the Haunted] {diamond} '),
      ),
    );
    assert.ok(warnings.every((w) => !w.endsWith(' ') && !/stan$|sta$/.test(w)));
  });

  it('says nothing for an assignment with nothing left to say', () => {
    assert.deepEqual(raidWarnings(boss([line(['gone'], '')]), ENTRIES), []);
  });

  it('leaves out a line that is Discord’s alone: the picture there already says it', () => {
    const thorns = boss([
      { ...line(['wwolf'], 'Tank Baelin Ashleaf'), discordOnly: true },
      line(['dat', 'kumen'], 'Dispel Magic'),
    ]);
    assert.deepEqual(raidWarnings(thorns, ENTRIES), [
      '[Kathris the Haunted] {diamond} Dispel Magic: Dat Otus, Kumen Lunaris',
    ]);
    // Every line held back: nothing to say in game at all.
    assert.deepEqual(raidWarnings(boss([thorns.lines[0]]), ENTRIES), []);
  });

  it('says each sentence as its own warning, with its markers and no boss in brackets', () => {
    const sentence = (
      entryIds: string[],
      task: string,
      subject: string,
      verb: string,
      over: Partial<AssignmentLine> = {},
    ): AssignmentLine => ({
      entryIds,
      task,
      target: null,
      category: 'Tank assignments',
      subject,
      verb,
      ...over,
    });
    assert.deepEqual(
      raidWarnings(
        boss([
          sentence(['wwolf'], 'Tank Baelin Ashleaf', 'Baelin', 'tanked by', {
            target: { kind: 'marker', marker: 'DIAMOND' },
          }),
          sentence(['effe'], 'Heal Baelin Ashleaf', 'Baelin', 'healed by'),
          sentence(['dat'], 'Tank Sendariel and Mave', 'Sendariel + Mave', 'tanked by', {
            markers: ['TRIANGLE', 'CIRCLE'],
          }),
          // A plain line still goes in the packed message, after the sentences.
          line(['kumen', 'mirel'], 'Dispel Magic'),
        ]),
        ENTRIES,
      ),
      [
        '{diamond} Baelin tanked by Wwolf Grimm healed by Effe Ill',
        '{triangle}{circle} Sendariel + Mave tanked by Dat Otus',
        '[Kathris the Haunted] {diamond} Dispel Magic: Kumen Lunaris, Mírel Moonsorrow',
      ],
    );
  });

  it('leaves a sentence out when nobody on it is signed up any more', () => {
    assert.deepEqual(
      raidWarnings(
        boss([
          {
            entryIds: ['gone'],
            task: 'Tank Baelin Ashleaf',
            target: null,
            category: 'Tank assignments',
            subject: 'Baelin',
            verb: 'tanked by',
          },
        ]),
        ENTRIES,
      ),
      [],
    );
  });
});
