import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Role } from '@prisma/client';
import type { ArmoryCharacterDto, ArmoryLookupService } from '../armory/armory-lookup.service';
import type { CharactersService, NewCharacter } from '../characters/characters.service';
import type { GuildAttributesService } from '../characters/guild-attributes.service';
import type { PrismaService } from '../database/prisma.service';
import { SignupJoinService } from './signup-join.service';
import type { SignupGuild } from './signup-events.service';

const GUILD: SignupGuild = {
  id: 'guild-1',
  name: 'Relic Hunters',
  gameVersion: 'Forever',
  region: 'EU',
  realm: 'RP',
  faction: 'ALLIANCE',
  officerRoleId: 'officer-role',
  servers: [{ discordId: 'server-1', isMain: true }],
};

const PERSON = { discordUserId: 'user-1', username: 'ana', displayName: 'Ana' };

/** What the armory answers for Shivan Darkwhisp: a Forever RP character ("Roleplay"). */
const FOUND: ArmoryCharacterDto = {
  name: 'Shivan Darkwhisp',
  class: 'Druid',
  race: 'Night Elf',
  level: 60,
  faction: 'Alliance',
  realm: 'Roleplay',
  talents: null,
  specs: { main: null, secondary: null, roles: ['TANK'] },
};

describe('SignupJoinService', () => {
  let found: ArmoryCharacterDto;
  let lookupFails: Error | null;
  let addResult: string;
  let added: { discordUserId: string | null; character: NewCharacter; names?: unknown }[];
  let labelled: string[];
  let lookedUp: { name: string; lastName: string }[];
  let onRoster: boolean;
  let updateFails: Error | null;
  let written: { characterId: string; roles: Role[]; guildId?: string }[];
  let service: SignupJoinService;

  beforeEach(() => {
    found = FOUND;
    lookupFails = null;
    addResult = 'created';
    added = [];
    labelled = [];
    lookedUp = [];
    onRoster = true;
    updateFails = null;
    written = [];
    const prisma = {
      character: {
        findFirst: () =>
          Promise.resolve({ id: 'char-1', class: 'Druid', roles: ['TANK'] as Role[] }),
      },
    } as unknown as PrismaService;
    const characters = {
      addToGuild: (
        _guildId: string,
        discordUserId: string | null,
        character: NewCharacter,
        names?: unknown,
      ) => {
        added.push({ discordUserId, character, names });
        return Promise.resolve(addResult);
      },
      update: (characterId: string, patch: { roles?: Role[] }) => {
        if (updateFails) return Promise.reject(updateFails);
        written.push({ characterId, roles: patch.roles ?? [] });
        return Promise.resolve();
      },
      setGuildRoles: (guildId: string, characterId: string, roles: Role[]) => {
        written.push({ guildId, characterId, roles });
        return Promise.resolve(onRoster ? 'set' : 'not-found');
      },
    } as unknown as CharactersService;
    const armory = {
      forVersion: (_version: string, _region: string, name: string, lastName: string) => {
        lookedUp.push({ name, lastName });
        return lookupFails ? Promise.reject(lookupFails) : Promise.resolve(found);
      },
    } as unknown as ArmoryLookupService;
    const attributes = {
      giveOnJoin: (_guildId: string, characterId: string) => {
        labelled.push(characterId);
        return Promise.resolve(['PuG']);
      },
    } as unknown as GuildAttributesService;
    service = new SignupJoinService(prisma, characters, armory, attributes);
  });

  it('adds what the armory says, with the roles of its talents and the guild’s labels', async () => {
    const result = await service.addFromArmory(GUILD, PERSON, {
      firstName: ' Shivan ',
      lastName: 'Darkwhisp',
    });
    assert.deepEqual(lookedUp, [{ name: 'Shivan', lastName: 'Darkwhisp' }]);
    assert.deepEqual(
      added.map(({ discordUserId, character }) => ({ discordUserId, character })),
      [
        {
          discordUserId: 'user-1',
          character: {
            firstName: 'Shivan',
            lastName: 'Darkwhisp',
            class: 'Druid',
            race: 'Night Elf',
            roles: ['TANK'],
            level: 60,
          },
        },
      ],
    );
    // The player may be new: their Discord names are stored with it.
    assert.deepEqual(added[0].names, { username: 'ana', displayName: 'Ana' });
    assert.deepEqual(labelled, ['char-1']);
    assert.ok(result.added);
    assert.equal(
      result.summary,
      "**Shivan Darkwhisp** is on Relic Hunters's roster: Night Elf Druid, level 60 · PuG.",
    );
    // What it plays now, and what a Druid can play: the roles question is asked from these.
    assert.deepEqual(result.character, {
      id: 'char-1',
      roles: ['TANK'],
      canPlay: ['TANK', 'HEALER', 'MELEE_DPS', 'RANGED_DPS'],
    });
  });

  it('gives it every role its class can play when the talents say nothing', async () => {
    found = { ...FOUND, specs: { main: null, secondary: null, roles: [] } };
    await service.addFromArmory(GUILD, PERSON, { firstName: 'Shivan', lastName: 'Darkwhisp' });
    assert.deepEqual(added[0].character.roles, ['TANK', 'HEALER', 'MELEE_DPS', 'RANGED_DPS']);
  });

  it('refuses a character the armory has on another server', async () => {
    found = { ...FOUND, realm: 'PvP' };
    const result = await service.addFromArmory(GUILD, PERSON, {
      firstName: 'Shivan',
      lastName: 'Darkwhisp',
    });
    assert.equal(result.added, false);
    assert.match(result.added ? '' : result.problem, /on PvP, not on RP/);
    assert.deepEqual(added, []);
  });

  it('asks for a last name in a version that has them, and for letters only', async () => {
    const noLast = await service.addFromArmory(GUILD, PERSON, {
      firstName: 'Shivan',
      lastName: '',
    });
    assert.match(noLast.added ? '' : noLast.problem, /last name/i);
    const digits = await service.addFromArmory(GUILD, PERSON, {
      firstName: 'Shiv4n',
      lastName: 'Darkwhisp',
    });
    assert.match(digits.added ? '' : digits.problem, /2 to 12 letters/);
    assert.deepEqual([lookedUp, added], [[], []]);
  });

  it('passes on what the armory said when it has no such character', async () => {
    lookupFails = new NotFoundException('No Shivan Darkwhisp in the armory.');
    const result = await service.addFromArmory(GUILD, PERSON, {
      firstName: 'Shivan',
      lastName: 'Darkwhisp',
    });
    assert.equal(result.added, false);
    assert.match(result.added ? '' : result.problem, /No Shivan Darkwhisp in the armory\./);
    assert.deepEqual(added, []);
  });

  it('writes the roles they picked to the guild and to the character itself', async () => {
    const problem = await service.setRoles(GUILD, 'char-1', ['TANK', 'HEALER']);
    assert.equal(problem, null);
    assert.deepEqual(written, [
      // The character's own, which is what a guild that has said nothing plays it as…
      { characterId: 'char-1', roles: ['TANK', 'HEALER'] },
      // …and this guild's, which is what its roster reads.
      { guildId: 'guild-1', characterId: 'char-1', roles: ['TANK', 'HEALER'] },
    ]);
  });

  it('says so when the roles do not fit, or the character left the roster', async () => {
    updateFails = new BadRequestException('A Priest in Forever can be Healer, not Tank.');
    assert.equal(
      await service.setRoles(GUILD, 'char-1', ['TANK']),
      'A Priest in Forever can be Healer, not Tank.',
    );
    assert.deepEqual(written, []);

    updateFails = null;
    onRoster = false;
    assert.match(
      (await service.setRoles(GUILD, 'char-1', ['TANK'])) ?? '',
      /not on Relic Hunters's roster/,
    );
  });

  it('sends someone else’s character to an Officer, and labels nothing', async () => {
    addResult = 'duplicate';
    const result = await service.addFromArmory(GUILD, PERSON, {
      firstName: 'Shivan',
      lastName: 'Darkwhisp',
    });
    assert.equal(result.added, false);
    assert.match(result.added ? '' : result.problem, /someone else's character/);
    assert.deepEqual(labelled, []);
  });
});
