import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { toAddonSetup, type AddonExportInput } from './addonExport.ts';
import type { Blessings } from './blessings.ts';
import type { Assignment, AssignmentLine, Entry } from './signupApi.ts';

/**
 * The addon reads this very text: `addons/dev/Raidsort/export.fixture.lua` is what this writes, and
 * the addon's own test (`addons/dev/Raidsort/core.spec.lua`) parses that file. Changing the format
 * on either side without the other breaks pasting a setup in game, so this test compares the two.
 */
const FIXTURE = join(import.meta.dirname, '../../../../addons/dev/Raidsort/export.fixture.lua');

const person = (over: Partial<Entry> & { id: string }): Entry => ({
  discordUserId: `discord-${over.id}`,
  discordName: `discord-${over.id}`,
  characterId: `character-${over.id}`,
  characterName: null,
  characterPath: null,
  characterClass: null,
  armoryLink: null,
  role: 'MELEE_DPS',
  characterRoles: [],
  status: 'AVAILABLE',
  note: null,
  groupNumber: null,
  groupSlot: null,
  team: 1,
  assist: false,
  criteriaReason: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
  ...over,
});

const assignment = (
  title: string,
  lines: AssignmentLine[],
  over: Partial<Assignment> = {},
): Assignment => ({
  id: `assignment-${title}`,
  raid: 1,
  team: 1,
  scope: 'GLOBAL',
  scopeLabel: '',
  title,
  lines,
  notes: '',
  mentions: false,
  marker: null,
  imageIds: [],
  canRedrawMap: false,
  strategies: [],
  strategy: null,
  postUrl: null,
  pluginKey: null,
  editedManually: false,
  ...over,
});

const SHIVAN = person({ id: '1', characterName: 'Dark Shivan', characterClass: 'Paladin' });
const WWOLF = person({
  id: '2',
  characterName: 'Wwolf Test',
  characterClass: 'Warrior',
  role: 'TANK',
});
const TEARYN = person({
  id: '3',
  characterName: 'Tearyn',
  characterClass: 'Priest',
  role: 'HEALER',
});
const QUOTED = person({
  id: '4',
  characterName: 'Some "Quoted" Name',
  characterClass: 'Mage',
  role: 'RANGED_DPS',
});
const BENCHED = person({ id: '5', characterName: 'On The Bench', characterClass: 'Rogue' });

const INPUT: AddonExportInput = {
  title: 'Molten Core',
  when: 'Tue 20 Oct 2026, 20:00',
  startsAt: '2026-10-20T18:00:00.000Z',
  invitesAt: '2026-10-20T17:45:00.000Z',
  entries: [SHIVAN, WWOLF, TEARYN, QUOTED, BENCHED],
  places: {
    [SHIVAN.id]: { group: 1, slot: 0 },
    [WWOLF.id]: { group: 1, slot: 1 },
    [TEARYN.id]: { group: 1, slot: 2 },
    [QUOTED.id]: { group: 3, slot: 0 },
  },
  groupCount: 8,
  leaderDiscordUserId: SHIVAN.discordUserId,
  masterLooterDiscordUserId: QUOTED.discordUserId,
  assistEntryIds: [WWOLF.id],
  blessings: {
    [SHIVAN.id]: {
      classes: { MAGE: 'wisdom', WARRIOR: 'might' },
      players: { [TEARYN.id]: 'salvation' },
    },
  },
  assignments: [
    assignment(
      'Totems',
      [
        { entryIds: [TEARYN.id], task: 'Windfury Totem', target: null },
        { entryIds: [SHIVAN.id], task: 'Grace of Air Totem – raid', target: null },
      ],
      { marker: 'SQUARE' },
    ),
    // Someone on the bench is still named (it is only read out); someone gone is left out.
    assignment(
      'Tanks',
      [
        {
          entryIds: [WWOLF.id, BENCHED.id],
          task: 'Tank',
          target: { kind: 'marker', marker: 'SKULL' },
          // The boss this line's marker goes on in game, for the addon to place.
          marks: [{ name: 'Ragnaros', marker: 'SKULL' as const }],
        },
        { entryIds: ['gone'], task: '', target: null },
      ],
      { scope: 'BOSS', scopeLabel: 'Ragnaros' },
    ),
    // Nothing left to say: not a message.
    assignment('Empty', []),
  ],
};

describe('toAddonSetup', () => {
  it('writes the setup the addon reads (addons/dev/Raidsort/export.fixture.lua)', () => {
    const { text, notes } = toAddonSetup(INPUT);
    assert.equal(text, readFileSync(FIXTURE, 'utf8').trimEnd());
    assert.deepEqual(notes, ['The bench (1) isn’t in it: only people in groups are.']);
  });

  it('puts the classes in Pally Power’s order and the players by name, however they were set', () => {
    const blessings: Blessings = {
      [SHIVAN.id]: {
        // Set in another order: the text comes out the same, so the same setup never looks edited.
        classes: { MAGE: 'wisdom', WARRIOR: 'might' },
        players: { [QUOTED.id]: 'light', [TEARYN.id]: 'salvation' },
      },
    };
    const { text } = toAddonSetup({ ...INPUT, blessings });
    assert.match(
      text,
      /blessings = \{\n {4}\["Dark Shivan"\] = \{ classes = \{ WARRIOR = "might", MAGE = "wisdom" \}, players = \{ \["Some \\"Quoted\\" Name"\] = "light", \["Tearyn"\] = "salvation" \} \},\n {2}\},/,
    );
  });

  it('leaves out, and says it left out, anyone not in a group', () => {
    const { text, notes } = toAddonSetup({
      ...INPUT,
      // The messages may name the bench (they are only read out): not about them here.
      assignments: [],
      blessings: {
        ...INPUT.blessings,
        // A paladin on the bench, and a player on the bench getting something of their own.
        [BENCHED.id]: { classes: { MAGE: 'wisdom' }, players: {} },
        [SHIVAN.id]: {
          classes: { WARRIOR: 'might' },
          players: { [BENCHED.id]: 'light' },
        },
      },
    });
    assert.ok(!text.includes('On The Bench'), 'the bench is not in the setup');
    assert.match(text, /\["Dark Shivan"\] = \{ classes = \{ WARRIOR = "might" \} \},/);
    assert.ok(
      notes.some((note) => note.startsWith('2 people in the Pally Power config aren’t in a group')),
      `notes: ${notes.join(' | ')}`,
    );
  });

  it('writes no messages for an event without assignments', () => {
    const { text } = toAddonSetup({ ...INPUT, assignments: [] });
    assert.ok(!text.includes('messages'), text);
  });

  it('writes no blessings for an event that has none', () => {
    const { text } = toAddonSetup({ ...INPUT, blessings: {} });
    assert.ok(!text.includes('blessings'), text);
  });

  it('sets no leader for a team of a split event that has none picked, and says so', () => {
    const { text, notes } = toAddonSetup({ ...INPUT, leaderDiscordUserId: null });
    assert.ok(!text.includes('leader ='), text);
    assert.ok(notes.includes('Nobody is picked to lead, so no leader is set.'), notes.join(' | '));
  });
});
