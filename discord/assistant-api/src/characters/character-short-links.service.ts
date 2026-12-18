import { Injectable, Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { PrismaService } from '../database/prisma.service';

/** Where short links live: `/short?c=<code>` leads to that character's page. */
export const SHORT_LINK_PATH = '/short';

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = BigInt(ALPHABET.length);
/** Every code has this many characters: room for 62^5 (over 900 million) characters. */
const CODE_LENGTH = 5;
const SPACE = BASE ** BigInt(CODE_LENGTH);
// Two steps of `x * multiplier + offset` (mod SPACE), with the digits reversed between them. Each
// step can be undone, so every number has its own code and every code its own number. A
// multiplier must share no factor with SPACE (2^5 * 31^5): 3^18 and 5^11 don't. Its inverse
// (mod SPACE) undoes it.
const STEPS = [
  { multiplier: 387_420_489n, inverse: 440_496_089n, offset: 271_828_182n },
  { multiplier: 48_828_125n, inverse: 874_000_117n, offset: 314_159_265n },
] as const;
const CODE = new RegExp(`^[0-9A-Za-z]{${CODE_LENGTH}}$`);

const mod = (value: bigint): bigint => ((value % SPACE) + SPACE) % SPACE;

/** A number's digits in base 62, most significant first, always CODE_LENGTH of them. */
function digitsOf(value: bigint): bigint[] {
  const digits: bigint[] = [];
  for (let i = 0; i < CODE_LENGTH; i++) {
    digits.unshift(value % BASE);
    value /= BASE;
  }
  return digits;
}

const fromDigits = (digits: readonly bigint[]): bigint =>
  digits.reduce((value, digit) => value * BASE + digit, 0n);

const reversed = (value: bigint): bigint => fromDigits(digitsOf(value).reverse());

/**
 * A character's short code: its `shortId` (a number given in order) scrambled into five letters
 * and digits, like `3Ac3b`. Codes look unrelated to each other, so counting doesn't find other
 * characters, and no two characters ever share one.
 */
export function shortCodeOf(shortId: number): string {
  let value = mod(STEPS[0].multiplier * BigInt(shortId) + STEPS[0].offset);
  value = reversed(value);
  value = mod(STEPS[1].multiplier * value + STEPS[1].offset);
  return digitsOf(value)
    .map((digit) => ALPHABET[Number(digit)])
    .join('');
}

/** The `shortId` behind a short code; null when it isn't one. */
export function shortIdOf(code: string): number | null {
  if (!CODE.test(code)) return null;
  let value = fromDigits([...code].map((char) => BigInt(ALPHABET.indexOf(char))));
  value = mod((value - STEPS[1].offset) * STEPS[1].inverse);
  value = reversed(value);
  value = mod((value - STEPS[0].offset) * STEPS[0].inverse);
  return Number(value);
}

/** A character's short link on the site at `origin`: `https://guildassistant.app/short?c=3Ac3b`. */
export const characterShortLink = (origin: string, shortId: number): string =>
  `${origin}${SHORT_LINK_PATH}?c=${shortCodeOf(shortId)}`;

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
 * Short links to characters' pages: `/short?c=<code>` redirects to the page, so a post (the
 * `shortLink` of `{{roster …}}` tags) can link to it in a few characters. A temporary redirect
 * (302): the page's address changes when the character is renamed, the code never does.
 */
@Injectable()
export class CharacterShortLinksService {
  private readonly logger = new Logger(CharacterShortLinksService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** The page of the character with this short code; null when there is none. */
  async resolve(code: string): Promise<string | null> {
    const shortId = shortIdOf(code);
    if (shortId === null) return null;
    const character = await this.prisma.character.findUnique({
      where: { shortId },
      select: { gameVersion: true, region: true, realm: true, firstName: true, lastName: true },
    });
    return character ? characterPagePath(character) : null;
  }

  /**
   * Express middleware for page loads (a link from Discord): `/short?c=<code>` of a character goes
   * to its page. Anything else, and a code no character has, goes on to the site as usual.
   */
  readonly middleware = (req: Request, res: Response, next: NextFunction): void => {
    const isShort =
      (req.method === 'GET' || req.method === 'HEAD') &&
      req.path.replace(/\/+$/, '') === SHORT_LINK_PATH;
    const code = isShort ? codeOf(req.originalUrl) : null;
    if (code === null) return next();
    this.resolve(code)
      .then((page) => (page ? res.redirect(302, page) : next()))
      .catch((error: unknown) => {
        this.logger.warn(`Could not look up short link ${code}: ${String(error)}`);
        next();
      });
  };
}

/** The `c` of a short link's query, when it has the shape of a code. */
function codeOf(url: string): string | null {
  const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
  const value = new URLSearchParams(query).get('c');
  return value !== null && CODE.test(value) ? value : null;
}
