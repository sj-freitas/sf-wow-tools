import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { DiscordOAuthService } from '../auth/discord-oauth.service';
import type { PrismaService } from '../database/prisma.service';
import type { RealtimeService } from '../realtime/realtime.service';
import { CharactersService } from './characters.service';

const owner = { discordServerId: 's', discordUserId: 'u' };
const newCharacter = {
  firstName: 'Arthas',
  lastName: 'Menethil',
  class: 'Paladin',
  race: 'Human',
  roles: ['TANK' as const],
  isMain: false,
};

describe('CharactersService last name rule', () => {
  let gameVersion: string;
  let faction: string;
  let characterRace: string;
  let characterClass: string;
  let characterFaction: string;
  let created: any[];
  let updated: any[];
  let upserts: any[];
  let removedPlayers: string[];
  let charactersLeft: number;
  let nameTaken: boolean;
  let nameQueries: unknown[];
  let transactions: number;
  let service: CharactersService;

  beforeEach(() => {
    transactions = 0;
    gameVersion = 'Forever';
    faction = 'ALLIANCE';
    characterRace = '';
    characterClass = 'Paladin';
    characterFaction = 'ALLIANCE';
    created = [];
    updated = [];
    upserts = [];
    removedPlayers = [];
    charactersLeft = 0;
    nameTaken = false;
    nameQueries = [];
    const prisma = {
      guild: {
        findFirst: async () => ({ id: 'g', gameVersion, faction, region: 'EU', realm: 'RP' }),
        findUnique: async () => ({ id: 'g', gameVersion, faction, region: 'EU', realm: 'RP' }),
        findMany: async () => [],
      },
      player: {
        upsert: async (args: any) => {
          upserts.push(args);
          return { id: 'target-player' };
        },
        deleteMany: async (args: any) => void removedPlayers.push(args.where.id),
      },
      character: {
        // Whether the name is taken on the server (by anyone).
        findFirst: async (args: any) => {
          nameQueries.push(args.where);
          return nameTaken
            ? { id: 'someone-elses', faction: 'ALLIANCE', player: { discordUserId: 'another' } }
            : null;
        },
        create: async (args: any) => {
          created.push(args.data);
          return { id: 'new-char' };
        },
        findUnique: async () => ({
          class: characterClass,
          race: characterRace,
          faction: characterFaction,
          roles: ['TANK'],
          gameVersion,
          firstName: 'Arthas',
          lastName: 'Menethil',
          guilds: [{ guildId: 'g' }],
          playerId: 'old-player',
          player: { discordUserId: 'old-user' },
        }),
        // The texts a rename rewrites (character-rename.ts): none here.
        findMany: async () => [],
        count: async () => charactersLeft,
        update: async (args: any) => void updated.push(args.data),
      },
      characterGuildMembership: {
        create: async () => undefined,
        // A main spec the new roles no longer cover is cleared (see the main spec suite below).
        updateMany: async () => undefined,
        findMany: async () => [{ guildId: 'g' }],
      },
      ...Object.fromEntries(
        [
          'characterOfficerNote',
          'scheduledTask',
          'guildPlugin',
          'signupEvent',
          'signupEntry',
          'signupAssignment',
        ].map((model) => [model, { findMany: async () => [] }]),
      ),
      // The transaction is the client itself here.
      $transaction(fn: (tx: unknown) => Promise<unknown>) {
        transactions++;
        return fn(this);
      },
    } as unknown as PrismaService;
    service = new CharactersService(
      prisma,
      { publish: () => undefined } as unknown as RealtimeService,
      {} as DiscordOAuthService,
    );
  });

  describe('adding', () => {
    it('stores a character with a last name in Forever', async () => {
      assert.equal(await service.add(owner, newCharacter), 'created');
      assert.equal(created[0].lastName, 'Menethil');
    });

    it('refuses a name another player’s character has on the server, before registering the player', async () => {
      nameTaken = true;
      assert.equal(await service.addToGuild('g', 'someone-else', newCharacter), 'duplicate');
      assert.deepEqual(nameQueries, [
        {
          gameVersion: 'Forever',
          region: 'EU',
          realm: 'RP',
          firstName: 'Arthas',
          lastName: 'Menethil',
        },
      ]);
      // No player left behind for a refused name.
      assert.deepEqual(upserts, []);
      assert.deepEqual(created, []);
    });

    it('rejects a character without a last name in Forever, and stores nothing', async () => {
      assert.equal(
        await service.add(owner, { ...newCharacter, lastName: '' }),
        'last-name-required',
      );
      assert.equal(created.length, 0);
    });

    it('rejects a class the game version does not have, and stores nothing', async () => {
      assert.equal(await service.add(owner, { ...newCharacter, class: 'Bard' }), 'unknown-class');
      assert.equal(
        await service.addToGuild('g', 'u', { ...newCharacter, class: 'Bard' }),
        'unknown-class',
      );
      assert.equal(created.length, 0);
    });

    it('accepts any class for a game version we know nothing about', async () => {
      gameVersion = 'Other';
      assert.equal(await service.add(owner, { ...newCharacter, class: 'Bard' }), 'created');
    });

    it('rejects roles the class cannot play in the game version, and accepts the ones it can', async () => {
      // A Paladin can be Protection (Tank), Holy (Healer) or Retribution (Melee DPS), not a Ranged DPS.
      assert.equal(
        await service.add(owner, { ...newCharacter, roles: ['RANGED_DPS'] }),
        'role-not-for-class',
      );
      assert.equal(
        await service.add(owner, { ...newCharacter, roles: ['TANK', 'RANGED_DPS'] }),
        'role-not-for-class',
      );
      assert.equal(created.length, 0);
      assert.equal(
        await service.add(owner, { ...newCharacter, roles: ['HEALER', 'MELEE_DPS'] }),
        'created',
      );
    });

    it('does not restrict roles for a game version we know nothing about', async () => {
      gameVersion = 'Other';
      assert.equal(await service.add(owner, { ...newCharacter, roles: ['RANGED_DPS'] }), 'created');
    });

    it('rejects a race the guild’s faction does not have, and stores nothing', async () => {
      // Orc is a Horde race; this guild is Alliance.
      assert.equal(await service.add(owner, { ...newCharacter, race: 'Orc' }), 'unknown-race');
      assert.equal(created.length, 0);
    });

    it('rejects a race that cannot be the chosen class, and accepts one that can', async () => {
      // A Gnome (Alliance) can be Mage, Rogue, Warlock, Warrior or Priest, not a Paladin.
      assert.equal(
        await service.add(owner, { ...newCharacter, race: 'Gnome' }),
        'race-not-for-class',
      );
      assert.equal(created.length, 0);
      assert.equal(
        await service.add(owner, { ...newCharacter, race: 'Gnome', class: 'Warrior' }),
        'created',
      );
    });

    it('does not check an empty race (a CHECK on the table refuses it; this is just a fallback)', async () => {
      assert.equal(await service.add(owner, { ...newCharacter, race: '' }), 'created');
      assert.equal(created[0].race, '');
    });

    it('does not restrict the race for a game version we know nothing about', async () => {
      gameVersion = 'Other';
      assert.equal(await service.add(owner, { ...newCharacter, race: 'Orc' }), 'created');
    });

    it('applies to characters added from the backoffice too', async () => {
      assert.equal(
        await service.addToGuild('g', 'u', { ...newCharacter, lastName: '' }),
        'last-name-required',
      );
    });

    it('allows no last name for game versions that do not require one', async () => {
      gameVersion = 'Other';
      assert.equal(await service.add(owner, { ...newCharacter, lastName: '' }), 'created');
      assert.equal(created[0].lastName, '');
    });
  });

  describe('renaming', () => {
    it('checks the roles when they change, against the character’s class', async () => {
      await assert.rejects(
        service.update('c', { roles: ['RANGED_DPS'] }),
        /A Paladin in Forever can be Tank, Healer, Melee DPS, not Ranged DPS/,
      );
      await service.update('c', { roles: ['HEALER'] });
      assert.deepEqual(updated.at(-1).roles, ['HEALER']);
    });

    it('checks the current roles when the class changes, and the new roles with the new class', async () => {
      // The character is a Paladin Tank: as a Mage (Ranged DPS only) that Tank role no longer fits.
      await assert.rejects(
        service.update('c', { class: 'Mage' }),
        /A Mage in Forever can be Ranged DPS, not Tank/,
      );
      await service.update('c', { class: 'Mage', roles: ['RANGED_DPS'] });
      assert.equal(updated.at(-1).class, 'Mage');
    });

    it('checks the current class when the race changes, and a new class with the new race', async () => {
      characterRace = 'Human';
      // Human can be Paladin but not Mage; Gnome (set below) can be Mage.
      await assert.rejects(
        service.update('c', { race: 'Gnome' }),
        /A Gnome in Forever can be Mage, Rogue, Warlock, Warrior, Priest, not Paladin/,
      );
      await service.update('c', { race: 'Gnome', class: 'Mage', roles: ['RANGED_DPS'] });
      assert.equal(updated.at(-1).race, 'Gnome');
    });

    it('rejects a race the character’s (stored) faction does not have, even one of another faction, unless the faction changes too', async () => {
      await assert.rejects(
        service.update('c', { race: 'Bard' }),
        /Forever has no Bard race for that faction/,
      );
      // Orc is a Horde race; this character's stored faction is Alliance.
      await assert.rejects(
        service.update('c', { race: 'Orc' }),
        /Forever has no Orc race for that faction/,
      );
      // A deliberate faction change alongside it lets it through.
      await service.update('c', { race: 'Orc', faction: 'HORDE', class: 'Warrior' });
      assert.deepEqual(updated.at(-1), { race: 'Orc', faction: 'HORDE', class: 'Warrior' });
    });

    it('takes Skyborne to the other side only with the race of that side', async () => {
      characterRace = 'High Order Skyborne'; // Alliance's Skyborne; Horde's are Windshaper.
      characterClass = 'Warrior';
      await assert.rejects(
        service.update('c', { faction: 'HORDE' }),
        /Forever has no High Order Skyborne race for that faction/,
      );
      await service.update('c', { faction: 'HORDE', race: 'Windshaper Skyborne' });
      assert.deepEqual(updated.at(-1), { faction: 'HORDE', race: 'Windshaper Skyborne' });
    });

    it('rejects a faction change when the current race does not exist on the other side', async () => {
      characterRace = 'Human'; // Alliance-only; this character's faction is already Alliance.
      await assert.rejects(
        service.update('c', { faction: 'HORDE' }),
        /Forever has no Human race for that faction/,
      );
    });

    describe('moving a character to another Discord user', () => {
      const names = { username: 'them', displayName: 'Them' };

      it('points the character at the other user’s (global) player, creating it with their names', async () => {
        await service.update('c', { level: 60 }, { discordUserId: 'new-user', names });
        assert.deepEqual(upserts[0].where, { discordUserId: 'new-user' });
        assert.deepEqual(upserts[0].create, {
          discordUserId: 'new-user',
          discordUsername: 'them',
          discordDisplayName: 'Them',
        });
        assert.deepEqual(updated.at(-1), { level: 60, playerId: 'target-player' });
      });

      it('removes the previous player when it is left with no characters, and only then', async () => {
        charactersLeft = 0;
        await service.update('c', {}, { discordUserId: 'new-user', names });
        assert.deepEqual(removedPlayers, ['old-player']);
        removedPlayers.length = 0;
        charactersLeft = 2;
        await service.update('c', {}, { discordUserId: 'new-user', names });
        assert.deepEqual(removedPlayers, []);
      });

      it('does nothing about the owner when it is the same user', async () => {
        await service.update('c', { level: 60 }, { discordUserId: 'old-user', names });
        assert.deepEqual(updated.at(-1), { level: 60 });
        assert.deepEqual([upserts, removedPlayers], [[], []]);
      });
    });

    describe('verifying it on Battle.net', () => {
      const names = { username: 'them', displayName: 'Them' };

      it('marks it verified and moves it to whoever proved it, dropping an emptied player', async () => {
        charactersLeft = 0;
        const before = Date.now();
        assert.deepEqual(await service.verify('c', { discordUserId: 'new-user', names }), {
          moved: true,
        });
        assert.deepEqual(upserts[0].where, { discordUserId: 'new-user' });
        const { verifiedAt, ...rest } = updated.at(-1);
        assert.ok(verifiedAt instanceof Date && verifiedAt.getTime() >= before);
        assert.deepEqual(rest, { playerId: 'target-player' });
        assert.deepEqual(removedPlayers, ['old-player']);
      });

      it('only marks it verified when it already is the player’s', async () => {
        assert.deepEqual(await service.verify('c', { discordUserId: 'old-user', names }), {
          moved: false,
        });
        assert.deepEqual(Object.keys(updated.at(-1)), ['verifiedAt']);
        assert.deepEqual([upserts, removedPlayers], [[], []]);
      });
    });

    it('lets a rename keep a last name', async () => {
      await service.update('c', { firstName: 'Arthas', lastName: 'Menethil' });
      assert.equal(updated.length, 1);
      assert.equal(transactions, 0, 'the same name: nothing to rewrite');
    });

    it('renames it in a transaction that rewrites the old name where it was written', async () => {
      await service.update('c', { firstName: 'Cassian', lastName: 'Sanctiel' });
      assert.deepEqual(updated, [{ firstName: 'Cassian', lastName: 'Sanctiel' }]);
      assert.equal(transactions, 1);
    });

    it('rejects a rename that removes the last name in Forever', async () => {
      await assert.rejects(
        service.update('c', { firstName: 'Arthas', lastName: '' }),
        BadRequestException,
      );
      assert.equal(updated.length, 0);
    });

    it('does not look at the name when other fields change', async () => {
      await service.update('c', { level: 60 });
      assert.equal(updated.length, 1);
    });
  });
});

describe('CharactersService, a character in more than one guild', () => {
  let guild: { gameVersion: string; faction: string; region: string; realm: string } | null;
  let characters: Record<
    string,
    {
      gameVersion: string;
      region: string;
      realm: string;
      race: string;
      faction: string;
      playerId: string;
      discordUserId: string;
    }
  >;
  let memberships: { characterId: string; guildId: string }[];
  let removedMemberships: { characterId: string; guildId: string }[];
  let characterDeletes: unknown[];
  let players: Record<string, { id: string }>;
  let published: string[];
  let service: CharactersService;

  beforeEach(() => {
    guild = { gameVersion: 'Forever', faction: 'ALLIANCE', region: 'EU', realm: 'RP' };
    characters = {
      c1: {
        gameVersion: 'Forever',
        region: 'EU',
        realm: 'RP',
        race: 'Human',
        faction: 'ALLIANCE',
        playerId: 'p1',
        discordUserId: 'u1',
      },
    };
    memberships = [];
    removedMemberships = [];
    characterDeletes = [];
    players = { u1: { id: 'p1' } };
    published = [];
    const prisma = {
      guild: { findUnique: async () => guild },
      player: { findUnique: async (args: any) => players[args.where.discordUserId] ?? null },
      character: {
        // Removing from a roster deletes an unclaimed character left on none (recorded here).
        deleteMany: async (args: any) => {
          characterDeletes.push(args.where);
          return { count: 0 };
        },
        findUnique: async (args: any) => {
          const c = characters[args.where.id];
          return c ? { ...c, player: { discordUserId: c.discordUserId } } : null;
        },
        findMany: async (args: any) =>
          Object.entries(characters)
            .filter(
              ([id, c]) =>
                c.playerId === args.where.playerId &&
                c.gameVersion === args.where.gameVersion &&
                c.region === args.where.region &&
                c.realm === args.where.realm &&
                c.faction === args.where.faction &&
                !memberships.some(
                  (m) => m.characterId === id && m.guildId === args.where.guilds.none.guildId,
                ),
            )
            .map(([id, c]) => ({
              id,
              firstName: 'Zed',
              lastName: '',
              class: 'Warrior',
              race: c.race,
              faction: c.faction,
              roles: ['TANK'],
              isMain: false,
              level: 60,
            })),
      },
      characterGuildMembership: {
        create: async (args: any) => {
          if (
            memberships.some(
              (m) => m.characterId === args.data.characterId && m.guildId === args.data.guildId,
            )
          ) {
            throw new Prisma.PrismaClientKnownRequestError('dup', {
              code: 'P2002',
              clientVersion: 'x',
            });
          }
          memberships.push(args.data);
        },
        deleteMany: async (args: any) => {
          const before = memberships.length;
          memberships = memberships.filter(
            (m) => !(m.characterId === args.where.characterId && m.guildId === args.where.guildId),
          );
          removedMemberships.push(args.where);
          return { count: before - memberships.length };
        },
      },
    } as unknown as PrismaService;
    service = new CharactersService(
      prisma,
      { publish: (guildId: string) => void published.push(guildId) } as unknown as RealtimeService,
      {} as DiscordOAuthService,
    );
  });

  describe('migrating an existing character into another guild', () => {
    it('adds a membership, not a new character, when the server and faction match', async () => {
      assert.equal(await service.migrate('g2', 'c1', 'u1', false), 'migrated');
      assert.deepEqual(memberships, [{ characterId: 'c1', guildId: 'g2' }]);
      assert.deepEqual(published, ['g2']);
    });

    it('refuses someone else’s character unless the caller may act for anyone', async () => {
      assert.equal(await service.migrate('g2', 'c1', 'someone-else', false), 'forbidden');
      assert.equal(await service.migrate('g2', 'c1', 'someone-else', true), 'migrated');
    });

    it('refuses a character on a different server', async () => {
      characters.c1.realm = 'PVE';
      assert.equal(await service.migrate('g2', 'c1', 'u1', false), 'wrong-server');
    });

    it('refuses a character whose (stored) faction does not match the guild', async () => {
      characters.c1.faction = 'HORDE'; // this guild is Alliance.
      assert.equal(await service.migrate('g2', 'c1', 'u1', false), 'wrong-faction');
    });

    it('does not derive the faction from the race: only the stored faction decides', async () => {
      characters.c1.race = 'Human';
      characters.c1.faction = 'HORDE'; // this guild is Alliance: refused despite an Alliance race.
      assert.equal(await service.migrate('g2', 'c1', 'u1', false), 'wrong-faction');
      characters.c1.faction = 'ALLIANCE';
      assert.equal(await service.migrate('g2', 'c1', 'u1', false), 'migrated');
    });

    it('is "already-member" when it is already in that guild', async () => {
      memberships.push({ characterId: 'c1', guildId: 'g2' });
      assert.equal(await service.migrate('g2', 'c1', 'u1', false), 'already-member');
    });

    it('is "not-found" for an unknown character or guild', async () => {
      assert.equal(await service.migrate('g2', 'nope', 'u1', false), 'not-found');
      guild = null;
      assert.equal(await service.migrate('g2', 'c1', 'u1', false), 'no-guild');
    });
  });

  describe('listing migration candidates', () => {
    it('offers a matching character that is not already in the guild', async () => {
      const candidates = await service.migrateCandidates('g2', 'u1');
      assert.deepEqual(
        candidates.map((c) => c.id),
        ['c1'],
      );
    });

    it('leaves out a character already in the guild', async () => {
      memberships.push({ characterId: 'c1', guildId: 'g2' });
      assert.deepEqual(await service.migrateCandidates('g2', 'u1'), []);
    });

    it('leaves out a character whose (stored) faction does not match', async () => {
      characters.c1.faction = 'HORDE';
      assert.deepEqual(await service.migrateCandidates('g2', 'u1'), []);
    });

    it('is empty for a player or guild we do not know', async () => {
      assert.deepEqual(await service.migrateCandidates('g2', 'nobody'), []);
      guild = null;
      assert.deepEqual(await service.migrateCandidates('g2', 'u1'), []);
    });
  });

  describe('removing a character from one guild', () => {
    it('deletes the membership, not the character (only an unclaimed one left on no roster)', async () => {
      memberships.push({ characterId: 'c1', guildId: 'g2' });
      assert.equal(await service.removeFromGuild('g2', 'c1'), 'removed');
      assert.deepEqual(memberships, []);
      // An unclaimed character on no roster is deleted, so its name is free; a claimed one stays.
      assert.deepEqual(characterDeletes, [{ id: 'c1', playerId: null, guilds: { none: {} } }]);
    });

    it('is "not-found" when it was not a member', async () => {
      assert.equal(await service.removeFromGuild('g2', 'c1'), 'not-found');
    });
  });
});

describe('CharactersService, unclaimed characters', () => {
  const guild = { id: 'g', gameVersion: 'Forever', faction: 'ALLIANCE', region: 'EU', realm: 'RP' };
  const arthas = {
    firstName: 'Arthas',
    lastName: 'Menethil',
    class: 'Paladin',
    race: 'Human',
    roles: ['TANK' as const],
    level: 20,
  };
  let taken: { id: string; faction: string; player: { discordUserId: string } | null } | null;
  let stillUnclaimed: boolean;
  let alreadyOnRoster: boolean;
  let created: any[];
  let upserts: any[];
  let updates: any[];
  let joined: any[];
  let rostered: { playerId: string | null } | null;
  let service: CharactersService;

  beforeEach(() => {
    taken = null;
    stillUnclaimed = true;
    alreadyOnRoster = false;
    created = [];
    upserts = [];
    updates = [];
    joined = [];
    rostered = { playerId: null };
    const prisma = {
      guild: { findUnique: async () => guild },
      player: {
        upsert: async (args: any) => {
          upserts.push(args.where.discordUserId);
          return { id: `player-${args.where.discordUserId}` };
        },
      },
      character: {
        // The name check, then (claim) the character on the guild's roster.
        findFirst: async (args: any) => (args.where.firstName ? taken : rostered),
        create: async (args: any) => {
          created.push(args.data);
          return { id: 'new' };
        },
        updateMany: async (args: any) => {
          updates.push(args);
          return { count: stillUnclaimed ? 1 : 0 };
        },
      },
      characterGuildMembership: {
        create: async (args: any) => void joined.push(args.data),
        createMany: async (args: any) => {
          if (alreadyOnRoster) return { count: 0 };
          joined.push(...args.data);
          return { count: args.data.length };
        },
        findMany: async () => [{ guildId: 'g' }],
      },
    } as unknown as PrismaService;
    service = new CharactersService(
      prisma,
      { publish: () => undefined } as unknown as RealtimeService,
      {} as DiscordOAuthService,
    );
  });

  it('adds one with no player (registering no one), on the guild’s roster', async () => {
    assert.equal(await service.addToGuild('g', null, arthas), 'created');
    assert.equal(created[0].playerId, null);
    assert.deepEqual(upserts, []);
    assert.deepEqual(joined, [{ characterId: 'new', guildId: 'g' }]);
  });

  it('adding a name an unclaimed character has claims that one, with what was filled in', async () => {
    taken = { id: 'c-unclaimed', faction: 'ALLIANCE', player: null };
    assert.equal(await service.addToGuild('g', 'u1', { ...arthas, level: 25 }), 'claimed');
    assert.deepEqual(created, []);
    assert.deepEqual(upserts, ['u1']);
    assert.deepEqual(updates[0].where, { id: 'c-unclaimed', playerId: null });
    assert.deepEqual(updates[0].data, {
      playerId: 'player-u1',
      class: 'Paladin',
      race: 'Human',
      roles: ['TANK'],
      level: 25,
    });
    assert.deepEqual(joined, [{ characterId: 'c-unclaimed', guildId: 'g' }]);
  });

  it('puts the player’s own character of that name back on the roster, as it is', async () => {
    // Taken off this roster (or on another guild's, on the same server) and added again.
    taken = { id: 'c-own', faction: 'ALLIANCE', player: { discordUserId: 'u1' } };
    assert.equal(await service.addToGuild('g', 'u1', { ...arthas, class: 'Warrior' }), 'joined');
    assert.deepEqual(created, []);
    assert.deepEqual(upserts, []);
    assert.deepEqual(updates, []);
    assert.deepEqual(joined, [{ characterId: 'c-own', guildId: 'g' }]);
  });

  it('lets an Officer put another player’s character on the roster, still theirs', async () => {
    taken = { id: 'c-theirs', faction: 'ALLIANCE', player: { discordUserId: 'someone' } };
    assert.equal(await service.addToGuild('g', 'u1', arthas, undefined, true), 'joined');
    assert.equal(await service.addToGuild('g', null, arthas, undefined, true), 'joined');
    assert.deepEqual(upserts, []);
    assert.deepEqual(updates, []);
    assert.deepEqual(joined, [
      { characterId: 'c-theirs', guildId: 'g' },
      { characterId: 'c-theirs', guildId: 'g' },
    ]);
  });

  it('puts an unclaimed one added unclaimed again on the roster, still no one’s', async () => {
    taken = { id: 'c', faction: 'ALLIANCE', player: null };
    assert.equal(await service.addToGuild('g', null, arthas, undefined, true), 'joined');
    assert.deepEqual(updates, []);
    assert.deepEqual(joined, [{ characterId: 'c', guildId: 'g' }]);
  });

  it('says when the character of that name is already on the roster', async () => {
    taken = { id: 'c', faction: 'ALLIANCE', player: { discordUserId: 'u1' } };
    alreadyOnRoster = true;
    assert.equal(await service.addToGuild('g', 'u1', arthas), 'already-member');
  });

  it('refuses another player’s name for a member, the other faction’s, or one claimed meanwhile', async () => {
    taken = { id: 'c', faction: 'ALLIANCE', player: { discordUserId: 'someone' } };
    assert.equal(await service.addToGuild('g', 'u1', arthas), 'duplicate');
    taken = { id: 'c', faction: 'HORDE', player: null };
    assert.equal(await service.addToGuild('g', 'u1', arthas), 'wrong-faction');
    taken = { id: 'c', faction: 'HORDE', player: { discordUserId: 'u1' } };
    assert.equal(await service.addToGuild('g', 'u1', arthas, undefined, true), 'wrong-faction');
    taken = { id: 'c', faction: 'ALLIANCE', player: null };
    stillUnclaimed = false;
    assert.equal(await service.addToGuild('g', 'u1', arthas), 'duplicate');
    assert.deepEqual(created, []);
    assert.deepEqual(joined, []);
  });

  it('claims an unclaimed character of the guild’s roster for the member', async () => {
    assert.equal(await service.claim('g', 'c1', 'u1', { username: 'me' }), 'claimed');
    assert.deepEqual(upserts, ['u1']);
    assert.deepEqual(updates[0], {
      where: { id: 'c1', playerId: null },
      data: { playerId: 'player-u1' },
    });
  });

  it('does not claim one someone plays, one claimed meanwhile, or one not on the roster', async () => {
    rostered = { playerId: 'someone' };
    assert.equal(await service.claim('g', 'c1', 'u1'), 'already-claimed');
    rostered = { playerId: null };
    stillUnclaimed = false;
    assert.equal(await service.claim('g', 'c1', 'u1'), 'already-claimed');
    rostered = null;
    assert.equal(await service.claim('g', 'c1', 'u1'), 'not-found');
  });
});

describe('CharactersService main spec and the roles a guild plays it as', () => {
  /**
   * A fake holding one character: `roles` are its own, `inGuild` the ones guild 'g' gave it
   * (left out: none, so the guild reads the character's own).
   */
  const serviceFor = (
    character: { roles: string[]; inGuild?: string[] } | null,
    membershipsFound = 1,
  ) => {
    const updates: any[] = [];
    const prisma = {
      character: {
        findFirst: async () =>
          character && { roles: character.roles, guilds: [{ roles: character.inGuild ?? [] }] },
        findUnique: async () => ({
          class: 'Paladin',
          race: 'Human',
          faction: 'ALLIANCE',
          roles: character?.roles ?? [],
          gameVersion: 'Forever',
          firstName: 'Arthas',
          lastName: 'Menethil',
          guilds: [{ guildId: 'g' }],
          playerId: 'p',
          player: { discordUserId: 'u' },
        }),
        update: async () => undefined,
        findMany: async () => [],
      },
      characterGuildMembership: {
        updateMany: async (args: any) => {
          updates.push(args);
          return { count: membershipsFound };
        },
        findMany: async () => [{ guildId: 'g' }],
      },
      ...Object.fromEntries(
        [
          'characterOfficerNote',
          'scheduledTask',
          'guildPlugin',
          'signupEvent',
          'signupEntry',
          'signupAssignment',
        ].map((model) => [model, { findMany: async () => [] }]),
      ),
    } as unknown as PrismaService;
    const service = new CharactersService(
      prisma,
      { publish: () => undefined } as unknown as RealtimeService,
      {} as DiscordOAuthService,
    );
    return { service, updates };
  };

  it('sets it on this guild’s membership only', async () => {
    const { service, updates } = serviceFor({ roles: ['TANK', 'MELEE_DPS'] });
    assert.equal(await service.setMainSpec('g', 'c1', 'MELEE_DPS'), 'set');
    assert.deepEqual(updates, [
      { where: { characterId: 'c1', guildId: 'g' }, data: { mainSpec: 'MELEE_DPS' } },
    ]);
  });

  it('judges it by the roles this guild gave it, not the character’s own', async () => {
    const { service, updates } = serviceFor({ roles: ['TANK', 'HEALER'], inGuild: ['HEALER'] });
    assert.equal(await service.setMainSpec('g', 'c1', 'HEALER'), 'set');
    assert.deepEqual(updates[0].data, { mainSpec: 'HEALER' });
    // TANK is one of the character's own roles, but not one it plays in this guild.
    const refused = serviceFor({ roles: ['TANK', 'HEALER'], inGuild: ['HEALER'] });
    assert.equal(await refused.service.setMainSpec('g', 'c1', 'TANK'), 'not-a-role');
    assert.deepEqual(refused.updates, []);
  });

  it('clears it with null', async () => {
    const { service, updates } = serviceFor({ roles: ['TANK'] });
    assert.equal(await service.setMainSpec('g', 'c1', null), 'set');
    assert.deepEqual(updates[0].data, { mainSpec: null });
  });

  it('refuses a spec the character does not play, and writes nothing', async () => {
    const { service, updates } = serviceFor({ roles: ['TANK'] });
    assert.equal(await service.setMainSpec('g', 'c1', 'HEALER'), 'not-a-role');
    assert.deepEqual(updates, []);
  });

  it('is not-found when the character is not on that guild’s roster', async () => {
    const { service, updates } = serviceFor(null);
    assert.equal(await service.setMainSpec('g', 'c1', 'TANK'), 'not-found');
    assert.deepEqual(updates, []);
  });

  it('clears a main spec the new roles no longer cover, in the guilds that follow them', async () => {
    const { service, updates } = serviceFor({ roles: ['TANK'] });
    await service.update('c1', { roles: ['HEALER'] });
    // Only the memberships with no roles of their own: a guild that set its own keeps both.
    assert.deepEqual(updates, [
      {
        where: { characterId: 'c1', roles: { isEmpty: true }, mainSpec: { notIn: ['HEALER'] } },
        data: { mainSpec: null },
      },
    ]);
  });

  it('writes the roles a guild plays it as on that guild’s membership', async () => {
    const { service, updates } = serviceFor({ roles: ['TANK', 'HEALER'] });
    assert.equal(await service.setGuildRoles('g', 'c1', ['HEALER']), 'set');
    assert.deepEqual(updates, [
      { where: { characterId: 'c1', guildId: 'g' }, data: { roles: ['HEALER'] } },
      {
        where: { characterId: 'c1', guildId: 'g', mainSpec: { notIn: ['HEALER'] } },
        data: { mainSpec: null },
      },
    ]);
  });

  it('is not-found when the character is not on that guild’s roster', async () => {
    const { service, updates } = serviceFor({ roles: ['TANK'] }, 0);
    assert.equal(await service.setGuildRoles('g', 'c1', ['TANK']), 'not-found');
    // Only the write that found nothing; no main spec is touched.
    assert.equal(updates.length, 1);
  });

  it('leaves the memberships alone when the roles are not part of the change', async () => {
    const { service, updates } = serviceFor({ roles: ['TANK'] });
    await service.update('c1', { level: 60 });
    assert.deepEqual(updates, []);
  });
});

describe('CharactersService, renaming a character to the name another one has', () => {
  type Row = {
    id: string;
    gameVersion: string;
    region: string;
    realm: string;
    faction: string;
    firstName: string;
    lastName: string;
    roles: string[];
    playerId: string | null;
    bio: string;
    bioVisible: boolean;
  };
  const character = (id: string, lastName: string, more: Partial<Row> = {}): Row => ({
    id,
    gameVersion: 'Forever',
    region: 'EU',
    realm: 'RP',
    faction: 'ALLIANCE',
    firstName: 'Envi',
    lastName,
    roles: ['RANGED_DPS'],
    playerId: 'p1',
    bio: '',
    bioVisible: false,
    ...more,
  });
  let characters: Record<string, Row>;
  let memberships: {
    characterId: string;
    guildId: string;
    roles: string[];
    mainSpec: string | null;
  }[];
  let attributes: { attributeId: string; characterId: string }[];
  let notes: { id: string; guildId: string; characterId: string; markdown: string }[];
  let noteImages: { id: string; noteId: string }[];
  let signups: { id: string; characterId: string }[];
  let applications: { id: string; characterId: string }[];
  let logEntries: { id: string; characterId: string }[];
  let professions: { characterId: string; name: string }[];
  let images: { id: string; characterId: string }[];
  let removedPlayers: string[];
  let published: string[];
  let namesakeQueries: unknown[];
  let service: CharactersService;

  /** `updateMany` over rows by `where` (characterId and an optional `name`/`key` notIn), as Prisma. */
  const moveRows =
    <T extends { characterId: string }>(rows: () => T[], field?: 'name' | 'key') =>
    async (args: any) => {
      let count = 0;
      for (const row of rows()) {
        if (row.characterId !== args.where.characterId) continue;
        if (field && args.where[field]?.notIn?.includes((row as any)[field])) continue;
        Object.assign(row, args.data);
        count++;
      }
      return { count };
    };

  beforeEach(() => {
    characters = {
      a: character('a', 'Fluxsproket'),
      b: character('b', 'Fluxsprocket'),
    };
    memberships = [{ characterId: 'a', guildId: 'g', roles: [], mainSpec: 'RANGED_DPS' }];
    attributes = [{ attributeId: 'main', characterId: 'a' }];
    notes = [{ id: 'n-a', guildId: 'g', characterId: 'a', markdown: 'Swaps to tank' }];
    noteImages = [{ id: 'i1', noteId: 'n-a' }];
    signups = [{ id: 's1', characterId: 'a' }];
    applications = [{ id: 'app-1', characterId: 'a' }];
    logEntries = [{ id: 'log-1', characterId: 'a' }];
    professions = [
      { characterId: 'a', name: 'Tailoring' },
      { characterId: 'a', name: 'Enchanting' },
      { characterId: 'b', name: 'Enchanting' },
    ];
    images = [];
    removedPlayers = [];
    published = [];
    namesakeQueries = [];
    const empty = { findMany: async () => [], update: async () => undefined };
    const prisma: any = {
      character: {
        findUnique: async (args: any) => {
          const row = characters[args.where.id];
          return row && { ...row, guilds: memberships.filter((m) => m.characterId === row.id) };
        },
        findFirst: async (args: any) => {
          namesakeQueries.push(args.where);
          return { id: 'b', player: null };
        },
        // The bios rewriteMentions reads: none mention the name here.
        findMany: async () => [],
        update: async (args: any) => void Object.assign(characters[args.where.id], args.data),
        delete: async (args: any) => {
          const { id } = args.where;
          delete characters[id];
          // The cascade: whatever still points at it goes.
          memberships = memberships.filter((m) => m.characterId !== id);
          attributes = attributes.filter((a) => a.characterId !== id);
          notes = notes.filter((n) => n.characterId !== id);
          signups = signups.filter((s) => s.characterId !== id);
          professions = professions.filter((p) => p.characterId !== id);
          return { id };
        },
        count: async (args: any) =>
          Object.values(characters).filter((c) => c.playerId === args.where.playerId).length,
      },
      characterGuildMembership: {
        create: async (args: any) =>
          void memberships.push({ roles: [], mainSpec: null, ...args.data }),
        updateMany: async (args: any) => {
          for (const m of memberships) {
            if (m.characterId === args.where.characterId && m.guildId === args.where.guildId) {
              Object.assign(m, args.data);
            }
          }
        },
        findMany: async (args: any) =>
          memberships.filter((m) => m.characterId === args.where.characterId),
      },
      characterAttribute: {
        findMany: async (args: any) =>
          attributes.filter((a) => a.characterId === args.where.characterId),
        createMany: async (args: any) => {
          for (const row of args.data) {
            const has = attributes.some(
              (a) => a.attributeId === row.attributeId && a.characterId === row.characterId,
            );
            if (!has) attributes.push(row);
          }
        },
      },
      characterOfficerNote: {
        // rewriteMentions looks for the name in the guilds' notes (none here) by guild, not character.
        findMany: async (args: any) =>
          args.where.characterId
            ? notes.filter((n) => n.characterId === args.where.characterId)
            : [],
        findFirst: async (args: any) =>
          notes.find(
            (n) => n.guildId === args.where.guildId && n.characterId === args.where.characterId,
          ) ?? null,
        update: async (args: any) =>
          void Object.assign(
            notes.find((n) => n.id === args.where.id)!,
            args.data,
          ),
      },
      characterOfficerNoteImage: {
        updateMany: async (args: any) => {
          for (const image of noteImages) {
            if (image.noteId === args.where.noteId) image.noteId = args.data.noteId;
          }
        },
      },
      signupEntry: { ...empty, updateMany: moveRows(() => signups) },
      guildApplication: { updateMany: moveRows(() => applications) },
      characterLogEntry: { updateMany: moveRows(() => logEntries) },
      characterProfession: {
        findMany: async (args: any) =>
          professions.filter((p) => p.characterId === args.where.characterId),
        updateMany: moveRows(() => professions, 'name'),
      },
      professionDrop: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
      professionSnapshot: {
        findUnique: async () => null,
        updateMany: async () => ({ count: 0 }),
      },
      characterAttunement: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
      characterImage: { updateMany: moveRows(() => images) },
      player: { deleteMany: async (args: any) => void removedPlayers.push(args.where.id) },
      guild: empty,
      scheduledTask: empty,
      guildPlugin: empty,
      signupEvent: empty,
      signupAssignment: empty,
      $transaction(fn: (tx: unknown) => Promise<unknown>) {
        return fn(this);
      },
    };
    service = new CharactersService(
      prisma as PrismaService,
      { publish: (guildId: string) => void published.push(guildId) } as unknown as RealtimeService,
      {} as DiscordOAuthService,
    );
  });

  it('finds the other character with that name on the same server, not itself', async () => {
    const found = await service.findNamesake('a', { firstName: 'Envi', lastName: 'Fluxsprocket' });
    assert.deepEqual(found, { id: 'b', player: null });
    assert.deepEqual(namesakeQueries, [
      {
        gameVersion: 'Forever',
        region: 'EU',
        realm: 'RP',
        firstName: 'Envi',
        lastName: 'Fluxsprocket',
        id: { not: 'a' },
      },
    ]);
  });

  it('moves everything of the misspelt one to it, then deletes the misspelt one', async () => {
    assert.equal(await service.mergeInto('a', 'b'), 'merged');
    assert.deepEqual(Object.keys(characters), ['b']);
    // Its place on the roster, with the roles and main spec it had there (one of the other's roles).
    assert.deepEqual(memberships, [
      { characterId: 'b', guildId: 'g', roles: [], mainSpec: 'RANGED_DPS' },
    ]);
    assert.deepEqual(attributes, [{ attributeId: 'main', characterId: 'b' }]);
    assert.deepEqual(notes, [
      { id: 'n-a', guildId: 'g', characterId: 'b', markdown: 'Swaps to tank' },
    ]);
    assert.deepEqual(signups, [{ id: 's1', characterId: 'b' }]);
    assert.deepEqual(applications, [{ id: 'app-1', characterId: 'b' }]);
    assert.deepEqual(logEntries, [{ id: 'log-1', characterId: 'b' }]);
    // The professions the other has no record of; its own Enchanting stays as it was.
    assert.deepEqual(professions, [
      { characterId: 'b', name: 'Tailoring' },
      { characterId: 'b', name: 'Enchanting' },
    ]);
    // The same player still has a character: kept.
    assert.deepEqual(removedPlayers, []);
    assert.deepEqual(published, ['g']);
  });

  it('keeps the other’s own place, fields and note, adding to them', async () => {
    characters.b = character('b', 'Fluxsprocket', { roles: ['HEALER'], playerId: null });
    memberships.push({ characterId: 'b', guildId: 'g', roles: [], mainSpec: null });
    attributes.push({ attributeId: 'main', characterId: 'b' });
    notes.push({ id: 'n-b', guildId: 'g', characterId: 'b', markdown: 'Raids on Fridays' });
    characters.a.bio = 'A gnome.';
    images.push({ id: 'bio-1', characterId: 'a' });
    assert.equal(await service.mergeInto('a', 'b'), 'merged');
    // It does not play the misspelt one's main spec: none.
    assert.deepEqual(memberships, [{ characterId: 'b', guildId: 'g', roles: [], mainSpec: null }]);
    assert.deepEqual(attributes, [{ attributeId: 'main', characterId: 'b' }]);
    assert.deepEqual(notes, [
      { id: 'n-b', guildId: 'g', characterId: 'b', markdown: 'Raids on Fridays\n\nSwaps to tank' },
    ]);
    assert.deepEqual(noteImages, [{ id: 'i1', noteId: 'n-b' }]);
    // Unclaimed, it takes the misspelt one's player; with no bio, its bio and the bio's images.
    assert.equal(characters.b.playerId, 'p1');
    assert.deepEqual(characters.b.roles, ['HEALER']);
    assert.equal(characters.b.bio, 'A gnome.');
    assert.deepEqual(images, [{ id: 'bio-1', characterId: 'b' }]);
  });

  it('removes the misspelt one’s player when it was their only character', async () => {
    characters.b.playerId = 'p2';
    assert.equal(await service.mergeInto('a', 'b'), 'merged');
    assert.equal(characters.b.playerId, 'p2');
    assert.deepEqual(removedPlayers, ['p1']);
  });

  it('refuses the other faction’s or another server’s, and leaves both as they were', async () => {
    characters.b.faction = 'HORDE';
    assert.equal(await service.mergeInto('a', 'b'), 'wrong-faction');
    characters.b.faction = 'ALLIANCE';
    characters.b.realm = 'PvP';
    assert.equal(await service.mergeInto('a', 'b'), 'wrong-server');
    assert.equal(await service.mergeInto('a', 'a'), 'not-found');
    assert.equal(await service.mergeInto('a', 'nope'), 'not-found');
    assert.deepEqual(Object.keys(characters), ['a', 'b']);
    assert.deepEqual(signups, [{ id: 's1', characterId: 'a' }]);
  });
});

describe('CharactersService, the roster a guild reads', () => {
  /** A fake over one guild's characters, each with the membership that guild has for it. */
  const serviceFor = (characters: unknown[]) => {
    let asked: any;
    const prisma = {
      character: {
        findMany: async (args: any) => {
          asked = args;
          return characters;
        },
      },
    } as unknown as PrismaService;
    const service = new CharactersService(
      prisma,
      { publish: () => undefined } as unknown as RealtimeService,
      {} as DiscordOAuthService,
    );
    return { service, asked: () => asked };
  };

  const row = (firstName: string, roles: string[], guilds: unknown[]) => ({
    id: firstName.toLowerCase(),
    firstName,
    lastName: '',
    class: 'Druid',
    race: 'Night Elf',
    faction: 'ALLIANCE',
    roles,
    level: 60,
    verifiedAt: null,
    attributes: [],
    guilds,
    player: null,
  });

  it('asks only for this guild’s membership, with the roles and main spec it holds', async () => {
    const { service, asked } = serviceFor([]);
    await service.findRoster('g1');
    assert.deepEqual(asked().select.guilds, {
      where: { guildId: 'g1' },
      select: { roles: true, mainSpec: true },
    });
  });

  it('gives the roles this guild plays each character as, the character’s own where it gave none', async () => {
    const { service } = serviceFor([
      // This guild plays the druid as a healer; another guild's tank is none of its business.
      row('Aela', ['TANK', 'HEALER'], [{ roles: ['HEALER'], mainSpec: 'HEALER' }]),
      // This guild has never said: what the character itself plays.
      row('Brann', ['TANK', 'HEALER'], [{ roles: [], mainSpec: 'TANK' }]),
    ]);
    const roster = await service.findRoster('g1');
    assert.deepEqual(
      roster.map(({ firstName, roles, mainSpec }) => ({ firstName, roles, mainSpec })),
      [
        { firstName: 'Aela', roles: ['HEALER'], mainSpec: 'HEALER' },
        { firstName: 'Brann', roles: ['TANK', 'HEALER'], mainSpec: 'TANK' },
      ],
    );
  });

  it('reads no main spec the roles it plays here do not cover', async () => {
    const { service } = serviceFor([
      // A tank elsewhere, but this guild plays it as a healer only: no main spec here.
      row('Aela', ['TANK', 'HEALER'], [{ roles: ['HEALER', 'MELEE_DPS'], mainSpec: 'TANK' }]),
    ]);
    const roster = await service.findRoster('g1');
    assert.equal(roster[0].mainSpec, null);
  });
});
