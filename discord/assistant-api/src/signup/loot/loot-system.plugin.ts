import { BadRequestException, Injectable, type OnModuleInit } from '@nestjs/common';
import { PluginKindRegistry, type PluginKindDef } from '../../plugins/plugin-kinds';
import { isLootSystem, LOOT_LIMITS, type LootGroupConfig } from './loot-rules';

/**
 * Loot System, a plugin kind of event sign-ups: a group of soft-reserves on softres.it, with its
 * own settings (soft-reserves per character, when the sheet closes and the reminder goes out). A
 * guild has as many as it has groups that keep their own reserves (a main raid on Wednesday and
 * Sunday, an alt raid on Tuesday in the same instance): each has its own sheet per raid and
 * lockout. Each raid of an event picks one (or none) on the event's form, or on the form of the
 * Recurring Event that posts it.
 *
 * A live kind: it has no schedule of its own, the sign-ups' worker does its work every minute
 * (`LootService.tick`) and logs it as its runs. Registered from here, not in `src/plugins`, so
 * sign-ups stay removable on their own.
 */
@Injectable()
export class LootSystemPlugin implements OnModuleInit {
  constructor(private readonly registry: PluginKindRegistry) {}

  onModuleInit(): void {
    this.registry.add(this.def);
  }

  readonly def: PluginKindDef<LootGroupConfig> = {
    kind: 'LOOT_SYSTEM',
    label: 'Loot System',
    description:
      'A loot system for a group of raids, for now soft-reserves on softres.it: the events that use it share one sheet per raid and lockout, linked on their posts, closed before the raid, with a reminder that mentions who hasn’t reserved. Add one per group that keeps its own reserves (a main raid, an alt raid), then pick it on each raid of your events and Recurring Events.',
    live: true,
    liveText: 'Every minute',
    parseConfig: (input) => Promise.resolve().then(() => this.parseConfig(input)),
    // Never run from a schedule (a live kind): the sign-ups' worker does its work.
    run: () => Promise.resolve({ result: 'Works on its own every minute.', state: {} }),
  };

  /**
   * Checks what the form sent: a loot system there is (`LOOT_SYSTEMS`), and the link text and
   * numbers within `LOOT_LIMITS`.
   */
  private parseConfig(input: unknown): LootGroupConfig {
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
    return {
      lootSystem,
      linkText,
      softReserves: whole(value.softReserves, 'Soft-reserves', LOOT_LIMITS.softReserves),
      closeMinutes: whole(value.closeMinutes, 'Closing', LOOT_LIMITS.closeMinutes),
      remindMinutes: whole(value.remindMinutes, 'The reminder', LOOT_LIMITS.remindMinutes),
    };
  }
}
