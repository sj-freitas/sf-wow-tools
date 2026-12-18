import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toEntryDto } from './signup-dto';
import type { EntryRow } from './signup-events.service';

/** The event's guild: whose roles for the character the raid setup offers. */
const GUILD = 'g1';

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
      guilds: [],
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
      toEntryDto(entry({}), GUILD, false).armoryLink,
      'https://worldofwarcraft.blizzard.com/forever/eu/armory/character/zo%C3%AB-k%C3%A9res',
    );
  });

  it('links by the character’s own region and name, whatever its server', () => {
    assert.equal(
      toEntryDto(
        entry({ region: 'US', realm: 'PVE', firstName: 'Shivan', lastName: 'Darkwhisp' }),
        GUILD,
        false,
      ).armoryLink,
      'https://worldofwarcraft.blizzard.com/forever/us/armory/character/shivan-darkwhisp',
    );
  });

  it('has none without a character, or for a version without an armory', () => {
    assert.equal(toEntryDto(entry(null), GUILD, false).armoryLink, null);
    assert.equal(toEntryDto(entry({ gameVersion: 'Retail' }), GUILD, false).armoryLink, null);
  });

  it('has the roles its character plays (what the raid setup can switch it to)', () => {
    assert.deepEqual(toEntryDto(entry({}), GUILD, false).characterRoles, ['HEALER', 'RANGED_DPS']);
    assert.deepEqual(toEntryDto(entry(null), GUILD, false).characterRoles, []);
  });

  it('takes them from the event’s guild when that guild gave it roles of its own', () => {
    const inGuild = entry({
      guilds: [
        { guildId: GUILD, roles: ['TANK'] },
        { guildId: 'other', roles: ['HEALER'] },
      ],
    });
    assert.deepEqual(toEntryDto(inGuild, GUILD, false).characterRoles, ['TANK']);
  });

  it('falls back to the character’s own where the event’s guild gave none', () => {
    const elsewhere = entry({ guilds: [{ guildId: 'other', roles: ['TANK'] }] });
    assert.deepEqual(toEntryDto(elsewhere, GUILD, false).characterRoles, ['HEALER', 'RANGED_DPS']);
  });
});
