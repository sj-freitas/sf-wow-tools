import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanupKeeps, cleanupKeepsPhrase } from './channelCleanupWords.ts';

describe('what a Channel Clean Up keeps', () => {
  it('names both, one, or neither', () => {
    assert.equal(
      cleanupKeeps({ keepBotMessages: true, keepPinned: true }),
      'pinned and bot messages',
    );
    assert.equal(cleanupKeeps({ keepBotMessages: false, keepPinned: true }), 'pinned messages');
    assert.equal(cleanupKeeps({ keepBotMessages: true, keepPinned: false }), 'bot messages');
    assert.equal(cleanupKeeps({ keepBotMessages: false, keepPinned: false }), '');
  });

  it('keeps the pins of a plugin saved before the switch', () => {
    assert.equal(cleanupKeeps({ keepBotMessages: false }), 'pinned messages');
    assert.equal(cleanupKeepsPhrase({ keepBotMessages: true }), 'keeping pinned and bot messages');
  });

  it('says "pinned ones too" when the channel is emptied', () => {
    assert.equal(
      cleanupKeepsPhrase({ keepBotMessages: false, keepPinned: false }),
      'pinned ones too',
    );
    assert.equal(
      cleanupKeepsPhrase({ keepBotMessages: true, keepPinned: false }),
      'keeping bot messages',
    );
  });
});
