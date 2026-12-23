import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CharacterEnchantAuditDto } from './enchant-audit.service';
import type { EnchantScore, EnchantSlotResult } from './enchant-score';
import { enchantAuditLines, enchantAuditMessages, MAX_MESSAGE } from './enchant-message';

const slot = (verdict: EnchantSlotResult['verdict']): EnchantSlotResult => ({
  slot: 'HEAD',
  slotName: 'Head',
  item: null,
  enchant: null,
  verdict,
  points: 0,
  maxPoints: verdict === 'none' ? 0 : 1,
});

const character = (
  firstName: string,
  percent: number | null,
  bare = 0,
): CharacterEnchantAuditDto => {
  const score: EnchantScore | null =
    percent === null
      ? null
      : {
          slots: [
            ...Array.from({ length: bare }, () => slot('bare')),
            ...Array.from({ length: 2 }, () => slot('enchanted')),
          ],
          points: percent,
          max: 100,
          percent,
          enchanted: 2,
          counted: bare + 2,
        };
  return {
    characterId: `c-${firstName}`,
    firstName,
    lastName: 'Test',
    class: 'Warrior',
    level: 60,
    mainSpec: null,
    player: null,
    attributes: [],
    hidden: false,
    score,
  };
};

const audit = (characters: CharacterEnchantAuditDto[], unknown = 0) => ({
  takenAt: '2026-12-23T16:00:00.000Z',
  characters,
  points: 321,
  max: 637,
  percent: 50,
  unknown,
});

describe('enchantAuditLines', () => {
  it('groups the roster into bands, worst first, with the bare slots counted', () => {
    const lines = enchantAuditLines(
      audit([
        character('Zero', 0, 9),
        character('Low', 12, 8),
        character('Mid', 67, 3),
        character('High', 88),
      ]),
    );
    assert.equal(lines[0], '# Enchant audit');
    // Written out rather than `<t:…>`, so the backoffice's preview shows what Discord will.
    assert.equal(lines[1], '*Checked 23 December 2026 at 16:00 UTC*');
    assert.match(lines[2], /^The roster is at \*\*50%\*\* of its enchant points \(321 of 637\)\./);
    assert.match(lines[2], /1 of 4 characters have every slot enchanted\./);
    const headings = lines.filter((line) => line.startsWith('**'));
    assert.deepEqual(headings, [
      '**Nothing enchanted — 1**',
      '**Under half — 1**',
      '**Over half — 1**',
      '**Well kitted — 1**',
    ]);
    assert.ok(lines.includes('- Zero Test — 0% (9 bare)'));
    assert.ok(lines.includes('- Low Test — 12% (8 bare)'));
    // Nothing bare: no count in brackets.
    assert.ok(lines.includes('- High Test — 88%'));
  });

  it('leaves out a band nobody is in', () => {
    const lines = enchantAuditLines(audit([character('High', 88)]));
    assert.deepEqual(
      lines.filter((line) => line.startsWith('**')),
      ['**Well kitted — 1**'],
    );
  });

  it('says how many characters could not be scored, and never lists them', () => {
    const lines = enchantAuditLines(audit([character('High', 88), character('Ghost', null)], 1));
    assert.ok(lines.some((line) => line.includes('1 character is not in the armory')));
    // No Discord syntax the preview cannot draw.
    assert.equal(
      lines.some((line) => line.startsWith('-#') || line.includes('<t:')),
      false,
    );
    assert.equal(
      lines.some((line) => line.includes('Ghost')),
      false,
    );
    // The one with no score is not counted in "x of y characters".
    assert.match(lines[2], /1 of 1 characters/);
  });

  it('says plainly when the armory knows nobody', () => {
    const lines = enchantAuditLines(audit([character('Ghost', null)], 1));
    assert.ok(lines.some((line) => line.includes('nothing to score')));
    assert.equal(
      lines.some((line) => line.startsWith('**')),
      false,
    );
  });

  it('links to the audit when given somewhere to link, and not otherwise', () => {
    const url = 'https://guildassistant.app/forever/eu/rp/guilds/relic-hunters/audit';
    const withLink = enchantAuditLines(audit([character('High', 88)]), url);
    // `<>` round the link so Discord shows no preview card, as the professions post does.
    assert.ok(withLink.some((line) => line.includes(`[Open the audit](<${url}>)`)));
    const without = enchantAuditLines(audit([character('High', 88)]));
    assert.equal(
      without.some((line) => line.includes('Open the audit')),
      false,
    );
  });
});

describe('enchantAuditMessages', () => {
  it('writes a small roster as one message', () => {
    const messages = enchantAuditMessages(audit([character('High', 88), character('Zero', 0, 9)]));
    assert.equal(messages.length, 1);
    assert.ok(messages[0].startsWith('# Enchant audit'));
  });

  it('splits a long roster at line ends, never inside a character’s line', () => {
    const many = Array.from({ length: 300 }, (_, i) =>
      character(`Averylongcharactername${i}`, 50, 2),
    );
    const messages = enchantAuditMessages(audit(many));
    assert.ok(messages.length > 1, 'should need more than one message');
    for (const message of messages) {
      assert.ok(message.length <= MAX_MESSAGE, `message of ${message.length} is too long`);
      assert.equal(message, message.replace(/\n+$/, ''), 'no trailing blank line');
    }
    // Every character's line survives whole, in exactly one message.
    const all = messages.join('\n').split('\n');
    for (const entry of many) {
      assert.equal(
        all.filter((line) => line === `- ${entry.firstName} Test — 50% (2 bare)`).length,
        1,
        `${entry.firstName} should appear once, whole`,
      );
    }
  });
});
