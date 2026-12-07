import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BadGatewayException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { CacheService } from '../cache/cache.service';
import { MemoryCacheStore } from '../cache/cache-store';
import type { PrismaService } from '../database/prisma.service';
import { parseEquipment, type CharacterMediaDto, type EquipmentResponse } from './armory-equipment';
import FIXTURE from './armory-equipment.fixture.json';
import { ArmoryEquipmentService } from './armory-equipment.service';
import STATISTICS from './armory-statistics.fixture.json';
import type { StatisticsResponse } from './armory-statistics';
import { ArmoryError, ArmoryService, type ArmoryQuery } from './armory.service';

// Five of Shivan Darkwhisp's items as Forever's EU armory answered for them (December 2026),
// without the links and ids the page doesn't use.
const BODY = FIXTURE as EquipmentResponse;

describe('parseEquipment', () => {
  const items = parseEquipment(BODY);
  const bySlot = (slot: string) => items.find((item) => item.slot === slot)!;

  it('reads every item with its slot, quality and permanent enchantment', () => {
    assert.deepEqual(
      items.map(({ slot, slotName, id, name, quality, enchant }) => ({
        slot,
        slotName,
        id,
        name,
        quality,
        enchant,
      })),
      [
        {
          slot: 'HEAD',
          slotName: 'Head',
          id: 226869,
          name: 'Faceguard of Heroism',
          quality: 'epic',
          enchant: 'Strength +8',
        },
        {
          slot: 'FINGER_1',
          slotName: 'Ring 1',
          id: 272409,
          name: 'Ring of Awareness',
          quality: 'rare',
          enchant: null,
        },
        {
          slot: 'TRINKET_1',
          slotName: 'Trinket 1',
          id: 272440,
          name: "Defender's Grip Stabilizer",
          quality: 'rare',
          enchant: null,
        },
        {
          slot: 'MAIN_HAND',
          slotName: 'Main Hand',
          id: 280022,
          name: 'Scaleguard Scimitar',
          quality: 'rare',
          enchant: 'Crusader',
        },
        {
          slot: 'AMMO',
          slotName: 'Ammo',
          id: 11285,
          name: 'Jagged Arrow',
          quality: 'common',
          enchant: null,
        },
      ],
    );
  });

  it('writes a set piece’s tooltip as the armory does: stats, enchant, requirements, the set', () => {
    assert.deepEqual(bySlot('HEAD').lines, [
      { text: 'Transmogrified to: Hidden Helm', tone: 'transmog' },
      { text: 'Binds when picked up' },
      { text: 'Head', right: 'Plate' },
      { text: '556 Armor' },
      { text: '+18 Strength', tone: 'white' },
      { text: '+33 Stamina', tone: 'white' },
      { text: '+9 Defense', tone: 'green' },
      { text: 'Enchanted: Strength +8', tone: 'green' },
      { text: 'Durability 100 / 100' },
      { text: 'Classes: Warrior' },
      { text: '' },
      { text: 'Battlegear of Heroism (7/8)', tone: 'gold' },
      { text: 'Sabatons of Heroism', tone: 'set' },
      { text: 'Chestguard of Heroism', tone: 'set' },
      { text: 'Handguards of Heroism', tone: 'set' },
      { text: 'Faceguard of Heroism', tone: 'set' },
      { text: 'Legs of Heroism', tone: 'set-missing' },
      { text: 'Pauldrons of Heroism', tone: 'set' },
      { text: 'Waistguard of Heroism', tone: 'set' },
      { text: 'Wristguards of Heroism', tone: 'set' },
      { text: '' },
      { text: '(2) Set: +8 All Resistances.', tone: 'green' },
      { text: '(3) Set: Restores 15 health per 5 sec.', tone: 'green' },
      {
        text: '(4) Set: Chance on melee attack to heal for 88 to 132 and generate 10 Rage',
        tone: 'green',
      },
      {
        text: '(5) Set: When struck in combat, has a 10% chance to remove a Disarm effect from yourself. Can only occur once every 60 sec.',
        tone: 'green',
      },
      { text: '(6) Set: +20 Strength.', tone: 'green' },
    ]);
  });

  it('puts a weapon’s speed beside its damage, then its damage per second', () => {
    const lines = bySlot('MAIN_HAND').lines;
    assert.deepEqual(lines.slice(2, 5), [
      { text: 'One-Hand', right: 'Sword' },
      { text: '63 - 119 Damage', right: 'Speed 2.20' },
      { text: '(41.4 damage per second)' },
    ]);
  });

  it('says a trinket’s limit and its Use effect, in green', () => {
    const lines = bySlot('TRINKET_1').lines;
    assert.deepEqual(lines.slice(0, 3), [
      { text: 'Binds when picked up' },
      { text: 'Unique-Equipped: Undermine Trinkets (1)' },
      { text: 'Trinket' },
    ]);
    assert.equal(lines.at(-1)?.tone, 'green');
    assert.match(lines.at(-1)!.text, /^Use: Increases your Block chance by 8%/);
  });

  it('hides the subclass the armory marks hidden (a ring is not "Miscellaneous")', () => {
    assert.deepEqual(bySlot('FINGER_1').lines.slice(0, 3), [
      { text: 'Binds when picked up' },
      { text: 'Unique' },
      { text: 'Finger' },
    ]);
  });

  it('leaves out a transmog to the item itself', () => {
    const [item] = parseEquipment({
      equipped_items: [
        {
          item: { id: 1 },
          slot: { type: 'BACK', name: 'Back' },
          name: 'Redoubt Cloak',
          transmog: {
            display_string: 'Transmogrified to:\nRedoubt Cloak',
            item: { name: 'Redoubt Cloak' },
          },
        },
      ],
    });
    assert.deepEqual(item.lines, []);
  });

  it('skips an item without an id or a name, and takes an unknown quality for common', () => {
    const parsed = parseEquipment({
      equipped_items: [
        { slot: { type: 'HEAD' }, name: 'No id' },
        { item: { id: 2 }, slot: { type: 'NECK' } },
        { item: { id: 3 }, slot: { type: 'SHIRT' }, name: 'Shirt', quality: { type: 'WEIRD' } },
      ],
    });
    assert.deepEqual(
      parsed.map(({ id, quality, slotName }) => ({ id, quality, slotName })),
      [{ id: 3, quality: 'common', slotName: 'SHIRT' }],
    );
  });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const QUERY: ArmoryQuery = {
  namespace: 'profile-forever-eu',
  region: 'EU',
  name: 'Shivan',
  lastName: 'Darkwhisp',
};

describe('ArmoryService equipment and icons', () => {
  let calls: string[];
  let answer: (url: string) => Response;
  let service: ArmoryService;

  beforeEach(() => {
    calls = [];
    answer = (url) =>
      url.includes('/media/item/')
        ? json({ assets: [{ key: 'icon', value: 'https://render.worldofwarcraft.com/i/1.jpg' }] })
        : json(BODY);
    const env: Record<string, string> = { BLIZZARD_CLIENT_ID: 'id', BLIZZARD_CLIENT_SECRET: 's' };
    service = new ArmoryService({ get: (key: string) => env[key] } as unknown as ConfigService);
    service.fetcher = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('oauth.battle.net')) return json({ access_token: 'tok', expires_in: 3600 });
      calls.push(url);
      return answer(url);
    };
  });

  it('asks for the character’s equipment by name-lastname in its namespace', async () => {
    const items = await service.equipment(QUERY);
    assert.equal(items.length, 5);
    assert.deepEqual(calls, [
      'https://eu.api.blizzard.com/profile/wow/character/shivan-darkwhisp/equipment?namespace=profile-forever-eu&locale=en_GB',
    ]);
  });

  it('asks for the character’s statistics the same way', async () => {
    answer = () => json(STATISTICS);
    const stats = await service.statistics(QUERY);
    assert.equal(stats.health, 7169);
    assert.deepEqual(calls, [
      'https://eu.api.blizzard.com/profile/wow/character/shivan-darkwhisp/statistics?namespace=profile-forever-eu&locale=en_GB',
    ]);
  });

  it('gives the character’s original-model (SD) portrait and whole body, not the HD ones', async () => {
    const render = 'https://render.worldofwarcraft.com/forever-eu/character/6944/253/1476093';
    answer = () =>
      json({
        assets: [
          { key: 'main-raw', value: `${render}-main-raw.png` },
          { key: 'main-sd-raw', value: `${render}-main-sd-raw.png` },
          { key: 'avatar', value: `${render}-avatar.jpg` },
          { key: 'avatar-sd', value: `${render}-avatar-sd.jpg` },
        ],
      });
    assert.deepEqual(await service.characterMedia(QUERY), {
      portrait: `${render}-avatar-sd.jpg`,
      render: `${render}-main-sd-raw.png`,
    });
    assert.deepEqual(calls, [
      'https://eu.api.blizzard.com/profile/wow/character/shivan-darkwhisp/character-media?namespace=profile-forever-eu&locale=en_GB',
    ]);
    answer = () => json({ assets: [{ key: 'avatar', value: `${render}-avatar.jpg` }] });
    assert.deepEqual(await service.characterMedia(QUERY), { portrait: null, render: null });
  });

  it('is "not-found" when the armory doesn’t know the character, "unavailable" when it fails', async () => {
    answer = () => json({}, 404);
    await assert.rejects(
      service.equipment(QUERY),
      (error: unknown) => error instanceof ArmoryError && error.failure === 'not-found',
    );
    answer = () => json({}, 503);
    await assert.rejects(
      service.equipment(QUERY),
      (error: unknown) => error instanceof ArmoryError && error.failure === 'unavailable',
    );
  });

  it('reads an item’s icon from the version’s game data, and gives null when there is none', async () => {
    assert.equal(
      await service.itemIcon(QUERY, 226869),
      'https://render.worldofwarcraft.com/i/1.jpg',
    );
    assert.deepEqual(calls, [
      'https://eu.api.blizzard.com/data/wow/media/item/226869?namespace=static-forever-eu&locale=en_GB',
    ]);
    answer = () => json({}, 404);
    assert.equal(await service.itemIcon(QUERY, 1), null);
  });
});

describe('ArmoryEquipmentService', () => {
  let character: {
    gameVersion: string;
    region: string;
    firstName: string;
    lastName: string;
    level: number;
  } | null;
  let configured: boolean;
  let equipment: () => Promise<ReturnType<typeof parseEquipment>>;
  let statistics: () => Promise<StatisticsResponse>;
  let media: () => Promise<CharacterMediaDto>;
  let lookups: number;
  let iconLookups: number[];
  let service: ArmoryEquipmentService;

  beforeEach(() => {
    character = {
      gameVersion: 'Forever',
      region: 'EU',
      firstName: 'Shivan',
      lastName: 'Darkwhisp',
      level: 60,
    };
    configured = true;
    lookups = 0;
    iconLookups = [];
    equipment = async () => parseEquipment(BODY).slice(0, 2);
    statistics = async () => STATISTICS;
    media = async () => ({
      portrait: 'https://r/avatar-sd.jpg',
      render: 'https://r/main-sd-raw.png',
    });
    const armory = {
      get configured() {
        return configured;
      },
      equipment: async () => {
        lookups++;
        return equipment();
      },
      statistics: () => statistics(),
      characterMedia: () => media(),
      itemIcon: async (_query: unknown, id: number) => {
        iconLookups.push(id);
        return id === 226869
          ? `https://render.worldofwarcraft.com/forever-eu/icons/56/${id}.jpg`
          : null;
      },
    } as unknown as ArmoryService;
    const prisma = {
      character: { findUnique: async () => character },
    } as unknown as PrismaService;
    service = new ArmoryEquipmentService(armory, prisma, new CacheService(new MemoryCacheStore()));
  });

  it('gives each item its icon and its Wowhead page in the version’s data', async () => {
    const result = await service.forCharacter('c1');
    assert.equal(result.status, 'ok');
    if (result.status !== 'ok') return;
    assert.deepEqual(
      result.items.map(({ id, icon, link }) => ({ id, icon, link })),
      [
        {
          id: 226869,
          icon: 'https://render.worldofwarcraft.com/forever-eu/icons/56/226869.jpg',
          link: 'https://www.wowhead.com/forever/item=226869',
        },
        { id: 272409, icon: null, link: 'https://www.wowhead.com/forever/item=272409' },
      ],
    );
  });

  it('adds the stats, with Block only when a shield is worn', async () => {
    const withoutShield = await service.forCharacter('c1');
    assert.equal(withoutShield.status, 'ok');
    if (withoutShield.status !== 'ok') return;
    const defense = (stats: typeof withoutShield.stats) =>
      stats?.find((group) => group.key === 'defense')?.stats.map((stat) => stat.name);
    assert.deepEqual(defense(withoutShield.stats), ['Defense', 'Dodge', 'Parry', 'Armor']);
    assert.equal(
      withoutShield.stats?.find((group) => group.key === 'avoidance')?.note,
      'vs a level 63 boss',
    );

    const shield = { ...parseEquipment(BODY)[0], slot: 'OFF_HAND', inventoryType: 'SHIELD' };
    equipment = async () => [shield];
    const withShield = await service.forCharacter('c2');
    assert.equal(withShield.status, 'ok');
    if (withShield.status !== 'ok') return;
    assert.deepEqual(defense(withShield.stats), ['Defense', 'Dodge', 'Block', 'Parry', 'Armor']);
  });

  it('still shows the gear when the stats or pictures can’t be had', async () => {
    statistics = () => Promise.reject(new ArmoryError('unavailable', 'down'));
    media = () => Promise.reject(new ArmoryError('unavailable', 'down'));
    const result = await service.forCharacter('c1');
    assert.equal(result.status, 'ok');
    if (result.status !== 'ok') return;
    assert.equal(result.items.length, 2);
    assert.equal(result.stats, null);
    assert.deepEqual(result.media, { portrait: null, render: null });
  });

  it('adds its portrait and whole-body pictures', async () => {
    const result = await service.forCharacter('c1');
    assert.equal(result.status, 'ok');
    if (result.status !== 'ok') return;
    assert.deepEqual(result.media, {
      portrait: 'https://r/avatar-sd.jpg',
      render: 'https://r/main-sd-raw.png',
    });
  });

  it('asks the armory once for a while, and keeps found icons only', async () => {
    await service.forCharacter('c1');
    await service.forCharacter('c1');
    assert.equal(lookups, 1);
    assert.deepEqual(iconLookups, [226869, 272409]);
  });

  it('keeps "not-found" like an answer', async () => {
    equipment = () => Promise.reject(new ArmoryError('not-found', 'not there'));
    assert.deepEqual(await service.forCharacter('c1'), { status: 'not-found' });
    assert.deepEqual(await service.forCharacter('c1'), { status: 'not-found' });
    assert.equal(lookups, 1);
  });

  it('is a 502 when the armory fails, and asks again next time', async () => {
    equipment = () => Promise.reject(new ArmoryError('unavailable', 'down'));
    await assert.rejects(service.forCharacter('c1'), BadGatewayException);
    await assert.rejects(service.forCharacter('c1'), BadGatewayException);
    assert.equal(lookups, 2);
  });

  it('is "no-armory" when the version has none or the armory isn’t set up', async () => {
    configured = false;
    assert.deepEqual(await service.forCharacter('c1'), { status: 'no-armory' });
    configured = true;
    character!.gameVersion = 'Unknown';
    assert.deepEqual(await service.forCharacter('c1'), { status: 'no-armory' });
    assert.equal(lookups, 0);
  });

  it('is a 404 for a character that doesn’t exist', async () => {
    character = null;
    await assert.rejects(service.forCharacter('c1'), NotFoundException);
  });
});
