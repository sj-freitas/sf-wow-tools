import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { CharacterLogService, tracked } from '../characters/character-log.service';
import { PrismaService } from '../database/prisma.service';
import { DiscordBotService } from '../discord/discord-bot.service';
import { UNKNOWN_CHANNEL, UNKNOWN_MESSAGE, isDiscordError } from '../discord/discord-errors';
import { RealtimeService } from '../realtime/realtime.service';

/** How many of the newest applications `catchUp` asks Discord about. */
const CATCH_UP = 100;

/**
 * An application is its post in Discord: once someone deletes that, the application is deleted from
 * the database too, decided or not. The post is the forum post of a public application, and the
 * message in the private channel of a private one (deleting only the thread on it, where the
 * officers talk, leaves the application). The background worker's live connection says when one is
 * deleted.
 */
@Injectable()
export class ApplicationPostsService {
  private readonly logger = new Logger(ApplicationPostsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bot: DiscordBotService,
    @Optional() private readonly log?: CharacterLogService,
    // Not there in a worker of its own: the website then shows it when next opened.
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  /** A private application's message, or a forum post's first one. Never throws. */
  onMessageDeleted(messageId: string): Promise<void> {
    return this.forget({ messageId });
  }

  /** A thread: a public application's forum post. Never throws. */
  onThreadDeleted(threadId: string): Promise<void> {
    return this.forget({ threadId, isPrivate: false });
  }

  /**
   * The posts deleted while the bot wasn't connected (a deploy): asks Discord for each of the
   * newest applications' post. Only one Discord says is gone counts: not one in a channel that was
   * deleted itself or that the bot can't see. Never throws.
   */
  async catchUp(): Promise<void> {
    try {
      const applications = await this.prisma.guildApplication.findMany({
        orderBy: { createdAt: 'desc' },
        take: CATCH_UP,
        select: { id: true, isPrivate: true, channelId: true, threadId: true, messageId: true },
      });
      const channels = new Map<string, boolean>();
      for (const { id, isPrivate, channelId, threadId, messageId } of applications) {
        let seen = channels.get(channelId);
        if (seen === undefined) {
          seen = await this.bot.getChannelServerId(channelId).then(
            () => true,
            () => false,
          );
          channels.set(channelId, seen);
        }
        if (seen && (await this.isGone(isPrivate ? channelId : threadId, messageId))) {
          await this.forget({ id });
        }
      }
    } catch (error) {
      this.logger.warn(`Looking for deleted applications failed: ${String(error)}`);
    }
  }

  private async isGone(channelId: string, messageId: string): Promise<boolean> {
    try {
      await this.bot.assertCanReadMessage(channelId, messageId);
      return false;
    } catch (error) {
      return isDiscordError(error, UNKNOWN_MESSAGE) || isDiscordError(error, UNKNOWN_CHANNEL);
    }
  }

  private async forget(where: Prisma.GuildApplicationWhereInput): Promise<void> {
    try {
      const application = await this.prisma.guildApplication.findFirst({
        where,
        select: { id: true, guildId: true, characterId: true, status: true },
      });
      if (!application) return;
      const { id, guildId, characterId, status } = application;
      // Two workers can hear of it (while a new version replaces the old): the first one does it.
      const { count } = await this.prisma.guildApplication.deleteMany({ where: { id } });
      if (count === 0) return;
      this.logger.log(`The post of application ${id} was deleted in Discord: deleting it`);
      if (characterId) {
        if (status === 'PENDING') await this.removeApplicantTag(guildId, characterId);
        await this.log?.record(
          guildId,
          characterId,
          { kind: 'APPLICATION', text: 'Application deleted in Discord' },
          null,
        );
      }
      this.realtime?.publish(guildId, 'applications');
    } catch (error) {
      this.logger.warn(`Deleting an application after its post failed: ${String(error)}`);
    }
  }

  /** The tag says there is an open application: there is none any more. */
  private async removeApplicantTag(guildId: string, characterId: string): Promise<void> {
    const settings = await this.prisma.applicationSettings.findUnique({
      where: { guildId },
      select: { applicantAttributeId: true },
    });
    const attributeId = settings?.applicantAttributeId;
    if (!attributeId) return;
    await tracked(this.log, guildId, characterId, null, () =>
      this.prisma.characterAttribute.deleteMany({ where: { characterId, attributeId } }),
    );
    this.realtime?.publish(guildId, 'characters');
  }
}
