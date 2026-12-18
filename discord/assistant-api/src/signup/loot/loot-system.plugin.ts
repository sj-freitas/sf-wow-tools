import { BadRequestException, Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { PluginKindRegistry, type PluginKindDef } from '../../plugins/plugin-kinds';
import { isLootSystem, LOOT_LIMITS, lootGroupConfigOf, type LootGroupConfig } from './loot-rules';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Loot System, a plugin kind of event sign-ups: a group of soft-reserves on softres.it, with its
 * own settings (soft-reserves per character, when the sheet closes and the reminder goes out) and
 * the Recurring Event plugins it covers. A guild has as many as it has groups that keep their own
 * reserves (a main raid on Wednesday and Sunday, an alt raid on Tuesday in the same instance): each
 * has its own sheet per raid and lockout. Events use one when a Recurring Event it covers posts
 * them, or when it is picked on their form.
 *
 * A live kind: it has no schedule of its own, the sign-ups' worker does its work every minute
 * (`LootService.tick`) and logs it as its runs. Registered from here, not in `src/plugins`, so
 * sign-ups stay removable on their own.
 */
@Injectable()
export class LootSystemPlugin implements OnModuleInit {
  constructor(
    private readonly registry: PluginKindRegistry,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.registry.add(this.def);
  }

  readonly def: PluginKindDef<LootGroupConfig> = {
    kind: 'LOOT_SYSTEM',
    label: 'Loot System',
    description:
      'A loot system for a group of raids, for now soft-reserves on softres.it: the Recurring Events it covers share one sheet per raid and lockout, linked on their posts, closed before the raid, with a reminder that mentions who hasn’t reserved. Add one per group that keeps its own reserves (a main raid, an alt raid).',
    live: true,
    liveText: 'Every minute',
    parseConfig: (input, context) => this.parseConfig(input, context.guildId, context.pluginId),
    // Never run from a schedule (a live kind): the sign-ups' worker does its work.
    run: () => Promise.resolve({ result: 'Works on its own every minute.', state: {} }),
  };

  /**
   * Checks what the form sent: a loot system there is (`LOOT_SYSTEMS`), the link text and numbers
   * within `LOOT_LIMITS`, and Recurring Event plugins of the guild that no other Loot System
   * covers (an event would not know whose sheet it uses).
   */
  private async parseConfig(
    input: unknown,
    guildId: string,
    pluginId: string | undefined,
  ): Promise<LootGroupConfig> {
    const value = (input ?? {}) as Record<string, unknown>;
    // Left out (a plugin saved before the choice): softres.it, the only one there was.
    const lootSystem = value.lootSystem ?? 'SOFTRES';
    if (!isLootSystem(lootSystem)) {
      throw new BadRequestException('Pick a loot system: only softres.it is supported so far.');
    }
    const linkText = typeof value.linkText === 'string' ? value.linkText.trim() : '';
    if (linkText.length > LOOT_LIMITS.linkText.max) {
      throw new BadRequestException(
        `The link text can be at most ${LOOT_LIMITS.linkText.max} characters.`,
      );
    }
    const whole = (raw: unknown, label: string, limits: { min: number; max: number }) => {
      const number = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
      if (
        typeof number !== 'number' ||
        !Number.isInteger(number) ||
        number < limits.min ||
        number > limits.max
      ) {
        throw new BadRequestException(`${label} goes from ${limits.min} to ${limits.max}.`);
      }
      return number;
    };
    const ids = value.recurringEventIds ?? [];
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string' && UUID.test(id))) {
      throw new BadRequestException('Pick the Recurring Events from the guild’s plugins.');
    }
    const recurringEventIds = [...new Set(ids as string[])];
    if (recurringEventIds.length > 0) {
      const plugins = await this.prisma.guildPlugin.findMany({
        where: { guildId, kind: { in: ['RECURRING_EVENT', 'LOOT_SYSTEM'] } },
        select: { id: true, kind: true, name: true, config: true },
      });
      for (const id of recurringEventIds) {
        if (!plugins.some((plugin) => plugin.id === id && plugin.kind === 'RECURRING_EVENT')) {
          throw new BadRequestException('One of those Recurring Events is no longer there.');
        }
      }
      for (const other of plugins) {
        if (other.kind !== 'LOOT_SYSTEM' || other.id === pluginId) continue;
        const shared = lootGroupConfigOf(other.config).recurringEventIds.find((id) =>
          recurringEventIds.includes(id),
        );
        if (shared) {
          const name = plugins.find((plugin) => plugin.id === shared)?.name ?? 'A Recurring Event';
          throw new BadRequestException(
            `${name} is already in the Loot System “${other.name}”: take it out there first.`,
          );
        }
      }
    }
    return {
      lootSystem,
      linkText,
      softReserves: whole(value.softReserves, 'Soft-reserves', LOOT_LIMITS.softReserves),
      closeMinutes: whole(value.closeMinutes, 'Closing', LOOT_LIMITS.closeMinutes),
      remindMinutes: whole(value.remindMinutes, 'The reminder', LOOT_LIMITS.remindMinutes),
      recurringEventIds,
    };
  }
}
