import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthenticatedRequest } from '../auth/auth.types';
import {
  EnchantAuditService,
  type GuildEnchantAuditDto,
  type PostedEnchantAuditDto,
} from './enchant-audit.service';
import {
  type RaidAuditDto,
  RaidAuditService,
  type RaidAuditSummaryDto,
  type RaidTrendsDto,
} from './raid-audit.service';

export type {
  RaidAuditDto,
  RaidAuditSummaryDto,
  RaidTrendNightDto,
  RaidTrendPointDto,
  RaidTrendRaiderDto,
  RaidTrendsDto,
} from './raid-audit.service';
export type {
  PullSummary,
  RaidAuditReport,
  RaiderAudit,
  RaiderPullAudit,
} from './combat-log/score-raid';

export type {
  CharacterEnchantAuditDto,
  GuildEnchantAuditDto,
  PostedEnchantAuditDto,
} from './enchant-audit.service';

/** The raid kit audit: did people turn up properly kitted. Officers only. */
@Controller('guilds/:guildId/audit')
@UseGuards(AuthGuard)
export class AuditController {
  constructor(
    private readonly enchants: EnchantAuditService,
    private readonly raids: RaidAuditService,
  ) {}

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

  /** The raid nights this guild has had audited, most recent first (Officers). */
  @Get('raids')
  raidAudits(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
  ): Promise<RaidAuditSummaryDto[]> {
    return this.raids.list(req.user.id, guildId);
  }

  /**
   * The last nights side by side, per raider (Officers).
   *
   * Declared before `raids/:auditId`, or Nest matches this path as an audit id.
   */
  @Get('raids/trends')
  raidTrends(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
  ): Promise<RaidTrendsDto> {
    return this.raids.trends(req.user.id, guildId);
  }

  /** One night in full, with every raider and every pull (Officers). */
  @Get('raids/:auditId')
  raidAudit(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
    @Param('auditId') auditId: string,
  ): Promise<RaidAuditDto> {
    return this.raids.get(req.user.id, guildId, auditId);
  }

  /**
   * Reads a raid's combat log and keeps the audit (Officers). The backoffice sends `gzip`: the
   * lines the audit needs, gzipped and base64'd, because the file itself is around 160 MB.
   */
  @Post('raids')
  uploadRaidLog(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
    @Body() body: { fileName?: unknown; log?: unknown; gzip?: unknown },
  ): Promise<RaidAuditDto> {
    return this.raids.upload(req.user.id, guildId, {
      fileName: body?.fileName,
      log: body?.log,
      gzip: body?.gzip,
    });
  }

  /** Forgets one night (Officers). */
  @Delete('raids/:auditId')
  @HttpCode(204)
  async removeRaidAudit(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
    @Param('auditId') auditId: string,
  ): Promise<void> {
    await this.raids.remove(req.user.id, guildId, auditId);
  }
}
