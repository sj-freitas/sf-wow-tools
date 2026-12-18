import { Controller, ForbiddenException, Get, Param, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import type { AuthenticatedRequest } from '../../auth/auth.types';
import { GuildAccessService } from '../../auth/guild-access.service';
import { LootService, type LootDto } from './loot.service';

/**
 * What the website's event and Loot System forms read about the guild's loot, under
 * `/api/guilds/:guildId/signup/loot`: its Loot System plugins, the loot systems they can use and
 * the raids each has, the region's lockout reset, and each Loot System's newest sheets. Anyone in
 * the guild reads it (the event form offers the Loot Systems); only Officers get the sheets'
 * manage links. A Loot System's settings are saved as a plugin's (`/api/guilds/:guildId/plugins`).
 */
@Controller('guilds/:guildId/signup/loot')
@UseGuards(AuthGuard)
export class LootController {
  constructor(
    private readonly guildAccess: GuildAccessService,
    private readonly loot: LootService,
  ) {}

  @Get()
  async get(@Req() req: AuthenticatedRequest, @Param('guildId') guildId: string): Promise<LootDto> {
    const access = await this.guildAccess.find(req.user.id, guildId);
    if (!access) throw new ForbiddenException('You are not in this guild.');
    return this.loot.info(guildId, access.isOfficer);
  }
}
