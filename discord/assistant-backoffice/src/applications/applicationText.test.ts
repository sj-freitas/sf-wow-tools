import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '../types';
import { approvedNote, rolesText } from './applicationText.ts';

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
