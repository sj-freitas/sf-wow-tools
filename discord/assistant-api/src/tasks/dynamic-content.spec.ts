import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_SHOW,
  hashLinks,
  hashReactors,
  hashRoster,
  hasLinkTokens,
  hasRosterTokens,
  linkKey,
  MAX_LINK_TOKENS,
  parseAllLinkTokens,
  parseAllRosterTokens,
  parseLinkTokens,
  parseAllTokens,
  parseRosterTokens,
  parseDynamicTokens,
  renderContent,
  trackingKey,
  type Reactor,
} from './dynamic-content';

const POST = '900000000000000001';
const LINK =
  'https://discord.com/channels/100000000000000001/800000000000000002/900000000000000003';
const ana: Reactor = { id: '100000000000000001', name: 'Ana' };
const bruno: Reactor = { id: '100000000000000002', name: 'Bruno' };

describe('parseDynamicTokens', () => {
  it('reads the source, the emoji and the expression, for unicode and custom emoji', () => {
    const tokens = parseDynamicTokens(
      `Going: {{reactions sourcePost=${POST} emoji=👍 show="reactions.length"}} and {{reactions sourcePost="Roster" emoji=<:raid:123456789012345678> show=reactions.length}}`,
    );
    assert.deepEqual(
      tokens.map((t) => [t.ref, t.emoji, t.expression]),
      [
        [`msgid:${POST}`, '👍', 'reactions.length'],
        ['name:roster#1', 'raid:123456789012345678', 'reactions.length'],
      ],
    );
    assert.equal(
      tokens[0].raw,
      `{{reactions sourcePost=${POST} emoji=👍 show="reactions.length"}}`,
    );
  });

  it('shows the Discord names when show is left out', () => {
    const [token] = parseDynamicTokens('{{reactions emoji=👍}}');
    assert.equal(token.expression, DEFAULT_SHOW);
  });

  it('takes show as it is: a word is an expression, not a keyword', () => {
    const [token] = parseDynamicTokens('{{reactions emoji=👍 show=names}}');
    assert.equal(token.expression, 'names');
  });

  it('finds nothing in ordinary text', () => {
    assert.deepEqual(parseDynamicTokens('Raid at [20:00] [link](https://x.y)'), []);
  });

  it('refuses a tag that is written wrongly instead of posting it as text', () => {
    for (const bad of [
      '{{reactions sourcePost="A"}}',
      '{{reactions emoji=abc}}',
      '{{reactions emoji=👍 colour=red}}',
      '{{reactions emoji=👍 emoji=🔥}}',
      '{{reactions emoji=👍 stray}}',
      '{{reactions emoji=👍 show="unclosed}}',
      '{{reactions emoji=👍',
      '{{reactions emoji=👍 show=}}',
      '{{reactions emoji=👍 show=""}}',
    ]) {
      assert.throws(() => parseDynamicTokens(bad), BadRequestException, bad);
    }
  });

  it('no longer accepts the old post= option', () => {
    assert.throws(
      () => parseDynamicTokens('{{reactions post="Raid" emoji=👍}}'),
      /"post", which is not an option here/,
    );
  });

  it('allows at most five tags', () => {
    const tag = `{{reactions sourcePost=${POST} emoji=👍}}`;
    assert.equal(parseDynamicTokens(Array(5).fill(tag).join(' ')).length, 5);
    assert.throws(() => parseDynamicTokens(Array(6).fill(tag).join(' ')), /at most 5/);
  });

  it('points at a post by name, in any order, with a quoted or bare value', () => {
    const [a, b] = parseDynamicTokens(
      'Yes: {{reactions sourcePost="Raid Signup" emoji=👍 show="reactions.length"}} and {{reactions show=reactions.length emoji=👍 sourcePost=Roster}}',
    );
    assert.deepEqual([a.ref, a.label, a.emoji], ['name:raid signup#1', 'Raid Signup', '👍']);
    assert.equal(b.ref, 'name:roster#1');
  });

  it('points at the post itself when sourcePost is left out', () => {
    const [self] = parseDynamicTokens('{{ reactions emoji=🔥 }}');
    assert.equal(self.ref, 'self#1');
  });

  it('reads a tag in the third message of a post as reading that same message', () => {
    const [own] = parseDynamicTokens('{{reactions emoji=👍}}', 3);
    assert.deepEqual([own.ref, own.part], ['self#3', 3]);
  });

  it('reads another post’s first message, unless part says which', () => {
    const [first, second] = parseDynamicTokens(
      '{{reactions sourcePost="Raid" emoji=👍}} {{reactions sourcePost="Raid" part=2 emoji=👍}}',
      3,
    );
    assert.deepEqual([first.ref, first.part], ['name:raid#1', 1]);
    assert.deepEqual([second.ref, second.part], ['name:raid#2', 2]);
    assert.notEqual(first.ref, second.ref);
  });

  it('refuses a part that is not a message number, or given for a message id or link', () => {
    for (const bad of [
      '{{reactions part=0 emoji=👍}}',
      '{{reactions part=11 emoji=👍}}',
      '{{reactions part=x emoji=👍}}',
      '{{reactions sourcePost=900000000000000001 part=2 emoji=👍}}',
    ]) {
      assert.throws(() => parseDynamicTokens(bad), BadRequestException, bad);
    }
  });

  it('reads every message of a post, each tag knowing which message it is in', () => {
    const tokens = parseAllTokens([
      { content: 'One {{reactions emoji=👍}}' },
      { content: 'Two, no tags' },
      { content: 'Three {{reactions emoji=🔥}}' },
    ]);
    assert.deepEqual(
      tokens.map((t) => t.ref),
      ['self#1', 'self#3'],
    );
  });

  it('points at a Discord message by its id', () => {
    const [token] = parseDynamicTokens('{{reactions sourcePost=900000000000000001 emoji=👍}}');
    assert.equal(token.ref, 'msgid:900000000000000001');
    assert.equal(token.message, undefined);
  });

  it('points at any Discord message by its link', () => {
    for (const host of ['discord.com', 'ptb.discord.com', 'canary.discord.com', 'discordapp.com']) {
      const link = LINK.replace('discord.com', host);
      const [token] = parseDynamicTokens(`{{reactions sourcePost="${link}" emoji=👍}}`);
      assert.equal(token.ref, 'msg:800000000000000002/900000000000000003', host);
      assert.deepEqual(token.message, {
        serverId: '100000000000000001',
        channelId: '800000000000000002',
        messageId: '900000000000000003',
      });
    }
  });

  it('treats a link to something else as a post name', () => {
    const [token] = parseDynamicTokens(
      '{{reactions sourcePost="https://example.com/channels/1/2/3" emoji=👍}}',
    );
    assert.match(token.ref, /^name:/);
  });

  it('keeps the tags in text order', () => {
    const tokens = parseDynamicTokens(
      `{{reactions sourcePost=${POST} emoji=👍}} then {{reactions sourcePost=A emoji=<:raid:123456789012345678>}}`,
    );
    assert.deepEqual(
      tokens.map((t) => t.emoji),
      ['👍', 'raid:123456789012345678'],
    );
  });

  it('reads an expression with quotes, backticks, ${…} and }} inside', () => {
    const expression =
      "`${reactions.length}: ${reactions.map((a) => `${a.tag} is ${a.name}`).join(', ')}`";
    const text = `Going {{reactions sourcePost="Raid" emoji=👍 show="${expression}"}} and more {{reactions emoji=🔥}}`;
    const tokens = parseDynamicTokens(text);
    assert.equal(tokens.length, 2);
    assert.equal(tokens[0].expression, expression);
    assert.equal(tokens[0].raw, `{{reactions sourcePost="Raid" emoji=👍 show="${expression}"}}`);
    assert.equal(tokens[1].emoji, '🔥');
  });

  it('lets \\" stand for a double quote inside the expression', () => {
    const [token] = parseDynamicTokens('{{reactions emoji=👍 show="\\"a\\" + reactions.length"}}');
    assert.equal(token.expression, '"a" + reactions.length');
  });

  it('leaves other double-brace text alone', () => {
    assert.deepEqual(parseDynamicTokens('{{something else}} {{reactionsfoo}}'), []);
  });
});

describe('renderContent', () => {
  const tag = (show: string) => `{{reactions sourcePost="A" emoji=👍 show="${show}"}}`;
  const people = (token: { ref: string; emoji: string }, list: Reactor[]) =>
    new Map([[trackingKey(token), list]]);

  it('replaces every occurrence of the tag with what its expression gives', async () => {
    const text = `Yes: ${tag('reactions.map(r => r.name)')}\nAgain: ${tag('reactions.map(r => r.name)')}`;
    const tokens = parseDynamicTokens(text);
    assert.equal(
      await renderContent(text, tokens, people(tokens[0], [ana, bruno])),
      'Yes: Ana, Bruno\nAgain: Ana, Bruno',
    );
  });

  it('writes the default (Discord names) when show is left out', async () => {
    const text = 'Going: {{reactions sourcePost="A" emoji=👍}}';
    const tokens = parseDynamicTokens(text);
    assert.equal(
      await renderContent(text, tokens, people(tokens[0], [ana, bruno])),
      'Going: Ana, Bruno',
    );
  });

  it('gives the expression an empty list when the people are unknown', async () => {
    const text = tag('reactions.length');
    const tokens = parseDynamicTokens(text);
    assert.equal(await renderContent(text, tokens, new Map()), '0');
  });

  it('leaves text without tags alone', async () => {
    assert.equal(await renderContent('Hello', [], new Map()), 'Hello');
  });

  it('cuts a message that would not fit in Discord', async () => {
    const text = `${'a'.repeat(1500)} ${tag("'x'.repeat(1000)")}`;
    const tokens = parseDynamicTokens(text);
    const out = await renderContent(text, tokens, new Map());
    assert.equal(out.length, 2000);
  });
});

describe('hashReactors', () => {
  it('is the same for the same people in any order, and changes when someone joins, renames or their characters change', () => {
    assert.equal(hashReactors([ana, bruno]), hashReactors([bruno, ana]));
    assert.notEqual(hashReactors([ana]), hashReactors([ana, bruno]));
    assert.notEqual(hashReactors([ana]), hashReactors([{ ...ana, name: 'Anna' }]));
    assert.notEqual(
      hashReactors([ana]),
      hashReactors([
        {
          ...ana,
          characters: [
            {
              name: 'Merric',
              firstName: 'Merric',
              lastName: '',
              attributes: ['Main'],
              class: 'Warrior',
              race: '',
              roles: ['Tank'],
              mainSpec: 'Tank',
              level: 60,
              classIcon: '',
              roleIcons: [],
            },
          ],
        },
      ]),
    );
  });
});

describe('{{roster …}} tags', () => {
  it('reads the show expression, with quotes, backticks and }} inside', () => {
    const expression = "`${roster.length}: ${roster.map((c) => c.name).join(', ')}`";
    const [token] = parseRosterTokens(`Members {{roster show="${expression}"}}!`);
    assert.equal(token.expression, expression);
    assert.equal(token.raw, `{{roster show="${expression}"}}`);
  });

  it('lists every character’s name when show is left out', () => {
    assert.equal(parseRosterTokens('{{roster}}')[0].expression, 'roster.map((c) => c.name)');
    assert.equal(parseRosterTokens('{{ roster }}').length, 1);
  });

  it('finds several tags in order, and tells reactions tags apart', () => {
    const text = '{{roster show="roster.length"}} and {{reactions emoji=👍}} and {{roster}}';
    assert.deepEqual(
      parseRosterTokens(text).map((t) => t.expression),
      ['roster.length', 'roster.map((c) => c.name)'],
    );
    assert.equal(parseDynamicTokens(text).length, 1);
    assert.equal(parseAllRosterTokens([{ content: text }, { content: 'none' }]).length, 2);
  });

  it('knows quickly whether a text has roster tags', () => {
    assert.equal(hasRosterTokens('a {{roster}} b'), true);
    assert.equal(hasRosterTokens('a {{rosterfoo}} b {{reactions emoji=👍}}'), false);
  });

  it('refuses options it does not have, empty or unfinished tags, and more than five', () => {
    for (const bad of [
      '{{roster emoji=👍}}',
      '{{roster sourcePost=A}}',
      '{{roster show=}}',
      '{{roster show=""}}',
      '{{roster show="unclosed}}',
      '{{roster ',
    ]) {
      assert.throws(() => parseRosterTokens(bad), BadRequestException, bad);
    }
    assert.throws(() => parseRosterTokens(Array(6).fill('{{roster}}').join(' ')), /at most 5/);
  });

  it('is filled in with the roster, and a failing expression shows a warning', async () => {
    const text = 'All: {{roster show="roster.map(c => c.name)"}} / {{roster show="roster.x.y"}}';
    const entries = [
      {
        name: 'Merric',
        firstName: 'Merric',
        lastName: '',
        class: 'Warrior',
        race: '',
        roles: ['Tank'],
        mainSpec: 'Tank',
        level: 60,
        classIcon: '',
        roleIcons: [],
        armoryLink: null,
        shortLink: 'https://guildassistant.app/short?c=blDEf',
        attributes: [],
        discordUser: { id: '1', tag: '<@1>', name: 'Ana', displayName: 'Ana', roles: [] },
      },
    ];
    const out = await renderContent(text, [], new Map(), {
      tokens: parseRosterTokens(text),
      entries,
    });
    assert.match(out, /^All: Merric \/ ⚠️ \(TypeError/);
  });

  it('has a hash that changes with any character or who plays it', () => {
    const base = {
      name: 'Merric',
      firstName: 'Merric',
      lastName: '',
      class: 'Warrior',
      race: '',
      roles: ['Tank'],
      mainSpec: 'Tank',
      level: 60,
      classIcon: '',
      roleIcons: [],
      armoryLink: null,
      shortLink: 'https://guildassistant.app/short?c=blDEf',
      attributes: [],
      discordUser: { id: '1', tag: '<@1>', name: 'Ana', displayName: 'Ana', roles: [] },
    };
    const same = hashRoster([base]);
    assert.equal(same, hashRoster([{ ...base }]));
    assert.notEqual(same, hashRoster([]));
    assert.notEqual(same, hashRoster([{ ...base, level: 61 }]));
    assert.notEqual(
      same,
      hashRoster([{ ...base, discordUser: { ...base.discordUser, roles: ['Officer'] } }]),
    );
    assert.notEqual(
      same,
      hashRoster([{ ...base, discordUser: { ...base.discordUser, name: 'Anna' } }]),
    );
  });
});

describe('{{link …}} tags', () => {
  const ID = '0f8e7d6c-5b4a-4321-9abc-def012345678';
  const URL = 'https://discord.com/channels/1/2/3';

  it('reads the id, which message and the text, in any order', () => {
    const [bare, full] = parseLinkTokens(
      `See {{link id=${ID}}} or {{link text="the second message" part=2 id=${ID.toUpperCase()}}}.`,
    );
    assert.deepEqual(bare, { raw: `{{link id=${ID}}}`, id: ID, part: 1, text: '' });
    assert.deepEqual(
      [full.id, full.part, full.text],
      [ID, 2, 'the second message'],
      'the id is kept in lower case, as the database has it',
    );
  });

  it('tells link tags apart from the others, and knows quickly whether a text has any', () => {
    const text = `{{link id=${ID}}} {{roster}} {{reactions emoji=👍}} {{linked}}`;
    assert.equal(parseLinkTokens(text).length, 1);
    assert.equal(parseRosterTokens(text).length, 1);
    assert.equal(parseDynamicTokens(text).length, 1);
    assert.equal(hasLinkTokens(text), true);
    assert.equal(hasLinkTokens('{{linked}} {{roster}}'), false);
    assert.equal(
      parseAllLinkTokens([{ content: text }, { content: `{{ link id=${ID} }}` }]).length,
      2,
    );
  });

  it('refuses a missing or wrong id, a wrong part, other options, and too many tags', () => {
    for (const bad of [
      '{{link}}',
      '{{link id=}}',
      '{{link id=123456789012345678}}',
      '{{link id="Raid signup"}}',
      `{{link id=${ID} part=0}}`,
      `{{link id=${ID} part=two}}`,
      `{{link id=${ID} emoji=👍}}`,
      `{{link id=${ID} text="unclosed}}`,
    ]) {
      assert.throws(() => parseLinkTokens(bad), BadRequestException, bad);
    }
    const many = Array(MAX_LINK_TOKENS + 1)
      .fill(`{{link id=${ID}}}`)
      .join(' ');
    assert.throws(() => parseLinkTokens(many), /at most 20 link tags/);
  });

  it('becomes the message link, or the text linked to it', async () => {
    const text = `Go {{link id=${ID}}} / {{link id=${ID} text="Sign [here]"}} / {{link id=${ID}}}`;
    const tokens = parseLinkTokens(text);
    const out = await renderContent(text, [], new Map(), undefined, {
      tokens,
      urls: new Map([[linkKey(tokens[0]), URL]]),
    });
    assert.equal(out, `Go ${URL} / [Sign \\[here\\]](${URL}) / ${URL}`);
  });

  it('leaves nothing behind, not even its text, when it points at no message', async () => {
    const text = `Sign up{{link id=${ID} text=" here"}}! {{link id=${ID} part=2}}`;
    const tokens = parseLinkTokens(text);
    const out = await renderContent(text, [], new Map(), undefined, {
      tokens,
      urls: new Map([[`${ID}#3`, URL]]),
    });
    assert.equal(out, 'Sign up! ');
  });

  describe('written as a Discord link, [text]({link:<id>})', () => {
    it('reads the text and the id, for the first message, in order with the other form', () => {
      const text = `[Sign up \\[now\\]]( {link: ${ID.toUpperCase()} } ) then {{link id=${ID} part=2}} [ the rules ]({link:${ID}})`;
      assert.deepEqual(parseLinkTokens(text), [
        {
          raw: `[Sign up \\[now\\]]( {link: ${ID.toUpperCase()} } )`,
          id: ID,
          part: 1,
          text: 'Sign up [now]',
        },
        { raw: `{{link id=${ID} part=2}}`, id: ID, part: 2, text: '' },
        { raw: `[ the rules ]({link:${ID}})`, id: ID, part: 1, text: 'the rules' },
      ]);
      assert.equal(hasLinkTokens(`Read [the rules]({link:${ID}})`), true);
      assert.equal(hasLinkTokens('[the rules](https://example.com) {link} link:'), false);
    });

    it("refuses an id that is missing or not a post's or event's", () => {
      for (const bad of ['[Go]({link:})', '[Go]({link:Raid signup})', `[Go]({link:${ID}#2})`]) {
        assert.throws(() => parseLinkTokens(bad), /needs the id|is not the id/, bad);
      }
    });

    it('becomes the same link, or nothing at all while it points at no message', async () => {
      const text = `Sign up [here]({link:${ID}})! [Bare]({link:${ID}}) []({link:${ID}})`;
      const tokens = parseLinkTokens(text);
      const linked = await renderContent(text, [], new Map(), undefined, {
        tokens,
        urls: new Map([[linkKey(tokens[0]), URL]]),
      });
      assert.equal(linked, `Sign up [here](${URL})! [Bare](${URL}) ${URL}`);
      const nowhere = await renderContent(text, [], new Map(), undefined, {
        tokens,
        urls: new Map(),
      });
      assert.equal(nowhere, 'Sign up !  ');
    });

    it('leaves alone a link that is not to a post or event', () => {
      assert.deepEqual(
        parseLinkTokens('[Wowhead](https://wowhead.com) [x](link:abc) [y]({roster})'),
        [],
      );
    });
  });

  it('has a hash that changes when a link starts or stops pointing somewhere', () => {
    const one = hashLinks(new Map([[`${ID}#1`, URL]]));
    assert.equal(one, hashLinks(new Map([[`${ID}#1`, URL]])));
    assert.notEqual(one, hashLinks(new Map()));
    assert.notEqual(one, hashLinks(new Map([[`${ID}#1`, `${URL}4`]])));
    assert.equal(
      hashLinks(
        new Map([
          ['a#1', URL],
          ['b#1', URL],
        ]),
      ),
      hashLinks(
        new Map([
          ['b#1', URL],
          ['a#1', URL],
        ]),
      ),
    );
  });
});
