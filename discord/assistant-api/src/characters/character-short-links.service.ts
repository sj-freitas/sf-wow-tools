import { Injectable, Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { PrismaService } from '../database/prisma.service';

/** Where short links live: `/short?c=<shortId>` leads to that character's page. */
export const SHORT_LINK_PATH = '/short';

/** A character's `shortId` as it can appear in a short link: digits, and not absurdly many. */
const SHORT_ID = /^\d{1,9}$/;

/** A character's short link on the site at `origin`: `https://guildassistant.app/short?c=42`. */
export const characterShortLink = (origin: string, shortId: number): string =>
  `${origin}${SHORT_LINK_PATH}?c=${shortId}`;

export interface CharacterPageAddress {
  gameVersion: string;
  region: string;
  realm: string;
  firstName: string;
  lastName: string;
}

/**
 * A character's own page on the site (the backoffice's `characterPagePath`):
 * `/<version>/<region>/<server>/characters/<First>-<Last>`, the name as written, made safe for an
 * address (`Mírel` is `M%C3%ADrel`).
 */
export const characterPagePath = (character: CharacterPageAddress): string => {
  const namePath = character.lastName
    ? `${character.firstName}-${character.lastName}`
    : character.firstName;
  const server = [character.gameVersion, character.region, character.realm]
    .map((part) => encodeURIComponent(part.toLowerCase()))
    .join('/');
  return `/${server}/characters/${encodeURIComponent(namePath)}`;
};

/**
 * Short links to characters' pages: `/short?c=<shortId>` redirects to the page, so a post (the
 * `shortLink` of `{{roster …}}` tags) can link to it in a few characters. A temporary redirect
 * (302): the page's address changes when the character is renamed, the number never does.
 */
@Injectable()
export class CharacterShortLinksService {
  private readonly logger = new Logger(CharacterShortLinksService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** The page of the character with this short number; null when there is none. */
  async resolve(shortId: number): Promise<string | null> {
    const character = await this.prisma.character.findUnique({
      where: { shortId },
      select: { gameVersion: true, region: true, realm: true, firstName: true, lastName: true },
    });
    return character ? characterPagePath(character) : null;
  }

  /**
   * Express middleware for page loads (a link from Discord): `/short?c=<n>` of a character goes to
   * its page. Anything else, and a number no character has, goes on to the site as usual.
   */
  readonly middleware = (req: Request, res: Response, next: NextFunction): void => {
    const isShort =
      (req.method === 'GET' || req.method === 'HEAD') &&
      req.path.replace(/\/+$/, '') === SHORT_LINK_PATH;
    const shortId = isShort ? shortIdOf(req.originalUrl) : null;
    if (shortId === null) return next();
    this.resolve(shortId)
      .then((page) => (page ? res.redirect(302, page) : next()))
      .catch((error: unknown) => {
        this.logger.warn(`Could not look up short link ${shortId}: ${String(error)}`);
        next();
      });
  };
}

/** The `c` of a short link's query, when it is a short number. */
function shortIdOf(url: string): number | null {
  const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
  const value = new URLSearchParams(query).get('c');
  return value !== null && SHORT_ID.test(value) ? Number(value) : null;
}
