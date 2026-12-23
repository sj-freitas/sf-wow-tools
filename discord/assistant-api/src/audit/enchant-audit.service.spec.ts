import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EquippedItemDto } from '../armory/armory-equipment';
import { ArmoryError, ArmoryService } from '../armory/armory.service';
import type { GuildAccessService } from '../auth/guild-access.service';
import { CacheService } from '../cache/cache.service';
import { MemoryCacheStore } from '../cache/cache-store';
import type { PrismaService } from '../database/prisma.service';
import type { DiscordBotService } from '../discord/discord-bot.service';
import { EnchantAuditService } from './enchant-audit.service';

/** An equipped item as the armory parses one; only what the audit reads is set. */
const item = (
  slot: string,
  enchant: string | null,
  permanent = enchant !== null,
): EquippedItemDto => ({
  slot,
  slotName: slot[0] + slot.slice(1).toLowerCase(),
  inventoryType: null,
  id: 1,
  name: `${slot} item`,
  quality: 'epic',
  enchant,
  enchantPermanent: permanent,
  lines: [],
});

/** A membership row as the audit selects one. */
const membership = (
  id: string,
  firstName: string,
  options: {
    mainSpec?: 'TANK' | 'HEALER';
    roles?: string[];
    claimed?: boolean;
    /** The guild's attributes on it, as `[name, hidden]`. */
    attributes?: [string, boolean][];
  } = {},
) => ({
  roles: [],
  mainSpec: options.mainSpec ?? null,
  character: {
    id,
    firstName,
    lastName: 'Test',
    class: 'Warrior',
    level: 60,
    roles: options.roles ?? ['TANK'],
    player:
      options.claimed === false
        ? null
        : { discordUserId: '1', discordUsername: 'u', discordDisplayName: null },
    attributes: (options.attributes ?? []).map(([name, hidden]) => ({
      attribute: { name, hidden },
    })),
  },
});

describe('EnchantAuditService', () => {
  let access: { isAdmin: boolean; isOfficer: boolean } | null;
  let guild: { gameVersion: string; region: string; realm: string; name: string } | null;
  let memberships: ReturnType<typeof membership>[];
  let gear: Record<string, EquippedItemDto[] | 'missing'>;
  let asked: string[];
  let servers: { discordId: string }[];
  let channels: { id: string; name: string }[] | Error;
  let posted: { channelId: string; content: string; suppressEmbeds?: boolean }[];
  let postFails: number;
  let service: EnchantAuditService;

  beforeEach(() => {
    access = { isAdmin: false, isOfficer: true };
    guild = { gameVersion: 'Forever', region: 'EU', realm: 'RP', name: 'Relic Hunters' };
    memberships = [];
    gear = {};
    asked = [];
    servers = [{ discordId: '1170959696174272663' }];
    channels = [{ id: '1549356928386211901', name: 'officers' }];
    posted = [];
    postFails = -1;
    service = new EnchantAuditService(
      {
        configured: true,
        equipment: async (query: { name: string }) => {
          asked.push(query.name);
          const found = gear[query.name];
          if (found === undefined || found === 'missing') {
            throw new ArmoryError('not-found', `${query.name} is not in the armory.`);
          }
          return found;
        },
      } as unknown as ArmoryService,
      { find: async () => access } as unknown as GuildAccessService,
      {
        guild: { findUnique: async () => guild },
        characterGuildMembership: { findMany: async () => memberships },
        discordServer: { findMany: async () => servers },
      } as unknown as PrismaService,
      new CacheService(new MemoryCacheStore()),
      { get: () => 'https://guildassistant.app' } as unknown as ConfigService,
      {
        listTextChannels: async () => {
          if (channels instanceof Error) throw channels;
          return channels;
        },
        postMessage: async (
          channelId: string,
          content: string,
          options: { suppressEmbeds?: boolean } = {},
        ) => {
          if (posted.length === postFails) throw new Error('Missing Permissions');
          posted.push({ channelId, content, suppressEmbeds: options.suppressEmbeds });
          return `msg${posted.length}`;
        },
      } as unknown as DiscordBotService,
    );
  });

  it('refuses anyone who is not an Officer', async () => {
    access = { isAdmin: false, isOfficer: false };
    await assert.rejects(() => service.forGuild('u1', 'g'), ForbiddenException);
    access = null;
    await assert.rejects(() => service.forGuild('u1', 'g'), ForbiddenException);
  });

  it('says so for a version with no list of expected enchants', async () => {
    guild = { gameVersion: 'Classic Era', region: 'EU', realm: 'RP', name: 'Relic Hunters' };
    await assert.rejects(() => service.forGuild('u1', 'g'), ServiceUnavailableException);
  });

  it('scores every character on the roster, worst first', async () => {
    memberships = [
      membership('c-good', 'Good'),
      membership('c-bare', 'Bare'),
      membership('c-half', 'Half'),
    ];
    // Forever expects head, neck, back, chest, wrist, hands, legs, feet, main hand and off hand.
    // Head and neck are ungraded there (one point each); back and wrist have `good` lists, so they
    // are worth two. Four slots are therefore worth 1 + 1 + 2 + 2 = 6.
    const FOUR = ['HEAD', 'NECK', 'BACK', 'WRIST'];
    gear.Good = FOUR.map((slot) => item(slot, 'Something +5'));
    gear.Bare = FOUR.map((slot) => item(slot, null));
    gear.Half = [
      item('HEAD', 'Something +5'),
      item('NECK', 'Something +5'),
      item('BACK', null),
      item('WRIST', null),
    ];

    const audit = await service.forGuild('u1', 'g');
    assert.deepEqual(
      audit.characters.map((entry) => [entry.firstName, entry.score?.percent]),
      [
        // "Something +5" is on no `good` list, so an enchanted slot earns one of its points: the
        // fully enchanted character gets 4 of 6, not full marks.
        ['Bare', 0],
        ['Half', 33],
        ['Good', 67],
      ],
    );
    assert.equal(audit.points, 6);
    assert.equal(audit.max, 18);
    assert.equal(audit.percent, 33);
    assert.equal(audit.enchanted, 6);
    assert.equal(audit.counted, 12);
    assert.equal(audit.unknown, 0);
  });

  it('gives both points for an enchant Forever’s own list calls good', async () => {
    memberships = [membership('c-ace', 'Ace')];
    // Straight out of src/game/forever/enchants.ts: Crusader is the top weapon tier, "+9 Agility"
    // the top bracer one, and "Spell Power +5 and Armor +32" is a Mystic Thick Armor Kit.
    gear.Ace = [
      item('MAIN_HAND', 'Crusader'),
      item('WRIST', '+9 Agility'),
      item('CHEST', 'Spell Power +5 and Armor +32'),
      item('BACK', 'Revelation'),
    ];
    const audit = await service.forGuild('u1', 'g');
    const slots = Object.fromEntries(
      audit.characters[0].score!.slots.map((slot) => [slot.slot, slot]),
    );
    assert.equal(slots.MAIN_HAND.verdict, 'good');
    assert.equal(slots.WRIST.verdict, 'good');
    assert.equal(slots.CHEST.verdict, 'good');
    // A weapon enchant on a cloak is no cloak enchant: enchanted, but not good.
    assert.equal(slots.BACK.verdict, 'enchanted');
    assert.equal(audit.points, 7);
    assert.equal(audit.max, 8);
  });

  it('lists a character the armory does not know, without a score and last', async () => {
    memberships = [membership('c-ghost', 'Ghost'), membership('c-known', 'Known')];
    gear.Known = [item('HEAD', null)];
    gear.Ghost = 'missing';

    const audit = await service.forGuild('u1', 'g');
    assert.deepEqual(
      audit.characters.map((entry) => [entry.firstName, entry.score === null]),
      [
        ['Known', false],
        ['Ghost', true],
      ],
    );
    assert.equal(audit.unknown, 1);
    // The one without a score counts towards nothing.
    assert.equal(audit.counted, 1);
  });

  it('heads the report with the slots the version expects, in order', async () => {
    const audit = await service.forGuild('u1', 'g');
    assert.deepEqual(
      audit.slots.map((slot) => slot.slot),
      ['HEAD', 'NECK', 'BACK', 'CHEST', 'WRIST', 'HANDS', 'LEGS', 'FEET', 'MAIN_HAND', 'OFF_HAND'],
    );
    // Shoulder and the ranged slot are deliberately left out (see src/game/forever/enchants.ts).
    assert.equal(
      audit.slots.some((slot) => slot.slot === 'SHOULDER' || slot.slot === 'RANGED'),
      false,
    );
    assert.deepEqual(audit.slots.at(-1), { slot: 'OFF_HAND', slotName: 'Off Hand' });
  });

  it('asks the armory once per character, and not again while the report is cached', async () => {
    memberships = [membership('c-one', 'One')];
    gear.One = [item('HEAD', 'Something +5')];

    await service.forGuild('u1', 'g');
    await service.forGuild('u1', 'g');
    assert.deepEqual(asked, ['One']);
  });

  it('writes the report as a Discord message, linking to the enchant audit itself', async () => {
    memberships = [membership('c-one', 'One')];
    gear.One = [item('HEAD', 'Something +5')];

    const audit = await service.forGuild('u1', 'g');
    assert.equal(audit.message.length, 1);
    assert.ok(audit.message[0].startsWith('# Enchant audit'));
    assert.ok(audit.message[0].includes('- One Test — 100%'));
    assert.ok(
      audit.message[0].includes(
        '(<https://guildassistant.app/forever/eu/rp/guilds/relic-hunters/audit/enchants>)',
      ),
    );
  });

  it('reads the main spec the guild gave the character', async () => {
    memberships = [
      membership('c-tank', 'Tank', { mainSpec: 'TANK', roles: ['TANK', 'MELEE_DPS'] }),
      // A main spec its roles no longer cover is not reported (`playableMainSpec`). It needs two
      // roles to be nothing: with one, that role is the main spec whether it was said or not.
      membership('c-stale', 'Stale', { mainSpec: 'HEALER', roles: ['MELEE_DPS', 'RANGED_DPS'] }),
    ];
    gear.Tank = [item('HEAD', null)];
    gear.Stale = [item('HEAD', null)];

    const audit = await service.forGuild('u1', 'g');
    const bySpec = Object.fromEntries(
      audit.characters.map((entry) => [entry.firstName, entry.mainSpec]),
    );
    assert.equal(bySpec.Tank, 'TANK');
    assert.equal(bySpec.Stale, null);
  });

  describe('postToChannel', () => {
    beforeEach(() => {
      memberships = [membership('c-one', 'One')];
      gear.One = [item('HEAD', 'Something +5')];
    });

    it('refuses anyone who is not an Officer, and posts nothing', async () => {
      access = { isAdmin: false, isOfficer: false };
      await assert.rejects(
        () =>
          service.postToChannel('u1', 'g', {
            serverId: '1170959696174272663',
            channelId: '1549356928386211901',
          }),
        ForbiddenException,
      );
      assert.deepEqual(posted, []);
    });

    it('posts every message in order, with link previews suppressed, and gives their links', async () => {
      const result = await service.postToChannel('u1', 'g', {
        serverId: '1170959696174272663',
        channelId: '1549356928386211901',
      });
      assert.equal(posted.length, 1);
      assert.equal(posted[0].channelId, '1549356928386211901');
      assert.ok(posted[0].content.startsWith('# Enchant audit'));
      // The report links to the Audit tab; a card under every message would bury it.
      assert.equal(posted[0].suppressEmbeds, true);
      assert.deepEqual(result.urls, [
        'https://discord.com/channels/1170959696174272663/1549356928386211901/msg1',
      ]);
    });

    it('refuses a server that is not the guild’s, or a channel that is not the server’s', async () => {
      await assert.rejects(
        () =>
          service.postToChannel('u1', 'g', {
            serverId: '1170959696174272664',
            channelId: '1549356928386211901',
          }),
        BadRequestException,
      );
      await assert.rejects(
        () =>
          service.postToChannel('u1', 'g', {
            serverId: '1170959696174272663',
            channelId: '1549356928386211902',
          }),
        BadRequestException,
      );
      assert.deepEqual(posted, []);
    });

    it('refuses something that is not an id at all', async () => {
      await assert.rejects(
        () =>
          service.postToChannel('u1', 'g', {
            serverId: 'not-an-id',
            channelId: '1549356928386211901',
          }),
        BadRequestException,
      );
      await assert.rejects(
        () =>
          service.postToChannel('u1', 'g', {
            serverId: '1170959696174272663',
            channelId: undefined,
          }),
        BadRequestException,
      );
      assert.deepEqual(posted, []);
    });

    it('says so when the server’s channels cannot be read', async () => {
      channels = new Error('Missing Access');
      await assert.rejects(
        () =>
          service.postToChannel('u1', 'g', {
            serverId: '1170959696174272663',
            channelId: '1549356928386211901',
          }),
        BadGatewayException,
      );
      assert.deepEqual(posted, []);
    });

    it('says how far it got when Discord refuses a message part way', async () => {
      // A roster long enough to need two messages, so the first lands and the second does not.
      memberships = Array.from({ length: 300 }, (_, i) =>
        membership(`c${i}`, `Averylongcharactername${i}`),
      );
      for (const entry of memberships) {
        gear[entry.character.firstName] = [item('HEAD', 'Something +5')];
      }
      postFails = 1;
      await assert.rejects(
        () =>
          service.postToChannel('u1', 'g', {
            serverId: '1170959696174272663',
            channelId: '1549356928386211901',
          }),
        (error: Error) => {
          assert.ok(error instanceof BadGatewayException);
          // The one already in the channel is not taken back, so the message says it is there.
          assert.match(error.message, /1 of \d+ were posted/);
          return true;
        },
      );
      assert.equal(posted.length, 1);
    });
  });

  describe('hidden attributes', () => {
    it('keeps a character with a hidden attribute out of the figures and the report', async () => {
      memberships = [
        membership('c-main', 'Main', { attributes: [['Main', false]] }),
        membership('c-pug', 'Pug', { attributes: [['PuG', true]] }),
      ];
      gear.Main = [item('HEAD', 'Something +5')];
      gear.Pug = [item('HEAD', null)];

      const audit = await service.forGuild('u1', 'g');
      // Both are listed, so picking the attribute on the page can bring the PuG back. (The order
      // is the report's, worst score first, so the bare PuG comes before the enchanted Main.)
      assert.deepEqual(
        [...audit.characters]
          .map((entry) => [entry.firstName, entry.hidden, entry.attributes])
          .sort(),
        [
          ['Main', false, ['Main']],
          ['Pug', true, ['PuG']],
        ],
      );
      assert.equal(audit.hiddenCount, 1);
      // Only the Main counted: one slot, one point, nothing dragged down by the PuG's bare head.
      assert.equal(audit.points, 1);
      assert.equal(audit.max, 1);
      assert.equal(audit.percent, 100);
      assert.equal(audit.counted, 1);
      // And the PuG is nowhere in what would be posted.
      const report = audit.message.join('\n');
      assert.ok(report.includes('Main Test'));
      assert.equal(report.includes('Pug Test'), false);
    });

    it('counts a character whose attributes are all visible', async () => {
      memberships = [membership('c-alt', 'Alt', { attributes: [['Switcher', false]] })];
      gear.Alt = [item('HEAD', null)];
      const audit = await service.forGuild('u1', 'g');
      assert.equal(audit.characters[0].hidden, false);
      assert.equal(audit.hiddenCount, 0);
      assert.equal(audit.counted, 1);
    });

    it('does not count a hidden character towards the armory’s unknowns either', async () => {
      memberships = [
        membership('c-known', 'Known'),
        membership('c-ghost', 'Ghost', { attributes: [['Alt', true]] }),
      ];
      gear.Known = [item('HEAD', null)];
      gear.Ghost = 'missing';
      const audit = await service.forGuild('u1', 'g');
      assert.equal(audit.unknown, 0);
      assert.equal(audit.hiddenCount, 1);
    });
  });
});
