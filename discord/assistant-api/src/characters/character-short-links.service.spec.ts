import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Request, Response } from 'express';
import type { PrismaService } from '../database/prisma.service';
import {
  CharacterShortLinksService,
  characterPagePath,
  characterShortLink,
} from './character-short-links.service';

const SHIVAN = {
  gameVersion: 'Forever',
  region: 'EU',
  realm: 'RP',
  firstName: 'Shivan',
  lastName: 'Darkwhisp',
};
const MIREL = { ...SHIVAN, firstName: 'Mírel', lastName: 'Moonsorrow' };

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

  it('makes a short link from the site and the character’s number', () => {
    assert.equal(
      characterShortLink('https://guildassistant.app', 42),
      'https://guildassistant.app/short?c=42',
    );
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
    assert.deepEqual(await load('/short?c=42'), {
      status: 302,
      redirect: '/forever/eu/rp/characters/Shivan-Darkwhisp',
      next: false,
    });
    assert.deepEqual(await load('/short/?c=7'), {
      status: 302,
      redirect: '/forever/eu/rp/characters/M%C3%ADrel-Moonsorrow',
      next: false,
    });
    assert.equal(
      (await load('/short?c=42', 'HEAD')).redirect,
      '/forever/eu/rp/characters/Shivan-Darkwhisp',
    );
  });

  it('lets anything else through to the site', async () => {
    assert.deepEqual(await load('/short?c=99'), { next: true }); // no such character
    assert.deepEqual(await load('/short?c=abc'), { next: true });
    assert.deepEqual(await load('/short?c=-1'), { next: true });
    assert.deepEqual(await load('/short'), { next: true });
    assert.deepEqual(await load('/shortcuts?c=42'), { next: true });
    assert.deepEqual(await load('/forever/eu/rp/characters/Shivan-Darkwhisp'), { next: true });
    assert.deepEqual(await load('/short?c=42', 'POST'), { next: true });
  });
});
