import { Injectable } from '@nestjs/common';
import { DiscordOAuthService } from '../auth/discord-oauth.service';
import { PrismaService } from '../database/prisma.service';
import { playableMainSpec, rolesInGuild } from '../characters/role-labels';
import { CharacterDto, PlayerDto, type Role } from './dto/player.dto';

const MAX_NAME_LOOKUPS = 100;

/**
 * What a roster row holds. `guilds` is the one membership of the guild being listed, for the
 * `roles` and `mainSpec` it has there (per guild, so neither can come off the character itself);
 * `toCharacter` flattens it, falling back to the character's own roles when the guild has set none.
 */
const characterFields = (guildId: string) =>
  ({
    id: true,
    class: true,
    race: true,
    roles: true,
    firstName: true,
    lastName: true,
    level: true,
    verifiedAt: true,
    guilds: { where: { guildId }, select: { roles: true, mainSpec: true } },
  }) as const;

type CharacterRow = Omit<CharacterDto, 'mainSpec' | 'verified'> & {
  verifiedAt: Date | null;
  guilds: { roles: Role[]; mainSpec: Role | null }[];
};

const toCharacter = ({ guilds, verifiedAt, ...character }: CharacterRow): CharacterDto => {
  const roles = rolesInGuild(character.roles, guilds[0]?.roles);
  return {
    ...character,
    roles,
    verified: verifiedAt !== null,
    mainSpec: playableMainSpec(roles, guilds[0]?.mainSpec ?? null),
  };
};

@Injectable()
export class PlayersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly discord: DiscordOAuthService,
  ) {}

  /** The players with at least one character in one guild's roster, each with that guild's characters only
   * (a player's characters on other servers, or not yet in this guild, are not this guild's business). */
  findForGuild(guildId: string): Promise<PlayerDto[]> {
    return this.findMany(guildId);
  }

  /**
   * The guild's unclaimed characters: on its roster, no one has said they play them yet (added
   * from the armory). The roster shows them with the players, as Social.
   */
  async findUnclaimedForGuild(guildId: string): Promise<CharacterDto[]> {
    const characters = await this.prisma.character.findMany({
      where: { playerId: null, guilds: { some: { guildId } } },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      select: characterFields(guildId),
    });
    return characters.map(toCharacter);
  }

  /**
   * Looks up (and stores) the Discord username of the guild's players we don't
   * know by name yet, e.g. registered before names were tracked. An explicit
   * action, not part of listing, so reads never call Discord. Returns how many
   * players were updated.
   */
  async refreshMissingNames(guildId: string): Promise<number> {
    const missing = await this.prisma.player.findMany({
      where: {
        discordUsername: null,
        discordDisplayName: null,
        characters: { some: { guilds: { some: { guildId } } } },
      },
      select: { id: true, discordUserId: true },
      take: MAX_NAME_LOOKUPS,
    });
    const results = await Promise.all(
      missing.map(async (player) => {
        try {
          const profile = await this.discord.fetchUserById(player.discordUserId);
          await this.prisma.player.update({
            where: { id: player.id },
            data: { discordUsername: profile.username, discordDisplayName: profile.global_name },
          });
          return true;
        } catch {
          return false; // Unknown or deleted user: keep showing the id.
        }
      }),
    );
    return results.filter(Boolean).length;
  }

  /** Players in the guild managed from the given Discord server (by Discord id). */
  async findForDiscordServer(discordServerId: string): Promise<PlayerDto[]> {
    const guild = await this.prisma.guild.findFirst({
      where: { servers: { some: { discordId: discordServerId } } },
      select: { id: true },
    });
    return guild ? this.findMany(guild.id) : [];
  }

  private async findMany(guildId: string): Promise<PlayerDto[]> {
    const players = await this.prisma.player.findMany({
      where: { characters: { some: { guilds: { some: { guildId } } } } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        discordUserId: true,
        discordUsername: true,
        discordDisplayName: true,
        characters: {
          where: { guilds: { some: { guildId } } },
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
          select: characterFields(guildId),
        },
      },
    });
    return players.map((player) => ({ ...player, characters: player.characters.map(toCharacter) }));
  }
}
