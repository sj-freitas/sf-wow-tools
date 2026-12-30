import { DiscordAPIError, REST } from '@discordjs/rest';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '../cache/cache.service';
import type { PermissionInputs } from '../problems/channel-permissions';
import {
  ChannelFlags,
  ChannelType,
  Routes,
  type APIChannel,
  type APIEmbed,
  type APIGuildMember,
  type APIMessage,
  type APIReaction,
  type APIUser,
} from 'discord-api-types/v10';

/** A file sent along with a message; embeds show it with `attachment://<name>`. */
export interface BotFile {
  name: string;
  data: Buffer;
  contentType: string;
}

/** Message flag: no link previews. */
const SUPPRESS_EMBEDS = 1 << 2;

/** What Discord says about a member of a server. */
export interface GuildMemberInfo {
  id: string;
  /** Their nickname in the server, if they set one. */
  nick: string | null;
  /** Their global display name, else their username. */
  name: string;
  /** Ids of the roles they hold (the everyone role is not listed). */
  roles: string[];
  /** A bot account, not a person. */
  bot: boolean;
}

const toMemberInfo = (member: APIGuildMember): GuildMemberInfo => ({
  id: member.user.id,
  nick: member.nick ?? null,
  name: member.user.global_name ?? member.user.username,
  roles: member.roles,
  bot: member.user.bot === true,
});

/**
 * A message with any of text, embeds and components (buttons, select menus). `mention` lets the
 * users mentioned in the text be pinged; otherwise nobody is, whatever it mentions.
 */
export interface RichMessage {
  content?: string;
  embeds?: APIEmbed[];
  components?: unknown[];
  mention?: boolean;
  /** Shown as a reply to that message (and still posted if it was deleted). */
  replyTo?: string;
  /** No link previews under it. */
  suppressEmbeds?: boolean;
}

/** Only files Discord itself hosts are downloaded. */
const DISCORD_FILE_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);

export interface ServerChannel {
  id: string;
  name: string;
}

export interface ForumChannel extends ServerChannel {
  /** Discord refuses a post without one of the forum's tags. */
  requiresTag: boolean;
}

/** How long a thread stays in the channel's list after its last message: the most there is. */
const THREAD_ARCHIVE_MINUTES = 7 * 24 * 60;
/** A thread's name can be this long at most. */
export const MAX_THREAD_NAME = 100;

export interface MessageReaction {
  /** Unicode emoji, or `name:id` for a custom emoji. */
  emoji: string;
  /** Set for custom emojis; used to show their image. */
  emojiId: string | null;
  count: number;
}

/**
 * Reaction counts without the bot's own vote. The bot adds each seed reaction itself so people
 * can click it, which would otherwise make every option start at 1. Options the bot seeded stay
 * in the list even at 0, so a poll shows all its choices.
 */
export function humanReactions(reactions: APIReaction[]): MessageReaction[] {
  return reactions.map((reaction) => ({
    emoji: reaction.emoji.id
      ? `${reaction.emoji.name ?? 'emoji'}:${reaction.emoji.id}`
      : (reaction.emoji.name ?? '?'),
    emojiId: reaction.emoji.id,
    count: reaction.me ? Math.max(0, reaction.count - 1) : reaction.count,
  }));
}

/** Text channels: regular and announcement. */
const TEXT_CHANNEL_TYPES = new Set<number>([ChannelType.GuildText, ChannelType.GuildAnnouncement]);
const FORUM_CHANNEL_TYPES = new Set<number>([ChannelType.GuildForum]);

/**
 * What the worker and the tasks API need from Discord, using the bot token over REST.
 * `@discordjs/rest` queues requests to respect Discord's rate limits. Mentions in posts
 * never ping @everyone/@here.
 */
/** How long a server's channel list is kept (see listTextChannels). */
const CHANNELS_CACHE_MS = 60_000;
const channelsKey = (serverId: string) => `discord:channels:v2:${serverId}`;

@Injectable()
export class DiscordBotService {
  private readonly rest: REST;
  private botUserId: string | null = null;
  /** Each person's DM channel with the bot, once opened (sendDirectText). */
  private readonly dmChannels = new Map<string, string>();
  private readonly applicationId: string | undefined;
  private readonly devServerId: string | undefined;
  /** Command ids only change if a command is deleted and created again, so they are kept. */
  private readonly commandIds = new Map<string, string>();

  constructor(
    configService: ConfigService,
    private readonly cache: CacheService,
  ) {
    this.applicationId = configService.get<string>('DISCORD_APPLICATION_ID');
    this.devServerId = configService.get<string>('DISCORD_GUILD_ID') || undefined;
    this.rest = new REST({ version: '10' }).setToken(
      configService.getOrThrow<string>('DISCORD_TOKEN'),
    );
  }

  async getBotUserId(): Promise<string> {
    if (!this.botUserId) {
      const me = (await this.rest.get(Routes.user('@me'))) as APIUser;
      this.botUserId = me.id;
    }
    return this.botUserId;
  }

  /**
   * A clickable mention of a slash command (`</name:id>`): clicking it puts the command in the
   * user's message box. Null when the command can't be found, so callers fall back to plain text.
   */
  async getCommandMention(name: string): Promise<string | null> {
    let id = this.commandIds.get(name);
    if (!id) {
      id = await this.lookUpCommandId(name);
      if (!id) return null;
      this.commandIds.set(name, id);
    }
    return `</${name}:${id}>`;
  }

  private async lookUpCommandId(name: string): Promise<string | undefined> {
    if (!this.applicationId) return undefined;
    // `commands:register` puts commands in one server while DISCORD_GUILD_ID is set, else everywhere.
    const routes = [
      Routes.applicationCommands(this.applicationId),
      ...(this.devServerId
        ? [Routes.applicationGuildCommands(this.applicationId, this.devServerId)]
        : []),
    ];
    for (const route of routes) {
      try {
        const commands = (await this.rest.get(route)) as { id: string; name: string }[];
        const found = commands.find((command) => command.name === name);
        if (found) return found.id;
      } catch {
        // Not being able to look it up only costs the clickable mention.
      }
    }
    return undefined;
  }

  /** Downloads a file from Discord's CDN; null if it is somewhere else, too big or unavailable. */
  async downloadAttachment(url: string, maxBytes: number): Promise<Buffer | null> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'https:' || !DISCORD_FILE_HOSTS.has(parsed.hostname)) return null;
    const response = await fetch(parsed);
    if (!response.ok) return null;
    const declared = Number(response.headers.get('content-length'));
    if (declared > maxBytes) return null;
    const data = Buffer.from(await response.arrayBuffer());
    return data.length > maxBytes ? null : data;
  }

  /**
   * A server's text channels, by name. Kept for a minute (every page with a channel picker asks),
   * so a channel made or renamed in Discord can take that long to show.
   */
  async listTextChannels(serverId: string): Promise<ServerChannel[]> {
    return (await this.listChannels(serverId))
      .filter(({ type }) => TEXT_CHANNEL_TYPES.has(type))
      .map(({ id, name }) => ({ id, name }));
  }

  /** A server's forum channels, by name; kept like `listTextChannels`. */
  async listForumChannels(serverId: string): Promise<ForumChannel[]> {
    return (await this.listChannels(serverId))
      .filter(({ type }) => FORUM_CHANNEL_TYPES.has(type))
      .map(({ id, name, flags }) => ({
        id,
        name,
        requiresTag: (flags & ChannelFlags.RequireTag) !== 0,
      }));
  }

  /** A server's text and forum channels, by name, asked once for both lists. */
  private listChannels(
    serverId: string,
  ): Promise<(ServerChannel & { type: number; flags: number })[]> {
    return this.cache.getOrLoad(channelsKey(serverId), CHANNELS_CACHE_MS, async () => {
      const channels = (await this.rest.get(Routes.guildChannels(serverId))) as APIChannel[];
      return channels
        .filter(
          (channel) =>
            (TEXT_CHANNEL_TYPES.has(channel.type) || FORUM_CHANNEL_TYPES.has(channel.type)) &&
            'name' in channel,
        )
        .map((channel) => ({
          id: channel.id,
          name: (channel as { name: string }).name,
          type: channel.type,
          flags: Number(channel.flags ?? 0),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    });
  }

  async createTextChannel(
    serverId: string,
    options: { name: string; topic?: string },
  ): Promise<ServerChannel> {
    const channel = (await this.rest.post(Routes.guildChannels(serverId), {
      body: { name: options.name, type: ChannelType.GuildText, topic: options.topic },
      reason: 'Guild Assistant: honeypot channel',
    })) as APIChannel & { name: string };
    // The new channel shows in the pickers at once.
    await this.cache.delete(channelsKey(serverId));
    return { id: channel.id, name: channel.name };
  }

  /**
   * With `suppressEmbeds` Discord shows no link previews under the message. `files` are attached
   * (images show under the text).
   */
  async postMessage(
    channelId: string,
    content: string,
    options: { suppressEmbeds?: boolean; files?: BotFile[] } = {},
  ): Promise<string> {
    const message = (await this.rest.post(Routes.channelMessages(channelId), {
      files: options.files && options.files.length > 0 ? options.files : undefined,
      body: {
        content,
        allowed_mentions: { parse: ['users', 'roles'] },
        ...(options.suppressEmbeds ? { flags: SUPPRESS_EMBEDS } : {}),
      },
    })) as APIMessage;
    return message.id;
  }

  /**
   * Like postMessage, but mentions never ping anyone (used for log lines). With `suppressEmbeds`
   * Discord shows no previews or cards under it (a `discord.com/users/…` link shows a profile card
   * even inside `<…>`).
   */
  async postQuietMessage(
    channelId: string,
    content: string,
    options: { suppressEmbeds?: boolean } = {},
  ): Promise<string> {
    const message = (await this.rest.post(Routes.channelMessages(channelId), {
      body: {
        content,
        allowed_mentions: { parse: [] },
        ...(options.suppressEmbeds ? { flags: SUPPRESS_EMBEDS } : {}),
      },
    })) as APIMessage;
    return message.id;
  }

  /**
   * Posts an embed. Mentions inside never ping anyone. With `replyTo` it shows as a reply to that
   * message (and still posts if that message was deleted).
   */
  async postEmbed(
    channelId: string,
    embed: APIEmbed,
    options: { replyTo?: string; file?: BotFile } = {},
  ): Promise<string> {
    const message = (await this.rest.post(Routes.channelMessages(channelId), {
      files: options.file ? [options.file] : undefined,
      body: {
        embeds: [embed],
        allowed_mentions: { parse: [] },
        ...(options.replyTo
          ? { message_reference: { message_id: options.replyTo, fail_if_not_exists: false } }
          : {}),
      },
    })) as APIMessage;
    return message.id;
  }

  /** Posts an embed in a forum channel. The post is a thread: its id, also its first message's. */
  async createForumPost(channelId: string, name: string, embed: APIEmbed): Promise<string> {
    const thread = (await this.rest.post(Routes.threads(channelId), {
      body: {
        name: name.slice(0, MAX_THREAD_NAME),
        auto_archive_duration: THREAD_ARCHIVE_MINUTES,
        message: { embeds: [embed], allowed_mentions: { parse: [] } },
      },
    })) as APIChannel;
    return thread.id;
  }

  /** Starts a thread on a message, for people to talk about it. The thread's id. */
  async startThread(channelId: string, messageId: string, name: string): Promise<string> {
    const thread = (await this.rest.post(Routes.threads(channelId, messageId), {
      body: {
        name: name.slice(0, MAX_THREAD_NAME),
        auto_archive_duration: THREAD_ARCHIVE_MINUTES,
      },
    })) as APIChannel;
    return thread.id;
  }

  /**
   * Renames a thread (a forum post too) and locks it: it stays readable, and only people who
   * manage threads can still write in it. `rename` is given its name as it is now.
   */
  async lockThread(threadId: string, rename: (name: string) => string): Promise<void> {
    const thread = (await this.rest.get(Routes.channel(threadId))) as APIChannel;
    const name = rename('name' in thread ? (thread.name ?? '') : '').slice(0, MAX_THREAD_NAME);
    // An archived thread can only be changed by opening it again in the same request.
    await this.rest.patch(Routes.channel(threadId), {
      body: { name, archived: false, locked: true },
    });
  }

  /** Sends a direct message. Fails (Discord error 50007) when the user does not accept DMs. */
  async sendDirectMessage(
    userId: string,
    embed: APIEmbed,
    components?: unknown[],
    file?: BotFile,
  ): Promise<void> {
    const dm = (await this.rest.post(Routes.userChannels(), {
      body: { recipient_id: userId },
    })) as APIChannel;
    await this.rest.post(Routes.channelMessages(dm.id), {
      files: file ? [file] : undefined,
      body: { embeds: [embed], components, allowed_mentions: { parse: [] } },
    });
  }

  /**
   * Sends a direct message of plain text, with no link previews and nobody pinged. Each person's DM
   * channel is opened once and kept (Discord refuses bots that open DMs too fast, error 40003, and
   * makes them wait). Fails (Discord error 50007) when the user does not accept DMs.
   */
  async sendDirectText(userId: string, content: string): Promise<void> {
    const body = { content, allowed_mentions: { parse: [] }, flags: SUPPRESS_EMBEDS };
    const known = this.dmChannels.get(userId);
    if (known) {
      try {
        await this.rest.post(Routes.channelMessages(known), { body });
        return;
      } catch (error) {
        // Gone (Discord forgets a DM channel now and then): open it again below.
        if (!(error instanceof DiscordAPIError) || error.code !== 10003) throw error;
        this.dmChannels.delete(userId);
      }
    }
    const dm = (await this.rest.post(Routes.userChannels(), {
      body: { recipient_id: userId },
    })) as APIChannel;
    this.dmChannels.set(userId, dm.id);
    await this.rest.post(Routes.channelMessages(dm.id), { body });
  }

  /**
   * `suppressEmbeds` sets or clears the "no link previews" flag along with the new text. `quiet`
   * makes sure the edit pings nobody, whatever it mentions. With `files` (an empty list too) the
   * message's attachments are replaced by exactly these files; without it they are left alone.
   */
  async editMessage(
    channelId: string,
    messageId: string,
    content: string,
    options: { suppressEmbeds?: boolean; quiet?: boolean; files?: BotFile[] } = {},
  ): Promise<void> {
    const files = options.files;
    await this.rest.patch(Routes.channelMessage(channelId, messageId), {
      files: files && files.length > 0 ? files : undefined,
      body: {
        content,
        allowed_mentions: { parse: options.quiet ? [] : ['users', 'roles'] },
        flags: options.suppressEmbeds ? SUPPRESS_EMBEDS : 0,
        // New files are referred to by their position; an empty list drops every attachment.
        ...(files ? { attachments: files.map((file, id) => ({ id, filename: file.name })) } : {}),
      },
    });
  }

  /** Posts a `RichMessage`, with `files` attached (images show under it). */
  async sendRichMessage(
    channelId: string,
    message: RichMessage,
    files: BotFile[] = [],
  ): Promise<string> {
    const sent = (await this.rest.post(Routes.channelMessages(channelId), {
      files: files.length > 0 ? files : undefined,
      body: {
        content: message.content ?? '',
        embeds: message.embeds ?? [],
        components: message.components ?? [],
        allowed_mentions: { parse: message.mention ? ['users'] : [] },
        ...(message.replyTo
          ? { message_reference: { message_id: message.replyTo, fail_if_not_exists: false } }
          : {}),
        ...(message.suppressEmbeds ? { flags: SUPPRESS_EMBEDS } : {}),
      },
    })) as APIMessage;
    return sent.id;
  }

  /**
   * Replaces a message's text, embeds and components. Edits never ping anyone. With `files` (an
   * empty list too) its attachments are replaced by exactly these; without it they are kept.
   */
  async editRichMessage(
    channelId: string,
    messageId: string,
    message: RichMessage,
    files?: BotFile[],
  ): Promise<void> {
    await this.rest.patch(Routes.channelMessage(channelId, messageId), {
      files: files && files.length > 0 ? files : undefined,
      body: {
        content: message.content ?? '',
        embeds: message.embeds ?? [],
        components: message.components ?? [],
        allowed_mentions: { parse: [] },
        ...(files ? { attachments: files.map((file, id) => ({ id, filename: file.name })) } : {}),
      },
    });
  }

  async deleteMessage(channelId: string, messageId: string): Promise<void> {
    await this.rest.delete(Routes.channelMessage(channelId, messageId));
  }

  /**
   * One page (up to 100) of a channel's messages, newest first, older than `before`. `bot`: sent
   * by a bot or a webhook (integrations such as Raid-Helper post either way).
   */
  async listMessages(
    channelId: string,
    before?: string,
  ): Promise<{ id: string; pinned: boolean; bot: boolean }[]> {
    const query = new URLSearchParams({ limit: '100' });
    if (before) query.set('before', before);
    const messages = (await this.rest.get(Routes.channelMessages(channelId), {
      query,
    })) as APIMessage[];
    return messages.map((message) => ({
      id: message.id,
      pinned: message.pinned,
      bot: message.author?.bot === true || message.webhook_id !== undefined,
    }));
  }

  /**
   * Up to 100 messages of a channel posted after `after` (a message id, or one made from a time), the
   * oldest first, as Discord gives them (their text needs the Message Content intent).
   */
  async listMessagesAfter(channelId: string, after: string): Promise<APIMessage[]> {
    const messages = (await this.rest.get(Routes.channelMessages(channelId), {
      query: new URLSearchParams({ limit: '100', after }),
    })) as APIMessage[];
    return [...messages].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
  }

  /** Deletes 2-100 messages at once. Discord refuses ones older than 14 days. */
  async bulkDeleteMessages(channelId: string, messageIds: string[]): Promise<void> {
    await this.rest.post(Routes.channelBulkDelete(channelId), {
      body: { messages: messageIds },
    });
  }

  /** Replaces the text of the reply to a command (valid for 15 minutes after the command). */
  async editInteractionReply(applicationId: string, token: string, content: string): Promise<void> {
    await this.rest.patch(Routes.webhookMessage(applicationId, token, '@original'), {
      body: { content, allowed_mentions: { parse: [] } },
      auth: false,
    });
  }

  /**
   * Replaces the bot's answer to an interaction (a command, a click or a form) with a rich
   * message, after answering "thinking…" first. Valid for 15 minutes; never pings anyone.
   */
  async editInteractionResponse(
    applicationId: string,
    token: string,
    message: { content?: string; embeds?: APIEmbed[]; components?: unknown[] },
  ): Promise<void> {
    await this.rest.patch(Routes.webhookMessage(applicationId, token, '@original'), {
      body: { ...message, allowed_mentions: { parse: [] } },
      auth: false,
    });
  }

  /** The emojis uploaded to the bot's application (usable in every server). */
  async listApplicationEmojis(): Promise<{ id: string; name: string }[]> {
    if (!this.applicationId) throw new Error('DISCORD_APPLICATION_ID is not set');
    const result = (await this.rest.get(Routes.applicationEmojis(this.applicationId))) as {
      items: { id: string; name: string }[];
    };
    return result.items;
  }

  /** Uploads an image (PNG, JPEG or GIF, at most 256 KB) as an emoji of the bot's application. */
  async createApplicationEmoji(
    name: string,
    image: Buffer,
    contentType = 'image/png',
  ): Promise<{ id: string; name: string }> {
    if (!this.applicationId) throw new Error('DISCORD_APPLICATION_ID is not set');
    return (await this.rest.post(Routes.applicationEmojis(this.applicationId), {
      body: { name, image: `data:${contentType};base64,${image.toString('base64')}` },
    })) as { id: string; name: string };
  }

  async addReaction(channelId: string, messageId: string, emoji: string): Promise<void> {
    await this.rest.put(
      Routes.channelMessageOwnReaction(channelId, messageId, encodeURIComponent(emoji)),
    );
  }

  async getReactions(channelId: string, messageId: string): Promise<MessageReaction[]> {
    const message = (await this.rest.get(
      Routes.channelMessage(channelId, messageId),
    )) as APIMessage;
    return humanReactions(message.reactions ?? []);
  }

  /**
   * Who reacted to a message with an emoji (unicode, or `name:id`), including the bot if it did.
   * Reads at most `max` people, a hundred per request.
   */
  async getReactionUsers(
    channelId: string,
    messageId: string,
    emoji: string,
    max = 500,
  ): Promise<{ id: string; name: string }[]> {
    const users: { id: string; name: string }[] = [];
    let after: string | undefined;
    while (users.length < max) {
      const query = new URLSearchParams({ limit: '100' });
      if (after) query.set('after', after);
      const page = (await this.rest.get(
        Routes.channelMessageReaction(channelId, messageId, encodeURIComponent(emoji)),
        { query },
      )) as APIUser[];
      users.push(...page.map((user) => ({ id: user.id, name: user.global_name ?? user.username })));
      if (page.length < 100) break;
      after = page[page.length - 1].id;
    }
    return users.slice(0, max);
  }

  /** The Discord server a channel is in (null for a DM). */
  async getChannelServerId(channelId: string): Promise<string | null> {
    const channel = (await this.rest.get(Routes.channel(channelId))) as APIChannel;
    return 'guild_id' in channel && channel.guild_id ? channel.guild_id : null;
  }

  /** Throws (a Discord error) unless the bot can read that message. */
  async assertCanReadMessage(channelId: string, messageId: string): Promise<void> {
    await this.rest.get(Routes.channelMessage(channelId, messageId));
  }

  /**
   * How a member is shown in a server: their nickname there, else their display name, else their
   * username. Null when they are not in the server (or Discord cannot say).
   */
  async getMemberDisplayName(serverId: string, userId: string): Promise<string | null> {
    try {
      const member = (await this.rest.get(Routes.guildMember(serverId, userId))) as APIGuildMember;
      return member.nick ?? member.user.global_name ?? member.user.username;
    } catch (error) {
      if (error instanceof DiscordAPIError) return null;
      throw error;
    }
  }

  /**
   * Every member of a server, a thousand per request. Discord only allows this with the bot's
   * "Server Members Intent"; without it this throws and members are looked up one by one.
   */
  async listGuildMembers(serverId: string): Promise<GuildMemberInfo[]> {
    const members: GuildMemberInfo[] = [];
    let after: string | undefined;
    for (;;) {
      const query = new URLSearchParams({ limit: '1000' });
      if (after) query.set('after', after);
      const page = (await this.rest.get(Routes.guildMembers(serverId), {
        query,
      })) as APIGuildMember[];
      members.push(...page.map(toMemberInfo));
      if (page.length < 1000) return members;
      after = page[page.length - 1].user.id;
    }
  }

  /** One member of a server; null when they are not in it (or Discord cannot say). */
  async getGuildMember(serverId: string, userId: string): Promise<GuildMemberInfo | null> {
    try {
      return toMemberInfo(
        (await this.rest.get(Routes.guildMember(serverId, userId))) as APIGuildMember,
      );
    } catch (error) {
      if (error instanceof DiscordAPIError) return null;
      throw error;
    }
  }

  /** The roles of a server, to turn a member's role ids into names. */
  async listRoles(serverId: string): Promise<{ id: string; name: string }[]> {
    const roles = (await this.rest.get(Routes.guildRoles(serverId))) as {
      id: string;
      name: string;
    }[];
    return roles.map((role) => ({ id: role.id, name: role.name }));
  }

  /**
   * Whether a channel has a message with that id that the bot can read. Discord errors (unknown
   * message, no access) mean no; anything else (a network problem) is thrown.
   */
  async messageExists(channelId: string, messageId: string): Promise<boolean> {
    try {
      await this.rest.get(Routes.channelMessage(channelId, messageId));
      return true;
    } catch (error) {
      if (error instanceof DiscordAPIError) return false;
      throw error;
    }
  }

  /** Role ids of a member of the server; an empty list if they are not in it. */
  async fetchMemberRoles(serverId: string, userId: string): Promise<string[]> {
    try {
      const member = (await this.rest.get(Routes.guildMember(serverId, userId))) as APIGuildMember;
      return member.roles;
    } catch {
      return [];
    }
  }

  /**
   * What `channelPermissions` (problems/channel-permissions.ts) needs to work out the bot's
   * permissions in a channel: its server, overwrites, the server's roles and the bot's roles.
   */
  async channelPermissionInputs(channelId: string): Promise<PermissionInputs> {
    const channel = (await this.rest.get(Routes.channel(channelId))) as APIChannel & {
      guild_id?: string;
      permission_overwrites?: { id: string; type: number; allow: string; deny: string }[];
    };
    const serverId = channel.guild_id;
    if (!serverId) throw new Error('That channel is not in a server.');
    const botId = await this.getBotUserId();
    const [roles, member] = await Promise.all([
      this.rest.get(Routes.guildRoles(serverId)) as Promise<{ id: string; permissions: string }[]>,
      this.rest.get(Routes.guildMember(serverId, botId)) as Promise<APIGuildMember>,
    ]);
    return {
      serverId,
      memberId: botId,
      memberRoleIds: member.roles,
      roles: roles.map((role) => ({ id: role.id, permissions: BigInt(role.permissions) })),
      overwrites: (channel.permission_overwrites ?? []).map((o) => ({
        id: o.id,
        type: o.type,
        allow: BigInt(o.allow),
        deny: BigInt(o.deny),
      })),
    };
  }

  /** Permanently bans the user and deletes their messages from the last `deleteMessageSeconds`. */
  async banMember(
    serverId: string,
    userId: string,
    options: { deleteMessageSeconds: number; reason: string },
  ): Promise<void> {
    await this.rest.put(Routes.guildBan(serverId, userId), {
      body: { delete_message_seconds: options.deleteMessageSeconds },
      reason: options.reason,
    });
  }
}
