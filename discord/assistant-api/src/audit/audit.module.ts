import { Module } from '@nestjs/common';
import { ArmoryCoreModule } from '../armory/armory-core.module';
import { AuthModule } from '../auth/auth.module';
import { CacheModule } from '../cache/cache.module';
import { DiscordBotModule } from '../discord/discord-bot.module';
import { AuditController } from './audit.controller';
import { EnchantAuditService } from './enchant-audit.service';

/**
 * The raid kit audit: who turned up properly kitted. Enchants so far, from the armory; the
 * consumables half will read a raid's combat log and join it here.
 */
@Module({
  imports: [AuthModule, ArmoryCoreModule, CacheModule, DiscordBotModule],
  controllers: [AuditController],
  providers: [EnchantAuditService],
})
export class AuditModule {}
