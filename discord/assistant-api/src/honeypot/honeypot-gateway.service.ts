import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Client,
  Events,
  GatewayDispatchEvents,
  GatewayIntentBits,
  Partials,
  PermissionFlagsBits,
} from 'discord.js';
import { HoneypotEnforcerService } from './honeypot-enforcer.service';

/**
 * The bot's live connection to Discord: notices posts in honeypot channels, and tells whoever
 * asked when a message (`onMessageDeleted`) or a thread or forum post (`onThreadDeleted`) is
 * deleted — event sign-ups archive an event whose post was deleted, and guild applications go with
 * theirs. Needs no privileged intent: message text is not read, only who posted where.
 */
@Injectable()
export class HoneypotGatewayService {
  private readonly logger = new Logger(HoneypotGatewayService.name);
  private client: Client | null = null;
  private readonly deletedListeners: ((messageId: string) => void)[] = [];
  private readonly threadListeners: ((threadId: string) => void)[] = [];

  constructor(
    private readonly configService: ConfigService,
    private readonly enforcer: HoneypotEnforcerService,
  ) {}

  /** Runs `listener` with the id of every message deleted where the bot can see. */
  onMessageDeleted(listener: (messageId: string) => void): void {
    this.deletedListeners.push(listener);
  }

  /** Runs `listener` with the id of every thread (a forum post is one) deleted there. */
  onThreadDeleted(listener: (threadId: string) => void): void {
    this.threadListeners.push(listener);
  }

  private messageDeleted(messageId: string): void {
    this.tell(this.deletedListeners, messageId);
  }

  private tell(listeners: ((id: string) => void)[], id: string): void {
    for (const listener of listeners) {
      try {
        listener(id);
      } catch (error) {
        this.logger.error(`Handling a deletion in Discord failed: ${String(error)}`);
      }
    }
  }

  async start(): Promise<void> {
    if (this.client) return;
    await this.enforcer.start();

    const client = new Client({
      intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
      // Without this, deleting a message the bot hasn't cached (posted before it last started)
      // would go unreported.
      partials: [Partials.Message],
    });
    client.once(Events.ClientReady, (ready) =>
      this.logger.log(`Honeypot listener connected as ${ready.user.tag}`),
    );
    client.on(Events.MessageCreate, (message) => {
      if (!message.guildId || !this.enforcer.isHoneypot(message.channelId)) return;
      void this.enforcer
        .handle({
          serverId: message.guildId,
          channelId: message.channelId,
          messageId: message.id,
          authorId: message.author.id,
          authorUsername: message.author.username,
          authorIsBot: message.author.bot || message.webhookId !== null,
          isServerOwner: message.guild?.ownerId === message.author.id,
          isAdministrator:
            message.member?.permissions.has(PermissionFlagsBits.Administrator) ?? false,
          roleIds: message.member ? [...message.member.roles.cache.keys()] : null,
        })
        .catch((error: unknown) => this.logger.error(`Honeypot handling failed: ${String(error)}`));
    });
    client.on(Events.MessageDelete, (message) => this.messageDeleted(message.id));
    client.on(Events.MessageBulkDelete, (messages) =>
      messages.forEach((message) => this.messageDeleted(message.id)),
    );
    // As Discord sends it: `Events.ThreadDelete` leaves out the threads the bot hasn't cached
    // (archived before it last started).
    client.ws.on(GatewayDispatchEvents.ThreadDelete, ({ id }: { id: string }) =>
      this.tell(this.threadListeners, id),
    );
    client.on(Events.Error, (error) => this.logger.error(`Gateway error: ${error.message}`));

    await client.login(this.configService.getOrThrow<string>('DISCORD_TOKEN'));
    this.client = client;
  }

  async stop(): Promise<void> {
    this.enforcer.stop();
    await this.client?.destroy();
    this.client = null;
  }
}
