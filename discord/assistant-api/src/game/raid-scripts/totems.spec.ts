import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Role } from '@prisma/client';
import { getGame } from '../games';
import type { RaidPlayer } from './scripts';
import { planTotems } from './totems';

/** `name` is also the entry id the tests look people up by. */
const member = (name: string, characterClass: string, role: Role, group: number): RaidPlayer => ({
  entryId: name,
  name,
  characterClass,
  role,
  characterRoles: [role],
  group,
  slot: 0,
});

const TOTEMS = getGame('Forever')!.raidTotems!;
const linesOf = (plan: ReturnType<typeof planTotems>) =>
  plan.lines.map((line) => `${line.task}: ${line.entryIds.join(', ')}`);

describe('the Totems assignment (Forever)', () => {
  it('gives each raid totem to its own shaman, the melee shaman Windfury (Wednesday’s raid)', () => {
    const plan = planTotems(
      [
        member('Ulbrick', 'Shaman', 'MELEE_DPS', 1),
        member('Zilloa', 'Priest', 'HEALER', 3),
        member('Fearless', 'Shaman', 'HEALER', 3),
        member('Lutaryon', 'Paladin', 'MELEE_DPS', 2),
        member('Enzef', 'Shaman', 'HEALER', 4),
      ],
      TOTEMS,
    );
    assert.deepEqual(linesOf(plan), [
      'Windfury Totem: Ulbrick',
      'Strength of Earth Totem: Fearless',
      'Nature Resistance Totem: Enzef',
    ]);
    assert.deepEqual(plan.missing, []);
  });

  it('gives a shaman two when there are fewer, never two of one element', () => {
    const plan = planTotems(
      [member('Resto', 'Shaman', 'HEALER', 1), member('Enh', 'Shaman', 'MELEE_DPS', 2)],
      TOTEMS,
    );
    assert.deepEqual(linesOf(plan), [
      'Windfury Totem: Enh',
      'Strength of Earth Totem: Resto',
      'Nature Resistance Totem: Resto',
    ]);
  });

  it('says which totem nobody can drop, and assigns nothing without a shaman', () => {
    const one = planTotems([member('Enh', 'Shaman', 'MELEE_DPS', 1)], TOTEMS);
    assert.deepEqual(linesOf(one), ['Windfury Totem: Enh', 'Strength of Earth Totem: Enh']);
    assert.deepEqual(one.missing, ['Nature Resistance Totem']);
    const none = planTotems(
      [member('Priest', 'Priest', 'HEALER', 1), member('Paladin', 'Paladin', 'HEALER', 1)],
      TOTEMS,
    );
    assert.deepEqual(none.lines, []);
    assert.equal(none.missing.length, 3);
  });
});
