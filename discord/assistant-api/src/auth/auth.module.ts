import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { GuildAccessService } from './guild-access.service';
import { DiscordOAuthService } from './discord-oauth.service';
import { OptionalAuthGuard } from './optional-auth.guard';

@Module({
  controllers: [AuthController],
  providers: [AuthService, DiscordOAuthService, AuthGuard, OptionalAuthGuard, GuildAccessService],
  exports: [AuthService, AuthGuard, OptionalAuthGuard, GuildAccessService, DiscordOAuthService],
})
export class AuthModule {}
