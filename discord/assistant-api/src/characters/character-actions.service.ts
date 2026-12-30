import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma, type Role } from '@prisma/client';
import type { SessionUser } from '../auth/auth.types';
import {
  canEditCharacter,
  canManageAllCharacters,
  type GuildAccessFlags,
} from '../auth/access-rules';
import { GuildAccessService } from '../auth/guild-access.service';
import { isWowClass } from '../game/games';
import { CharacterLogService, tracked } from './character-log.service';
import { formatCharacterName, parseCharacterName } from './character-name';
import {
  CharactersService,
  type CharacterSummary,
  type CharacterUpdate,
  type Namesake,
} from './characters.service';

/** Who a character is moved to (null: no one). */
interface NewOwner {
  discordUserId: string | null;
  names?: { username?: string; displayName?: string | null };
}

const ROLES: readonly Role[] = ['TANK', 'HEALER', 'MELEE_DPS', 'RANGED_DPS'];
const DISCORD_ID = /^\d{15,25}$/;

/**
 * The fields of an edit that say how the guild plays a character rather than what the character
 * is. They belong to the character's place in this guild, like its attributes, so Officers set
 * them even on a character its player verified on Battle.net (see `update`).
 */
const GUILD_OWN_FIELDS: ReadonlySet<string> = new Set(['roles', 'mainSpec']);

/**
 * Managing a guild's characters as a user: who may do what (Officers every player's characters,
 * any other member of the guild only their own), the checks on the fields, and the API's errors.
 * The backoffice (`CharactersAdminController`) and the MCP server (`CharactersMcpTools`) both go
 * through here, so the rules are the same whichever way a change comes in, and so is what the
 * guild's Officers' log of the character says about it (`CharacterLogService`).
 */
@Injectable()
export class CharacterActionsService {
  constructor(
    private readonly charactersService: CharactersService,
    private readonly guildAccess: GuildAccessService,
    @Optional() private readonly log?: CharacterLogService,
  ) {}

  /**
   * Adds a new character: the user's, (for an Officer) another member's by `discordUserId`, or (for
   * an Officer, `unclaimed: true`) no one's yet. A name a character already has on the server puts
   * that character on the roster instead, as it is: an unclaimed one is claimed for whoever it is
   * being added for; another player's stays theirs, and only an Officer can add it.
   */
  async create(user: SessionUser, guildId: string, body: Record<string, unknown>): Promise<void> {
    const access = await this.guildAccess.find(user.id, guildId);
    if (!access) {
      throw new ForbiddenException('You are not a member of this guild');
    }
    const unclaimed = body.unclaimed === true;
    if (unclaimed && !canManageAllCharacters(access)) {
      throw new ForbiddenException('Only Officers can add a character no one has claimed');
    }
    if (unclaimed && body.discordUserId !== undefined) {
      throw new BadRequestException('An unclaimed character has no discordUserId');
    }

    const name = parseCharacterName(typeof body.name === 'string' ? body.name : '');
    if (!name) {
      throw new BadRequestException(
        'name must be Name or Name-Lastname (letters, at least 2 each)',
      );
    }
    const fields = parseFields(body, { partial: false });
    const target = unclaimed ? null : await this.resolveTargetUser(user, guildId, access, body);

    const result = await tracked(this.log, guildId, name, user.displayName, () =>
      this.charactersService.addToGuild(
        guildId,
        target?.id ?? null,
        {
          ...name,
          class: fields.class as string,
          race: fields.race as string,
          roles: fields.roles as Role[],
          level: fields.level,
        },
        target?.names,
        canManageAllCharacters(access),
      ),
    );
    if (result === 'duplicate') {
      throw new ConflictException(
        `${formatCharacterName(name)} on this server is someone else's character: only an Officer can add it to the roster`,
      );
    }
    if (result === 'already-member') {
      throw new ConflictException(`${formatCharacterName(name)} is already on this guild's roster`);
    }
    if (result === 'wrong-faction') {
      throw new ConflictException(
        `${formatCharacterName(name)} on this server is of the other faction than this guild's`,
      );
    }
    if (result === 'no-guild') {
      throw new NotFoundException('Guild not found');
    }
    if (result === 'role-not-for-class') {
      throw new BadRequestException(
        "That class cannot play those roles in this guild's game version",
      );
    }
    if (result === 'unknown-class') {
      throw new BadRequestException("This guild's game version has no such class");
    }
    if (result === 'unknown-race') {
      throw new BadRequestException("That race is not in this guild's faction");
    }
    if (result === 'race-not-for-class') {
      throw new BadRequestException("That race cannot be that class in this guild's game version");
    }
    if (result === 'last-name-required') {
      throw new BadRequestException(
        "This guild's game version needs a last name: use Name-Lastname",
      );
    }
  }

  /**
   * The user's (or, for an Officer, another member's) characters already on this guild's server
   * and faction that are not in it yet — offered as "migrate" instead of adding a duplicate.
   */
  async migratable(
    user: SessionUser,
    guildId: string,
    discordUserId: string | undefined,
  ): Promise<CharacterSummary[]> {
    const access = await this.guildAccess.find(user.id, guildId);
    if (!access) {
      throw new ForbiddenException('You are not a member of this guild');
    }
    const target = await this.resolveTargetUser(user, guildId, access, { discordUserId });
    return this.charactersService.migrateCandidates(guildId, target.id);
  }

  /** Adds an existing character (the user's, or anyone's for an Officer) to this guild. */
  async migrate(user: SessionUser, guildId: string, id: string): Promise<void> {
    const access = await this.guildAccess.find(user.id, guildId);
    if (!access) {
      throw new ForbiddenException('You are not a member of this guild');
    }
    const result = await tracked(this.log, guildId, id, user.displayName, () =>
      this.charactersService.migrate(guildId, id, user.discordId, canManageAllCharacters(access)),
    );
    if (result === 'not-found' || result === 'no-guild') {
      throw new NotFoundException('Character not found');
    }
    if (result === 'forbidden') {
      throw new ForbiddenException('You can only migrate your own characters');
    }
    if (result === 'wrong-server') {
      throw new BadRequestException("That character is not on this guild's server");
    }
    if (result === 'wrong-faction') {
      throw new BadRequestException("That character's faction does not match this guild's");
    }
    if (result === 'already-member') {
      throw new ConflictException('That character is already in this guild');
    }
  }

  /**
   * Changes a character's fields; `discordUserId` moves it to another player (Officers).
   *
   * An edit that only asks for the fields the guild owns (its roles and main spec) is the guild's
   * business, so Officers may make it even on a character verified on Battle.net; what the
   * character is (name, class, race, level, who plays it) stays its player's alone from then on.
   *
   * `roles` are written twice over: to this guild's membership, which is what its roster and posts
   * read from then on, and to the character itself, which is what a guild that has never said
   * anything plays it as and what it plays on no roster at all. So two guilds can play the same
   * character differently, each by saying so (`CharactersService.setGuildRoles`).
   *
   * A name another character has on the server (names are unique there) says this one is that
   * character: the two become one (`merge`), and the rest of the edit is not applied.
   */
  async update(
    user: SessionUser,
    guildId: string,
    id: string,
    body: Record<string, unknown>,
  ): Promise<void> {
    const guildsOwn = Object.keys(body).every((field) => GUILD_OWN_FIELDS.has(field));
    await this.assertCanEdit(user, guildId, id, { evenIfVerified: guildsOwn });
    const patch = parseFields(body, { partial: true });
    const newOwner = await this.parseNewOwner(user, guildId, body);
    if (body.name !== undefined) {
      const name = parseCharacterName(typeof body.name === 'string' ? body.name : '');
      if (!name) {
        throw new BadRequestException(
          'name must be Name or Name-Lastname (letters, at least 2 each)',
        );
      }
      Object.assign(patch, name);
      const namesake = await this.charactersService.findNamesake(id, name);
      if (namesake) {
        await this.merge(user, guildId, id, namesake);
        return;
      }
    }
    // Read before the roles change, so `mainSpec: null` and "no mainSpec in the body" stay apart.
    const mainSpec = parseMainSpec(body);
    await tracked(this.log, guildId, id, user.displayName, () =>
      this.applyUpdate(guildId, id, patch, newOwner, mainSpec),
    );
  }

  /** The writes of an edit already checked (`update`). */
  private async applyUpdate(
    guildId: string,
    id: string,
    patch: CharacterUpdate,
    newOwner: NewOwner | undefined,
    mainSpec: Role | null | undefined,
  ): Promise<void> {
    try {
      await this.charactersService.update(id, patch, newOwner);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('There is already a character with this name on this server');
      }
      throw error;
    }
    // What this guild plays it as, beside the character's own that `update` just wrote.
    if (patch.roles !== undefined) {
      const result = await this.charactersService.setGuildRoles(guildId, id, patch.roles);
      if (result === 'not-found') throw new NotFoundException('Character not found');
    }
    // After the roles: a PATCH that widens the roles and names a new main spec in one go is
    // checked against the roles it ends up with.
    if (mainSpec !== undefined) {
      const result = await this.charactersService.setMainSpec(guildId, id, mainSpec);
      if (result === 'not-found') throw new NotFoundException('Character not found');
      if (result === 'not-a-role') {
        throw new BadRequestException('mainSpec must be one of its roles in this guild');
      }
    }
  }

  /**
   * Renaming a character to the name `namesake` has on the server: it becomes that one, which keeps
   * its own fields and player (see `CharactersService.mergeInto`). The user can already edit the
   * renamed one; the other must be theirs or no one's, or the user an Officer, as for adding it.
   */
  private async merge(
    user: SessionUser,
    guildId: string,
    id: string,
    namesake: Namesake,
  ): Promise<void> {
    const access = await this.guildAccess.find(user.id, guildId);
    if (
      namesake.player !== null &&
      namesake.player.discordUserId !== user.discordId &&
      !(access && canManageAllCharacters(access))
    ) {
      throw new ConflictException(
        "That name on this server is someone else's character: only an Officer can make this one that character",
      );
    }
    const result = await tracked(
      this.log,
      guildId,
      id,
      user.displayName,
      () => this.charactersService.mergeInto(id, namesake.id),
      { becomes: namesake.id },
    );
    if (result === 'not-found') throw new NotFoundException('Character not found');
    if (result === 'wrong-server') {
      throw new ConflictException('The character with that name is on another server');
    }
    if (result === 'wrong-faction') {
      throw new ConflictException(
        'The character with that name on this server is of the other faction',
      );
    }
  }

  /**
   * The user says an unclaimed character on the guild's roster is theirs (any member of the guild):
   * it becomes theirs. Officers can still move it to someone else if that was wrong.
   */
  async claim(user: SessionUser, guildId: string, id: string): Promise<void> {
    if (!(await this.guildAccess.find(user.id, guildId))) {
      throw new ForbiddenException('You are not a member of this guild');
    }
    const result = await tracked(this.log, guildId, id, user.displayName, () =>
      this.charactersService.claim(guildId, id, user.discordId, {
        username: user.username,
        displayName: user.displayName === user.username ? null : user.displayName,
      }),
    );
    if (result === 'not-found') throw new NotFoundException('Character not found');
    if (result === 'already-claimed') {
      throw new ConflictException('Someone already plays this character');
    }
  }

  /** Removes the character from this guild's roster only; it (and its other guilds) are kept. */
  async remove(user: SessionUser, guildId: string, id: string): Promise<void> {
    // Taking it off the roster is the guild's business: Officers can, even for a verified one.
    await this.assertCanEdit(user, guildId, id, { evenIfVerified: true });
    const result = await tracked(this.log, guildId, id, user.displayName, () =>
      this.charactersService.removeFromGuild(guildId, id),
    );
    if (result === 'not-found') throw new NotFoundException('Character not found');
  }

  /**
   * Who the request is for: the user, unless they are an Officer asking for someone else (a
   * member of the guild's servers) by `discordUserId`.
   */
  private async resolveTargetUser(
    user: SessionUser,
    guildId: string,
    access: GuildAccessFlags,
    body: { discordUserId?: unknown },
  ): Promise<{ id: string; names: { username: string; displayName: string | null } }> {
    const self = {
      id: user.discordId,
      names: {
        username: user.username,
        displayName: user.displayName === user.username ? null : user.displayName,
      },
    };
    if (body.discordUserId === undefined || body.discordUserId === user.discordId) return self;
    if (!canManageAllCharacters(access)) {
      throw new ForbiddenException('You can only act for yourself');
    }
    if (typeof body.discordUserId !== 'string' || !DISCORD_ID.test(body.discordUserId)) {
      throw new BadRequestException('discordUserId must be a Discord user id (digits)');
    }
    const names = await this.charactersService.findGuildMemberNames(guildId, body.discordUserId);
    if (!names) {
      throw new BadRequestException(
        "That user is not a member of any of this guild's Discord servers",
      );
    }
    return { id: body.discordUserId, names };
  }

  /**
   * Moving a character to another Discord user is for Officers, and only to a member of the guild's
   * servers; `discordUserId: null` makes it unclaimed (Officers too). Returns nothing when the body
   * does not ask for it.
   */
  private async parseNewOwner(
    user: SessionUser,
    guildId: string,
    body: Record<string, unknown>,
  ): Promise<NewOwner | undefined> {
    if (body.discordUserId === undefined) return undefined;
    if (body.discordUserId === null) {
      const access = await this.guildAccess.find(user.id, guildId);
      if (!access || !canManageAllCharacters(access)) {
        throw new ForbiddenException('Only Officers can make a character unclaimed');
      }
      return { discordUserId: null };
    }
    if (typeof body.discordUserId !== 'string' || !DISCORD_ID.test(body.discordUserId)) {
      throw new BadRequestException('discordUserId must be a Discord user id (digits)');
    }
    if (body.discordUserId === user.discordId) return undefined;
    const access = await this.guildAccess.find(user.id, guildId);
    if (!access || !canManageAllCharacters(access)) {
      throw new ForbiddenException('Only Officers can move a character to another player');
    }
    const names = await this.charactersService.findGuildMemberNames(guildId, body.discordUserId);
    if (!names) {
      throw new BadRequestException(
        "That user is not a member of any of this guild's Discord servers",
      );
    }
    return { discordUserId: body.discordUserId, names };
  }

  /**
   * Officers can edit any character of their guild; members only their own. A character verified
   * on Battle.net only its player (unless `evenIfVerified`: taking it off the guild's roster, or
   * changing the roles and main spec it has in this guild).
   */
  private async assertCanEdit(
    user: SessionUser,
    guildId: string,
    characterId: string,
    { evenIfVerified = false }: { evenIfVerified?: boolean } = {},
  ): Promise<void> {
    const access = await this.guildAccess.find(user.id, guildId);
    const ownership = await this.charactersService.findOwnership(characterId);
    if (!ownership) {
      throw new NotFoundException('Character not found');
    }
    const verified = ownership.verified && !evenIfVerified;
    if (!canEditCharacter(access, ownership.discordUserId, user.discordId, verified)) {
      throw new ForbiddenException(
        verified && access?.isOfficer
          ? 'Its player verified this character on Battle.net: only they can change what it is. Its roles and main spec in this guild are still yours to set.'
          : ownership.discordUserId === null
            ? 'No one has claimed this character yet: claim it first if it is yours'
            : 'You can only change your own characters',
      );
    }
  }
}

/**
 * `mainSpec` in an edit: a role to make the character's main spec in this guild, null to clear it,
 * or undefined when the request doesn't mention it (then it is left as it is). Whether the role is
 * one the character plays is the service's check, against the roles the same request leaves it with.
 */
function parseMainSpec(body: Record<string, unknown>): Role | null | undefined {
  if (body.mainSpec === undefined) return undefined;
  if (body.mainSpec === null) return null;
  if (!ROLES.includes(body.mainSpec as Role)) {
    throw new BadRequestException(`mainSpec must be null or one of ${ROLES.join(', ')}`);
  }
  return body.mainSpec as Role;
}

function parseFields(
  body: Record<string, unknown>,
  options: { partial: boolean },
): CharacterUpdate {
  const fields: CharacterUpdate = {};
  const missing = (key: string): void => {
    if (!options.partial) throw new BadRequestException(`${key} is required`);
  };

  if (body.class !== undefined) {
    if (typeof body.class !== 'string' || !isWowClass(body.class)) {
      throw new BadRequestException('Unknown class');
    }
    fields.class = body.class;
  } else missing('class');

  // Checked against the character's faction (the guild's, for a new one) in the service.
  if (body.race !== undefined) {
    if (typeof body.race !== 'string' || body.race === '') {
      throw new BadRequestException('race is required');
    }
    fields.race = body.race;
  } else missing('race');

  // A new character's faction always comes from the guild it is created in; only an edit (a
  // deliberate faction change) may set it.
  if (options.partial && body.faction !== undefined) {
    if (body.faction !== 'ALLIANCE' && body.faction !== 'HORDE') {
      throw new BadRequestException('faction must be ALLIANCE or HORDE');
    }
    fields.faction = body.faction;
  }

  if (body.roles !== undefined) {
    const roles = body.roles;
    if (
      !Array.isArray(roles) ||
      roles.length === 0 ||
      !roles.every((role): role is Role => ROLES.includes(role as Role))
    ) {
      throw new BadRequestException('roles must be a non-empty list of valid roles');
    }
    fields.roles = [...new Set(roles)];
  } else missing('roles');

  if (body.level !== undefined) {
    if (
      !Number.isInteger(body.level) ||
      (body.level as number) < 1 ||
      (body.level as number) > 100
    ) {
      throw new BadRequestException('level must be an integer between 1 and 100');
    }
    fields.level = body.level as number;
  }
  return fields;
}
