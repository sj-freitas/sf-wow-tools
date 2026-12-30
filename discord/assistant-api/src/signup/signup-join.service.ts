import { HttpException, Injectable, Optional } from '@nestjs/common';
import type { Role } from '@prisma/client';
import { ArmoryLookupService } from '../armory/armory-lookup.service';
import { CharacterLogService, tracked } from '../characters/character-log.service';
import { formatCharacterName, parseCharacterName } from '../characters/character-name';
import { CharactersService } from '../characters/characters.service';
import { GuildAttributesService } from '../characters/guild-attributes.service';
import { roleOfLabel } from '../characters/role-labels';
import { PrismaService } from '../database/prisma.service';
import {
  armoryNamespaceFor,
  armoryRulesetOf,
  lastNameRequiredMessage,
  requiresLastName,
  rolesOfClass,
} from '../game/games';
import type { SignupGuild } from './signup-events.service';

/** Who is adding the character: the Discord user who pressed the button, with their names. */
export interface JoiningPerson {
  discordUserId: string;
  /** Their Discord account name, and their nick here: stored with the player, which may be new. */
  username?: string;
  displayName?: string | null;
}

/** The character that was added, so the flow can go on to ask which roles it plays. */
export interface AddedCharacter {
  id: string;
  /** The roles it plays now: what its talents say, or every role its class can play. */
  roles: Role[];
  /** Every role its class can play in this version: what there is to choose from. */
  canPlay: Role[];
}

/** Either the character is on the roster now, or nothing happened and `problem` says why. */
export type JoinResult =
  | { added: true; summary: string; character: AddedCharacter | null }
  | { added: false; problem: string };

/**
 * "Add a character" in Discord: someone signing up who has no character yet types its name, and
 * the armory fills the rest in (race, class, level and the roles of its talents), so they never
 * have to open the website. The character goes on the guild's roster as theirs — their Discord
 * name becomes their player — with every label the guild gives on join ("PuG").
 *
 * It only ever adds to the guild whose event they pressed, and only a character of that guild's
 * server: the armory is asked in the guild's game version and region, and what it answers must be
 * on the guild's server too. Everything a guild would refuse on the website (another player's
 * character, the other faction, a race or class the version doesn't have) is refused here with the
 * same words.
 */
@Injectable()
export class SignupJoinService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly characters: CharactersService,
    private readonly armory: ArmoryLookupService,
    private readonly attributes: GuildAttributesService,
    @Optional() private readonly log?: CharacterLogService,
  ) {}

  /** Whether the guild's game version has an armory at all: without one there is nothing to ask. */
  canAdd(guild: SignupGuild): boolean {
    return armoryNamespaceFor(guild.gameVersion, guild.region) !== null;
  }

  async addFromArmory(
    guild: SignupGuild,
    person: JoiningPerson,
    typed: { firstName: string; lastName: string },
  ): Promise<JoinResult> {
    const first = typed.firstName.trim();
    const last = typed.lastName.trim();
    const name = parseCharacterName(last === '' ? first : `${first}-${last}`);
    if (!name) {
      return {
        added: false,
        problem: 'A name is 2 to 12 letters, no digits or punctuation. Try again.',
      };
    }
    if (requiresLastName(guild.gameVersion) && name.lastName === '') {
      return { added: false, problem: lastNameRequiredMessage(guild.gameVersion) };
    }
    const written = formatCharacterName(name);

    let found;
    try {
      found = await this.armory.forVersion(
        guild.gameVersion,
        guild.region,
        name.firstName,
        name.lastName,
      );
    } catch (error) {
      if (error instanceof HttpException) {
        return { added: false, problem: `${error.message} Add it on the website instead.` };
      }
      throw error;
    }
    // The armory gives the server as its rule set ("Roleplay"), the same check as Verify with
    // Battle.net: a character of another server is not this guild's to add.
    const ruleset = armoryRulesetOf(guild.gameVersion, guild.region, guild.realm);
    if (ruleset && found.realm && found.realm.toLowerCase() !== ruleset.toLowerCase()) {
      return {
        added: false,
        problem: `The armory has **${written}** on ${found.realm}, not on ${guild.realm}. Check the name.`,
      };
    }

    const by = person.displayName ?? person.username ?? person.discordUserId;
    const result = await tracked(this.log, guild.id, name, by, () =>
      this.characters.addToGuild(
        guild.id,
        person.discordUserId,
        {
          firstName: name.firstName,
          lastName: name.lastName,
          class: found.class,
          race: found.race,
          // What its talents say it plays, or every role its class can play when they say nothing.
          roles: found.specs.roles.length > 0 ? found.specs.roles : classRoles(guild, found.class),
          level: found.level,
        },
        { username: person.username, displayName: person.displayName ?? null },
      ),
    );
    // Added, claimed (the name was an unclaimed character's) or joined (it already existed on the
    // server): it is on the roster. Listed as strings, so a new outcome of `addToGuild` is a
    // refusal here until it is named, rather than silently counting as a success.
    if (!['created', 'claimed', 'joined'].includes(result)) {
      return { added: false, problem: refusal(result, written, guild) };
    }

    const character = await this.prisma.character.findFirst({
      where: {
        gameVersion: guild.gameVersion,
        region: guild.region,
        realm: guild.realm,
        firstName: name.firstName,
        lastName: name.lastName,
      },
      select: { id: true, class: true, roles: true },
    });
    const labels = character
      ? await tracked(this.log, guild.id, character.id, by, () =>
          this.attributes.giveOnJoin(guild.id, character.id),
        )
      : [];
    const described = `${found.race} ${found.class}, level ${found.level}`;
    return {
      added: true,
      character: character && {
        id: character.id,
        roles: character.roles,
        canPlay: classRoles(guild, character.class),
      },
      summary:
        `**${written}** is on ${guild.name}'s roster: ${described}` +
        (labels.length > 0 ? ` · ${labels.join(', ')}` : '') +
        '.',
    };
  }

  /**
   * The roles they said they play, for a character of this guild's roster: written to the
   * membership and to the character itself, which is the same guild-addressed edit the website
   * makes (`CharacterActionsService.update`), so another guild's roster keeps what it said. Only
   * roles the class can play are ever offered, so a refusal means something moved underneath;
   * it comes back as the sentence to show, null when it was saved. `by`: who said it, for the
   * character's log.
   */
  async setRoles(
    guild: SignupGuild,
    characterId: string,
    roles: Role[],
    by: string | null = null,
  ): Promise<string | null> {
    return tracked(this.log, guild.id, characterId, by, async () => {
      try {
        await this.characters.update(characterId, { roles });
      } catch (error) {
        if (error instanceof HttpException) return error.message;
        throw error;
      }
      const result = await this.characters.setGuildRoles(guild.id, characterId, roles);
      return result === 'not-found' ? `That character is not on ${guild.name}'s roster.` : null;
    });
  }
}

/** The roles a class can play in this version, as roles (`rolesOfClass` answers their labels). */
const classRoles = (guild: SignupGuild, characterClass: string): Role[] =>
  rolesOfClass(guild.gameVersion, characterClass)
    .map((label) => roleOfLabel(label))
    .filter((role): role is Role => role !== undefined);

/** Why the guild wouldn't take it, in the words the website uses. */
function refusal(result: string, written: string, guild: SignupGuild): string {
  switch (result) {
    case 'duplicate':
      return `**${written}** on ${guild.realm} is someone else's character. Ask an Officer to add it.`;
    case 'already-member':
      return `**${written}** is already on ${guild.name}'s roster.`;
    case 'wrong-faction':
      return `**${written}** is of the other faction than ${guild.name}.`;
    case 'unknown-class':
    case 'unknown-race':
    case 'race-not-for-class':
    case 'role-not-for-class':
      return `The armory's **${written}** doesn't fit ${guild.gameVersion} as this guild plays it. Add it on the website instead.`;
    default:
      return `**${written}** could not be added. Add it on the website instead.`;
  }
}
