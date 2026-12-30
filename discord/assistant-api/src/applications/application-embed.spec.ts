import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { EnchantScore } from '../audit/enchant-score';
import {
  applicationEmbed,
  decidedThreadName,
  enchantsText,
  threadName,
  type ApplicationPost,
} from './application-embed';

const slot = (slotName: string, verdict: 'good' | 'bare' | 'none') => ({
  slot: slotName.toUpperCase(),
  slotName,
  item: null,
  enchant: null,
  verdict,
  points: verdict === 'good' ? 2 : 0,
  maxPoints: verdict === 'none' ? 0 : 2,
});
const SCORE: EnchantScore = {
  slots: [slot('Chest', 'good'), slot('Back', 'bare'), slot('Feet', 'bare'), slot('Legs', 'none')],
  points: 2,
  max: 6,
  percent: 33,
  enchanted: 1,
  counted: 3,
};
const POST: ApplicationPost = {
  name: 'Shivan Darkwhisp',
  url: 'https://guildassistant.app/forever/eu/rp/characters/Shivan-Darkwhisp',
  level: 60,
  race: 'Night Elf',
  class: 'Priest',
  primaryRole: 'HEALER',
  optionalRole: 'RANGED_DPS',
  spec: { talentTree: 'Holy', points: 31 },
  enchants: SCORE,
  applicantDiscordId: '123456789012345678',
  referral: 'Ana',
};

describe('the application’s post', () => {
  it('says everything the application does, with a link to the character', () => {
    const embed = applicationEmbed(POST);
    assert.equal(embed.title, 'Shivan Darkwhisp');
    assert.equal(embed.url, POST.url);
    assert.equal(embed.description, 'Level 60 Night Elf Priest');
    assert.deepEqual(
      embed.fields?.map(({ name, value }) => [name, value]),
      [
        ['Primary role', 'Healer'],
        ['Optional role', 'Ranged DPS'],
        ['Spec', 'Holy (31 points)'],
        ['Enchants', '33% (2 of 6 points)\nNot enchanted: Back, Feet'],
        ['Applicant', '<@123456789012345678>'],
        ['Referral', 'Ana'],
      ],
    );
  });

  it('leaves out what was not given or is not known', () => {
    const embed = applicationEmbed({
      ...POST,
      optionalRole: null,
      spec: null,
      enchants: null,
      referral: null,
    });
    assert.deepEqual(
      embed.fields?.map(({ name }) => name),
      ['Primary role', 'Enchants', 'Applicant'],
    );
  });

  it('says so when there is no gear to score', () => {
    assert.equal(enchantsText(null), 'No gear to score in the armory');
    assert.equal(enchantsText({ ...SCORE, max: 0 }), 'No gear to score in the armory');
    // Everything enchanted: no list of what is missing.
    const all = { ...SCORE, slots: [SCORE.slots[0]], points: 2, max: 2, percent: 100 };
    assert.equal(enchantsText(all), '100% (2 of 2 points)');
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
