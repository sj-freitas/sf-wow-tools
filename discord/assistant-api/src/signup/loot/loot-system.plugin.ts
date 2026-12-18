import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PluginKindRegistry, type PluginKindDef } from '../../plugins/plugin-kinds';

/**
 * Loot System, a plugin kind of event sign-ups: while a guild has one on, its raids can have
 * soft-reserves (softres.it), set per raid on the Raid Instance Config tab, and the events that
 * tick "Soft-reserve" get their raid's sheet for the lockout. A live kind: it has no schedule of
 * its own, the sign-ups' worker does its work every minute (`LootService.tick`) and logs it as
 * its runs. Registered from here, not in `src/plugins`, so sign-ups stay removable on their own.
 */
@Injectable()
export class LootSystemPlugin implements OnModuleInit {
  constructor(private readonly registry: PluginKindRegistry) {}

  onModuleInit(): void {
    this.registry.add(this.def);
  }

  readonly def: PluginKindDef<Record<string, never>> = {
    kind: 'LOOT_SYSTEM',
    label: 'Loot System',
    description:
      'Soft-reserves on softres.it for your raids: set each raid on the Raid Instance Config tab. Its events get one sheet per lockout, linked on their post, closed before the raid, and a reminder that mentions who hasn’t reserved.',
    live: true,
    liveText: 'Every minute',
    parseConfig: () => Promise.resolve({}),
    // Never run from a schedule (a live kind): the sign-ups' worker does its work.
    run: () => Promise.resolve({ result: 'Works on its own every minute.', state: {} }),
  };
}
