import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Faction, type Role } from '@prisma/client';
import { DiscordOAuthService } from '../auth/discord-oauth.service';
import { PrismaService } from '../database/prisma.service';
import {
  classesOfRace,
  getGame,
  lastNameRequiredMessage,
  raceInFaction,
  requiresLastName,
  rolesOfClass,
} from '../game/games';
import { playableMainSpec, ROLE_LABELS, rolesInGuild } from './role-labels';
import { RealtimeService } from '../realtime/realtime.service';
import type { CharacterName } from './character-name';
import { rewriteMentions } from './character-rename';

export interface DiscordNames {
  username?: string;
  displayName?: string | null;
}

export interface CharacterOwner extends DiscordNames {
  discordServerId: string;
  discordUserId: string;
}

export interface NewCharacter extends CharacterName {
  class: string;
  race: string;
  roles: Role[];
  level?: number;
}

export type CharacterUpdate = Partial<
  Pick<NewCharacter, 'class' | 'race' | 'roles' | 'level' | 'firstName' | 'lastName'>
> & {
  /** A deliberate faction change; the race (new or existing) must fit it, same as on creation. */
  faction?: Faction;
};

/** The guild a character is being added to or migrated into: its server and its faction. */
interface GuildServer {
  id: string;
  gameVersion: string;
  faction: Faction;
  region: string;
  realm: string;
}

export type AddResult =
  | 'created'
  /** The name was an unclaimed character's: it is the player's now (and on the guild's roster). */
  | 'claimed'
  /** The character of that name already existed on the server: it is on the roster now, as it was. */
  | 'joined'
  /** The character of that name is already on this guild's roster. */
  | 'already-member'
  /** The character of that name on the server is of the other faction. */
  | 'wrong-faction'
  /** Another player's character has the name, and the one adding may not add others' characters. */
  | 'duplicate'
  | 'no-guild'
  | 'last-name-required'
  | 'unknown-class'
  | 'role-not-for-class'
  | 'unknown-race'
  | 'race-not-for-class';

export type MigrateResult =
  | 'migrated'
  | 'already-member'
  | 'not-found'
  | 'no-guild'
  | 'wrong-server'
  | 'wrong-faction'
  | 'forbidden';

/**
 * The roles that do not fit a class in a version (empty when they all do, or when the version says
 * nothing about the class's roles).
 */
export const rolesNotFor = (gameVersion: string, characterClass: string, roles: Role[]): Role[] => {
  const allowed = rolesOfClass(gameVersion, characterClass);
  if (allowed.length === 0) return [];
  return roles.filter((role) => !allowed.includes(ROLE_LABELS[role]));
};

/** Whether a class exists in the guild's version of the game (a version we know nothing of accepts any). */
const classInGame = (gameVersion: string, characterClass: string): boolean => {
  const game = getGame(gameVersion);
  return !game || Object.hasOwn(game.classes, characterClass);
};

export interface CharacterSummary extends CharacterName {
  id: string;
  class: string;
  race: string;
  faction: Faction;
  roles: Role[];
  level: number;
}

/**
 * One character of a guild's roster (`findRoster`). Its `roles` are the ones it plays in THIS
 * guild (`rolesInGuild`): the guild's own when it has set any, the character's own otherwise.
 */
export interface RosterCharacter extends CharacterSummary {
  /** `First Last`, as the backoffice shows it. */
  name: string;
  /** Its player proved on Battle.net that it is theirs: only they can change it. */
  verified: boolean;
  /** The names of the guild's attributes it has (main, alt, …). */
  attributes: string[];
  /** The spec it mainly plays in this guild (one of `roles`); null when no one has said. */
  mainSpec: Role | null;
  /** Null for an unclaimed character (no one has said they play it yet). */
  player: { discordUserId: string; username: string | null; displayName: string | null } | null;
}

export type ClaimResult = 'claimed' | 'not-found' | 'already-claimed';

export type MergeResult = 'merged' | 'not-found' | 'wrong-server' | 'wrong-faction';

/** Another character with a name on the same server (`findNamesake`). */
export interface Namesake {
  id: string;
  player: { discordUserId: string } | null;
}

const CHARACTER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  class: true,
  race: true,
  faction: true,
  roles: true,
  level: true,
} as const;

@Injectable()
export class CharactersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly discord: DiscordOAuthService,
  ) {}

  /**
   * Adds a character for the user, registering them as a player (globally, by Discord id) on
   * first use.
   */
  async add(owner: CharacterOwner, character: NewCharacter): Promise<AddResult> {
    const guild = await this.findGuildByServer(owner.discordServerId);
    if (!guild) {
      return 'no-guild';
    }
    return this.createForPlayer(guild, owner.discordUserId, character, owner);
  }

  /**
   * Same as `add`, addressed by guild id (used by the backoffice). `discordUserId` null adds it
   * unclaimed: no one's until a member claims it (Officers only; the caller checks).
   * `allowAnyOwner` (Officers): a name another player's character has on the server puts that
   * character on the roster, still theirs, instead of being refused.
   */
  async addToGuild(
    guildId: string,
    discordUserId: string | null,
    character: NewCharacter,
    names?: DiscordNames,
    allowAnyOwner = false,
  ): Promise<AddResult> {
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: { id: true, gameVersion: true, faction: true, region: true, realm: true },
    });
    if (!guild) {
      return 'no-guild';
    }
    return this.createForPlayer(guild, discordUserId, character, names, allowAnyOwner);
  }

  /**
   * The player's other characters on this guild's server (same game version, region and realm)
   * that fit its faction and are not already in it — offered as "migrate this character" instead
   * of creating a new one, since the same account's character on this server is the same
   * character, not a new one.
   */
  async migrateCandidates(guildId: string, discordUserId: string): Promise<CharacterSummary[]> {
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: { gameVersion: true, faction: true, region: true, realm: true },
    });
    const player = await this.prisma.player.findUnique({ where: { discordUserId } });
    if (!guild || !player) return [];
    return this.prisma.character.findMany({
      where: {
        playerId: player.id,
        gameVersion: guild.gameVersion,
        region: guild.region,
        realm: guild.realm,
        faction: guild.faction,
        guilds: { none: { guildId } },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      select: CHARACTER_SELECT,
    });
  }

  /** Adds an existing character to another guild's roster, without creating a new row. */
  async migrate(
    guildId: string,
    characterId: string,
    requesterDiscordUserId: string,
    allowAnyOwner: boolean,
  ): Promise<MigrateResult> {
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: { gameVersion: true, faction: true, region: true, realm: true },
    });
    if (!guild) return 'no-guild';
    const character = await this.prisma.character.findUnique({
      where: { id: characterId },
      select: {
        gameVersion: true,
        region: true,
        realm: true,
        faction: true,
        player: { select: { discordUserId: true } },
      },
    });
    if (!character) return 'not-found';
    // An unclaimed character is no member's own: only Officers (allowAnyOwner) add it elsewhere.
    if (!allowAnyOwner && character.player?.discordUserId !== requesterDiscordUserId) {
      return 'forbidden';
    }
    if (
      character.gameVersion !== guild.gameVersion ||
      character.region !== guild.region ||
      character.realm !== guild.realm
    ) {
      return 'wrong-server';
    }
    if (character.faction !== guild.faction) return 'wrong-faction';

    try {
      await this.prisma.characterGuildMembership.create({ data: { characterId, guildId } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return 'already-member';
      }
      throw error;
    }
    this.realtime.publish(guildId, 'characters');
    return 'migrated';
  }

  /**
   * Discord names of the user if they are a member of at least one of the
   * guild's Discord servers, otherwise null.
   */
  async findGuildMemberNames(
    guildId: string,
    discordUserId: string,
  ): Promise<Required<DiscordNames> | null> {
    const servers = await this.prisma.discordServer.findMany({
      where: { guildId },
      select: { discordId: true },
    });
    const lookups = await Promise.allSettled(
      servers.map((server) => this.discord.fetchServerMember(server.discordId, discordUserId)),
    );
    for (const lookup of lookups) {
      if (lookup.status === 'fulfilled') {
        const { nick, user } = lookup.value;
        return { username: user.username, displayName: nick ?? user.global_name };
      }
    }
    return null;
  }

  /**
   * Changes a character's own fields (name, class, race, roles, level, main). Guild-agnostic: the
   * same character looks the same in every guild it is in, so this does not take a guild (a guild
   * is only needed to check who may make the change, which the controller does separately). With
   * `newOwner` it moves the character to another Discord user's (global) player, created if they
   * have none, or (`discordUserId: null`) makes it unclaimed; the previous player is removed when
   * it is left with no characters anywhere.
   */
  async update(
    characterId: string,
    patch: CharacterUpdate,
    newOwner?: { discordUserId: string | null; names?: DiscordNames },
  ): Promise<void> {
    // A new name: the old one is rewritten where people wrote it, in the same transaction
    // (character-rename.ts).
    let renamed: { from: CharacterName; to: CharacterName; guildIds: string[] } | null = null;
    if (
      patch.firstName !== undefined ||
      patch.lastName !== undefined ||
      patch.class !== undefined ||
      patch.race !== undefined ||
      patch.roles !== undefined ||
      patch.faction !== undefined
    ) {
      const character = await this.prisma.character.findUnique({
        where: { id: characterId },
        select: {
          class: true,
          race: true,
          roles: true,
          gameVersion: true,
          faction: true,
          firstName: true,
          lastName: true,
          guilds: { select: { guildId: true } },
        },
      });
      if (!character) {
        throw new NotFoundException('Character not found');
      }
      const { gameVersion } = character;
      if (
        (patch.firstName !== undefined || patch.lastName !== undefined) &&
        requiresLastName(gameVersion) &&
        !patch.lastName
      ) {
        throw new BadRequestException(lastNameRequiredMessage(gameVersion));
      }
      if (patch.class !== undefined && !classInGame(gameVersion, patch.class)) {
        throw new BadRequestException(`${gameVersion} has no ${patch.class} class.`);
      }
      // Changing either the race or the faction: the race (new or existing) must fit the faction
      // (new or existing) — the same check creation does, just against the character's own faction
      // rather than one specific guild's (it may be in several, or none).
      if (patch.race !== undefined || patch.faction !== undefined) {
        const faction = patch.faction ?? character.faction;
        const race = patch.race ?? character.race;
        if (race !== '' && !raceInFaction(gameVersion, faction, race)) {
          throw new BadRequestException(`${gameVersion} has no ${race} race for that faction.`);
        }
      }
      // Changing either the class or the roles: the roles must still fit the class.
      if (patch.class !== undefined || patch.roles !== undefined) {
        const characterClass = patch.class ?? character.class;
        const misfits = rolesNotFor(gameVersion, characterClass, patch.roles ?? character.roles);
        if (misfits.length > 0) {
          throw new BadRequestException(
            `A ${characterClass} in ${gameVersion} can be ${rolesOfClass(gameVersion, characterClass).join(', ')}, not ${misfits.map((role) => ROLE_LABELS[role]).join(', ')}.`,
          );
        }
      }
      // Changing the race, the faction or the class, with a known race: the class must still fit it.
      if (patch.race !== undefined || patch.faction !== undefined || patch.class !== undefined) {
        const faction = patch.faction ?? character.faction;
        const race = patch.race ?? character.race;
        const characterClass = patch.class ?? character.class;
        const allowed = race ? classesOfRace(gameVersion, faction, race) : null;
        if (allowed && !allowed.includes(characterClass)) {
          throw new BadRequestException(
            `A ${race} in ${gameVersion} can be ${allowed.join(', ')}, not ${characterClass}.`,
          );
        }
      }
      const to = {
        firstName: patch.firstName ?? character.firstName,
        lastName: patch.lastName ?? character.lastName,
      };
      if (to.firstName !== character.firstName || to.lastName !== character.lastName) {
        renamed = {
          from: { firstName: character.firstName, lastName: character.lastName },
          to,
          guildIds: character.guilds.map(({ guildId }) => guildId),
        };
      }
    }

    const { playerId, previousPlayerId } = newOwner
      ? await this.ownerChange(characterId, newOwner)
      : { playerId: undefined, previousPlayerId: null };
    const data = playerId === undefined ? patch : { ...patch, playerId };
    if (renamed) {
      const { from, to, guildIds } = renamed;
      await this.prisma.$transaction(
        async (tx) => {
          await tx.character.update({ where: { id: characterId }, data, select: { id: true } });
          await rewriteMentions(tx, characterId, guildIds, from, to);
        },
        { timeout: 30_000 },
      );
    } else {
      await this.prisma.character.update({
        where: { id: characterId },
        data,
        select: { id: true },
      });
    }
    // Its own roles no longer cover a main spec some guild gave it: that guild has none again,
    // rather than one the character can't play. Only the guilds that follow the character's own
    // roles (`roles` empty) — one that set its own keeps both (`setGuildRoles` clears that one).
    if (patch.roles !== undefined) {
      await this.prisma.characterGuildMembership.updateMany({
        where: { characterId, roles: { isEmpty: true }, mainSpec: { notIn: patch.roles } },
        data: { mainSpec: null },
      });
    }
    await this.removeIfNoCharacters(previousPlayerId);
    await this.publishToItsGuilds(characterId);
  }

  /**
   * The other character that has `name` on this character's server, if any: renaming it to that
   * name is that character (`mergeInto`), since a name is unique on its server.
   */
  async findNamesake(characterId: string, name: CharacterName): Promise<Namesake | null> {
    const character = await this.prisma.character.findUnique({
      where: { id: characterId },
      select: { gameVersion: true, region: true, realm: true },
    });
    if (!character) return null;
    return this.prisma.character.findFirst({
      where: {
        gameVersion: character.gameVersion,
        region: character.region,
        realm: character.realm,
        firstName: name.firstName,
        lastName: name.lastName,
        id: { not: characterId },
      },
      select: { id: true, player: { select: { discordUserId: true } } },
    });
  }

  /**
   * Makes `fromId` the character `intoId` is: what renaming one to the other's name means, since a
   * name is unique on its server (a character added with a misspelt name, then corrected). Whatever
   * points at `fromId` moves to `intoId` — its places on rosters (with its main spec there, when
   * `intoId` plays it and has none), its attributes, Officer notes (added to `intoId`'s) and log,
   * sign-ups, applications, and the professions and attunements `intoId` has no record of — and its name is rewritten where
   * people wrote it, as a rename would. `intoId` keeps its own fields (name, class, race, roles,
   * level, verification) and player, taking `fromId`'s player only when it has none, and its bio
   * only when it has none. Then `fromId` is deleted, and its player too when left with no
   * characters. Who may do it is the caller's check.
   */
  async mergeInto(fromId: string, intoId: string): Promise<MergeResult> {
    const select = {
      id: true,
      gameVersion: true,
      region: true,
      realm: true,
      faction: true,
      firstName: true,
      lastName: true,
      roles: true,
      playerId: true,
      bio: true,
      guilds: { select: { guildId: true, roles: true, mainSpec: true } },
    } as const;
    const [from, into] = await Promise.all([
      this.prisma.character.findUnique({ where: { id: fromId }, select }),
      this.prisma.character.findUnique({ where: { id: intoId }, select }),
    ]);
    if (!from || !into || from.id === into.id) return 'not-found';
    if (
      from.gameVersion !== into.gameVersion ||
      from.region !== into.region ||
      from.realm !== into.realm
    ) {
      return 'wrong-server';
    }
    if (from.faction !== into.faction) return 'wrong-faction';
    // A main spec is only carried over while the roles it will be read against there cover it.
    const playable = (spec: Role | null, inGuild: readonly Role[]) =>
      spec !== null && rolesInGuild(into.roles, inGuild).includes(spec) ? spec : null;

    await this.prisma.$transaction(
      async (tx) => {
        // Its name in what people wrote (bios included, its own too) becomes the other's.
        await rewriteMentions(
          tx,
          from.id,
          from.guilds.map(({ guildId }) => guildId),
          from,
          into,
        );
        for (const { guildId, roles, mainSpec } of from.guilds) {
          const there = into.guilds.find((membership) => membership.guildId === guildId);
          if (!there) {
            // A roster place the other character has not got: it arrives with the roles and main
            // spec this one had there.
            await tx.characterGuildMembership.create({
              data: { characterId: into.id, guildId, roles, mainSpec: playable(mainSpec, roles) },
            });
          } else if (there.mainSpec === null && playable(mainSpec, there.roles) !== null) {
            // It is already on that roster with its own roles: only a main spec it lacks is filled.
            await tx.characterGuildMembership.updateMany({
              where: { characterId: into.id, guildId },
              data: { mainSpec: playable(mainSpec, there.roles) },
            });
          }
        }
        const attributes = await tx.characterAttribute.findMany({
          where: { characterId: from.id },
          select: { attributeId: true },
        });
        if (attributes.length > 0) {
          await tx.characterAttribute.createMany({
            data: attributes.map(({ attributeId }) => ({ attributeId, characterId: into.id })),
            skipDuplicates: true,
          });
        }
        const notes = await tx.characterOfficerNote.findMany({
          where: { characterId: from.id },
          select: { id: true, guildId: true, markdown: true },
        });
        for (const note of notes) {
          const theirs = await tx.characterOfficerNote.findFirst({
            where: { guildId: note.guildId, characterId: into.id },
            select: { id: true, markdown: true },
          });
          if (!theirs) {
            await tx.characterOfficerNote.update({
              where: { id: note.id },
              data: { characterId: into.id },
            });
          } else {
            await tx.characterOfficerNote.update({
              where: { id: theirs.id },
              data: {
                markdown: [theirs.markdown, note.markdown]
                  .filter((text) => text.trim() !== '')
                  .join('\n\n'),
              },
            });
            await tx.characterOfficerNoteImage.updateMany({
              where: { noteId: note.id },
              data: { noteId: theirs.id },
            });
          }
        }
        await tx.signupEntry.updateMany({
          where: { characterId: from.id },
          data: { characterId: into.id },
        });
        await tx.guildApplication.updateMany({
          where: { characterId: from.id },
          data: { characterId: into.id },
        });
        await tx.characterLogEntry.updateMany({
          where: { characterId: from.id },
          data: { characterId: into.id },
        });
        const professions = await tx.characterProfession.findMany({
          where: { characterId: into.id },
          select: { name: true },
        });
        await tx.characterProfession.updateMany({
          where: { characterId: from.id, name: { notIn: professions.map(({ name }) => name) } },
          data: { characterId: into.id },
        });
        const drops = await tx.professionDrop.findMany({
          where: { characterId: into.id },
          select: { name: true },
        });
        await tx.professionDrop.updateMany({
          where: { characterId: from.id, name: { notIn: drops.map(({ name }) => name) } },
          data: { characterId: into.id },
        });
        if (!(await tx.professionSnapshot.findUnique({ where: { characterId: into.id } }))) {
          await tx.professionSnapshot.updateMany({
            where: { characterId: from.id },
            data: { characterId: into.id },
          });
        }
        const attunements = await tx.characterAttunement.findMany({
          where: { characterId: into.id },
          select: { key: true },
        });
        await tx.characterAttunement.updateMany({
          where: { characterId: from.id, key: { notIn: attunements.map(({ key }) => key) } },
          data: { characterId: into.id },
        });
        // Its bio (as rewritten above) and the bio's images, when the other has none.
        const fromBio = await tx.character.findUnique({
          where: { id: from.id },
          select: { bio: true, bioVisible: true },
        });
        const takesBio = into.bio === '' && fromBio !== null && fromBio.bio !== '';
        if (takesBio) {
          await tx.characterImage.updateMany({
            where: { characterId: from.id },
            data: { characterId: into.id },
          });
        }
        if (takesBio || (into.playerId === null && from.playerId !== null)) {
          await tx.character.update({
            where: { id: into.id },
            data: {
              ...(takesBio ? { bio: fromBio.bio, bioVisible: fromBio.bioVisible } : {}),
              ...(into.playerId === null ? { playerId: from.playerId } : {}),
            },
            select: { id: true },
          });
        }
        await tx.character.delete({ where: { id: from.id }, select: { id: true } });
      },
      { timeout: 30_000 },
    );
    await this.removeIfNoCharacters(from.playerId);
    await this.publishToItsGuilds(into.id);
    return 'merged';
  }

  /**
   * Sets the roles a character plays in ONE guild — its membership, so the same character can be
   * this guild's tank and another's healer. The character's own roles are written by `update` in
   * the same edit (they are what a guild that has said nothing plays it as, and what the character
   * plays on no roster at all), so this only records that this guild said so. A main spec of this
   * guild the new roles no longer cover goes with them. 'not-found': the character is not on this
   * guild's roster.
   */
  async setGuildRoles(
    guildId: string,
    characterId: string,
    roles: Role[],
  ): Promise<'set' | 'not-found'> {
    const { count } = await this.prisma.characterGuildMembership.updateMany({
      where: { characterId, guildId },
      data: { roles },
    });
    if (count === 0) return 'not-found';
    await this.prisma.characterGuildMembership.updateMany({
      where: { characterId, guildId, mainSpec: { notIn: roles } },
      data: { mainSpec: null },
    });
    await this.publishToItsGuilds(characterId);
    return 'set';
  }

  /**
   * Sets (or, with null, clears) the spec a character mainly plays in ONE guild — its membership,
   * so the same character can be this guild's tank and another's healer. It must be one of the
   * roles it plays in this guild (`rolesInGuild`); 'not-a-role' says it isn't, 'not-found' that the
   * character is not on this guild's roster.
   */
  async setMainSpec(
    guildId: string,
    characterId: string,
    mainSpec: Role | null,
  ): Promise<'set' | 'not-a-role' | 'not-found'> {
    const character = await this.prisma.character.findFirst({
      where: { id: characterId, guilds: { some: { guildId } } },
      select: { roles: true, guilds: { where: { guildId }, select: { roles: true } } },
    });
    if (!character) return 'not-found';
    const roles = rolesInGuild(character.roles, character.guilds[0]?.roles);
    if (mainSpec !== null && !roles.includes(mainSpec)) return 'not-a-role';
    await this.prisma.characterGuildMembership.updateMany({
      where: { characterId, guildId },
      data: { mainSpec },
    });
    await this.publishToItsGuilds(characterId);
    return 'set';
  }

  /**
   * The player proved on Battle.net that the character is theirs ("Verify with Battle.net",
   * src/battlenet): it is marked verified (`verifiedAt`, now), so from then on only they edit or
   * move it, and it moves to them when someone else had it, or no one (the previous player is
   * removed when left with no characters anywhere). Whether it moved.
   */
  async verify(
    characterId: string,
    owner: { discordUserId: string; names?: DiscordNames },
  ): Promise<{ moved: boolean }> {
    const { playerId, previousPlayerId } = await this.ownerChange(characterId, owner);
    await this.prisma.character.update({
      where: { id: characterId },
      data: { verifiedAt: new Date(), ...(playerId === undefined ? {} : { playerId }) },
      select: { id: true },
    });
    await this.removeIfNoCharacters(previousPlayerId);
    await this.publishToItsGuilds(characterId);
    return { moved: playerId !== undefined };
  }

  /**
   * Who plays the character once it is `newOwner`'s: `playerId` undefined when that's who already
   * does (null: no one, unclaimed), and the player it leaves (`previousPlayerId`), if any.
   */
  private async ownerChange(
    characterId: string,
    newOwner: { discordUserId: string | null; names?: DiscordNames },
  ): Promise<{ playerId: string | null | undefined; previousPlayerId: string | null }> {
    const current = await this.prisma.character.findUnique({
      where: { id: characterId },
      select: { playerId: true, player: { select: { discordUserId: true } } },
    });
    if (!current) throw new NotFoundException('Character not found');
    if ((current.player?.discordUserId ?? null) === newOwner.discordUserId) {
      return { playerId: undefined, previousPlayerId: null };
    }
    const playerId =
      newOwner.discordUserId === null
        ? null
        : (await this.upsertPlayer(newOwner.discordUserId, newOwner.names)).id;
    return { playerId, previousPlayerId: current.playerId };
  }

  /** A player with no characters left anywhere is removed. */
  private async removeIfNoCharacters(playerId: string | null): Promise<void> {
    if (!playerId) return;
    const left = await this.prisma.character.count({ where: { playerId } });
    if (left === 0) await this.prisma.player.deleteMany({ where: { id: playerId } });
  }

  /** Removes a character from one guild's roster; the character itself (and its other guilds, if
   * any) are untouched — it just stops being a pointer into this guild. */
  async removeFromGuild(guildId: string, characterId: string): Promise<'removed' | 'not-found'> {
    const { count } = await this.prisma.characterGuildMembership.deleteMany({
      where: { characterId, guildId },
    });
    if (count === 0) return 'not-found';
    // An unclaimed character on no roster is no one's and nowhere: deleted, so its name (unique on
    // its server) is free again rather than taken by something no one can see.
    await this.prisma.character.deleteMany({
      where: { id: characterId, playerId: null, guilds: { none: {} } },
    });
    this.realtime.publish(guildId, 'characters');
    return 'removed';
  }

  /**
   * A member says an unclaimed character on the guild's roster is theirs: it becomes their player's
   * (registered on first use), with every guild it is in. Only an unclaimed one: a claimed
   * character changes hands through an Officer.
   */
  async claim(
    guildId: string,
    characterId: string,
    discordUserId: string,
    names?: DiscordNames,
  ): Promise<ClaimResult> {
    const character = await this.prisma.character.findFirst({
      where: { id: characterId, guilds: { some: { guildId } } },
      select: { playerId: true },
    });
    if (!character) return 'not-found';
    if (character.playerId !== null) return 'already-claimed';
    const player = await this.upsertPlayer(discordUserId, names);
    // Only while it is still unclaimed: two claiming at once, the first one wins.
    const { count } = await this.prisma.character.updateMany({
      where: { id: characterId, playerId: null },
      data: { playerId: player.id },
    });
    if (count === 0) return 'already-claimed';
    await this.publishToItsGuilds(characterId);
    return 'claimed';
  }

  /**
   * A guild's roster, one row per character: its fields, its guild attributes and who plays it
   * (the MCP server's `find_characters`, which filters and adds Discord ranks).
   */
  async findRoster(guildId: string): Promise<RosterCharacter[]> {
    const characters = await this.prisma.character.findMany({
      where: { guilds: { some: { guildId } } },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      select: {
        ...CHARACTER_SELECT,
        verifiedAt: true,
        attributes: {
          where: { attribute: { guildId } },
          select: { attribute: { select: { name: true } } },
        },
        // This guild's membership, for the roles and main spec it plays here (other guilds' are
        // their own business).
        guilds: { where: { guildId }, select: { roles: true, mainSpec: true } },
        player: {
          select: { discordUserId: true, discordUsername: true, discordDisplayName: true },
        },
      },
    });
    return characters.map(({ verifiedAt, attributes, guilds, player, ...character }) => {
      const roles = rolesInGuild(character.roles, guilds[0]?.roles);
      return {
        ...character,
        roles,
        name: `${character.firstName} ${character.lastName}`.trim(),
        verified: verifiedAt !== null,
        attributes: attributes.map(({ attribute }) => attribute.name).sort(),
        mainSpec: playableMainSpec(roles, guilds[0]?.mainSpec ?? null),
        player: player && {
          discordUserId: player.discordUserId,
          username: player.discordUsername,
          displayName: player.discordDisplayName,
        },
      };
    });
  }

  /**
   * Who plays the character (null: unclaimed), and whether they verified it on Battle.net; null
   * when there is no such character.
   */
  async findOwnership(
    characterId: string,
  ): Promise<{ discordUserId: string | null; verified: boolean } | null> {
    const character = await this.prisma.character.findUnique({
      where: { id: characterId },
      select: { verifiedAt: true, player: { select: { discordUserId: true } } },
    });
    return character
      ? {
          discordUserId: character.player?.discordUserId ?? null,
          verified: character.verifiedAt !== null,
        }
      : null;
  }

  /** The Discord id of the character's own player; null if it is unclaimed or doesn't exist. */
  async findOwnerDiscordId(characterId: string): Promise<string | null> {
    const character = await this.prisma.character.findUnique({
      where: { id: characterId },
      select: { player: { select: { discordUserId: true } } },
    });
    return character?.player?.discordUserId ?? null;
  }

  /**
   * `discordUserId` null: added unclaimed. A name a character already has on the server is that
   * character, not a new one (see `joinExisting`).
   */
  private async createForPlayer(
    guild: GuildServer,
    discordUserId: string | null,
    character: NewCharacter,
    names?: DiscordNames,
    allowAnyOwner = false,
  ): Promise<Exclude<AddResult, 'no-guild'>> {
    if (requiresLastName(guild.gameVersion) && character.lastName === '') {
      return 'last-name-required';
    }
    if (!classInGame(guild.gameVersion, character.class)) return 'unknown-class';
    if (rolesNotFor(guild.gameVersion, character.class, character.roles).length > 0) {
      return 'role-not-for-class';
    }
    // Race is required (a CHECK on the table refuses an empty one); still guarded here in case
    // it is ever blank, the same way class and roles fall back to "anything goes" for a version we
    // know nothing of.
    if (character.race !== '') {
      if (!raceInFaction(guild.gameVersion, guild.faction, character.race)) return 'unknown-race';
      const allowed = classesOfRace(guild.gameVersion, guild.faction, character.race);
      if (allowed && !allowed.includes(character.class)) return 'race-not-for-class';
    }

    // A name is unique on its server, whoever plays it. Checked before the player is registered, so a
    // refused name leaves no player behind; the unique index still catches two at the same moment.
    const taken = await this.prisma.character.findFirst({
      where: {
        gameVersion: guild.gameVersion,
        region: guild.region,
        realm: guild.realm,
        firstName: character.firstName,
        lastName: character.lastName,
      },
      select: { id: true, faction: true, player: { select: { discordUserId: true } } },
    });
    if (taken) {
      return this.joinExisting(guild, taken, discordUserId, character, names, allowAnyOwner);
    }

    const player = discordUserId === null ? null : await this.upsertPlayer(discordUserId, names);

    try {
      const created = await this.prisma.character.create({
        data: {
          playerId: player?.id ?? null,
          gameVersion: guild.gameVersion,
          region: guild.region,
          realm: guild.realm,
          faction: guild.faction,
          class: character.class,
          race: character.race,
          roles: character.roles,
          firstName: character.firstName,
          lastName: character.lastName,
          level: character.level,
        },
      });
      await this.prisma.characterGuildMembership.create({
        data: { characterId: created.id, guildId: guild.id },
      });
      this.realtime.publish(guild.id, 'characters');
      return 'created';
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return 'duplicate';
      }
      throw error;
    }
  }

  /**
   * Adding a name a character already has on the server (names are unique there, as in the game):
   * it is that character, so it joins the guild's roster rather than being refused — one taken off
   * the roster and added again, or one from another guild on the same server. It joins as it is
   * (its fields and its player stay), except that an unclaimed one becomes the player's it is added
   * for (`claimByAdding`). Another player's character joins only when an Officer adds it
   * (`allowAnyOwner`); a member adding someone else's name is refused, as is the other faction's.
   */
  private async joinExisting(
    guild: GuildServer,
    taken: { id: string; faction: Faction; player: { discordUserId: string } | null },
    discordUserId: string | null,
    character: NewCharacter,
    names: DiscordNames | undefined,
    allowAnyOwner: boolean,
  ): Promise<'claimed' | 'joined' | 'already-member' | 'wrong-faction' | 'duplicate'> {
    if (taken.faction !== guild.faction) return 'wrong-faction';
    if (taken.player === null && discordUserId !== null) {
      return this.claimByAdding(guild, taken.id, discordUserId, character, names);
    }
    if (taken.player !== null && taken.player.discordUserId !== discordUserId && !allowAnyOwner) {
      return 'duplicate';
    }
    const { count } = await this.prisma.characterGuildMembership.createMany({
      data: [{ characterId: taken.id, guildId: guild.id }],
      skipDuplicates: true,
    });
    if (count === 0) return 'already-member';
    this.realtime.publish(guild.id, 'characters');
    return 'joined';
  }

  /**
   * Adding a character whose name an unclaimed one has on the server: that one becomes the player's,
   * with what they filled in (class, race, roles, level), and joins the guild's roster if it isn't
   * on it yet. Only while it is still unclaimed (someone else may have claimed it meanwhile).
   */
  private async claimByAdding(
    guild: GuildServer,
    characterId: string,
    discordUserId: string,
    character: NewCharacter,
    names?: DiscordNames,
  ): Promise<'claimed' | 'duplicate'> {
    const player = await this.upsertPlayer(discordUserId, names);
    const { count } = await this.prisma.character.updateMany({
      where: { id: characterId, playerId: null },
      data: {
        playerId: player.id,
        class: character.class,
        race: character.race,
        roles: character.roles,
        ...(character.level === undefined ? {} : { level: character.level }),
      },
    });
    if (count === 0) return 'duplicate';
    await this.prisma.characterGuildMembership.createMany({
      data: [{ characterId, guildId: guild.id }],
      skipDuplicates: true,
    });
    this.realtime.publish(guild.id, 'characters');
    await this.publishToItsGuilds(characterId);
    return 'claimed';
  }

  /** Returns null if this Discord server isn't linked to a guild. */
  async list(owner: CharacterOwner): Promise<CharacterSummary[] | null> {
    const guild = await this.findGuildByServer(owner.discordServerId);
    if (!guild) {
      return null;
    }
    const player = await this.prisma.player.findUnique({
      where: { discordUserId: owner.discordUserId },
    });
    if (!player) return [];
    const characters = await this.prisma.character.findMany({
      where: { playerId: player.id, guilds: { some: { guildId: guild.id } } },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      // This guild's membership, for the roles it plays here rather than its own.
      select: {
        ...CHARACTER_SELECT,
        guilds: { where: { guildId: guild.id }, select: { roles: true } },
      },
    });
    return characters.map(({ guilds, ...character }) => ({
      ...character,
      roles: rolesInGuild(character.roles, guilds[0]?.roles),
    }));
  }

  async remove(
    owner: CharacterOwner,
    name: CharacterName,
  ): Promise<'removed' | 'not-found' | 'no-guild'> {
    const guild = await this.findGuildByServer(owner.discordServerId);
    if (!guild) {
      return 'no-guild';
    }
    const character = await this.prisma.character.findFirst({
      where: {
        firstName: name.firstName,
        lastName: name.lastName,
        player: { discordUserId: owner.discordUserId },
        guilds: { some: { guildId: guild.id } },
      },
      select: { id: true },
    });
    if (!character) {
      return 'not-found';
    }
    return this.removeFromGuild(guild.id, character.id);
  }

  private upsertPlayer(discordUserId: string, names?: DiscordNames) {
    return this.prisma.player.upsert({
      where: { discordUserId },
      create: {
        discordUserId,
        discordUsername: names?.username,
        discordDisplayName: names?.displayName,
      },
      update: {
        discordUsername: names?.username,
        discordDisplayName: names?.displayName,
      },
    });
  }

  /** Every guild this character is a member of gets told its roster changed. */
  private async publishToItsGuilds(characterId: string): Promise<void> {
    const memberships = await this.prisma.characterGuildMembership.findMany({
      where: { characterId },
      select: { guildId: true },
    });
    for (const { guildId } of memberships) this.realtime.publish(guildId, 'characters');
  }

  findGuildByServer(discordServerId: string) {
    return this.prisma.guild.findFirst({
      where: { servers: { some: { discordId: discordServerId } } },
      select: { id: true, gameVersion: true, faction: true, region: true, realm: true },
    });
  }
}
