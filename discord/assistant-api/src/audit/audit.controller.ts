import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthenticatedRequest } from '../auth/auth.types';
import {
  EnchantAuditService,
  type GuildEnchantAuditDto,
  type PostedEnchantAuditDto,
} from './enchant-audit.service';

export type {
  CharacterEnchantAuditDto,
  GuildEnchantAuditDto,
  PostedEnchantAuditDto,
} from './enchant-audit.service';

/** The raid kit audit: did people turn up properly kitted. Officers only. */
@Controller('guilds/:guildId/audit')
@UseGuards(AuthGuard)
export class AuditController {
  constructor(private readonly enchants: EnchantAuditService) {}

  /** Every character on the roster scored on the enchants its version expects (Officers). */
  @Get('enchants')
  enchantAudit(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
  ): Promise<GuildEnchantAuditDto> {
    return this.enchants.forGuild(req.user.id, guildId);
  }

  /**
   * Puts the report in a channel of the guild (Officers). Only ever called by someone pressing
   * "Post to Discord" in the backoffice: nothing posts the report on a schedule.
   */
  @Post('enchants/post')
  postEnchantAudit(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
    @Body() body: { serverId?: unknown; channelId?: unknown },
  ): Promise<PostedEnchantAuditDto> {
    return this.enchants.postToChannel(req.user.id, guildId, {
      serverId: body?.serverId,
      channelId: body?.channelId,
    });
  }
}
