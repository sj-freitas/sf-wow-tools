import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { canManageAllCharacters } from '../auth/access-rules';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { GuildAccessService } from '../auth/guild-access.service';
import {
  ApplicationSettingsService,
  type ApplicationSettingsDto,
} from './application-settings.service';
import { ApplicationsService, type ApplicationDto } from './applications.service';

/**
 * The Applications tab. Everyone in the guild sees the public applications; the private ones, the
 * settings and the decisions are the Officers'. Applying itself is only done in Discord (`/apply`).
 */
@Controller('guilds/:guildId/applications')
@UseGuards(AuthGuard)
export class ApplicationsController {
  constructor(
    private readonly applications: ApplicationsService,
    private readonly settings: ApplicationSettingsService,
    private readonly guildAccess: GuildAccessService,
  ) {}

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Param('guildId', ParseUUIDPipe) guildId: string,
  ): Promise<{ applications: ApplicationDto[] }> {
    const access = await this.guildAccess.find(req.user.id, guildId);
    if (!access) throw new ForbiddenException('You are not in this guild');
    return {
      applications: await this.applications.list(guildId, canManageAllCharacters(access)),
    };
  }

  @Get('settings')
  async getSettings(
    @Req() req: AuthenticatedRequest,
    @Param('guildId', ParseUUIDPipe) guildId: string,
  ): Promise<ApplicationSettingsDto> {
    await this.guildAccess.assertOfficer(req.user.id, guildId);
    return this.settings.get(guildId);
  }

  /** All four settings (`ApplicationSettingsDto`); null for one that is not set. */
  @Put('settings')
  @HttpCode(HttpStatus.NO_CONTENT)
  async saveSettings(
    @Req() req: AuthenticatedRequest,
    @Param('guildId', ParseUUIDPipe) guildId: string,
    @Body() body: Record<string, unknown>,
  ): Promise<void> {
    await this.guildAccess.assertOfficer(req.user.id, guildId);
    await this.settings.save(guildId, body);
  }

  /** `sendMessage`: tell the applicant in a DM, with `message` (optional) under it. */
  @Post(':applicationId/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @Req() req: AuthenticatedRequest,
    @Param('guildId', ParseUUIDPipe) guildId: string,
    @Param('applicationId') applicationId: string,
    @Body() body: Record<string, unknown>,
  ): Promise<{ dmDelivered: boolean | null }> {
    await this.guildAccess.assertOfficer(req.user.id, guildId);
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    return this.applications.decide(guildId, applicationId, {
      approved: true,
      by: req.user.displayName,
      dm: body.sendMessage === true ? { message } : null,
    });
  }

  @Post(':applicationId/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reject(
    @Req() req: AuthenticatedRequest,
    @Param('guildId', ParseUUIDPipe) guildId: string,
    @Param('applicationId') applicationId: string,
  ): Promise<void> {
    await this.guildAccess.assertOfficer(req.user.id, guildId);
    await this.applications.decide(guildId, applicationId, {
      approved: false,
      by: req.user.displayName,
      dm: null,
    });
  }
}
