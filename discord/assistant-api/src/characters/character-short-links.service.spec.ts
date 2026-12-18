import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Request, Response } from 'express';
import type { PrismaService } from '../database/prisma.service';
import {
  CharacterShortLinksService,
  characterPagePath,
  characterShortLink,
  shortCodeOf,
  shortIdOf,
} from './character-short-links.service';

const SHIVAN = {
  gameVersion: 'Forever',
  region: 'EU',
  realm: 'RP',
  firstName: 'Shivan',
  lastName: 'Darkwhisp',
};
const MIREL = { ...SHIVAN, firstName: 'Mírel', lastName: 'Moonsorrow' };

describe('short codes', () => {
  it('turns a number into five letters and digits that look unrelated to the next', () => {
    assert.deepEqual([1, 2, 3, 42].map(shortCodeOf), ['blDEf', 'yUf99', '7rRI2', 'xGty8']);
  });

  it('gives every number its own code, and reads the number back from it', () => {
    const codes = new Set<string>();
    for (let id = 1; id <= 20_000; id++) {
      const code = shortCodeOf(id);
      assert.match(code, /^[0-9A-Za-z]{5}$/);
      assert.equal(shortIdOf(code), id);
      codes.add(code);
    }
    assert.equal(codes.size, 20_000);
    assert.equal(shortIdOf(shortCodeOf(900_000_000)), 900_000_000);
  });

  it('reads nothing from what is not a code', () => {
    for (const notACode of ['', '1', '42', 'xGty', 'xGty8x', 'xG-y8', 'xGty8 ']) {
      assert.equal(shortIdOf(notACode), null, notACode);
    }
  });

  it('makes a short link from the site and the character’s number', () => {
    assert.equal(
      characterShortLink('https://guildassistant.app', 42),
      'https://guildassistant.app/short?c=xGty8',
    );
  });
});

describe('CharacterShortLinksService', () => {
  const service = () => {
    const characters: Record<number, typeof SHIVAN> = { 42: SHIVAN, 7: MIREL };
    const prisma = {
      character: {
        findUnique: async ({ where }: { where: { shortId: number } }) =>
          characters[where.shortId] ?? null,
      },
    } as unknown as PrismaService;
    return new CharacterShortLinksService(prisma);
  };

  const load = (url: string, method = 'GET') =>
    new Promise<{ redirect?: string; status?: number; next: boolean }>((resolve) => {
      const req = { method, path: url.split('?')[0], originalUrl: url } as Request;
      const res = {
        redirect: (status: number, to: string) => resolve({ status, redirect: to, next: false }),
      } as unknown as Response;
      service().middleware(req, res, () => resolve({ next: true }));
    });

  it('knows a character’s page, its name made safe for an address', () => {
    assert.equal(characterPagePath(SHIVAN), '/forever/eu/rp/characters/Shivan-Darkwhisp');
    assert.equal(characterPagePath(MIREL), '/forever/eu/rp/characters/M%C3%ADrel-Moonsorrow');
    assert.equal(
      characterPagePath({ ...SHIVAN, lastName: '' }),
      '/forever/eu/rp/characters/Shivan',
    );
  });

  it('sends a short link to the character’s page', async () => {
    assert.deepEqual(await load(`/short?c=${shortCodeOf(42)}`), {
      status: 302,
      redirect: '/forever/eu/rp/characters/Shivan-Darkwhisp',
      next: false,
    });
    assert.deepEqual(await load(`/short/?c=${shortCodeOf(7)}`), {
      status: 302,
      redirect: '/forever/eu/rp/characters/M%C3%ADrel-Moonsorrow',
      next: false,
    });
    assert.equal(
      (await load(`/short?c=${shortCodeOf(42)}`, 'HEAD')).redirect,
      '/forever/eu/rp/characters/Shivan-Darkwhisp',
    );
  });

  it('lets anything else through to the site', async () => {
    assert.deepEqual(await load(`/short?c=${shortCodeOf(99)}`), { next: true }); // no such character
    assert.deepEqual(await load('/short?c=XGTY8'), { next: true }); // codes are case-sensitive
    assert.deepEqual(await load('/short?c=42'), { next: true }); // a number is not a code
    assert.deepEqual(await load('/short?c=abc'), { next: true });
    assert.deepEqual(await load('/short'), { next: true });
    assert.deepEqual(await load(`/shortcuts?c=${shortCodeOf(42)}`), { next: true });
    assert.deepEqual(await load('/forever/eu/rp/characters/Shivan-Darkwhisp'), { next: true });
    assert.deepEqual(await load(`/short?c=${shortCodeOf(42)}`, 'POST'), { next: true });
  });
});
