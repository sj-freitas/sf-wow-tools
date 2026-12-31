import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applicationEmbed,
  decidedThreadName,
  itemsText,
  threadName,
  type ApplicationPost,
} from './application-embed';
import type { ApplicationItem } from './application-equipment';

const item = (slot: string, name: string, id = 1): ApplicationItem => ({
  slot,
  slotName: slot,
  id,
  name,
  quality: 'epic',
  icon: null,
  link: `https://www.wowhead.com/forever/item=${id}`,
});
const POST: ApplicationPost = {
  name: 'Shivan Darkwhisp',
  url: 'https://guildassistant.app/forever/eu/rp/characters/Shivan-Darkwhisp',
  level: 60,
  race: 'Night Elf',
  class: 'Priest',
  primaryRole: 'HEALER',
  optionalRole: 'RANGED_DPS',
  spec: { talentTree: 'Holy', points: 31 },
  equipment: [item('HEAD', 'Hat', 1), item('FEET', 'Boots', 2), item('MAIN_HAND', 'Mace', 3)],
  renderUrl: 'https://render.example/body.png',
  introduction: 'Hello!\nI heal.',
  applicantDiscordId: '123456789012345678',
  referral: 'Ana',
};

describe('the application’s post', () => {
  it('says everything the application does, with a link to the character', () => {
    const embed = applicationEmbed(POST);
    assert.equal(embed.title, 'Shivan Darkwhisp');
    assert.equal(embed.url, POST.url);
    assert.equal(embed.description, 'Level 60 Night Elf Priest\n\nHello!\nI heal.');
    assert.deepEqual(embed.image, { url: 'https://render.example/body.png' });
    assert.deepEqual(
      embed.fields?.map(({ name, value }) => [name, value]),
      [
        ['Primary role', 'Healer'],
        ['Optional role', 'Ranged DPS'],
        ['Spec', 'Holy (31 points)'],
        ['Applicant', '<@123456789012345678>'],
        ['Referral', 'Ana'],
        [
          'Armor',
          '[Hat](https://www.wowhead.com/forever/item=1) · [Boots](https://www.wowhead.com/forever/item=2)',
        ],
        ['Weapons', '[Mace](https://www.wowhead.com/forever/item=3)'],
      ],
    );
  });

  it('leaves out what was not given or is not known', () => {
    const embed = applicationEmbed({
      ...POST,
      optionalRole: null,
      spec: null,
      equipment: [],
      renderUrl: null,
      introduction: null,
      referral: null,
    });
    assert.equal(embed.description, 'Level 60 Night Elf Priest');
    assert.equal(embed.image, undefined);
    assert.deepEqual(
      embed.fields?.map(({ name }) => name),
      ['Primary role', 'Applicant', 'Equipment'],
    );
  });

  it('keeps a long list within what Discord takes in one field, whole items only', () => {
    const many = Array.from({ length: 30 }, (_, index) => item('HEAD', `Helm of ${index}`, index));
    const text = itemsText(many);
    assert.ok(text.length <= 1024 && text.length > 900);
    assert.ok(text.endsWith(')'));
  });

  it('names the thread with no emoji until it is decided, then with a check or a cross', () => {
    assert.equal(threadName('Shivan Darkwhisp', 'HEALER', null), 'Shivan Darkwhisp (Healer)');
    const name = threadName('Shivan Darkwhisp', 'HEALER', 'TANK');
    assert.equal(name, 'Shivan Darkwhisp (Healer / Tank)');
    assert.equal(decidedThreadName(name, true), '✅ Shivan Darkwhisp (Healer / Tank)');
    assert.equal(decidedThreadName(name, false), '❌ Shivan Darkwhisp (Healer / Tank)');
    // Never two of them, and an Officer's own rename is kept.
    assert.equal(decidedThreadName('✅ Shivan', false), '❌ Shivan');
  });
});
