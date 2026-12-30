import { Module } from '@nestjs/common';
import { ArmoryModule } from '../armory/armory.module';
import { AuthModule } from '../auth/auth.module';
import { CharactersModule } from '../characters/characters.module';
import { ApplicationSettingsService } from './application-settings.service';
import { ApplicationsController } from './applications.controller';
import { ApplicationsService } from './applications.service';
import { ApplyCommand } from './apply.command';
import { ApplyService } from './apply.service';

/** Guild applications: `/apply` in Discord, and the Applications tab where Officers decide them. */
@Module({
  imports: [ArmoryModule, AuthModule, CharactersModule],
  controllers: [ApplicationsController],
  providers: [ApplicationSettingsService, ApplicationsService, ApplyCommand, ApplyService],
})
export class ApplicationsModule {}
