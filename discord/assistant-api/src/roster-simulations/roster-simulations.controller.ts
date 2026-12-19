import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { GuildAccessService } from '../auth/guild-access.service';
import {
  RosterSimulationsService,
  type RosterSimulationDetailDto,
  type RosterSimulationDto,
  type RosterSimulationInput,
} from './roster-simulations.service';

/** Roster Simulator, for Officers only: nothing here reaches Discord. */
@Controller()
@UseGuards(AuthGuard)
export class RosterSimulationsController {
  constructor(
    private readonly simulations: RosterSimulationsService,
    private readonly guildAccess: GuildAccessService,
  ) {}

  @Get('guilds/:guildId/roster-simulations')
  async list(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
  ): Promise<RosterSimulationDto[]> {
    await this.guildAccess.assertOfficer(req.user.id, guildId);
    return this.simulations.list(guildId);
  }

  @Post('guilds/:guildId/roster-simulations')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Req() req: AuthenticatedRequest,
    @Param('guildId') guildId: string,
    @Body() body: RosterSimulationInput,
  ): Promise<RosterSimulationDetailDto> {
    await this.guildAccess.assertOfficer(req.user.id, guildId);
    return this.simulations.create(guildId, req.user.id, body);
  }

  @Get('roster-simulations/:id')
  async find(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ): Promise<RosterSimulationDetailDto> {
    const guildId = await this.assertOfficerOf(req, id);
    return this.simulations.find(guildId, id);
  }

  @Patch('roster-simulations/:id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: RosterSimulationInput,
  ): Promise<RosterSimulationDetailDto> {
    const guildId = await this.assertOfficerOf(req, id);
    return this.simulations.update(guildId, id, body);
  }

  @Delete('roster-simulations/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string): Promise<void> {
    const guildId = await this.assertOfficerOf(req, id);
    await this.simulations.remove(guildId, id);
  }

  private async assertOfficerOf(req: AuthenticatedRequest, id: string): Promise<string> {
    const guildId = await this.simulations.guildIdOf(id);
    await this.guildAccess.assertOfficer(req.user.id, guildId);
    return guildId;
  }
}
