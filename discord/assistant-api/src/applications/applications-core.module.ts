import { Module } from '@nestjs/common';
import { CharacterLogService } from '../characters/character-log.service';
import { ApplicationPostsService } from './application-posts.service';

/**
 * What the background worker needs of guild applications: only the database and the bot. The
 * characters' log is its own here, as CharactersModule needs the website's login.
 */
@Module({
  providers: [ApplicationPostsService, CharacterLogService],
  exports: [ApplicationPostsService],
})
export class ApplicationsCoreModule {}
