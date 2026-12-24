import { Module } from '@nestjs/common';
import { ArmoryCoreModule } from '../armory/armory-core.module';
import { AuthModule } from '../auth/auth.module';
import { CacheModule } from '../cache/cache.module';
import { DiscordBotModule } from '../discord/discord-bot.module';
import { AuditController } from './audit.controller';
import { EnchantAuditService } from './enchant-audit.service';
import { RaidAuditService } from './raid-audit.service';

/**
 * The raid kit audit: who turned up properly kitted. Two halves, and they answer different
 * questions. `EnchantAuditService` scores the whole roster's enchants from the armory, which is
 * whatever people last logged out in. `RaidAuditService` reads one night's combat log, which says
 * what everybody actually wore and drank at each pull.
 */
@Module({
  imports: [AuthModule, ArmoryCoreModule, CacheModule, DiscordBotModule],
  controllers: [AuditController],
  providers: [EnchantAuditService, RaidAuditService],
})
export class AuditModule {}
