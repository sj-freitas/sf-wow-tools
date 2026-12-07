import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { PrismaService } from '../database/prisma.service';
import { CharacterBioService, MAX_BIO_LENGTH } from './character-bio.service';

const OWNER = 'owner-1';
const OTHER = 'other-1';

describe('CharacterBioService', () => {
  let gameVersion: string;
  let region: string;
  let realm: string;
  let character: {
    id: string;
    firstName: string;
    lastName: string;
    class: string;
    race: string;
    level: number;
    roles: ('TANK' | 'HEALER')[];
    bio: string;
    bioVisible: boolean;
    verifiedAt: Date | null;
    /** Null: unclaimed, no player. */
    discordUserId: string | null;
    gameVersion: string;
    region: string;
    realm: string;
  } | null;
  let updates: Record<string, unknown>[];
  let service: CharacterBioService;

  beforeEach(() => {
    gameVersion = 'Forever';
    region = 'EU';
    realm = 'RP'; // an RP-rule-set server: bios are on.
    character = {
      id: 'c1',
      firstName: 'Merric',
      lastName: 'Stone',
      class: 'Warrior',
      race: 'Human',
      level: 60,
      roles: ['TANK'],
      bio: 'A quiet blacksmith.',
      bioVisible: false,
      verifiedAt: null,
      discordUserId: OWNER,
      gameVersion,
      region,
      realm,
    };
    updates = [];
    const prisma = {
      character: {
        findFirst: async (args: any) => {
          if (!character) return null;
          const matches =
            character.gameVersion === args.where.gameVersion &&
            character.region === args.where.region &&
            character.realm === args.where.realm &&
            character.firstName.toLowerCase() === args.where.firstName.equals.toLowerCase() &&
            character.lastName.toLowerCase() === args.where.lastName.equals.toLowerCase();
          if (!matches) return null;
          return {
            id: character.id,
            firstName: character.firstName,
            lastName: character.lastName,
            class: character.class,
            race: character.race,
            level: character.level,
            roles: character.roles,
            bio: character.bio,
            bioVisible: character.bioVisible,
            images: [],
            guilds: [
              {
                guild: {
                  name: 'Relic Hunters',
                  gameVersion,
                  region,
                  realm,
                  servers: [{ discordId: 's1', icon: 'abc', isMain: true }],
                },
              },
            ],
            player: character.discordUserId && {
              discordUserId: character.discordUserId,
              discordUsername: 'merric_s',
              discordDisplayName: 'Merric',
              characters: [
                character,
                {
                  id: 'c2',
                  firstName: 'Tilda',
                  lastName: 'Stone',
                  class: 'Priest',
                  level: 42,
                  gameVersion: 'Forever',
                  region: 'EU',
                  realm: 'RP',
                },
              ],
            },
          };
        },
        findUnique: async (args: any) => {
          if (!character || args.where.id !== character.id) return null;
          return {
            gameVersion: character.gameVersion,
            region: character.region,
            realm: character.realm,
            player: { discordUserId: character.discordUserId },
          };
        },
        findMany: async (args: any) => {
          if (!character) return [];
          // A server's (listOwn), or all of the player's (listAllOwn: no server in the query).
          const onServer =
            args.where.gameVersion === undefined ||
            (character.gameVersion === args.where.gameVersion &&
              character.region === args.where.region &&
              character.realm === args.where.realm);
          const matches = onServer && character.discordUserId === args.where.player.discordUserId;
          if (!matches) return [];
          return [
            {
              ...character,
              guilds: [
                {
                  guild: { name: 'Relic Hunters', gameVersion, region, realm },
                },
              ],
            },
          ];
        },
        update: async (args: any) => {
          updates.push(args.data);
          if (character) Object.assign(character, args.data);
          return {};
        },
      },
    } as unknown as PrismaService;
    service = new CharacterBioService(prisma);
  });

  describe('finding a character’s page', () => {
    // The page's character; who plays it and their other characters have their own test.
    const page = (result: Awaited<ReturnType<CharacterBioService['findProfile']>>) => {
      if (result === 'not-found') return result;
      const rest: Partial<typeof result> = { ...result };
      delete rest.player;
      delete rest.otherCharacters;
      delete rest.guilds;
      delete rest.verified;
      return rest;
    };
    const base = {
      characterId: 'c1',
      name: 'Merric Stone',
      class: 'Warrior',
      race: 'Human',
      level: 60,
      roles: ['Tank'],
      armoryLink: 'https://worldofwarcraft.blizzard.com/forever/eu/armory/character/merric-stone',
      bioSupported: true,
    };

    it('finds a character by server and Name-Lastname, splitting on the first dash', async () => {
      const result = await service.findProfile('forever', 'eu', 'rp', 'Merric-Stone', OTHER);
      assert.deepEqual(page(result), {
        ...base,
        isOwner: false,
        bioVisible: false,
        bio: null, // not visible, and the viewer is not the owner
        images: [],
      });
    });

    it('resolves the server case-insensitively', async () => {
      const result = await service.findProfile('FOREVER', 'EU', 'RP', 'merric-STONE', OTHER);
      assert.notEqual(result, 'not-found');
    });

    it('shows the bio to its own player even when not visible', async () => {
      const result = await service.findProfile('forever', 'eu', 'rp', 'Merric-Stone', OWNER);
      assert.deepEqual(page(result), {
        ...base,
        isOwner: true,
        bioVisible: false,
        bio: 'A quiet blacksmith.',
        images: [],
      });
    });

    it('shows the bio to anyone once it is visible', async () => {
      character!.bioVisible = true;
      const result = await service.findProfile('forever', 'eu', 'rp', 'Merric-Stone', OTHER);
      assert.deepEqual(page(result), {
        ...base,
        isOwner: false,
        bioVisible: true,
        bio: 'A quiet blacksmith.',
        images: [],
      });
    });

    it('shows a logged-out viewer only a visible bio, never as its player', async () => {
      const hidden = await service.findProfile('forever', 'eu', 'rp', 'Merric-Stone', undefined);
      assert.deepEqual(page(hidden), {
        ...base,
        isOwner: false,
        bioVisible: false,
        bio: null,
        images: [],
      });
      character!.bioVisible = true;
      const shown = await service.findProfile('forever', 'eu', 'rp', 'Merric-Stone', undefined);
      assert.equal(shown !== 'not-found' && shown.bio, 'A quiet blacksmith.');
    });

    it('never takes a logged-out viewer for an unclaimed character’s player', async () => {
      character!.discordUserId = null;
      const result = await service.findProfile('forever', 'eu', 'rp', 'Merric-Stone', undefined);
      assert.equal(result !== 'not-found' && result.isOwner, false);
    });

    it('is "not-found" for a character that does not exist', async () => {
      assert.equal(await service.findProfile('forever', 'eu', 'rp', 'Nobody', OTHER), 'not-found');
    });

    it('is "not-found" for a server that does not exist', async () => {
      assert.equal(
        await service.findProfile('retail', 'eu', 'rp', 'Merric-Stone', OWNER),
        'not-found',
      );
    });

    it('always shows class/race/level, but hides the bio off an RP server, even to the owner', async () => {
      realm = 'PVE';
      character!.realm = 'PVE';
      character!.bioVisible = true;
      const result = await service.findProfile('forever', 'eu', 'pve', 'Merric-Stone', OWNER);
      assert.deepEqual(page(result), {
        ...base,
        bioSupported: false,
        isOwner: true,
        bioVisible: false,
        bio: null,
        images: [],
      });
    });

    it('links its armory page by its own region and full name, whatever its server', async () => {
      // Forever has no realms: the armory addresses a character by region and name, the rule set
      // (Roleplay, Normal…) is not in the address, so an RP and a PVE character link alike.
      for (const server of ['RP', 'PVE', 'RP-PVP']) {
        realm = server;
        character!.realm = server;
        const result = await service.findProfile('forever', 'eu', server, 'Merric-Stone', OTHER);
        assert.equal(
          result !== 'not-found' && result.armoryLink,
          'https://worldofwarcraft.blizzard.com/forever/eu/armory/character/merric-stone',
        );
      }
      region = 'US';
      character!.region = 'US';
      const us = await service.findProfile('forever', 'us', 'rp-pvp', 'Merric-Stone', OTHER);
      assert.equal(
        us !== 'not-found' && us.armoryLink,
        'https://worldofwarcraft.blizzard.com/forever/us/armory/character/merric-stone',
      );
    });

    it('links a name with accents as the armory writes it', async () => {
      character!.firstName = 'Zoë';
      character!.lastName = 'Kéres';
      const result = await service.findProfile('forever', 'eu', 'rp', 'Zoë-Kéres', OTHER);
      assert.equal(
        result !== 'not-found' && result.armoryLink,
        'https://worldofwarcraft.blizzard.com/forever/eu/armory/character/zo%C3%AB-k%C3%A9res',
      );
    });

    it('splits only on the first dash (a last name never has one, but just in case)', async () => {
      character!.lastName = 'Von-Stone';
      const result = await service.findProfile('forever', 'eu', 'rp', 'Merric-Von-Stone', OWNER);
      assert.notEqual(result, 'not-found');
    });
  });

  it('shows its guilds, who plays it on Discord, and their other characters', async () => {
    const profile = await service.findProfile('forever', 'eu', 'rp', 'Merric-Stone', OTHER);
    assert.notEqual(profile, 'not-found');
    if (profile === 'not-found') return;
    assert.deepEqual(profile.player, { discordUserId: OWNER, name: 'Merric' });
    assert.deepEqual(profile.guilds, [
      {
        name: 'Relic Hunters',
        path: 'forever/eu/rp/guilds/relic-hunters',
        servers: [{ discordId: 's1', icon: 'abc', isMain: true }],
      },
    ]);
    assert.deepEqual(profile.otherCharacters, [
      {
        name: 'Tilda Stone',
        namePath: 'Tilda-Stone',
        class: 'Priest',
        level: 42,
        gameVersion: 'Forever',
        region: 'EU',
        realm: 'RP',
      },
    ]);
  });

  describe('writing a bio', () => {
    it('lets the character’s own player set the text and visibility', async () => {
      const result = await service.updateBio('c1', OWNER, { bio: 'New text', bioVisible: true });
      assert.equal(result, 'updated');
      assert.deepEqual(updates[0], { bio: 'New text', bioVisible: true });
    });

    it('refuses anyone else, including an Officer (there is no such override here)', async () => {
      assert.equal(await service.updateBio('c1', OTHER, { bio: 'Hijacked' }), 'forbidden');
      assert.equal(updates.length, 0);
    });

    it('is "not-found" for an unknown character', async () => {
      assert.equal(await service.updateBio('nope', OWNER, { bio: 'x' }), 'not-found');
    });

    it('is "not-supported" off an RP server, even to the owner', async () => {
      realm = 'PVE';
      character!.realm = 'PVE';
      assert.equal(await service.updateBio('c1', OWNER, { bio: 'x' }), 'not-supported');
    });

    it('refuses a bio over the length limit', async () => {
      await assert.rejects(
        service.updateBio('c1', OWNER, { bio: 'x'.repeat(MAX_BIO_LENGTH + 1) }),
        /20000 characters/,
      );
      assert.equal(updates.length, 0);
    });

    it('allows setting only the visibility, leaving the text untouched', async () => {
      await service.updateBio('c1', OWNER, { bioVisible: true });
      assert.deepEqual(updates[0], { bioVisible: true });
    });
  });

  describe('listing the viewer’s own characters on a server', () => {
    it('lists them with their guilds and whether they have a bio', async () => {
      const result = await service.listOwn('forever', 'eu', 'rp', OWNER);
      assert.notEqual(result, 'not-found');
      if (result === 'not-found') return;
      assert.equal(result.bioSupported, true);
      assert.deepEqual(result.characters, [
        {
          characterId: 'c1',
          name: 'Merric Stone',
          namePath: 'Merric-Stone',
          class: 'Warrior',
          race: 'Human',
          level: 60,
          roles: ['Tank'],
          guilds: [{ name: 'Relic Hunters', path: 'forever/eu/rp/guilds/relic-hunters' }],
          hasBio: true,
          bioVisible: false,
          verified: false,
        },
      ]);
    });

    it('lists nobody else’s', async () => {
      const result = await service.listOwn('forever', 'eu', 'rp', OTHER);
      assert.deepEqual(result, { bioSupported: true, characters: [] });
    });

    it('is "not-found" for a server that does not exist', async () => {
      assert.equal(await service.listOwn('forever', 'eu', 'nowhere', OWNER), 'not-found');
    });
  });

  describe('listing all the viewer’s characters (/characters)', () => {
    it('groups them by server, each with its guilds and whether it is verified', async () => {
      character!.verifiedAt = new Date('2026-11-10T12:00:00Z');
      const servers = await service.listAllOwn(OWNER);
      assert.deepEqual(
        servers.map(({ gameVersion, region, realm, bioSupported }) => ({
          gameVersion,
          region,
          realm,
          bioSupported,
        })),
        [{ gameVersion: 'Forever', region: 'EU', realm: 'RP', bioSupported: true }],
      );
      assert.deepEqual(
        servers[0].characters.map((c) => [c.name, c.verified, c.guilds[0].path]),
        [['Merric Stone', true, 'forever/eu/rp/guilds/relic-hunters']],
      );
    });

    it('is empty for someone with no characters', async () => {
      assert.deepEqual(await service.listAllOwn(OTHER), []);
    });
  });
});
