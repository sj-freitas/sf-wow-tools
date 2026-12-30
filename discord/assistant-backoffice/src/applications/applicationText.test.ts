import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '../types';
import { approvedNote, enchantsText, rolesText } from './applicationText.ts';

const LABELS: Record<Role, string> = {
  HEALER: 'Healer',
  TANK: 'Tank',
  MELEE_DPS: 'Melee DPS',
  RANGED_DPS: 'Ranged DPS',
};

describe('rolesText', () => {
  it('names the optional role only when there is one', () => {
    assert.equal(rolesText({ primaryRole: 'HEALER', optionalRole: null }, LABELS), 'Healer');
    assert.equal(
      rolesText({ primaryRole: 'HEALER', optionalRole: 'RANGED_DPS' }, LABELS),
      'Healer, or Ranged DPS',
    );
  });
});

describe('enchantsText', () => {
  it('gives the share and the points, as the post in Discord does', () => {
    assert.equal(enchantsText({ points: 18, max: 22 }), 'Enchants 82% (18 of 22 points)');
    assert.equal(enchantsText({ points: 0, max: 22 }), 'Enchants 0% (0 of 22 points)');
  });

  it('says so when there was no gear', () => {
    assert.equal(enchantsText(null), 'No gear to score in the armory');
    assert.equal(enchantsText({ points: 0, max: 0 }), 'No gear to score in the armory');
  });
});

describe('approvedNote', () => {
  const application = { characterName: 'Shivan Darkwhisp', applicantName: 'Alex' };

  it('says nothing about a message that was not asked for', () => {
    assert.equal(approvedNote(application, null), 'Shivan Darkwhisp approved');
  });

  it('says whether the message arrived', () => {
    assert.equal(approvedNote(application, true), 'Shivan Darkwhisp approved, and Alex was told');
    assert.match(approvedNote(application, false), /could not message Alex/);
  });
});
