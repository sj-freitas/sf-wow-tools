import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PrismaService } from '../../database/prisma.service';
import type { DiscordBotService } from '../../discord/discord-bot.service';
import { PluginKindRegistry, type PluginContext } from '../../plugins/plugin-kinds';
import { LootSystemPlugin } from './loot-system.plugin';

const WEDNESDAY = 'aaaaaaaa-0000-4000-8000-000000000001';
const SUNDAY = 'aaaaaaaa-0000-4000-8000-000000000002';
const TUESDAY = 'aaaaaaaa-0000-4000-8000-000000000003';

function setup() {
  // The guild's Recurring Events, and a Loot System that already covers Tuesday's alt raid.
  const plugins = [
    { id: WEDNESDAY, kind: 'RECURRING_EVENT', name: 'Wednesday Raid', config: {} },
    { id: SUNDAY, kind: 'RECURRING_EVENT', name: 'Sunday Raid', config: {} },
    { id: TUESDAY, kind: 'RECURRING_EVENT', name: 'Tuesday Alt Raid', config: {} },
    { id: 'alt', kind: 'LOOT_SYSTEM', name: 'Alt raid', config: { recurringEventIds: [TUESDAY] } },
  ];
  const prisma = {
    guildPlugin: { findMany: () => Promise.resolve(plugins) },
  } as unknown as PrismaService;
  const plugin = new LootSystemPlugin(new PluginKindRegistry(), prisma);
  const context = (pluginId?: string): PluginContext => ({
    bot: {} as DiscordBotService,
    guildId: 'g1',
    serverIds: [],
    clock: () => 0,
    pluginId,
  });
  return { plugin, context };
}

const MAIN = {
  softReserves: 3,
  closeMinutes: 5,
  remindMinutes: 60,
  recurringEventIds: [WEDNESDAY, SUNDAY],
};

describe('LootSystemPlugin', () => {
  it('takes its settings and the Recurring Events it covers', async () => {
    const { plugin, context } = setup();
    assert.deepEqual(
      await plugin.def.parseConfig(
        { ...MAIN, softReserves: '3', linkText: ' Main SRs ' },
        context(),
      ),
      { lootSystem: 'SOFTRES', linkText: 'Main SRs', ...MAIN },
    );
    // A plugin saved before the choice: softres.it, and its name as the link text.
    assert.deepEqual(await plugin.def.parseConfig(MAIN, context()), {
      lootSystem: 'SOFTRES',
      linkText: '',
      ...MAIN,
    });
  });

  it('refuses a loot system there isn’t, and a long link text', async () => {
    const { plugin, context } = setup();
    await assert.rejects(
      plugin.def.parseConfig({ ...MAIN, lootSystem: 'DKP' }, context()),
      /only softres\.it/,
    );
    await assert.rejects(
      plugin.def.parseConfig({ ...MAIN, linkText: 'x'.repeat(81) }, context()),
      /at most 80 characters/,
    );
  });

  it('refuses numbers out of range', async () => {
    const { plugin, context } = setup();
    const parse = (changes: Record<string, unknown>) =>
      plugin.def.parseConfig({ ...MAIN, ...changes }, context());
    await assert.rejects(parse({ softReserves: 0 }), /Soft-reserves goes from 1 to 10/);
    await assert.rejects(parse({ closeMinutes: 1441 }), /Closing goes from 0 to 1440/);
    await assert.rejects(parse({ remindMinutes: 0 }), /reminder goes from 1 to 1440/);
  });

  it('refuses a Recurring Event another Loot System covers, but not its own', async () => {
    const { plugin, context } = setup();
    await assert.rejects(
      plugin.def.parseConfig({ ...MAIN, recurringEventIds: [WEDNESDAY, TUESDAY] }, context()),
      /Tuesday Alt Raid is already in the Loot System “Alt raid”/,
    );
    // Editing the alt raid's own Loot System.
    assert.deepEqual(
      (
        await plugin.def.parseConfig(
          { ...MAIN, softReserves: 2, recurringEventIds: [TUESDAY] },
          context('alt'),
        )
      ).recurringEventIds,
      [TUESDAY],
    );
  });

  it('refuses a plugin that isn’t one of the guild’s Recurring Events', async () => {
    const { plugin, context } = setup();
    await assert.rejects(
      plugin.def.parseConfig(
        { ...MAIN, recurringEventIds: ['aaaaaaaa-0000-4000-8000-00000000ffff'] },
        context(),
      ),
      /no longer there/,
    );
  });
});
