import {
  BadGatewayException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GuildAccessService } from '../auth/guild-access.service';
import { PrismaService } from '../database/prisma.service';
import { armoryNamespaceFor, getGame } from '../game/games';
import { ArmoryError, ArmoryService, type ArmoryCharacter } from './armory.service';
import { inferSpecs, type SpecInference } from './spec-roles';

/** The armory's character, with its specs and roles worked out (EXPERIMENTAL). */
export type ArmoryCharacterDto = ArmoryCharacter & { specs: SpecInference };

/**
 * A character looked up in the armory of a guild's game version and region, for anyone in the
 * guild: "Load from armory" in the character form (`ArmoryController`), the MCP server's
 * `look_up_armory` (`ArmoryMcpTools`), and Discord's "Add a character" when signing up
 * (`SignupJoinService`, which has no web session and so uses `forVersion`).
 */
@Injectable()
export class ArmoryLookupService {
  constructor(
    private readonly armory: ArmoryService,
    private readonly guildAccess: GuildAccessService,
    private readonly prisma: PrismaService,
  ) {}

  async forGuild(
    userId: string,
    guildId: string,
    name: string,
    lastName: string,
  ): Promise<ArmoryCharacterDto> {
    if (!(await this.guildAccess.find(userId, guildId))) {
      throw new ForbiddenException('You are not in this guild');
    }
    // The guild's game version and region say which armory to ask.
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: { gameVersion: true, region: true },
    });
    if (!guild) {
      throw new ServiceUnavailableException('There is no armory for this guild yet.');
    }
    return this.forVersion(guild.gameVersion, guild.region, name, lastName);
  }

  /**
   * The same lookup addressed by game version and region, for callers with no web session to check
   * (the Discord bot). The exceptions are the ones the API answers with: not found, no armory
   * (`ServiceUnavailableException`), or the armory itself failing (`BadGatewayException`).
   */
  async forVersion(
    gameVersion: string,
    region: string,
    name: string,
    lastName: string,
  ): Promise<ArmoryCharacterDto> {
    const namespace = armoryNamespaceFor(gameVersion, region);
    if (!namespace) {
      throw new ServiceUnavailableException(`There is no armory for ${gameVersion} yet.`);
    }
    let found: ArmoryCharacter;
    try {
      found = await this.armory.lookup({ namespace, region, name, lastName });
    } catch (error) {
      if (!(error instanceof ArmoryError)) throw error;
      if (error.failure === 'not-found') throw new NotFoundException(error.message);
      if (error.failure === 'not-configured') throw new ServiceUnavailableException(error.message);
      throw new BadGatewayException(error.message);
    }
    // Specs as the game version defines them (its classes' specs and their roles).
    return { ...found, specs: inferSpecs(getGame(gameVersion), found.class, found.talents) };
  }
}
