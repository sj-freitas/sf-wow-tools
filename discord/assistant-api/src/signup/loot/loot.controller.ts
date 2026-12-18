import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import type { AuthenticatedRequest } from '../../auth/auth.types';
import { GuildAccessService } from '../../auth/guild-access.service';
import { RealtimeService } from '../../realtime/realtime.service';
import { LootService, type RaidConfigsDto } from './loot.service';

/**
 * The Raid Instance Config tab: each raid's lockout reset and newest sheets, and the guild's Loot
 * Systems, under `/api/guilds/:guildId/signup/raid-configs`. Anyone in the guild reads them (the
 * event form offers the Loot Systems); Officers change the resets and see the sheets' manager
 * links.
 */
@Controller('guilds/:guildId/signup/raid-configs')
@UseGuards(AuthGuard)
export class LootController {
  constructor(
    private readonly guildAccess: GuildAccessService,
    private readonly loot: LootService,
    private readonly realtime: RealtimeService,
  ) {}

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
  ): Promise<RaidConfigsDto> {
    const access = await this.guildAccess.find(req.user.id, guildId);
    if (!access) throw new ForbiddenException('You are not in this guild.');
    return this.loot.raidConfigs(guildId, access.isOfficer);
  }

  /** Officers. `raidName` as the game config writes it ("Hyjal Summit"), URL-encoded. */
  @Put(':raidName')
  @HttpCode(HttpStatus.NO_CONTENT)
  async save(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
    @Param('raidName') raidName: string,
    @Body() body: Record<string, unknown>,
  ): Promise<void> {
    await this.guildAccess.assertOfficer(req.user.id, guildId);
    await this.loot.saveRaidConfig(guildId, raidName, body ?? {});
    this.realtime.publish(guildId, 'signup');
  }
}
