import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DiscordBotService } from '../../discord/discord-bot.service';
import { PluginKindRegistry, type PluginContext } from '../../plugins/plugin-kinds';
import { LootSystemPlugin } from './loot-system.plugin';

const plugin = new LootSystemPlugin(new PluginKindRegistry());
const context: PluginContext = {
  bot: {} as DiscordBotService,
  guildId: 'g1',
  serverIds: [],
  clock: () => 0,
};

const MAIN = {
  softReserves: 3,
  closeMinutes: 5,
  remindMinutes: 60,
};

describe('LootSystemPlugin', () => {
  it('takes its settings, and drops what it no longer has', async () => {
    assert.deepEqual(
      await plugin.def.parseConfig(
        // It used to list the Recurring Events it covered: each raid picks its Loot System now.
        { ...MAIN, softReserves: '3', linkText: ' Main SRs ', recurringEventIds: ['p1'] },
        context,
      ),
      { lootSystem: 'SOFTRES', linkText: 'Main SRs', ...MAIN },
    );
    // A plugin saved before the choice: softres.it, and its name as the link text.
    assert.deepEqual(await plugin.def.parseConfig(MAIN, context), {
      lootSystem: 'SOFTRES',
      linkText: '',
      ...MAIN,
    });
  });

  it('refuses a loot system there isn’t, and a long link text', async () => {
    await assert.rejects(
      plugin.def.parseConfig({ ...MAIN, lootSystem: 'DKP' }, context),
      /only softres\.it/,
    );
    await assert.rejects(
      plugin.def.parseConfig({ ...MAIN, linkText: 'x'.repeat(81) }, context),
      /at most 80 characters/,
    );
  });

  it('refuses numbers out of range', async () => {
    const parse = (changes: Record<string, unknown>) =>
      plugin.def.parseConfig({ ...MAIN, ...changes }, context);
    await assert.rejects(parse({ softReserves: 0 }), /Soft-reserves goes from 1 to 10/);
    await assert.rejects(parse({ closeMinutes: 1441 }), /Closing goes from 0 to 1440/);
    await assert.rejects(parse({ remindMinutes: 0 }), /reminder goes from 1 to 1440/);
  });
});
