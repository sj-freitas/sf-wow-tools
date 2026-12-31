import { Injectable, Logger } from '@nestjs/common';
import type {
  ComponentReply,
  DiscordInteraction,
  ModalData,
  ReplyMessage,
} from './discord-interaction.types';
import type { InteractionHandlerKind } from './decorators/interaction-handler.decorator';
import type { CommandOptions } from './decorators/command.decorator';

export interface CommandHandlerRef {
  instance: object;
  methodName: string;
  options: CommandOptions;
}

/**
 * What a slash command answers: text, a message with embeds and buttons, or a pop-up form to open
 * (Discord takes that only as the first answer, so not from a `defer` or `optimistic` command).
 */
export type CommandReply = string | ReplyMessage | { modal: ModalData };

export type CommandHandlerFn = (
  interaction: DiscordInteraction,
) => Promise<CommandReply> | CommandReply;

/**
 * Holds the runtime mapping of command name -> handler, populated by
 * CommandExplorerService. This is the "router" in the HTTP-controller
 * analogy — the interactions controller looks up and invokes handlers here.
 */
@Injectable()
export class CommandRegistryService {
  private readonly logger = new Logger(CommandRegistryService.name);
  private readonly handlers = new Map<string, CommandHandlerRef>();

  register(name: string, instance: object, methodName: string, options: CommandOptions = {}): void {
    if (this.handlers.has(name)) {
      throw new Error(
        `Command "${name}" is already registered to ${this.handlers.get(name)?.instance.constructor.name}`,
      );
    }
    this.logger.log(`Registered command "${name}" -> ${instance.constructor.name}#${methodName}`);
    this.handlers.set(name, { instance, methodName, options });
  }

  private readonly componentHandlers = new Map<string, CommandHandlerRef>();

  registerComponent(
    kind: InteractionHandlerKind,
    prefix: string,
    instance: object,
    methodName: string,
  ): void {
    const key = `${kind}:${prefix}`;
    if (this.componentHandlers.has(key)) {
      throw new Error(`A ${kind} handler for "${prefix}" is already registered`);
    }
    this.componentHandlers.set(key, { instance, methodName, options: {} });
  }

  /** Runs the handler of a button or modal, or returns null if nothing handles that custom id. */
  async executeComponent(
    kind: InteractionHandlerKind,
    interaction: DiscordInteraction,
  ): Promise<ComponentReply | null> {
    const prefix = interaction.data?.custom_id?.split(':')[0] ?? '';
    const handler = this.componentHandlers.get(`${kind}:${prefix}`);
    if (!handler) return null;
    const fn = (
      handler.instance as Record<
        string,
        (i: DiscordInteraction) => Promise<ComponentReply> | ComponentReply
      >
    )[handler.methodName];
    return fn.call(handler.instance, interaction);
  }

  has(name: string): boolean {
    return this.handlers.has(name);
  }

  isDeferred(name: string): boolean {
    return this.handlers.get(name)?.options.defer ?? false;
  }

  optimisticReply(name: string): string | undefined {
    return this.handlers.get(name)?.options.optimistic;
  }

  isEphemeral(name: string): boolean {
    return this.handlers.get(name)?.options.ephemeral ?? false;
  }

  getCommandNames(): string[] {
    return [...this.handlers.keys()];
  }

  async execute(name: string, interaction: DiscordInteraction): Promise<CommandReply> {
    const handler = this.handlers.get(name);
    if (!handler) {
      throw new Error(`No handler registered for command "${name}"`);
    }
    const fn = (handler.instance as Record<string, CommandHandlerFn>)[handler.methodName];
    return fn.call(handler.instance, interaction);
  }
}
