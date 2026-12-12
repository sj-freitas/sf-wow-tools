import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { sniffImageType } from '../guilds/banner';
import { MAX_IMAGE_BYTES } from '../officer-requests/attachments';
import { characterArmoryLink, characterLogsLink, resolveServer, supportsBios } from '../game/games';
import { guildPath } from '../guilds/guild-path';
import { formatCharacterName } from './character-name';
import { ROLE_LABELS } from './role-labels';

/** Generous, but bounded: a few thousand words of backstory, not an open-ended upload target. */
export const MAX_BIO_LENGTH = 20_000;
export const MAX_BIO_IMAGES = 4;

export interface BioPatch {
  bio?: string;
  bioVisible?: boolean;
}

export interface BioImage {
  id: string;
  contentType: string;
}

/**
 * A character's own page: who it is (guild-agnostic — the same page regardless of which guild it
 * is in, or none), and its bio as this viewer may see it.
 */
export interface CharacterProfile {
  characterId: string;
  name: string;
  class: string;
  race: string;
  level: number;
  roles: string[];
  /** Whether the viewer is the character's own player: only they may edit the bio. */
  isOwner: boolean;
  /**
   * Ownership: claimed by its player (every character), or also verified by them on Battle.net
   * (then only they edit or move it, not Officers).
   */
  verified: boolean;
  /**
   * Its page in Blizzard's armory, from its own version, region, server and name (`armoryLinkFor`);
   * null when the version has no armory (or not yet: `armoryPending`).
   */
  armoryLink: string | null;
  /**
   * Its page on Warcraft Logs, from its own version, region, server and name (`logsLinkFor`); null
   * when the version has no logs site.
   */
  logsLink: string | null;
  /** Whether this server offers bios at all (roleplay: 'RP' or 'RP-PVP'); hide the section if not. */
  bioSupported: boolean;
  bioVisible: boolean;
  /** The bio text, only when the viewer may see it (the owner, or `bioVisible` is set). */
  bio: string | null;
  /** Images, same visibility rule as the text; always empty (not null) when hidden. */
  images: BioImage[];
  /**
   * The guilds it is in, with their address in the backoffice and their main Discord server (its
   * picture is the guild's logo).
   */
  guilds: {
    name: string;
    path: string;
    servers: { discordId: string; icon: string | null; isMain: boolean }[];
  }[];
  /** Someone has said they play it (on the roster, or by verifying it). */
  claimed: boolean;
  /**
   * Who plays it: their Discord account (name null until the bot has seen them). Only for its own
   * player, or a viewer in one of the guilds the player's characters are in (they share a Discord
   * server); null otherwise, and for an unclaimed character.
   */
  player: { discordUserId: string; name: string | null } | null;
  /** That player's other characters, on any server: by name. Empty for a logged-out viewer. */
  otherCharacters: {
    name: string;
    /** Its page's address part: `Name` or `Name-Lastname`. */
    namePath: string;
    class: string;
    level: number;
    gameVersion: string;
    region: string;
    realm: string;
  }[];
}

export type FindProfileResult = CharacterProfile | 'not-found';

/** Who is looking at a character's page, when logged in. */
export interface ProfileViewer {
  userId: string;
  discordUserId: string;
}

/** One of the viewer's own characters on a server, for their characters page. */
export interface OwnCharacter {
  characterId: string;
  name: string;
  /** Its page's address part: `Name` or `Name-Lastname`. */
  namePath: string;
  class: string;
  race: string;
  level: number;
  roles: string[];
  /** The guilds it is in, with their address in the backoffice. */
  guilds: { name: string; path: string }[];
  /** Whether it has a bio written, and shares it (RP servers). */
  hasBio: boolean;
  bioVisible: boolean;
  /** Its player proved on Battle.net that it is theirs (else "Verify with Battle.net"). */
  verified: boolean;
}

/** The viewer's characters on a server, and whether the server offers bios. */
export interface OwnCharacters {
  bioSupported: boolean;
  characters: OwnCharacter[];
}

/** One server of the viewer's, with their characters on it (`/characters`: all of them). */
export interface OwnServer extends OwnCharacters {
  /** As stored ("Forever", "EU", "RP"); its address is them in lower case. */
  gameVersion: string;
  region: string;
  realm: string;
}

/** What an own character's row reads. */
const OWN_CHARACTER = {
  id: true,
  firstName: true,
  lastName: true,
  gameVersion: true,
  region: true,
  realm: true,
  class: true,
  race: true,
  level: true,
  roles: true,
  bio: true,
  bioVisible: true,
  verifiedAt: true,
  guilds: {
    select: {
      guild: { select: { name: true, gameVersion: true, region: true, realm: true } },
    },
  },
} as const;

type OwnCharacterRow = Prisma.CharacterGetPayload<{ select: typeof OWN_CHARACTER }>;

const toOwnCharacter = (character: OwnCharacterRow, bioSupported: boolean): OwnCharacter => ({
  characterId: character.id,
  name: formatCharacterName(character),
  namePath: character.lastName
    ? `${character.firstName}-${character.lastName}`
    : character.firstName,
  class: character.class,
  race: character.race,
  level: character.level,
  roles: character.roles.map((role) => ROLE_LABELS[role]),
  guilds: character.guilds
    .map(({ guild }) => ({ name: guild.name, path: guildPath(guild) }))
    .sort((a, b) => a.name.localeCompare(b.name)),
  hasBio: bioSupported && (character.bio ?? '').trim() !== '',
  bioVisible: bioSupported && character.bioVisible,
  verified: Boolean(character.verifiedAt),
});
export type UpdateBioResult = 'updated' | 'not-found' | 'forbidden' | 'not-supported';
export type AddImageResult = BioImage | 'not-found' | 'forbidden' | 'not-supported' | 'too-many';
export type RemoveImageResult = 'removed' | 'not-found' | 'forbidden';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A character's own page and its bio: free text (and a few images) its own player writes about
 * it, offered on a roleplay server, rule set 'RP' or 'RP-PVP' (src/game/<version>/config.ts). Unlike the rest
 * of the character, an Officer cannot write the bio for someone else — it is personal, roleplay
 * flavor text, not roster data. Both are guild-agnostic: reached by the character's server and
 * name, not by any one guild it happens to be in (every guild it is in shares that server).
 */
@Injectable()
export class CharacterBioService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Looks a character up by its server (from a URL, any case) and name (`Name-Lastname` split on
   * the first dash, only for versions that have last names, case-insensitive), and returns its
   * page: bio text and images only as this viewer may see them (always to its own player,
   * otherwise only when `bioVisible` is set). Who plays it on Discord only to its player and to
   * someone in a guild with them; their other characters only to someone logged in.
   *
   * Character names are unique per player and server, not globally, so two different players
   * could in principle share a name; this returns whichever matches first.
   */
  async findProfile(
    urlVersion: string,
    urlRegion: string,
    urlRealm: string,
    namePath: string,
    viewer: ProfileViewer | undefined,
  ): Promise<FindProfileResult> {
    const server = resolveServer(urlVersion, urlRegion, urlRealm);
    if (!server) return 'not-found';

    const [firstName, lastName] = splitNamePath(namePath);
    const character = await this.prisma.character.findFirst({
      where: {
        gameVersion: server.gameVersion,
        region: server.region,
        realm: server.realm,
        firstName: { equals: firstName, mode: 'insensitive' },
        lastName: { equals: lastName, mode: 'insensitive' },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        class: true,
        race: true,
        level: true,
        roles: true,
        bio: true,
        bioVisible: true,
        verifiedAt: true,
        images: { select: { id: true, contentType: true }, orderBy: { createdAt: 'asc' } },
        guilds: {
          select: {
            guild: {
              select: {
                name: true,
                gameVersion: true,
                region: true,
                realm: true,
                servers: {
                  where: { isMain: true },
                  select: { discordId: true, icon: true, isMain: true },
                },
              },
            },
          },
        },
        player: {
          select: {
            discordUserId: true,
            discordUsername: true,
            discordDisplayName: true,
            characters: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                class: true,
                level: true,
                gameVersion: true,
                region: true,
                realm: true,
                guilds: { select: { guildId: true } },
              },
              orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
            },
          },
        },
      },
    });
    if (!character) return 'not-found';

    // A logged-out viewer (no id) is no one's player, even an unclaimed character's.
    const isOwner =
      viewer !== undefined && character.player?.discordUserId === viewer.discordUserId;
    // Its player's Discord account: to themselves, and to someone in one of the guilds their
    // characters are in (a Discord server they share).
    const playerGuildIds = [
      ...new Set(
        (character.player?.characters ?? []).flatMap((own) =>
          (own.guilds ?? []).map((membership) => membership.guildId),
        ),
      ),
    ];
    const sharesGuild =
      viewer !== undefined &&
      !isOwner &&
      playerGuildIds.length > 0 &&
      (await this.prisma.guildAccess.count({
        where: { userId: viewer.userId, guildId: { in: playerGuildIds } },
      })) > 0;
    const visible = isOwner || character.bioVisible;
    const bioOffered = supportsBios(server.gameVersion, server.region, server.realm);
    return {
      characterId: character.id,
      name: formatCharacterName(character),
      class: character.class,
      race: character.race,
      level: character.level,
      roles: character.roles.map((role) => ROLE_LABELS[role]),
      isOwner,
      verified: Boolean(character.verifiedAt),
      armoryLink: characterArmoryLink({
        ...server,
        firstName: character.firstName,
        lastName: character.lastName,
      }),
      logsLink: characterLogsLink({
        ...server,
        firstName: character.firstName,
        lastName: character.lastName,
      }),
      bioSupported: bioOffered,
      bioVisible: bioOffered && character.bioVisible,
      bio: bioOffered && visible ? character.bio : null,
      images: bioOffered && visible ? character.images : [],
      guilds: (character.guilds ?? [])
        .map(({ guild }) => ({
          name: guild.name,
          path: guildPath(guild),
          servers: guild.servers ?? [],
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      claimed: character.player !== null,
      player:
        character.player && (isOwner || sharesGuild)
          ? {
              discordUserId: character.player.discordUserId,
              name: character.player.discordDisplayName ?? character.player.discordUsername ?? null,
            }
          : null,
      otherCharacters: (viewer ? (character.player?.characters ?? []) : [])
        .filter((other) => other.id !== character.id)
        .map((other) => ({
          name: formatCharacterName(other),
          namePath: other.lastName ? `${other.firstName}-${other.lastName}` : other.firstName,
          class: other.class,
          level: other.level,
          gameVersion: other.gameVersion,
          region: other.region,
          realm: other.realm,
        })),
    };
  }

  /**
   * The viewer's own characters on a server (`/<version>/<region>/<server>/characters`), by
   * name. 'not-found' for an address that isn't a server.
   */
  async listOwn(
    urlVersion: string,
    urlRegion: string,
    urlRealm: string,
    discordUserId: string,
  ): Promise<OwnCharacters | 'not-found'> {
    const server = resolveServer(urlVersion, urlRegion, urlRealm);
    if (!server) return 'not-found';
    const characters = await this.prisma.character.findMany({
      where: {
        gameVersion: server.gameVersion,
        region: server.region,
        realm: server.realm,
        player: { discordUserId },
      },
      select: OWN_CHARACTER,
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
    const bioSupported = supportsBios(server.gameVersion, server.region, server.realm);
    return {
      bioSupported,
      characters: characters.map((character) => toOwnCharacter(character, bioSupported)),
    };
  }

  /**
   * All the viewer's characters, on every server (`/characters`): by server (version, region,
   * server), then by name.
   */
  async listAllOwn(discordUserId: string): Promise<OwnServer[]> {
    const characters = await this.prisma.character.findMany({
      where: { player: { discordUserId } },
      select: OWN_CHARACTER,
      orderBy: [
        { gameVersion: 'asc' },
        { region: 'asc' },
        { realm: 'asc' },
        { firstName: 'asc' },
        { lastName: 'asc' },
      ],
    });
    const servers: OwnServer[] = [];
    for (const character of characters) {
      const { gameVersion, region, realm } = character;
      let server = servers.at(-1);
      if (
        !server ||
        server.gameVersion !== gameVersion ||
        server.region !== region ||
        server.realm !== realm
      ) {
        const bioSupported = supportsBios(gameVersion, region, realm);
        server = { gameVersion, region, realm, bioSupported, characters: [] };
        servers.push(server);
      }
      server.characters.push(toOwnCharacter(character, server.bioSupported));
    }
    return servers;
  }

  /** Only the character's own player may write its bio; not even an Officer. */
  async updateBio(
    characterId: string,
    discordUserId: string,
    patch: BioPatch,
  ): Promise<UpdateBioResult> {
    const character = await this.ownedCharacter(characterId, discordUserId);
    if (character === 'not-found') return 'not-found';
    if (character === 'forbidden') return 'forbidden';
    if (!supportsBios(character.gameVersion, character.region, character.realm)) {
      return 'not-supported';
    }
    if (patch.bio !== undefined && patch.bio.length > MAX_BIO_LENGTH) {
      throw new BadRequestException(`A bio can have at most ${MAX_BIO_LENGTH} characters.`);
    }

    await this.prisma.character.update({ where: { id: characterId }, data: patch });
    return 'updated';
  }

  /** Stores an uploaded bio image, after checking its bytes really are an image. */
  async addImage(
    characterId: string,
    discordUserId: string,
    data: Buffer,
  ): Promise<AddImageResult> {
    const character = await this.ownedCharacter(characterId, discordUserId);
    if (character === 'not-found') return 'not-found';
    if (character === 'forbidden') return 'forbidden';
    if (!supportsBios(character.gameVersion, character.region, character.realm)) {
      return 'not-supported';
    }
    const count = await this.prisma.characterImage.count({ where: { characterId } });
    if (count >= MAX_BIO_IMAGES) return 'too-many';
    if (data.length === 0) throw new BadRequestException('No image was sent.');
    if (data.length > MAX_IMAGE_BYTES) {
      throw new BadRequestException(
        `The image can be at most ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`,
      );
    }
    const contentType = sniffImageType(data);
    if (!contentType) {
      throw new BadRequestException('The image must be a PNG, JPEG, GIF or WebP file.');
    }
    return this.prisma.characterImage.create({
      data: { characterId, contentType, size: data.length, data: new Uint8Array(data) },
      select: { id: true, contentType: true },
    });
  }

  /** Only the character's own player may remove one of its bio images. */
  async removeImage(
    characterId: string,
    imageId: string,
    discordUserId: string,
  ): Promise<RemoveImageResult> {
    const character = await this.ownedCharacter(characterId, discordUserId);
    if (character === 'forbidden') return 'forbidden';
    if (character === 'not-found') return 'not-found';
    const { count } = await this.prisma.characterImage.deleteMany({
      where: { id: imageId, characterId },
    });
    return count > 0 ? 'removed' : 'not-found';
  }

  /** One bio image's bytes, for serving; null if it does not exist (any character's). */
  async getImage(imageId: string): Promise<{ contentType: string; data: Buffer } | null> {
    if (!UUID.test(imageId)) return null;
    const image = await this.prisma.characterImage.findUnique({ where: { id: imageId } });
    return image ? { contentType: image.contentType, data: Buffer.from(image.data) } : null;
  }

  /** The character if `discordUserId` is its own player's; otherwise 'forbidden' or 'not-found'. */
  private async ownedCharacter(characterId: string, discordUserId: string) {
    const character = await this.prisma.character.findUnique({
      where: { id: characterId },
      select: {
        gameVersion: true,
        region: true,
        realm: true,
        player: { select: { discordUserId: true } },
      },
    });
    if (!character) return 'not-found' as const;
    if (character.player?.discordUserId !== discordUserId) return 'forbidden' as const;
    return character;
  }
}

/** `Name-Lastname` on the first dash (a name part never has one itself); `Name` alone as `[Name, '']`. */
function splitNamePath(namePath: string): [string, string] {
  const [firstName, ...rest] = namePath.split('-');
  return [firstName, rest.join('-')];
}
