import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/auth.types';
import type { GuildAccessService } from '../auth/guild-access.service';
import { CharacterActionsService } from './character-actions.service';
import { CharactersAdminController } from './characters-admin.controller';
import type { CharactersService } from './characters.service';

type Access = { isAdmin: boolean; isOfficer: boolean } | null;

const ME = '111111111111111111';
const OTHER = '222222222222222222';
const req = { user: { id: 'user-1', discordId: ME, username: 'me' } } as AuthenticatedRequest;
const body = { name: 'Arthas', class: 'Paladin', race: 'Human', roles: ['TANK'] };

describe('CharactersAdminController permissions', () => {
  let access: Access;
  let added: { discordUserId: string; names: unknown }[];
  let anyOwner: boolean[];
  let addResult: string;
  let namesake: { id: string; player: { discordUserId: string } | null } | null;
  let merges: string[][];
  let mergeResult: string;
  let updated: string[];
  let owners: unknown[];
  let removed: string[];
  let ownerOfCharacter: string | null;
  let claims: unknown[];
  let mainSpecs: unknown[];
  let guildRoles: unknown[];
  let mainSpecResult: 'set' | 'not-a-role' | 'not-found';
  let verified: boolean;
  let isServerMember: boolean;
  let controller: CharactersAdminController;

  beforeEach(() => {
    access = { isAdmin: false, isOfficer: false };
    added = [];
    anyOwner = [];
    addResult = 'created';
    namesake = null;
    merges = [];
    mergeResult = 'merged';
    updated = [];
    owners = [];
    removed = [];
    ownerOfCharacter = ME;
    claims = [];
    mainSpecs = [];
    guildRoles = [];
    mainSpecResult = 'set';
    verified = false;
    isServerMember = true;
    const characters = {
      claim: async (...args: unknown[]) => {
        claims.push(args);
        return 'claimed';
      },
      addToGuild: async (
        _guild: string,
        discordUserId: string,
        _c: unknown,
        names: unknown,
        allowAnyOwner: boolean,
      ) => {
        added.push({ discordUserId, names });
        anyOwner.push(allowAnyOwner);
        return addResult;
      },
      findGuildMemberNames: async () =>
        isServerMember ? { username: 'them', displayName: null } : null,
      findNamesake: async () => namesake,
      mergeInto: async (from: string, into: string) => {
        merges.push([from, into]);
        return mergeResult;
      },
      findOwnership: async () => ({ discordUserId: ownerOfCharacter, verified }),
      update: async (id: string, _patch: unknown, owner: unknown) => {
        updated.push(id);
        owners.push(owner);
      },
      setMainSpec: async (...args: unknown[]) => {
        mainSpecs.push(args);
        return mainSpecResult;
      },
      setGuildRoles: async (...args: unknown[]) => {
        guildRoles.push(args);
        return 'set' as const;
      },
      removeFromGuild: async (_guildId: string, id: string) => {
        removed.push(id);
        return 'removed' as const;
      },
    } as unknown as CharactersService;
    const guildAccess = { find: async () => access } as unknown as GuildAccessService;
    controller = new CharactersAdminController(
      new CharacterActionsService(characters, guildAccess),
    );
  });

  describe('unclaimed characters', () => {
    it('lets an Officer add one with no player, and no one else', async () => {
      await assert.rejects(
        controller.create(req, 'g', { ...body, unclaimed: true }),
        ForbiddenException,
      );
      access = { isAdmin: false, isOfficer: true };
      await controller.create(req, 'g', { ...body, unclaimed: true });
      assert.deepEqual(added, [{ discordUserId: null, names: undefined }]);
      await assert.rejects(
        controller.create(req, 'g', { ...body, unclaimed: true, discordUserId: OTHER }),
        BadRequestException,
      );
    });

    it('lets any member claim one, for themselves; not someone outside the guild', async () => {
      await controller.claim(req, 'g', 'c1');
      assert.deepEqual(claims, [['g', 'c1', ME, { username: 'me', displayName: undefined }]]);
      access = null;
      await assert.rejects(controller.claim(req, 'g', 'c1'), ForbiddenException);
    });

    it('lets only an Officer edit one, or make a character unclaimed', async () => {
      ownerOfCharacter = null;
      await assert.rejects(controller.update(req, 'g', 'c1', { level: 10 }), /claim it first/);
      ownerOfCharacter = ME;
      await assert.rejects(
        controller.update(req, 'g', 'c1', { discordUserId: null }),
        ForbiddenException,
      );
      access = { isAdmin: false, isOfficer: true };
      ownerOfCharacter = null;
      await controller.update(req, 'g', 'c1', { level: 10 });
      ownerOfCharacter = OTHER;
      await controller.update(req, 'g', 'c1', { discordUserId: null });
      assert.deepEqual(owners.at(-1), { discordUserId: null });
    });
  });

  describe('adding', () => {
    it('lets a member add their own character (discordUserId omitted)', async () => {
      await controller.create(req, 'g', body);
      assert.equal(added[0].discordUserId, ME);
    });

    it('lets a member name themselves explicitly', async () => {
      await controller.create(req, 'g', { ...body, discordUserId: ME });
      assert.equal(added[0].discordUserId, ME);
    });

    it('forbids a member from adding for someone else', async () => {
      await assert.rejects(
        controller.create(req, 'g', { ...body, discordUserId: OTHER }),
        ForbiddenException,
      );
      assert.equal(added.length, 0);
    });

    it('forbids people outside the guild', async () => {
      access = null;
      await assert.rejects(controller.create(req, 'g', body), ForbiddenException);
    });

    it('lets an Officer add for another member of the guild’s servers', async () => {
      access = { isAdmin: false, isOfficer: true };
      await controller.create(req, 'g', { ...body, discordUserId: OTHER });
      assert.equal(added[0].discordUserId, OTHER);
    });

    it('rejects an Officer adding someone who is in none of the servers', async () => {
      access = { isAdmin: false, isOfficer: true };
      isServerMember = false;
      await assert.rejects(
        controller.create(req, 'g', { ...body, discordUserId: OTHER }),
        BadRequestException,
      );
    });

    it('does not let a Guild-Assistant (non-Officer) add for others', async () => {
      access = { isAdmin: true, isOfficer: false };
      await assert.rejects(
        controller.create(req, 'g', { ...body, discordUserId: OTHER }),
        ForbiddenException,
      );
    });

    it('validates the name', async () => {
      await assert.rejects(
        controller.create(req, 'g', { ...body, name: 'Ar7has' }),
        BadRequestException,
      );
    });

    it('lets only an Officer put another player’s character of that name on the roster', async () => {
      await controller.create(req, 'g', body);
      access = { isAdmin: false, isOfficer: true };
      await controller.create(req, 'g', body);
      assert.deepEqual(anyOwner, [false, true]);
    });

    it('says why a name already on the server could not join the roster', async () => {
      addResult = 'duplicate';
      await assert.rejects(controller.create(req, 'g', body), /someone else's character/);
      addResult = 'already-member';
      await assert.rejects(controller.create(req, 'g', body), ConflictException);
      await assert.rejects(controller.create(req, 'g', body), /already on this guild's roster/);
      addResult = 'wrong-faction';
      await assert.rejects(controller.create(req, 'g', body), /other faction/);
      // One that joined is no error.
      addResult = 'joined';
      await controller.create(req, 'g', body);
    });

    it('requires a race, and rejects an empty one', async () => {
      await assert.rejects(controller.create(req, 'g', { ...body, race: '' }), BadRequestException);
      const noRace: Record<string, unknown> = { ...body };
      delete noRace.race;
      await assert.rejects(controller.create(req, 'g', noRace), BadRequestException);
    });
  });

  describe('renaming to the name another character has on the server', () => {
    const renamed = { ...body, name: 'Envi-Fluxsprocket' };

    it('makes it that character when it is the user’s own or no one’s, changing nothing else', async () => {
      namesake = { id: 'c2', player: { discordUserId: ME } };
      await controller.update(req, 'g', 'c1', renamed);
      namesake = { id: 'c3', player: null };
      await controller.update(req, 'g', 'c1', { ...renamed, mainSpec: 'TANK' });
      assert.deepEqual(merges, [
        ['c1', 'c2'],
        ['c1', 'c3'],
      ]);
      assert.deepEqual(updated, []);
      assert.deepEqual(mainSpecs, []);
    });

    it('lets only an Officer make it someone else’s character', async () => {
      namesake = { id: 'c2', player: { discordUserId: OTHER } };
      await assert.rejects(controller.update(req, 'g', 'c1', renamed), /someone else's character/);
      assert.deepEqual(merges, []);
      access = { isAdmin: false, isOfficer: true };
      await controller.update(req, 'g', 'c1', renamed);
      assert.deepEqual(merges, [['c1', 'c2']]);
    });

    it('still needs the right to edit the renamed one', async () => {
      namesake = { id: 'c2', player: { discordUserId: ME } };
      ownerOfCharacter = OTHER;
      await assert.rejects(controller.update(req, 'g', 'c1', renamed), ForbiddenException);
      assert.deepEqual(merges, []);
    });

    it('says why it could not', async () => {
      namesake = { id: 'c2', player: { discordUserId: ME } };
      mergeResult = 'wrong-faction';
      await assert.rejects(controller.update(req, 'g', 'c1', renamed), ConflictException);
      await assert.rejects(controller.update(req, 'g', 'c1', renamed), /other faction/);
    });
  });

  describe('editing and removing', () => {
    it('lets a member change their own character', async () => {
      await controller.update(req, 'g', 'c1', { level: 60 });
      await controller.remove(req, 'g', 'c1');
      assert.deepEqual([updated, removed], [['c1'], ['c1']]);
    });

    it('forbids a member from changing someone else’s character', async () => {
      ownerOfCharacter = OTHER;
      await assert.rejects(controller.update(req, 'g', 'c1', { level: 60 }), ForbiddenException);
      await assert.rejects(controller.remove(req, 'g', 'c1'), ForbiddenException);
      assert.deepEqual([updated, removed], [[], []]);
    });

    it('lets an Officer change anyone’s character', async () => {
      ownerOfCharacter = OTHER;
      access = { isAdmin: false, isOfficer: true };
      await controller.update(req, 'g', 'c1', { level: 60 });
      await controller.remove(req, 'g', 'c1');
      assert.deepEqual([updated, removed], [['c1'], ['c1']]);
    });

    it('keeps Officers off a character its player verified on Battle.net, but not off the roster', async () => {
      ownerOfCharacter = OTHER;
      verified = true;
      access = { isAdmin: false, isOfficer: true };
      await assert.rejects(controller.update(req, 'g', 'c1', { level: 60 }), /verified/);
      await assert.rejects(
        controller.update(req, 'g', 'c1', { discordUserId: ME }),
        ForbiddenException,
        'nor move it',
      );
      await controller.remove(req, 'g', 'c1');
      assert.deepEqual([updated, removed], [[], ['c1']]);
    });

    it('lets an Officer set a verified character’s roles and main spec, which are the guild’s', async () => {
      ownerOfCharacter = OTHER;
      verified = true;
      access = { isAdmin: false, isOfficer: true };
      await controller.update(req, 'g', 'c1', { roles: ['HEALER'], mainSpec: 'HEALER' });
      assert.deepEqual([updated, mainSpecs], [['c1'], [['g', 'c1', 'HEALER']]]);
      // The roles go to this guild's roster place as well as to the character.
      assert.deepEqual(guildRoles, [['g', 'c1', ['HEALER']]]);
      // Asked for with anything of the character's own, it is its player's edit again.
      await assert.rejects(
        controller.update(req, 'g', 'c1', { roles: ['HEALER'], level: 60 }),
        /verified/,
      );
      assert.deepEqual(updated, ['c1']);
    });

    it('lets the player change their own verified character', async () => {
      verified = true;
      await controller.update(req, 'g', 'c1', { level: 60 });
      assert.deepEqual(updated, ['c1']);
    });

    it('lets an Officer move a character to another Discord user of the guild', async () => {
      access = { isAdmin: false, isOfficer: true };
      await controller.update(req, 'g', 'c1', { discordUserId: OTHER });
      assert.deepEqual(owners, [
        { discordUserId: OTHER, names: { username: 'them', displayName: null } },
      ]);
    });

    it('refuses to move it to someone who is not in the guild’s servers, or to a bad id', async () => {
      access = { isAdmin: false, isOfficer: true };
      isServerMember = false;
      await assert.rejects(
        controller.update(req, 'g', 'c1', { discordUserId: OTHER }),
        /not a member/,
      );
      await assert.rejects(
        controller.update(req, 'g', 'c1', { discordUserId: 'abc' }),
        BadRequestException,
      );
      assert.deepEqual(updated, []);
    });

    it('forbids members, even for their own character, from moving it to someone else', async () => {
      await assert.rejects(
        controller.update(req, 'g', 'c1', { discordUserId: OTHER }),
        ForbiddenException,
      );
      assert.deepEqual(updated, []);
    });

    it('does not treat sending the current owner back as a move', async () => {
      await controller.update(req, 'g', 'c1', { discordUserId: ME, level: 60 });
      assert.deepEqual(owners, [undefined]);
    });

    it('forbids a Guild-Assistant (non-Officer) from changing others’ characters', async () => {
      ownerOfCharacter = OTHER;
      access = { isAdmin: true, isOfficer: false };
      await assert.rejects(controller.update(req, 'g', 'c1', { level: 60 }), ForbiddenException);
    });

    it('forbids someone who left the guild, even for their own character', async () => {
      access = null;
      await assert.rejects(controller.remove(req, 'g', 'c1'), ForbiddenException);
    });

    it('accepts a faction change on edit, and rejects a value that is not a faction', async () => {
      await controller.update(req, 'g', 'c1', { level: 60, faction: 'HORDE' });
      assert.deepEqual(updated, ['c1']);
      await assert.rejects(
        controller.update(req, 'g', 'c1', { level: 60, faction: 'MARS' }),
        BadRequestException,
      );
    });

    it('sets the main spec for this guild, and clears it with null', async () => {
      await controller.update(req, 'g', 'c1', { mainSpec: 'HEALER' });
      await controller.update(req, 'g', 'c1', { mainSpec: null });
      assert.deepEqual(mainSpecs, [
        ['g', 'c1', 'HEALER'],
        ['g', 'c1', null],
      ]);
    });

    it('leaves the main spec alone when the request does not mention it', async () => {
      await controller.update(req, 'g', 'c1', { level: 60 });
      assert.deepEqual(mainSpecs, []);
    });

    it('rejects a main spec that is not a role, or one the character does not play', async () => {
      await assert.rejects(
        controller.update(req, 'g', 'c1', { mainSpec: 'BARD' }),
        BadRequestException,
      );
      assert.deepEqual(mainSpecs, []);
      mainSpecResult = 'not-a-role';
      await assert.rejects(
        controller.update(req, 'g', 'c1', { mainSpec: 'HEALER' }),
        BadRequestException,
      );
    });
  });
});
