import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toEntryDto } from './signup-dto';
import type { EntryRow } from './signup-events.service';

const entry = (character: Partial<NonNullable<EntryRow['character']>> | null): EntryRow =>
  ({
    id: 'e1',
    discordUserId: 'u1',
    discordName: 'Zoë',
    characterId: character ? 'c1' : null,
    character: character && {
      firstName: 'Zoë',
      lastName: 'Kéres',
      gameVersion: 'Forever',
      region: 'EU',
      realm: 'RP',
      class: 'Warlock',
      level: 60,
      roles: ['HEALER', 'RANGED_DPS'],
      attributes: [],
      ...character,
    },
    role: null,
    status: 'AVAILABLE',
    note: null,
    groupNumber: null,
    groupSlot: null,
    assist: false,
    createdAt: new Date('2026-12-06T10:00:00Z'),
    updatedAt: new Date('2026-12-06T10:00:00Z'),
  }) as unknown as EntryRow;

describe('a sign-up as the backoffice gets it', () => {
  it('has its character’s armory page ("Check armory" in the raid setup)', () => {
    assert.equal(
      toEntryDto(entry({}), false).armoryLink,
      'https://worldofwarcraft.blizzard.com/forever/eu/armory/character/zo%C3%AB-k%C3%A9res',
    );
  });

  it('links by the character’s own region and name, whatever its server', () => {
    assert.equal(
      toEntryDto(
        entry({ region: 'US', realm: 'PVE', firstName: 'Shivan', lastName: 'Darkwhisp' }),
        false,
      ).armoryLink,
      'https://worldofwarcraft.blizzard.com/forever/us/armory/character/shivan-darkwhisp',
    );
  });

  it('has none without a character, or for a version without an armory', () => {
    assert.equal(toEntryDto(entry(null), false).armoryLink, null);
    assert.equal(toEntryDto(entry({ gameVersion: 'Retail' }), false).armoryLink, null);
  });

  it('has the roles its character plays (what the raid setup can switch it to)', () => {
    assert.deepEqual(toEntryDto(entry({}), false).characterRoles, ['HEALER', 'RANGED_DPS']);
    assert.deepEqual(toEntryDto(entry(null), false).characterRoles, []);
  });
});
