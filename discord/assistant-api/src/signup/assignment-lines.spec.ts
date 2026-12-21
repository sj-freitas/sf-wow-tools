import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  entriesIn,
  lineLabel,
  parseLines,
  readLines,
  remapLines,
  namesByTask,
  renderLine,
  renderLines,
} from './assignment-lines';

const ENTRIES = new Set(['dark', 'teary', 'arthas']);
const NAMES: Record<string, string> = { dark: 'Darkshivan', teary: 'Tearyn', arthas: 'Arthas' };
const nameOf = (id: string) => (NAMES[id] ? `<@${NAMES[id]}>` : null);

describe('parseLines', () => {
  it('keeps players, a task and a target, dropping empty lines', () => {
    const lines = parseLines(
      [
        { entryIds: ['dark'], task: ' heals ', target: { kind: 'player', entryId: 'teary' } },
        { entryIds: ['dark', 'dark'], task: 'tanks', target: { kind: 'marker', marker: 'CROSS' } },
        { entryIds: ['arthas'], task: 'moves to the end of the room', target: null },
        { entryIds: [], task: '  ', target: null },
      ],
      ENTRIES,
    );
    assert.deepEqual(lines, [
      { entryIds: ['dark'], task: 'heals', target: { kind: 'player', entryId: 'teary' } },
      { entryIds: ['dark'], task: 'tanks', target: { kind: 'marker', marker: 'CROSS' } },
      { entryIds: ['arthas'], task: 'moves to the end of the room', target: null },
    ]);
  });

  it('no longer keeps a line’s own marker: markers tag the assignment or a target', () => {
    assert.deepEqual(
      parseLines(
        [{ entryIds: ['dark'], task: 'Dispel Curse', target: null, marker: 'DIAMOND' }],
        ENTRIES,
      ),
      [{ entryIds: ['dark'], task: 'Dispel Curse', target: null }],
    );
  });

  it('refuses players who are not signed up and unknown targets', () => {
    assert.match(parseLines([{ entryIds: ['ghost'], task: 'x' }], ENTRIES) as string, /no longer/);
    assert.match(
      parseLines(
        [{ entryIds: ['dark'], task: 'x', target: { kind: 'marker', marker: 'X' } }],
        ENTRIES,
      ) as string,
      /raid marker or a player/,
    );
    assert.match(parseLines('nope', ENTRIES) as string, /no lines/);
  });
});

describe('renderLine', () => {
  it('writes the task first, then who: "**Dispel Curse:** @a @b"', () => {
    assert.equal(
      renderLine({ entryIds: ['dark', 'arthas'], task: 'Dispel Curse', target: null }, nameOf),
      '**Dispel Curse:** <@Darkshivan> <@Arthas>',
    );
  });

  it('puts the target after the task: a player as they are written, a marker by its name', () => {
    assert.equal(
      renderLine(
        { entryIds: ['dark'], task: 'heal', target: { kind: 'player', entryId: 'teary' } },
        nameOf,
      ),
      '**Heal <@Tearyn>:** <@Darkshivan>',
    );
    assert.equal(
      renderLine(
        { entryIds: ['dark'], task: 'Tank Ragnaros', target: { kind: 'marker', marker: 'SKULL' } },
        nameOf,
      ),
      '**Tank Ragnaros Skull:** <@Darkshivan>',
    );
  });

  it('leaves out people who left, and says nothing when nothing is left', () => {
    assert.equal(
      renderLine({ entryIds: ['ghost', 'dark'], task: 'stack', target: null }, nameOf),
      '**Stack:** <@Darkshivan>',
    );
    assert.equal(renderLine({ entryIds: ['ghost'], task: '', target: null }, nameOf), null);
    assert.equal(
      renderLine({ entryIds: [], task: 'everyone stacks', target: null }, nameOf),
      '**Everyone stacks**',
    );
  });
});

describe('lineLabel', () => {
  it('is the task with a capital, then the target as given', () => {
    const line = {
      entryIds: [],
      task: 'tank',
      target: { kind: 'marker' as const, marker: 'CROSS' as const },
    };
    assert.equal(
      lineLabel(line, () => '{cross}'),
      'Tank {cross}',
    );
    assert.equal(
      lineLabel({ ...line, target: null }, () => 'x'),
      'Tank',
    );
  });
});

describe('readLines / entriesIn', () => {
  it('reads stored lines leniently and lists everyone they mention', () => {
    const lines = readLines([
      { entryIds: ['dark', 3], task: 'heals', target: { kind: 'player', entryId: 'teary' } },
      'garbage',
      { entryIds: ['arthas'], task: 'kites', target: { kind: 'bogus' } },
    ]);
    assert.equal(lines.length, 2);
    assert.equal(lines[1].target, null);
    assert.deepEqual(readLines([{ entryIds: [], task: 'x', target: null, marker: 'STAR' }]), [
      { entryIds: [], task: 'x', target: null },
    ]);
    assert.deepEqual(entriesIn(lines), ['dark', 'teary', 'arthas']);
  });
});

describe('remapLines', () => {
  const map: Record<string, string> = { dark: 'dark2', teary: 'teary2' };
  const mapEntry = (id: string) => map[id] ?? null;

  it('points players and target players at their sign-ups in the new event', () => {
    assert.deepEqual(
      remapLines(
        [{ entryIds: ['dark'], task: 'heals', target: { kind: 'player', entryId: 'teary' } }],
        mapEntry,
      ),
      {
        lines: [
          { entryIds: ['dark2'], task: 'heals', target: { kind: 'player', entryId: 'teary2' } },
        ],
        dropped: 0,
      },
    );
  });

  it('drops people not signed up, a target that went, and lines left empty', () => {
    const { lines, dropped } = remapLines(
      [
        { entryIds: ['dark', 'ghost'], task: 'tanks', target: { kind: 'marker', marker: 'SKULL' } },
        { entryIds: ['dark'], task: 'heals', target: { kind: 'player', entryId: 'ghost' } },
        { entryIds: ['ghost'], task: '', target: null },
        { entryIds: [], task: 'everyone stacks', target: null },
      ],
      mapEntry,
    );
    assert.deepEqual(lines, [
      { entryIds: ['dark2'], task: 'tanks', target: { kind: 'marker', marker: 'SKULL' } },
      { entryIds: ['dark2'], task: 'heals', target: null },
      { entryIds: [], task: 'everyone stacks', target: null },
    ]);
    assert.equal(dropped, 3);
  });
});

describe('who each line names, by its task (for drawing a map again)', () => {
  const nameOf = (id: string) =>
    ({ shivan: 'Shivan Darkwhisp', tearyn: 'Tearyn Moonbrook' })[id] ?? null;
  const line = (entryIds: string[], task: string) => ({ entryIds, task, target: null });

  it('takes every player of each line, by its task in lower case', () => {
    const named = namesByTask(
      [line(['shivan'], 'Tank Baelin Ashleaf'), line(['tearyn', 'shivan'], '  Spread Star ')],
      nameOf,
    );
    assert.deepEqual(
      [...named],
      [
        ['tank baelin ashleaf', ['Shivan Darkwhisp']],
        ['spread star', ['Tearyn Moonbrook', 'Shivan Darkwhisp']],
      ],
    );
  });

  it('passes over a player who is no longer signed up, and a line nobody is left on', () => {
    const named = namesByTask(
      [line(['gone', 'tearyn'], 'Tank Baelin Ashleaf'), line(['gone'], 'Tank Lady Starsong')],
      nameOf,
    );
    assert.deepEqual([...named], [['tank baelin ashleaf', ['Tearyn Moonbrook']]]);
  });

  it('keeps the first of two lines with the same task, and skips one with none', () => {
    const named = namesByTask(
      [line([], ''), line(['shivan'], 'Tank X'), line(['tearyn'], 'tank x')],
      nameOf,
    );
    assert.deepEqual([...named], [['tank x', ['Shivan Darkwhisp']]]);
  });
});

describe('renderLines: categories and sentences', () => {
  const marker = (name: string) => `:${name.toLowerCase()}:`;
  const sentence = (
    task: string,
    entryIds: string[],
    subject: string,
    verb: string,
    extra: Record<string, unknown> = {},
  ) => ({ entryIds, task, target: null, category: 'Tank assignments', subject, verb, ...extra });

  it('joins the lines about one subject into a sentence, under its heading', () => {
    assert.deepEqual(
      renderLines(
        [
          sentence('Tank Baelin', ['dark'], 'Baelin', 'tanked by', {
            target: { kind: 'marker', marker: 'DIAMOND' },
          }),
          sentence('Heal Baelin', ['teary'], 'Baelin', 'healed by'),
          sentence('Tank Starsong', ['arthas'], 'Starsong', 'tanked and dispelled by'),
        ],
        nameOf,
        marker,
      ),
      [
        '### Tank assignments:',
        '- :diamond: **Baelin** tanked by <@Darkshivan> healed by <@Tearyn>.',
        '- **Starsong** tanked and dispelled by <@Arthas>.',
      ],
    );
  });

  it('writes every marker a line carries, where one spot covers two bosses', () => {
    assert.deepEqual(
      renderLines(
        [
          sentence('Tank both', ['dark'], 'Sendariel + Mave', 'tanked by', {
            markers: ['TRIANGLE', 'CIRCLE'],
          }),
        ],
        nameOf,
        marker,
      ),
      [
        '### Tank assignments:',
        '- :triangle::circle: **Sendariel + Mave** tanked by <@Darkshivan>.',
      ],
    );
  });

  it('leaves a line with nobody out of the sentence, and keeps plain lines as they were', () => {
    assert.deepEqual(
      renderLines(
        [
          sentence('Tank Baelin', ['dark'], 'Baelin', 'tanked by'),
          sentence('Heal Baelin', ['gone'], 'Baelin', 'healed by'),
          { entryIds: ['teary'], task: 'Dispel Curse', target: null },
        ],
        nameOf,
        marker,
      ),
      [
        '### Tank assignments:',
        '- **Baelin** tanked by <@Darkshivan>.',
        '**Dispel Curse:** <@Tearyn>',
      ],
    );
  });

  it('starts the sentence again when the subject comes back after another one', () => {
    const written = renderLines(
      [
        sentence('Tank Baelin', ['dark'], 'Baelin', 'tanked by'),
        sentence('Tank Mave', ['teary'], 'Mave', 'tanked by'),
        sentence('Heal Baelin', ['arthas'], 'Baelin', 'healed by'),
      ],
      nameOf,
      marker,
    );
    assert.equal(written.length, 4);
    assert.equal(written[3], '- **Baelin** healed by <@Arthas>.');
  });
});
