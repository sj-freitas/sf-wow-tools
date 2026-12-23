import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EquippedItemDto } from '../armory/armory-equipment';
import { ArmoryError, ArmoryService } from '../armory/armory.service';
import type { GuildAccessService } from '../auth/guild-access.service';
import { CacheService } from '../cache/cache.service';
import { MemoryCacheStore } from '../cache/cache-store';
import type { PrismaService } from '../database/prisma.service';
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
  options: { mainSpec?: 'TANK' | 'HEALER'; roles?: string[]; claimed?: boolean } = {},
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
  },
});

describe('EnchantAuditService', () => {
  let access: { isAdmin: boolean; isOfficer: boolean } | null;
  let guild: { gameVersion: string; region: string; realm: string; name: string } | null;
  let memberships: ReturnType<typeof membership>[];
  let gear: Record<string, EquippedItemDto[] | 'missing'>;
  let asked: string[];
  let service: EnchantAuditService;

  beforeEach(() => {
    access = { isAdmin: false, isOfficer: true };
    guild = { gameVersion: 'Forever', region: 'EU', realm: 'RP', name: 'Relic Hunters' };
    memberships = [];
    gear = {};
    asked = [];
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
      } as unknown as PrismaService,
      new CacheService(new MemoryCacheStore()),
      { get: () => 'https://guildassistant.app' } as unknown as ConfigService,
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

  it('writes the report as a Discord message, linking to the Audit tab', async () => {
    memberships = [membership('c-one', 'One')];
    gear.One = [item('HEAD', 'Something +5')];

    const audit = await service.forGuild('u1', 'g');
    assert.equal(audit.message.length, 1);
    assert.ok(audit.message[0].startsWith('# Enchant audit'));
    assert.ok(audit.message[0].includes('- One Test — 100%'));
    assert.ok(
      audit.message[0].includes(
        '(<https://guildassistant.app/forever/eu/rp/guilds/relic-hunters/audit>)',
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
});
