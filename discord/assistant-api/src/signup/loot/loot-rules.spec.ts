import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  hasReserved,
  lockoutResetOf,
  lockoutStartOf,
  lootLinkText,
  lootSystemRaids,
  mustReserve,
  nameKey,
  parseLootLink,
  renderReminder,
  softresRaidOf,
  type LootEntry,
} from './loot-rules';

const PARIS = 'Europe/Paris';

describe('loot rules', () => {
  it("knows Forever's raids on softres.it, and nothing else", () => {
    assert.deepEqual(softresRaidOf('Forever', 'Hyjal Summit'), {
      edition: 'forever',
      instanceId: 68,
    });
    assert.deepEqual(softresRaidOf('Forever', "Onyxia's Lair"), {
      edition: 'forever',
      instanceId: 67,
    });
    assert.equal(softresRaidOf('Forever', 'Molten Core'), null);
    assert.equal(softresRaidOf('Classic', 'Hyjal Summit'), null);
    assert.deepEqual(lootSystemRaids('SOFTRES', 'Forever'), [
      'Barrow Deeps',
      "Onyxia's Lair",
      'Hyjal Summit',
    ]);
    assert.deepEqual(lootSystemRaids('SOFTRES', 'Classic'), []);
  });

  it('resets lockouts per region: EU on Wednesday, US on Tuesday', () => {
    assert.deepEqual(lockoutResetOf('EU'), { weekday: 3, time: '05:00' });
    assert.deepEqual(lockoutResetOf('US'), { weekday: 2, time: '08:00' });
    // An unknown region: the default region's.
    assert.deepEqual(lockoutResetOf('Mars'), lockoutResetOf('EU'));
  });

  describe('a raid’s own loot link', () => {
    const urlOf = (url: string) => {
      const link = parseLootLink({ url });
      return link && typeof link === 'object' ? link.url : link;
    };

    it('takes any web address, with or without https://', () => {
      assert.deepEqual(
        parseLootLink({ url: ' https://softres.it/raid/abc123 ', text: ' Guild SR ' }),
        { url: 'https://softres.it/raid/abc123', text: 'Guild SR' },
      );
      assert.equal(urlOf('softres.it/raid/abc123'), 'https://softres.it/raid/abc123');
      assert.equal(urlOf('http://example.com/loot?id=1'), 'http://example.com/loot?id=1');
      // Left out is not the same as none.
      assert.equal(parseLootLink(undefined), undefined);
      assert.equal(parseLootLink(null), null);
    });

    it('is called after its site when it has no text', () => {
      const nameOf = (url: string, text = '') => lootLinkText({ url, text });
      assert.equal(nameOf('https://softres.it/raid/abc123'), 'softres.it');
      assert.equal(nameOf('https://www.example.com/loot'), 'example.com');
      assert.equal(nameOf('https://softres.it/raid/abc123', 'Guild SR'), 'Guild SR');
    });

    it('never posts the token of a softres.it manage link', () => {
      assert.equal(
        urlOf('https://softres.it/raid/abc123?adminToken=secret'),
        'https://softres.it/raid/abc123',
      );
    });

    it('keeps round brackets from ending the link in Discord', () => {
      assert.equal(urlOf('https://example.com/loot_(main)'), 'https://example.com/loot_%28main%29');
    });

    it('says what is wrong', () => {
      for (const url of ['not a url', 'softres', 'javascript:alert(1)', 'ftp://example.com/loot']) {
        assert.match(String(urlOf(url)), /doesn’t look right/, url);
      }
      assert.match(String(urlOf('')), /Write the loot URL/);
      assert.match(String(urlOf(`https://example.com/${'a'.repeat(500)}`)), /at most 512/);
      assert.equal(
        parseLootLink({ url: 'https://softres.it', text: 'a'.repeat(81) }),
        'The link text can be at most 80 characters.',
      );
    });
  });

  describe('lockouts (Wednesday 05:00 server time)', () => {
    const start = (iso: string) => lockoutStartOf(new Date(iso), 3, '05:00', PARIS).toISOString();

    it('puts Wednesday night and the Sunday after it in the same lockout', () => {
      // Wed 23 Dec 20:00 Paris and Sun 27 Dec 20:00 Paris: both from Wed 23 Dec 05:00 (04:00Z).
      assert.equal(start('2026-12-23T19:00:00Z'), '2026-12-23T04:00:00.000Z');
      assert.equal(start('2026-12-27T19:00:00Z'), '2026-12-23T04:00:00.000Z');
    });

    it('puts a raid before the reset in the week before', () => {
      // Wed 23 Dec 04:30 Paris is before that day's reset.
      assert.equal(start('2026-12-23T03:30:00Z'), '2026-12-16T04:00:00.000Z');
      assert.equal(start('2026-12-23T04:00:00Z'), '2026-12-23T04:00:00.000Z');
    });

    it('follows summer time', () => {
      // Wed 1 Jul 2026 20:00 Paris (UTC+2): the reset is 03:00Z.
      assert.equal(start('2026-07-01T18:00:00Z'), '2026-07-01T03:00:00.000Z');
    });
  });

  describe('who has to soft-reserve', () => {
    const entry = (patch: Partial<LootEntry>): LootEntry => ({
      discordUserId: '1',
      status: 'AVAILABLE',
      groupNumber: null,
      characterName: 'Shivan Darkwhisp',
      ...patch,
    });

    it('everyone signed up, in the groups or on the bench', () => {
      assert.ok(mustReserve(entry({ groupNumber: 2 })));
      assert.ok(mustReserve(entry({ groupNumber: null })));
    });

    it('the late and tentative only once they are in a team', () => {
      assert.ok(!mustReserve(entry({ status: 'LATE' })));
      assert.ok(mustReserve(entry({ status: 'LATE', groupNumber: 1 })));
      assert.ok(!mustReserve(entry({ status: 'TENTATIVE' })));
      assert.ok(mustReserve(entry({ status: 'TENTATIVE', groupNumber: 3 })));
    });

    it('never the absent', () => {
      assert.ok(!mustReserve(entry({ status: 'ABSENT' })));
    });
  });

  describe('who has reserved', () => {
    const person = { discordUserId: '42', names: ['Shivan Darkwhisp', 'Merric Stone'] };

    it('by the Discord account they reserved with', () => {
      assert.ok(hasReserved(person, [{ name: 'Someone Else', discordId: '42' }]));
    });

    it('by the full name of any of their characters, however it is written', () => {
      assert.ok(hasReserved(person, [{ name: 'shivandarkwhisp', discordId: null }]));
      assert.ok(hasReserved(person, [{ name: 'Merric  Stone', discordId: '7' }]));
      assert.equal(nameKey("Zul'jin Ál"), 'zuljinal');
    });

    it('not by the first name alone, nor by someone else', () => {
      assert.ok(!hasReserved(person, [{ name: 'Shivan', discordId: null }]));
      assert.ok(!hasReserved(person, [{ name: 'Tearyn Vale', discordId: '7' }]));
      assert.ok(!hasReserved(person, []));
    });
  });

  describe('the reminder', () => {
    const view = {
      raidName: 'Hyjal Summit',
      url: 'https://softres.it/raid/abc',
      linkText: 'Main raid',
      softReserves: 3,
      closesAt: new Date('2026-12-23T18:55:00Z'),
      closed: false,
      missing: ['1', '2'],
    };

    it('mentions who still has to reserve, under a heading, with the link and when it closes', () => {
      assert.equal(
        renderReminder(view),
        [
          '## Soft-reserves for Hyjal Summit',
          '[Main raid](https://softres.it/raid/abc) · 3 per character · closes <t:1798052100:R>',
          'Still to reserve (2): <@1> <@2>',
        ].join('\n'),
      );
    });

    it('says so when everyone has', () => {
      assert.match(
        renderReminder({ ...view, missing: [] }),
        /closes <t:1798052100:R>\nAll soft-reserves are in, thank you! ✅$/,
      );
    });

    it('says it closed, and who did not make it', () => {
      assert.equal(
        renderReminder({ ...view, closed: true }),
        [
          '## Soft-reserves for Hyjal Summit',
          '[Main raid](https://softres.it/raid/abc) · closed',
          "Didn't reserve (2): <@1> <@2>",
        ].join('\n'),
      );
      assert.match(
        renderReminder({ ...view, closed: true, missing: [] }),
        /· closed\nEveryone reserved\. ✅$/,
      );
    });

    it('names the link after the Loot System, without brackets that would break it', () => {
      assert.match(renderReminder({ ...view, linkText: 'Alt [raid]' }), /^\[Alt raid\]\(/m);
    });

    it('stays within Discord’s limit for a big raid', () => {
      const missing = Array.from({ length: 120 }, (_, i) => String(10n ** 18n + BigInt(i)));
      const text = renderReminder({ ...view, missing });
      assert.ok(text.length <= 2000);
      assert.match(text, /\+\d+ more$/);
    });
  });
});
