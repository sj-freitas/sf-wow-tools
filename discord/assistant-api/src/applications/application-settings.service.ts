import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { DiscordBotService } from '../discord/discord-bot.service';
import { describeDiscordError } from '../discord/discord-errors';
import { parseSnowflake } from '../tasks/post-task';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A channel and the server it is in. */
export interface ChannelTarget {
  serverId: string;
  channelId: string;
}

export interface ApplicationSettingsDto {
  /** The forum channel public applications are posted in; null: the guild takes none. */
  publicChannel: ChannelTarget | null;
  /** The text channel private ones are posted in, each with a thread; null: it takes none. */
  privateChannel: ChannelTarget | null;
  /** The attribute ("tag") a character has while its application is open; null: none. */
  applicantAttributeId: string | null;
  /** The one it gets when its application is rejected; null: none. */
  rejectedAttributeId: string | null;
}

const target = (
  serverId: string | null | undefined,
  channelId: string | null | undefined,
): ChannelTarget | null => (serverId && channelId ? { serverId, channelId } : null);

/** Where a guild's applications are posted, and the tags they give. Officers set them. */
@Injectable()
export class ApplicationSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bot: DiscordBotService,
  ) {}

  async get(guildId: string): Promise<ApplicationSettingsDto> {
    const row = await this.prisma.applicationSettings.findUnique({ where: { guildId } });
    return {
      publicChannel: target(row?.publicServerId, row?.publicChannelId),
      privateChannel: target(row?.privateServerId, row?.privateChannelId),
      applicantAttributeId: row?.applicantAttributeId ?? null,
      rejectedAttributeId: row?.rejectedAttributeId ?? null,
    };
  }

  /** Saves all four settings at once, as the form sends them (null or missing: not set). */
  async save(guildId: string, input: Record<string, unknown>): Promise<void> {
    const publicChannel = this.channel(input.publicChannel);
    const privateChannel = this.channel(input.privateChannel);
    const applicantAttributeId = this.attributeId(input.applicantAttributeId);
    const rejectedAttributeId = this.attributeId(input.rejectedAttributeId);

    if (applicantAttributeId !== null && applicantAttributeId === rejectedAttributeId) {
      throw new BadRequestException('Pick two different tags for applicants and rejected ones.');
    }
    const attributeIds = [applicantAttributeId, rejectedAttributeId].filter((id) => id !== null);
    const known = await this.prisma.guildAttribute.count({
      where: { guildId, id: { in: attributeIds } },
    });
    if (known !== attributeIds.length) {
      throw new BadRequestException('One of the tags no longer exists. Reload the page.');
    }
    if (publicChannel) await this.assertForum(guildId, publicChannel);
    if (privateChannel) await this.assertText(guildId, privateChannel);

    const data = {
      publicServerId: publicChannel?.serverId ?? null,
      publicChannelId: publicChannel?.channelId ?? null,
      privateServerId: privateChannel?.serverId ?? null,
      privateChannelId: privateChannel?.channelId ?? null,
      applicantAttributeId,
      rejectedAttributeId,
    };
    await this.prisma.applicationSettings.upsert({
      where: { guildId },
      create: { guildId, ...data },
      update: data,
    });
  }

  private async assertForum(guildId: string, { serverId, channelId }: ChannelTarget) {
    await this.assertServer(guildId, serverId);
    const forums = await this.fromDiscord(() => this.bot.listForumChannels(serverId));
    const forum = forums.find((channel) => channel.id === channelId);
    if (!forum) {
      throw new BadRequestException('Public applications need a forum channel of the server.');
    }
    if (forum.requiresTag) {
      throw new BadRequestException(
        `#${forum.name} only takes posts with a tag, and applications have none. Turn off "Require people to select tags when posting" in its settings in Discord.`,
      );
    }
  }

  private async assertText(guildId: string, { serverId, channelId }: ChannelTarget) {
    await this.assertServer(guildId, serverId);
    const channels = await this.fromDiscord(() => this.bot.listTextChannels(serverId));
    if (!channels.some((channel) => channel.id === channelId)) {
      throw new BadRequestException('Private applications need a text channel of the server.');
    }
  }

  private async assertServer(guildId: string, serverId: string): Promise<void> {
    const server = await this.prisma.discordServer.findFirst({
      where: { guildId, discordId: serverId },
      select: { id: true },
    });
    if (!server) throw new BadRequestException('That server is not part of this guild.');
  }

  private async fromDiscord<T>(load: () => Promise<T>): Promise<T> {
    try {
      return await load();
    } catch (error) {
      throw new BadRequestException(
        `The bot could not read that server's channels: ${describeDiscordError(error)}`,
      );
    }
  }

  private channel(value: unknown): ChannelTarget | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'object') throw new BadRequestException('Pick a channel from the list.');
    const { serverId, channelId } = value as Record<string, unknown>;
    return {
      serverId: parseSnowflake(serverId, 'The server'),
      channelId: parseSnowflake(channelId, 'The channel'),
    };
  }

  private attributeId(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'string' || !UUID.test(value)) {
      throw new BadRequestException('Pick a tag from the list.');
    }
    return value;
  }
}
