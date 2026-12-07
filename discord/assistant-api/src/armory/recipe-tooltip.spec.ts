import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BadGatewayException, NotFoundException } from '@nestjs/common';
import { CacheService } from '../cache/cache.service';
import { MemoryCacheStore } from '../cache/cache-store';
import type { PrismaService } from '../database/prisma.service';
import type { EquipmentItemResponse } from './armory-equipment';
import type { ArmoryService } from './armory.service';
import FIXTURE from './recipe-tooltip.fixture.json';
import { parseWowheadRecipe, recipeLines } from './recipe-tooltip';
import { RecipeTooltipService } from './recipe-tooltip.service';

// Wowhead's tooltips for four Forever recipes, and Blizzard's game data for the Big Black Mace, as
// they answered in December 2026.
const SPELLS = FIXTURE.wowheadSpells as Record<
  string,
  { name: string; quality: number; tooltip: string }
>;
const MACE = FIXTURE.blizzardItem7945 as EquipmentItemResponse;

describe('parseWowheadRecipe', () => {
  it('reads tools, reagents with their counts, and the item made with its quality', () => {
    assert.deepEqual(parseWowheadRecipe(SPELLS['10001'].tooltip), {
      requires: null,
      tools: ['Blacksmith Hammer'],
      reagents: [
        { id: 3860, name: 'Mithril Bar', count: 16 },
        { id: 7971, name: 'Black Pearl', count: 1 },
        { id: 1210, name: 'Shadowgem', count: 4 },
        { id: 7966, name: 'Solid Grinding Stone', count: 1 },
        { id: 4304, name: 'Thick Leather', count: 2 },
      ],
      description: null,
      creates: { id: 7945, name: 'Big Black Mace', quality: 'uncommon', count: 1 },
    });
  });

  it('reads how many are made, and the description', () => {
    const smelt = parseWowheadRecipe(SPELLS['2659'].tooltip);
    assert.deepEqual(smelt.creates, { id: 2841, name: 'Bronze Bar', quality: 'common', count: 2 });
    assert.equal(
      smelt.description,
      'Allows the miner to smelt a tin bar and a copper bar together into two bronze bars. Smelting bronze requires a forge.',
    );
  });

  it('reads an enchantment: what it requires, and nothing made', () => {
    const enchant = parseWowheadRecipe(SPELLS['13419'].tooltip);
    assert.equal(enchant.requires, 'Requires Cloak');
    assert.deepEqual(enchant.tools, ['Runed Silver Rod']);
    assert.equal(enchant.description, 'Permanently enchant a cloak to grant +3 Agility.');
    assert.equal(enchant.creates, null);
  });

  it('keeps a reagent Wowhead only numbers', () => {
    const flask = parseWowheadRecipe(SPELLS['1213552'].tooltip);
    assert.deepEqual(
      flask.reagents.map((reagent) => reagent.name),
      ['Greater Eternal Essence', 'Item #234010', 'Flask of Chromatic Resistance', 'Crystal Vial'],
    );
    assert.equal(flask.reagents[1].id, null);
  });
});

describe('recipeLines', () => {
  it('names the item made when it is called otherwise, then the reagents with their counts', () => {
    const lines = recipeLines('Smelt Bronze', parseWowheadRecipe(SPELLS['2659'].tooltip), []);
    assert.deepEqual(lines[0], { text: 'Creates Bronze Bar (2)' });
    assert.deepEqual(lines.slice(-3), [
      { text: 'Reagents', tone: 'gold' },
      { text: 'Copper Bar', right: '1', tone: 'reagent' },
      { text: 'Tin Bar', right: '1', tone: 'reagent' },
    ]);
  });
});

describe('RecipeTooltipService', () => {
  let urls: string[];
  let itemLookups: number[];
  let character: { gameVersion: string; region: string } | null;
  let guild: { gameVersion: string; region: string } | null;
  let service: RecipeTooltipService;

  beforeEach(() => {
    urls = [];
    itemLookups = [];
    character = { gameVersion: 'Forever', region: 'EU' };
    guild = { gameVersion: 'Forever', region: 'EU' };
    const armory = {
      configured: true,
      item: async (_query: unknown, id: number) => {
        itemLookups.push(id);
        return id === 7945 ? MACE : null;
      },
    } as unknown as ArmoryService;
    const prisma = {
      character: { findUnique: async () => character },
      guild: { findUnique: async () => guild },
    } as unknown as PrismaService;
    service = new RecipeTooltipService(armory, prisma, new CacheService(new MemoryCacheStore()));
    service.fetcher = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      urls.push(url);
      const spell = SPELLS[url.split('/').pop()!];
      return spell
        ? new Response(JSON.stringify(spell), { status: 200 })
        : new Response('{}', { status: 404 });
    };
  });

  it('gives the item made with its stats, then its reagents, in the version’s data', async () => {
    const tooltip = await service.forCharacter('c1', 'spell', 10001);
    assert.equal(tooltip.name, 'Big Black Mace');
    assert.equal(tooltip.quality, 'uncommon');
    assert.deepEqual(urls, ['https://nether.wowhead.com/forever/tooltip/spell/10001']);
    assert.deepEqual(itemLookups, [7945]);
    const texts = tooltip.lines.map((line) => line.text);
    assert.ok(texts.includes('49 - 93 Damage'));
    assert.ok(texts.includes('+8 Strength'));
    assert.ok(texts.includes('Tools: Blacksmith Hammer'));
    assert.deepEqual(tooltip.lines.at(-5), { text: 'Mithril Bar', right: '16', tone: 'reagent' });
  });

  it('gives a guild’s recipe in its version’s data, the same cached answer', async () => {
    const fromCharacter = await service.forCharacter('c1', 'spell', 10001);
    assert.deepEqual(await service.forGuild('g1', 'spell', 10001), fromCharacter);
    assert.equal(urls.length, 1);
    guild = null;
    await assert.rejects(service.forGuild('g2', 'spell', 10001), NotFoundException);
  });

  it('asks once for a while', async () => {
    await service.forCharacter('c1', 'spell', 10001);
    await service.forCharacter('c2', 'spell', 10001);
    assert.equal(urls.length, 1);
  });

  it('still has the reagents when the armory doesn’t have the item made', async () => {
    const tooltip = await service.forCharacter('c1', 'spell', 2659);
    assert.equal(tooltip.lines[0].text, 'Creates Bronze Bar (2)');
    assert.ok(tooltip.lines.some((line) => line.text === 'Tin Bar'));
  });

  it('is a 404 for an unknown character or recipe, a 502 when Wowhead fails', async () => {
    await assert.rejects(service.forCharacter('c1', 'spell', 1), NotFoundException);
    service.fetcher = async () => new Response('', { status: 503 });
    await assert.rejects(service.forCharacter('c1', 'spell', 2), BadGatewayException);
    character = null;
    await assert.rejects(service.forCharacter('c1', 'spell', 10001), NotFoundException);
  });
});
