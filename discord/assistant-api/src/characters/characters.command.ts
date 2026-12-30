import { Injectable, Optional } from '@nestjs/common';
import { Command } from '../bot/decorators/command.decorator';
import {
  getNumberOption,
  getInvokerId,
  getStringOption,
  type DiscordInteraction,
} from '../bot/discord-interaction.types';
import { isWowClass, isWowRace } from '../game/games';
import { CharacterLogService, tracked } from './character-log.service';
import { formatCharacterName, parseCharacterName, type CharacterName } from './character-name';
import { CharactersService, type CharacterOwner } from './characters.service';
import type { Role } from '@prisma/client';

const ROLE_LABELS: Record<Role, string> = {
  TANK: 'Tank',
  HEALER: 'Healer',
  MELEE_DPS: 'Melee DPS',
  RANGED_DPS: 'Ranged DPS',
};

const SERVER_ONLY = 'This command can only be used inside a server.';
const NO_GUILD = "This server isn't linked to a guild yet.";
const BAD_NAME =
  'Invalid name. Use `Name` or `Name-Lastname` (a dash between first and last name). ' +
  'Letters only (any alphabet, no numbers), at least 2 letters each.';

@Injectable()
export class CharactersCommand {
  constructor(
    private readonly charactersService: CharactersService,
    @Optional() private readonly log?: CharacterLogService,
  ) {}

  @Command('character-add', { ephemeral: true })
  async add(interaction: DiscordInteraction): Promise<string> {
    const owner = ownerOf(interaction);
    if (!owner) {
      return SERVER_ONLY;
    }
    const name = parseCharacterName(getStringOption(interaction, 'name') ?? '');
    if (!name) {
      return BAD_NAME;
    }
    const characterClass = getStringOption(interaction, 'class') ?? '';
    const race = getStringOption(interaction, 'race') ?? '';
    const role = getStringOption(interaction, 'role') as Role;
    if (!isWowClass(characterClass) || !isWowRace(race) || !(role in ROLE_LABELS)) {
      return 'Unknown class, race or role.';
    }

    const result = await this.logged(owner, name, () =>
      this.charactersService.add(owner, {
        ...name,
        class: characterClass,
        race,
        roles: [role],
        level: getNumberOption(interaction, 'level'),
      }),
    );
    const label = formatCharacterName(name);
    if (result === 'no-guild') return NO_GUILD;
    if (result === 'last-name-required') {
      return "This guild's game version needs a last name: use `Name-Lastname`.";
    }
    if (result === 'role-not-for-class') {
      return `A ${characterClass} in this guild's game version cannot be a ${ROLE_LABELS[role]}.`;
    }
    if (result === 'unknown-class')
      return `This guild's game version has no ${characterClass} class.`;
    if (result === 'unknown-race') return `${race} is not a race of this guild's faction.`;
    if (result === 'race-not-for-class')
      return `A ${race} in this guild's game version cannot be a ${characterClass}.`;
    if (result === 'duplicate') {
      return `${label} on this server is someone else's character: only an Officer can add it to the roster.`;
    }
    if (result === 'already-member') return `${label} is already on this guild's roster.`;
    if (result === 'wrong-faction') {
      return `${label} on this server is of the other faction than this guild's.`;
    }
    if (result === 'joined') {
      return `${label} was already on this server: it is on this guild's roster now, as it was.`;
    }
    if (result === 'claimed') {
      return `${label} was on the roster with no player: it is yours now (${race} ${characterClass}, ${ROLE_LABELS[role]}).`;
    }
    return `Added ${label} (${race} ${characterClass}, ${ROLE_LABELS[role]}).`;
  }

  @Command('character-list', { ephemeral: true })
  async list(interaction: DiscordInteraction): Promise<string> {
    const owner = ownerOf(interaction);
    if (!owner) {
      return SERVER_ONLY;
    }
    const characters = await this.charactersService.list(owner);
    if (!characters) return NO_GUILD;
    if (characters.length === 0) return "You haven't registered any characters yet.";

    return characters
      .map((character) => {
        const roles = character.roles.map((role) => ROLE_LABELS[role]).join('/');
        return `${formatCharacterName(character)} - ${character.class} (${roles}), level ${character.level}`;
      })
      .join('\n');
  }

  @Command('character-remove', { ephemeral: true })
  async remove(interaction: DiscordInteraction): Promise<string> {
    const owner = ownerOf(interaction);
    if (!owner) {
      return SERVER_ONLY;
    }
    const name = parseCharacterName(getStringOption(interaction, 'name') ?? '');
    if (!name) {
      return BAD_NAME;
    }

    const result = await this.logged(owner, name, () => this.charactersService.remove(owner, name));
    const label = formatCharacterName(name);
    if (result === 'no-guild') return NO_GUILD;
    if (result === 'not-found') return `You don't have a character named ${label}.`;
    return `Removed ${label} from this server's roster.`;
  }

  /** `work`, told in the guild's log of the character, when the server is a guild's. */
  private async logged<T>(
    owner: CharacterOwner,
    name: CharacterName,
    work: () => Promise<T>,
  ): Promise<T> {
    const guild =
      this.log && (await this.charactersService.findGuildByServer(owner.discordServerId));
    if (!guild) return work();
    return tracked(
      this.log,
      guild.id,
      name,
      owner.displayName ?? owner.username ?? owner.discordUserId,
      work,
    );
  }
}

function ownerOf(interaction: DiscordInteraction): CharacterOwner | null {
  const discordUserId = getInvokerId(interaction);
  if (!interaction.guild_id || !discordUserId) {
    return null;
  }
  const user = interaction.member?.user ?? interaction.user;
  return {
    discordServerId: interaction.guild_id,
    discordUserId,
    username: user?.username,
    displayName: interaction.member?.nick ?? user?.global_name,
  };
}
