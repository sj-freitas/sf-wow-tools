import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { EnchantAuditService, type GuildEnchantAuditDto } from './enchant-audit.service';

export type { CharacterEnchantAuditDto, GuildEnchantAuditDto } from './enchant-audit.service';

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
}
