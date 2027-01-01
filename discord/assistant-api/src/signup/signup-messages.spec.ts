import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EVENT_KINDS } from './event-kinds';
import {
  nameList,
  renderAssignmentMessage,
  renderEventMessage,
  renderSetupMessage,
  type EntryView,
  type EventView,
} from './signup-messages';

const EVENT: EventView = {
  id: '0b6f3c2e-5d4a-4f1b-9c8d-7e6f5a4b3c2d',
  title: 'Naxxramas',
  description: 'Bring flasks.',
  location: '',
  startsAt: new Date('2026-10-20T18:00:00Z'),
  invitesAt: null,
  closed: false,
  createdByName: 'Shivan',
  leaderDiscordUserId: 'u-lead',
  masterLooterDiscordUserId: null,
  kind: EVENT_KINDS.CHARACTERS,
  eventUrl: 'https://example.test/e',
  addCharacterUrl: 'https://example.test/add',
};

const entry = (over: Partial<EntryView> & { id: string }): EntryView => ({
  discordUserId: `u-${over.id}`,
  discordName: `Discord ${over.id}`,
  characterName: `Char ${over.id}`,
  characterClass: 'Priest',
  role: 'HEALER',
  status: 'AVAILABLE',
  groupNumber: null,
  groupSlot: null,
  assist: false,
  ...over,
});

interface Field {
  name: string;
  value: string;
}
interface Button {
  disabled?: boolean;
  url?: string;
  label: string;
}
/** Every list field ends with a blank line, for the space between rows. */
const GAP = '\n\u200b';

const fieldsOf = (message: ReturnType<typeof renderEventMessage>) =>
  (message.embeds?.[0].fields ?? []) as Field[];
const buttonsOf = (message: ReturnType<typeof renderEventMessage>) =>
  (message.components as { components: Button[] }[]).flatMap((row) => row.components);

describe('renderEventMessage', () => {
  it('lists people in role columns with their sign-up number and class colour', () => {
    const dot = (className: string | null) => (className === 'Warrior' ? '<:c_warrior:1>' : '');
    const message = renderEventMessage(
      EVENT,
      [
        entry({ id: 'a', characterName: 'Darkshivan', role: 'TANK', characterClass: 'Warrior' }),
        entry({ id: 'b', characterName: 'Tearyn' }),
        entry({ id: 'c', characterName: 'Late Guy', status: 'LATE', role: 'RANGED_DPS' }),
        entry({ id: 'd', characterName: null, status: 'ABSENT', role: null }),
        entry({ id: 'e', characterName: 'Maybe', status: 'TENTATIVE' }),
        entry({ id: 'f', characterName: 'Aaron', role: 'TANK', characterClass: 'Warrior' }),
      ],
      { dot },
    );
    const fields = fieldsOf(message);
    // Two role columns per row (an empty cell keeps them aligned), then the other answers.
    assert.deepEqual(
      fields.map((field) => field.name),
      [
        '🛡️ Tank (2)',
        '💚 Healer (1)',
        '\u200b',
        '🏹 Ranged (0)',
        '⚔️ Melee (0)',
        '\u200b',
        '⏰ Late (1)',
        '❔ Tentative (1)',
        '❌ Absent (1)',
      ],
    );
    // Numbered in sign-up order, one per line, no class names.
    assert.equal(fields[0].value, '`1` <:c_warrior:1> Darkshivan\n`6` <:c_warrior:1> Aaron' + GAP);
    assert.equal(fields[1].value, '`2` Tearyn' + GAP);
    assert.equal(fields[3].value, '—' + GAP);
    assert.equal(fields[6].value, '`3` Late Guy' + GAP);
    assert.equal(fields[8].value, '`4` Discord d' + GAP);
  });

  it('shows the date above the description, and the count in the title', () => {
    const message = renderEventMessage(EVENT, [
      entry({ id: 'a' }),
      entry({ id: 'b', status: 'LATE' }),
      entry({ id: 'c', status: 'TENTATIVE' }),
      entry({ id: 'd', status: 'ABSENT' }),
    ]);
    const description = message.embeds?.[0].description ?? '';
    // A blank line (GAP) between it and the lists.
    assert.equal(description.endsWith('Bring flasks.' + GAP), true);
    assert.match(description, /^🗓️ <t:\d+:F>\n\nBring flasks\./);
    assert.doesNotMatch(description, /⏳/);
    // In the title: 1 signed up, (+2) late or tentative; absent not counted.
    assert.equal(message.embeds?.[0].title, 'Naxxramas - 👥 1 (+2)');
    // The leader isn't in the post (the setup shows them).
    assert.doesNotMatch(description, /Shivan/);
    assert.equal(message.embeds?.[0].footer, undefined);
  });

  it('shows when invites start under the date, when the event has an invite time', () => {
    const invitesAt = new Date('2026-10-20T17:45:00Z');
    const description = renderEventMessage({ ...EVENT, invitesAt }, []).embeds?.[0].description;
    assert.match(
      description ?? '',
      new RegExp(`^🗓️ <t:\\d+:F>\n📨 Invites from <t:${invitesAt.getTime() / 1000}:t>\n\n`),
    );
  });

  it('links its Loot System’s sheet under the date, with the Master Looter icon', () => {
    const loot = {
      raidName: 'Hyjal Summit',
      url: 'https://softres.it/raid/abc123',
      linkText: 'Main [raid]',
      softReserves: 3,
      closesAt: new Date('2026-10-21T18:55:00Z'),
      closed: false,
      zone: 'Europe/Paris',
    };
    const header = (closed: boolean, look = {}) =>
      (
        renderEventMessage({ ...EVENT, loot: { ...loot, closed } }, [], look).embeds?.[0]
          .description ?? ''
      ).split('\n')[1];
    // The icon's hover text says when it locks, in server time; the brackets would end the
    // link's text early.
    assert.equal(
      header(false, { masterLooter: '<:ml:3>' }),
      '[<:ml:3>](https://softres.it/raid/abc123 "Soft-reserves lock Wed 21 Oct, 20:55 server time") [Main raid](https://softres.it/raid/abc123)',
    );
    // Without the bot's icon, the plain emoji; and it says once it closed.
    assert.equal(
      header(true),
      '[💰](https://softres.it/raid/abc123 "Soft-reserves locked Wed 21 Oct, 20:55 server time") [Main raid](https://softres.it/raid/abc123) · closed',
    );
  });

  it('links a raid’s own loot URL the same way, with its text and nothing about locking', () => {
    const loot = {
      raidName: null,
      url: 'https://softres.it/raid/abc123',
      linkText: 'Guild [SR]',
      softReserves: null,
      closesAt: null,
      closed: false,
      zone: 'Europe/Paris',
    };
    const message = renderEventMessage({ ...EVENT, loot }, []);
    assert.equal(
      message.embeds?.[0].description?.split('\n')[1],
      '[💰](https://softres.it/raid/abc123) [Guild SR](https://softres.it/raid/abc123)',
    );
    const button = buttonsOf(message).find((candidate) => candidate.url === loot.url);
    assert.equal(button?.label, 'Guild [SR]');
    // On an event with several raids, it says whose it is.
    const night = renderEventMessage(
      {
        ...EVENT,
        raids: [
          { name: 'Barrow Deeps', loot },
          { name: 'Hyjal Summit', loot: null },
        ],
      },
      [],
    );
    assert.equal(
      buttonsOf(night).find((candidate) => candidate.url === loot.url)?.label,
      'Guild [SR]: Barrow Deeps',
    );
  });

  it('shows each raid’s place and sheet, on an event with several', () => {
    const loot = (raidName: string, id: string) => ({
      raidName,
      url: `https://softres.it/raid/${id}`,
      linkText: 'Main raid',
      softReserves: 1,
      closesAt: new Date('2026-10-21T18:55:00Z'),
      closed: false,
      zone: 'Europe/Paris',
    });
    const raids = [
      { name: 'Onyxia’s Lair', loot: loot('Onyxia’s Lair', 'ony') },
      { name: 'Barrow Deeps', loot: loot('Barrow Deeps', 'bd') },
      { name: 'Hyjal Summit', loot: null },
    ];
    const message = renderEventMessage(
      { ...EVENT, location: 'Onyxia’s Lair', loot: raids[0].loot, raids },
      [],
    );
    assert.match(
      message.embeds?.[0].description ?? '',
      /^📍 Onyxia’s Lair\n📍 Barrow Deeps\n📍 Hyjal Summit\n🗓️ .*\n\[💰\]\(.*\) Onyxia’s Lair: \[Main raid\]\(.*ony\)\n\[💰\]\(.*\) Barrow Deeps: \[Main raid\]\(.*bd\)\n\n/u,
    );
    assert.deepEqual(
      buttonsOf(message)
        .filter((button) => button.url)
        .map((button) => button.label),
      [
        'Add character',
        'Soft-reserve: Onyxia’s Lair',
        'Soft-reserve: Barrow Deeps',
        'Open on the website',
      ],
    );
  });

  it('keeps five buttons to a row, with four raids that each have a sheet', () => {
    const loot = {
      raidName: 'Hyjal Summit',
      url: 'https://softres.it/raid/abc123',
      linkText: '',
      softReserves: 1,
      closesAt: new Date(),
      closed: false,
      zone: 'Europe/Paris',
    };
    const raids = ['One', 'Two', 'Three', 'Four'].map((name) => ({ name, loot }));
    const rows = renderEventMessage({ ...EVENT, raids }, []).components as {
      components: Button[];
    }[];
    assert.deepEqual(
      rows.map((row) => row.components.length),
      [4, 5, 1],
    );
  });

  it('disables the answer buttons once closed, but not the links', () => {
    const buttons = buttonsOf(renderEventMessage({ ...EVENT, closed: true }, []));
    assert.deepEqual(
      buttons.filter((button) => button.disabled).map((button) => button.label),
      ['Sign up', 'Late', 'Tentative', 'Absent'],
    );
    assert.ok(buttons.some((button) => button.url === EVENT.addCharacterUrl));
    assert.match(
      renderEventMessage({ ...EVENT, closed: true }, []).embeds?.[0].footer?.text ?? '',
      /closed/,
    );
  });
});

describe('nameList', () => {
  it('joins with the separator given', () => {
    assert.equal(nameList(['a', 'b'], 100, ', '), 'a, b');
    assert.equal(nameList([]), '—');
  });

  it('cuts long lists short within the limit', () => {
    const list = nameList(
      Array.from({ length: 100 }, (_, i) => `Character number ${i}`),
      200,
    );
    assert.ok(list.length <= 200);
    assert.match(list, /\+\d+ more$/);
  });
});

describe('renderSetupMessage', () => {
  const entries = [
    entry({ id: 'a', groupNumber: 2, groupSlot: 1, characterName: 'Second' }),
    entry({ id: 'b', groupNumber: 2, groupSlot: 0, characterName: 'First', role: 'TANK' }),
    entry({ id: 'c' }),
  ];

  it('shows the groups in order and leaves the bench out', () => {
    const message = renderSetupMessage(EVENT, entries, { mention: false });
    const fields = (message.embeds?.[0].fields ?? []) as Field[];
    assert.deepEqual(fields, [
      { name: 'Group 2:', value: '🛡️ First\n💚 Second' + GAP, inline: true },
    ]);
    assert.equal(message.content, '');
    assert.equal(message.mention, false);
  });

  it('puts the groups two to a row, so each gets half the width', () => {
    const five = [1, 2, 3, 4, 5].map((group) =>
      entry({ id: `g${group}`, groupNumber: group, groupSlot: 0, role: null }),
    );
    const fields = fieldsOf(renderSetupMessage(EVENT, five, { mention: false })) as (Field & {
      inline: boolean;
    })[];
    const BREAK = { name: '\u200b', value: '\u200b', inline: false };
    assert.deepEqual(fields, [
      { name: 'Group 1:', value: 'Char g1', inline: true },
      { name: 'Group 2:', value: 'Char g2', inline: true },
      BREAK,
      { name: 'Group 3:', value: 'Char g3', inline: true },
      { name: 'Group 4:', value: 'Char g4', inline: true },
      BREAK,
      // The last row keeps its blank line, before the raid roles or the bench.
      { name: 'Group 5:', value: 'Char g5' + GAP, inline: true },
    ]);
  });

  it('mentions the placed players when asked', () => {
    const message = renderSetupMessage(EVENT, entries, { mention: true });
    assert.equal(message.content, '<@u-b> <@u-a>');
    assert.equal(message.mention, true);
  });

  describe('the bench', () => {
    const withBench = [
      ...entries,
      entry({ id: 'd', characterName: 'Zed', role: 'TANK', status: 'LATE' }),
      entry({ id: 'e', characterName: 'Amy', role: 'TANK' }),
      entry({ id: 'f', characterName: 'Maybe', role: 'MELEE_DPS', status: 'TENTATIVE' }),
      entry({ id: 'g', characterName: 'Away', role: 'TANK', status: 'ABSENT' }),
    ];

    it('lists who isn’t in a group, by role then name, never the absent', () => {
      const fields = fieldsOf(
        renderSetupMessage(EVENT, withBench, { mention: false, bench: true }),
      );
      assert.deepEqual(fields.at(-1), {
        name: 'Bench (4):',
        value: '🛡️ Amy, 🛡️ Zed (late), 💚 Char c, ⚔️ Maybe (tentative)',
        inline: false,
      });
    });

    it('never mentions the bench, even with mentions on', () => {
      const message = renderSetupMessage(EVENT, withBench, { mention: true, bench: true });
      assert.equal(message.content, '<@u-b> <@u-a>');
    });

    it('is left out unless asked, and when nobody is on it', () => {
      const off = fieldsOf(renderSetupMessage(EVENT, withBench, { mention: false }));
      assert.ok(!off.some((field) => field.name.startsWith('Bench')));
      const placed = withBench.filter((person) => person.groupNumber !== null);
      const empty = fieldsOf(renderSetupMessage(EVENT, placed, { mention: false, bench: true }));
      assert.ok(!empty.some((field) => field.name.startsWith('Bench')));
    });

    it('shows on a setup nobody is placed in yet', () => {
      const bench = withBench.filter((person) => person.groupNumber === null);
      const message = renderSetupMessage(EVENT, bench, { mention: false, bench: true });
      assert.equal(message.embeds?.[0].description, 'Nobody has been placed in a group yet.');
      assert.equal(fieldsOf(message)[0].name, 'Bench (4):');
    });

    it('isn’t shown on a members event (its bench is who wasn’t invited)', () => {
      const message = renderSetupMessage({ ...EVENT, kind: EVENT_KINDS.MEMBERS }, withBench, {
        mention: false,
        bench: true,
      });
      assert.ok(!fieldsOf(message).some((field) => field.name.startsWith('Bench')));
    });
  });

  describe('a split event (one post per team)', () => {
    const split = [
      entry({ id: 'a', groupNumber: 1, groupSlot: 0, characterName: 'One', team: 1 }),
      entry({ id: 'b', groupNumber: 1, groupSlot: 0, characterName: 'Two', team: 2 }),
      entry({ id: 'c', characterName: 'Benched' }),
    ];

    it('shows only its team’s groups and says which team, under the event’s name', () => {
      const team2 = { ...EVENT, leaderDiscordUserId: 'u-b' };
      const message = renderSetupMessage(
        team2,
        split,
        { mention: true, bench: true },
        {},
        { number: 2, count: 2 },
      );
      assert.equal(message.embeds?.[0].title, 'Raid setup · Team 2 · Naxxramas');
      const fields = fieldsOf(message);
      assert.equal(fields[0].name, 'Group 1:');
      assert.match(fields[0].value, /Two/);
      assert.doesNotMatch(fields[0].value, /One/);
      // Its own leader; the shared bench; pings its own players only.
      assert.ok(fields.some((field) => /\*\*Raid leader:\*\* Two/.test(field.value)));
      assert.equal(fields.at(-1)?.name, 'Bench (1):');
      assert.equal(message.content, '<@u-b>');
    });

    it('names no team when the event isn’t split, and no leader for a team without one', () => {
      assert.equal(
        renderSetupMessage(EVENT, split, { mention: false }).embeds?.[0].title,
        'Raid setup · Naxxramas',
      );
      const nobody = renderSetupMessage(
        { ...EVENT, leaderDiscordUserId: null },
        split,
        { mention: false },
        {},
        { number: 2, count: 2 },
      );
      assert.ok(!fieldsOf(nobody).some((field) => /Raid leader/.test(field.value)));
    });
  });
});

describe('renderAssignmentMessage', () => {
  const entries = [
    entry({ id: 'a', characterName: 'Darkshivan' }),
    entry({ id: 'b', characterName: 'Tearyn' }),
  ];
  const assignment = {
    scope: 'BOSS' as const,
    scopeLabel: 'Kathris the Haunted',
    title: 'Interrupts, curses',
    lines: [
      { entryIds: ['a', 'b'], task: 'Interrupt (Shriek)', target: null },
      { entryIds: ['b'], task: 'Dispel Curse', target: null },
    ],
    mentions: false,
  };

  it('heads it with the boss alone, then each job and its players’ tags, the markers as emojis', () => {
    const message = renderAssignmentMessage(assignment, entries);
    assert.equal(
      message.content,
      '## Kathris the Haunted\n**Interrupt (Shriek):** <@u-a> <@u-b>\n**Dispel Curse:** <@u-b>',
    );
    assert.equal(message.mention, false);
  });

  it('heads everyone’s with its title alone', () => {
    const message = renderAssignmentMessage(
      { ...assignment, scope: 'GLOBAL', scopeLabel: '', title: 'Totems' },
      entries,
    );
    assert.match(message.content ?? '', /^## Totems\n\*\*Interrupt/);
  });

  it('says the notes under the lines', () => {
    const message = renderAssignmentMessage(
      { ...assignment, notes: '  **Stack** at the door.\n- then spread  ' },
      entries,
    );
    assert.match(
      message.content ?? '',
      /\*\*Dispel Curse:\*\* <@u-b>\n\n\*\*Stack\*\* at the door\.\n- then spread$/,
    );
  });

  it('pings the tagged players only when its toggle is on', () => {
    const message = renderAssignmentMessage({ ...assignment, mentions: true }, entries);
    assert.equal(message.mention, true);
    assert.doesNotMatch(message.content ?? '', /\n\n<@/);
  });

  it('says whose team it is for in a split event', () => {
    const message = renderAssignmentMessage(
      { ...assignment, scope: 'GLOBAL', scopeLabel: '', title: 'Totems' },
      entries,
      { number: 2, count: 2 },
    );
    assert.match(message.content ?? '', /^## Totems · Team 2\n/);
    assert.match(
      renderAssignmentMessage(assignment, entries).content ?? '',
      /^## Kathris the Haunted\n/,
    );
  });

  it('leaves out players who are no longer signed up', () => {
    const message = renderAssignmentMessage(
      { ...assignment, lines: [{ entryIds: ['gone', 'a'], task: 'Dispel Magic', target: null }] },
      entries,
    );
    assert.equal(message.content, '## Kathris the Haunted\n**Dispel Magic:** <@u-a>');
  });
});

describe('a members event', () => {
  const MEMBERS = { ...EVENT, kind: EVENT_KINDS.MEMBERS };

  it('lists who signed up in one list, by name, and has no Add character link', () => {
    const message = renderEventMessage(MEMBERS, [
      entry({
        id: 'a',
        characterName: null,
        characterClass: null,
        role: null,
        discordName: 'Shivan',
      }),
      entry({ id: 'b', characterName: null, characterClass: null, role: null, status: 'LATE' }),
    ]);
    const fields = fieldsOf(message);
    assert.deepEqual(
      fields.map((field) => field.name),
      ['✅ Signed up (1)', '⏰ Late (1)'],
    );
    assert.equal(fields[0].value, '`1` Shivan' + GAP);
    assert.ok(!buttonsOf(message).some((button) => button.label === 'Add character'));
  });

  it('spreads a long list over up to three columns', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      entry({ id: `p${i}`, characterName: null, characterClass: null, role: null }),
    );
    const fields = fieldsOf(renderEventMessage(MEMBERS, many));
    assert.equal(fields.length, 3);
    assert.equal(fields[0].name, '✅ Signed up (20)');
  });

  it('posts the invited (one unlimited group), mentioning them when asked', () => {
    const invited = Array.from({ length: 7 }, (_, i) =>
      entry({ id: `p${i}`, characterName: null, role: null, groupNumber: 1, groupSlot: i }),
    );
    const message = renderSetupMessage(MEMBERS, invited, { mention: true });
    assert.equal(message.embeds?.[0].title, 'Invited · Naxxramas');
    assert.equal((message.embeds?.[0].fields as Field[])[0].name, 'Invited (7):');
    assert.equal(message.content?.split(' ').length, 7);
  });
});

describe('role and leader icons', () => {
  it('uses the icons given, falling back to emoji for the ones missing', () => {
    const message = renderEventMessage(EVENT, [entry({ id: 'a', role: 'TANK' })], {
      role: (role) => (role === 'TANK' ? '<:r_tank_1:1>' : ''),
    });
    const names = fieldsOf(message).map((field) => field.name);
    assert.equal(names[0], '<:r_tank_1:1> Tank (1)');
    assert.equal(names[1], '💚 Healer (0)');
  });

  it('puts the role icon in front of each person in the groups', () => {
    const message = renderSetupMessage(
      EVENT,
      [entry({ id: 'a', role: 'TANK', groupNumber: 1, groupSlot: 0, characterName: 'Tanky' })],
      { mention: false },
      { role: () => '<:r_tank_1:1>' },
    );
    assert.equal(fieldsOf(message)[0].value, '<:r_tank_1:1> Tanky' + GAP);
  });
});

describe('location', () => {
  it('shows first, above the time, when given, and nothing when empty', () => {
    const withLocation = renderEventMessage({ ...EVENT, location: 'Naxxramas' }, []);
    assert.match(withLocation.embeds?.[0].description ?? '', /^📍 Naxxramas\n🗓️ <t:/);
    assert.doesNotMatch(renderEventMessage(EVENT, []).embeds?.[0].description ?? '', /📍/);
  });
});

describe('raid roles in the setup', () => {
  const people = [
    entry({
      id: 'a',
      discordUserId: 'u-lead',
      characterName: 'Lead',
      groupNumber: 1,
      groupSlot: 0,
      role: null,
    }),
    entry({
      id: 'b',
      characterName: 'Helper',
      assist: true,
      groupNumber: 1,
      groupSlot: 1,
      role: null,
    }),
    entry({
      id: 'c',
      discordUserId: 'u-loot',
      characterName: 'Looter',
      groupNumber: 1,
      groupSlot: 2,
      role: null,
    }),
    entry({
      id: 'd',
      discordUserId: 'u-lead2',
      characterName: 'Both',
      assist: true,
      groupNumber: 1,
      groupSlot: 3,
      role: null,
    }),
  ];
  const look = { leader: '<:lead:1>', assist: '<:assist:2>', masterLooter: '<:ml:3>' };

  it('lists the leader, master looter and assists under the groups, not after names', () => {
    const message = renderSetupMessage(
      { ...EVENT, masterLooterDiscordUserId: 'u-loot' },
      people,
      { mention: false },
      look,
    );
    assert.deepEqual(fieldsOf(message), [
      {
        name: 'Group 1:',
        value: ['Lead', 'Helper', 'Looter', 'Both'].join('\n') + GAP,
        inline: true,
      },
      {
        name: '​',
        value: [
          '<:lead:1> **Raid leader:** Lead',
          '<:ml:3> **Master Looter:** Looter',
          '<:assist:2> **Assists:** Helper, Both',
        ].join('\n'),
        inline: false,
      },
    ]);
  });

  it('doesn’t list a leader who also has assist among the assists', () => {
    const message = renderSetupMessage(
      { ...EVENT, leaderDiscordUserId: 'u-lead2' },
      people,
      { mention: false },
      look,
    );
    assert.equal(
      fieldsOf(message)[1].value,
      '<:lead:1> **Raid leader:** Both\n<:assist:2> **Assists:** Helper',
    );
  });

  it('leaves out the list when nobody placed has a raid role', () => {
    const message = renderSetupMessage(
      { ...EVENT, leaderDiscordUserId: 'u-elsewhere' },
      people.filter((person) => !person.assist),
      { mention: false },
      look,
    );
    assert.equal(fieldsOf(message).length, 1);
  });

  it('shows no raid roles on a members event’s invited list', () => {
    const message = renderSetupMessage(
      { ...EVENT, kind: EVENT_KINDS.MEMBERS, masterLooterDiscordUserId: 'u-loot' },
      people,
      { mention: false },
      look,
    );
    assert.equal(fieldsOf(message).length, 1);
    assert.doesNotMatch(fieldsOf(message)[0].value, /<:(lead|assist|ml):/);
  });
});

describe('the count in the title', () => {
  it('leaves out (+0) and keeps the title within Discord’s 256 characters', () => {
    assert.equal(
      renderEventMessage(EVENT, [entry({ id: 'a' })]).embeds?.[0].title,
      'Naxxramas - 👥 1',
    );
    const long = renderEventMessage({ ...EVENT, title: 'x'.repeat(300) }, []);
    assert.ok((long.embeds?.[0].title ?? '').length <= 256);
    assert.match(long.embeds?.[0].title ?? '', / - 👥 0$/);
  });
});
