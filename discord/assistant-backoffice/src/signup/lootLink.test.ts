import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lootLinkText, lootSiteOf, lootUrlOf } from './lootLink.ts';

describe('a raid’s own loot link', () => {
  it('takes a web address, with or without https://', () => {
    assert.equal(lootUrlOf(' https://softres.it/raid/abc123 '), 'https://softres.it/raid/abc123');
    assert.equal(lootUrlOf('softres.it/raid/abc123'), 'https://softres.it/raid/abc123');
    for (const typed of ['', 'softres', 'not a url', 'javascript:alert(1)', 'ftp://example.com']) {
      assert.equal(lootUrlOf(typed), null, typed);
    }
  });

  it('drops the token of a softres.it manage link', () => {
    assert.equal(
      lootUrlOf('https://softres.it/raid/abc123?adminToken=secret'),
      'https://softres.it/raid/abc123',
    );
  });

  it('is called after its site until it has a text', () => {
    assert.equal(lootSiteOf('www.softres.it/raid/abc123'), 'softres.it');
    assert.equal(lootSiteOf('softres'), '');
    const url = 'https://softres.it/raid/abc123';
    assert.equal(lootLinkText({ url, text: '' }), 'softres.it');
    assert.equal(lootLinkText({ url, text: 'Guild SR' }), 'Guild SR');
  });
});
