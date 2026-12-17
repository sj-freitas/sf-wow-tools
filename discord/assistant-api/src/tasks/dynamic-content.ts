import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { MAX_PARTS, MAX_POST_LENGTH, normalizeEmoji } from './post-task';
import {
  checkShowExpression,
  runShowExpression,
  ShowExpressionError,
  type ShowRosterEntry,
} from './show-sandbox';

export const MAX_DYNAMIC_TOKENS = 5;

/** A character of someone who reacted, as looked up in the guild's roster. */
export interface ReactorCharacter {
  name: string;
  firstName: string;
  lastName: string;
  /** The guild's attributes it has ("Main", "Switcher", …): each guild decides what they mean. */
  attributes: string[];
  class: string;
  /** Empty when unknown (added before this was collected, or from Discord). */
  race: string;
  roles: string[];
  /** The one of `roles` it mainly plays in this guild; null when the guild hasn't said. */
  mainSpec: string | null;
  level: number;
  /** The class's icon as Discord emoji text (`<:i_druid_…:123>`), to put in a post; '' if none. */
  classIcon: string;
  /** Each role's icon the same way, in the order of `roles`; '' for one without an icon. */
  roleIcons: string[];
}

export interface Reactor {
  id: string;
  /** Discord display name (global name), else username. */
  name: string;
  /** How they are shown in the message's server: their nickname there, else `name`. */
  displayName?: string;
  /** Their characters in the guild, oldest first (empty when they have none). */
  characters?: ReactorCharacter[];
}

/** How a token points at the post whose reactions it shows. */
export interface PostRef {
  /**
   * `name:<lower-cased name>#<part>` (a message of a scheduled post), `self#<part>` (a message of
   * the post the text is in), `msgid:<message id>` (a message the bot posted) or
   * `msg:<channel id>/<message id>` (any message, by its link).
   */
  ref: string;
  /** As written, for messages. */
  label: string;
  /** Set when written as a Discord message link. */
  message?: { serverId: string; channelId: string; messageId: string };
}

/** One dynamic tag in a post's text. */
export interface DynamicToken extends PostRef {
  /** The text exactly as written, which is what gets replaced. */
  raw: string;
  /** Unicode emoji, or `name:id` for a custom one. */
  emoji: string;
  /** For a scheduled post (a name, or itself): which of its messages, from 1. 0 otherwise. */
  part: number;
  /**
   * The JavaScript expression that writes the people, from `show`: `reactions` is the list of
   * people who reacted (see `runShowExpression`).
   */
  expression: string;
}

/** What a tag shows when it has no `show`: the Discord names of the people, comma separated. */
export const DEFAULT_SHOW = 'reactions.map((r) => r.name)';

const MESSAGE_LINK =
  /^https?:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d{15,25})\/(\d{15,25})\/(\d{15,25})\/?$/;
const MESSAGE_ID = /^\d{15,25}$/;
/** `{{reactions sourcePost="Raid signup" emoji=👍 show="reactions.length"}}` */
const NEW_START = /\{\{\s*reactions(?=[\s}])/g;
const ROSTER_START = /\{\{\s*roster(?=[\s}])/g;
const HELP =
  'Use {{reactions sourcePost="Post name" emoji=👍 show="reactions.map((r) => r.name)"}}: show is a JavaScript expression in quotes.';

function refOf(value: string): PostRef {
  const text = value.trim();
  const link = MESSAGE_LINK.exec(text);
  if (link) {
    const [, serverId, channelId, messageId] = link;
    return {
      ref: `msg:${channelId}/${messageId}`,
      label: text,
      message: { serverId, channelId, messageId },
    };
  }
  if (MESSAGE_ID.test(text)) return { ref: `msgid:${text}`, label: text };
  return { ref: `name:${text.toLowerCase()}`, label: text };
}

/**
 * Reads the `key=value` options of one tag starting at `from` (just after `{{reactions`), up to
 * the closing `}}`. A value is bare, or in "double" or 'single' quotes, inside which `}}` is just
 * text and `\"` stands for the quote itself.
 */
function scanTag(
  content: string,
  from: number,
  allowed: readonly string[] = ['sourcepost', 'part', 'emoji', 'show'],
  help: string = HELP,
): { end: number; args: Map<string, string> } {
  const args = new Map<string, string>();
  let position = from;
  const fail = (what: string): never => {
    throw new BadRequestException(
      `${content.slice(Math.max(0, from - 12), from + 40)}… ${what}. ${help}`,
    );
  };
  for (;;) {
    while (position < content.length && /\s/.test(content[position])) position++;
    if (content.startsWith('}}', position)) return { end: position + 2, args };
    if (position >= content.length) fail('is missing its closing }}');
    const key = /^[A-Za-z]+/.exec(content.slice(position))?.[0];
    if (!key)
      fail(`has something that is not key=value at "${content.slice(position, position + 10)}"`);
    position += key!.length;
    while (/\s/.test(content[position] ?? '')) position++;
    if (content[position] !== '=') fail(`is missing "=" after ${key}`);
    position++;
    while (/\s/.test(content[position] ?? '')) position++;

    let value: string;
    const quote = content[position];
    if (quote === '"' || quote === "'") {
      position++;
      let text = '';
      for (;;) {
        if (position >= content.length) fail(`has a ${key} value that is never closed`);
        const char = content[position];
        if (char === '\\' && content[position + 1] === quote) {
          text += quote;
          position += 2;
        } else if (char === quote) {
          position++;
          break;
        } else {
          text += char;
          position++;
        }
      }
      value = text;
    } else {
      const bare = /^[^\s"'}]+/.exec(content.slice(position))?.[0];
      if (!bare) fail(`has no value for ${key}`);
      value = bare!;
      position += value.length;
    }
    const name = key!.toLowerCase();
    if (!allowed.includes(name) || args.has(name)) {
      fail(`has "${key}", which is not an option here or is given twice`);
    }
    args.set(name, value);
  }
}

function tokenOf(raw: string, args: Map<string, string>, ownPart: number): DynamicToken {
  const emojiText = args.get('emoji');
  if (!emojiText) throw new BadRequestException(`${raw} needs an emoji. ${HELP}`);
  const emoji = normalizeEmoji(emojiText);
  if (!emoji) {
    throw new BadRequestException(
      `"${emojiText}" in ${raw} is not an emoji (custom ones as <:name:id>).`,
    );
  }
  const show = (args.get('show') ?? DEFAULT_SHOW).trim();
  if (show === '') throw new BadRequestException(`${raw} has an empty show. ${HELP}`);
  const post = args.get('sourcepost');
  const target: PostRef =
    post === undefined || post.trim() === '' ? { ref: 'self', label: 'this post' } : refOf(post);

  // Which message of a post: `part=2` (counting from 1). Left out, a tag reading its own post
  // reads the message it is in; one reading another post reads that post's first message.
  const partText = args.get('part');
  const given = partText === undefined ? undefined : Number(partText);
  if (given !== undefined && (!Number.isInteger(given) || given < 1 || given > MAX_PARTS)) {
    throw new BadRequestException(`part in ${raw} must be a number from 1 to ${MAX_PARTS}.`);
  }
  const ofPost = target.ref === 'self' || target.ref.startsWith('name:');
  if (given !== undefined && !ofPost) {
    throw new BadRequestException(
      `part in ${raw} only applies to a scheduled post; a message id or link is already one message.`,
    );
  }
  const part = ofPost ? (given ?? (target.ref === 'self' ? ownPart : 1)) : 0;
  return {
    raw,
    ...target,
    ref: ofPost ? `${target.ref}#${part}` : target.ref,
    part,
    emoji,
    expression: show,
  };
}

/**
 * The dynamic tags of one message's text, in order:
 * `{{reactions sourcePost="Raid signup" part=2 emoji=👍 show="reactions.length"}}` (the source can
 * be a message id, a message link or a post name, and is this post when left out; `part` picks one
 * message of a post). `show` is a JavaScript expression, in quotes when it has spaces. `ownPart` is
 * the number of the message the text belongs to (from 1). Throws for a tag that is written wrongly,
 * so a typo is reported on save instead of showing up in Discord. (Expressions are checked by
 * `checkExpressions`.)
 */
export function parseDynamicTokens(content: string, ownPart = 1): DynamicToken[] {
  const tokens: DynamicToken[] = [];
  let searchFrom = 0;
  for (;;) {
    NEW_START.lastIndex = searchFrom;
    const start = NEW_START.exec(content);
    if (!start) break;
    const { end, args } = scanTag(content, start.index + start[0].length);
    tokens.push(tokenOf(content.slice(start.index, end), args, ownPart));
    searchFrom = end;
  }
  if (tokens.length > MAX_DYNAMIC_TOKENS) {
    throw new BadRequestException(
      `A message can have at most ${MAX_DYNAMIC_TOKENS} reactions tags.`,
    );
  }
  return tokens;
}

/** The tags of every message of a post, each read as belonging to its own message. */
export function parseAllTokens(parts: readonly { content: string }[]): DynamicToken[] {
  return parts.flatMap((part, index) => parseDynamicTokens(part.content, index + 1));
}

// ---- {{roster show="…"}}: the guild's characters ----

/** `{{roster show="roster.map((c) => c.name)"}}`: the guild's whole character list. */
export interface RosterToken {
  /** The text exactly as written, which is what gets replaced. */
  raw: string;
  /** The JavaScript expression from `show`, working with `roster` (see `runShowExpression`). */
  expression: string;
}

/** What a roster tag shows when it has no `show`: the names of every character. */
export const DEFAULT_ROSTER_SHOW = 'roster.map((c) => c.name)';

const ROSTER_HELP =
  'Use {{roster show="roster.map((c) => c.name)"}}: show is a JavaScript expression in quotes.';

/** The roster tags of one message's text, in order. Throws for one that is written wrongly. */
export function parseRosterTokens(content: string): RosterToken[] {
  const tokens: RosterToken[] = [];
  let searchFrom = 0;
  for (;;) {
    ROSTER_START.lastIndex = searchFrom;
    const start = ROSTER_START.exec(content);
    if (!start) break;
    const { end, args } = scanTag(content, start.index + start[0].length, ['show'], ROSTER_HELP);
    const raw = content.slice(start.index, end);
    const expression = (args.get('show') ?? DEFAULT_ROSTER_SHOW).trim();
    if (expression === '')
      throw new BadRequestException(`${raw} has an empty show. ${ROSTER_HELP}`);
    tokens.push({ raw, expression });
    searchFrom = end;
  }
  if (tokens.length > MAX_DYNAMIC_TOKENS) {
    throw new BadRequestException(`A message can have at most ${MAX_DYNAMIC_TOKENS} roster tags.`);
  }
  return tokens;
}

export const parseAllRosterTokens = (parts: readonly { content: string }[]): RosterToken[] =>
  parts.flatMap((part) => parseRosterTokens(part.content));

/** A quick check, before parsing, whether a text has roster tags at all. */
export const hasRosterTokens = (content: string): boolean => /\{\{\s*roster(?=[\s}])/.test(content);

/** The guild's characters, as the roster tags of a message see them. */
export interface RosterData {
  tokens: readonly RosterToken[];
  entries: readonly ShowRosterEntry[];
}

/** Changes when any character, or who plays it, changes: what "the roster is the same" means. */
export function hashRoster(entries: readonly ShowRosterEntry[]): string {
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

// ---- {{link id=… text="…"}} and [text]({link:<id>}): a link to the Discord message of a post or event ----

/**
 * `{{link id=<post or event id> part=2 text="Sign up here"}}`, or the same written as a Discord link,
 * `[Sign up here]({link:<post or event id>})` (always the first message): where it points and what
 * it says.
 */
export interface LinkToken {
  /** The text exactly as written, which is what gets replaced. */
  raw: string;
  /** The id of one of the guild's posts or events (a UUID, lower case). */
  id: string;
  /** Which message of a post, from 1 (an event has one: its sign-up post). */
  part: number;
  /** What the link says; empty for the bare link, which Discord shows as the message it opens. */
  text: string;
}

/** Most link tags in one message (each costs nothing to fill in: they are looked up together). */
export const MAX_LINK_TOKENS = 20;

const LINK_START = /\{\{\s*link(?=[\s}])/g;
/** `[text]({link:<id>})`: the text (`\[` and `\]` for brackets in it) and what follows `link:`. */
const MARKDOWN_LINK = /\[((?:\\.|[^\\[\]\n])*)\]\(\s*\{\s*link\s*:([^}\n]*)\}\s*\)/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK_HELP =
  'Use {{link id=<post or event id> text="Sign up here"}} or [Sign up here]({link:<post or event id>}): the id is the last part of the post\'s or event\'s address in the backoffice.';

/** The id of a link tag, checked: it must be a post's or event's UUID. */
function linkId(written: string | undefined, raw: string): string {
  const id = (written ?? '').trim();
  if (!UUID.test(id)) {
    throw new BadRequestException(
      id === ''
        ? `${raw} needs the id of a post or event. ${LINK_HELP}`
        : `"${id}" in ${raw} is not the id of a post or event. ${LINK_HELP}`,
    );
  }
  return id.toLowerCase();
}

/** The link tags of one message's text, in order. Throws for one that is written wrongly. */
export function parseLinkTokens(content: string): LinkToken[] {
  const tokens: LinkToken[] = [];
  let searchFrom = 0;
  for (;;) {
    LINK_START.lastIndex = searchFrom;
    MARKDOWN_LINK.lastIndex = searchFrom;
    const start = LINK_START.exec(content);
    const markdown = MARKDOWN_LINK.exec(content);
    if (markdown && (!start || markdown.index < start.index)) {
      const [raw, text, id] = markdown;
      tokens.push({
        raw,
        id: linkId(id, raw),
        part: 1,
        text: text.replace(/\\([[\]])/g, '$1').trim(),
      });
      searchFrom = markdown.index + raw.length;
      continue;
    }
    if (!start) break;
    const { end, args } = scanTag(
      content,
      start.index + start[0].length,
      ['id', 'part', 'text'],
      LINK_HELP,
    );
    const raw = content.slice(start.index, end);
    const id = linkId(args.get('id'), raw);
    const partText = args.get('part');
    const part = partText === undefined ? 1 : Number(partText);
    if (!Number.isInteger(part) || part < 1 || part > MAX_PARTS) {
      throw new BadRequestException(`part in ${raw} must be a number from 1 to ${MAX_PARTS}.`);
    }
    tokens.push({ raw, id, part, text: (args.get('text') ?? '').trim() });
    searchFrom = end;
  }
  if (tokens.length > MAX_LINK_TOKENS) {
    throw new BadRequestException(`A message can have at most ${MAX_LINK_TOKENS} link tags.`);
  }
  return tokens;
}

export const parseAllLinkTokens = (parts: readonly { content: string }[]): LinkToken[] =>
  parts.flatMap((part) => parseLinkTokens(part.content));

/** A quick check, before parsing, whether a text has link tags at all. */
export const hasLinkTokens = (content: string): boolean =>
  /\{\{\s*link(?=[\s}])|\{\s*link\s*:/.test(content);

/** What a link's address is looked up by: the same post and message share it. */
export const linkKey = (token: Pick<LinkToken, 'id' | 'part'>): string =>
  `${token.id}#${token.part}`;

/**
 * Where the link tags of a message go: the Discord message link of each one found (by `linkKey`).
 * A tag with no address (its post or event is unknown, another guild's, or not in Discord) is left
 * out of the text altogether.
 */
export interface LinkData {
  tokens: readonly LinkToken[];
  urls: ReadonlyMap<string, string>;
}

/** Changes when any link starts or stops pointing somewhere: what "the links are the same" means. */
export function hashLinks(urls: ReadonlyMap<string, string>): string {
  const sorted = [...urls].sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
}

/** The link as Discord markdown: the bare message link, or `[text](link)`; '' when it has none. */
function linkText(token: LinkToken, url: string | undefined): string {
  if (!url) return '';
  if (token.text === '') return url;
  return `[${token.text.replace(/[[\]]/g, (bracket) => `\\${bracket}`)}](${url})`;
}

/**
 * Runs every expression once on sample people and characters, so a wrong one is refused on save.
 */
export async function checkExpressions(
  tokens: readonly DynamicToken[],
  rosterTokens: readonly RosterToken[] = [],
): Promise<void> {
  const all = [
    ...tokens.map((token) => ({
      raw: token.raw,
      expression: token.expression,
      variable: 'reactions' as const,
    })),
    ...rosterTokens.map((token) => ({
      raw: token.raw,
      expression: token.expression,
      variable: 'roster' as const,
    })),
  ];
  for (const token of all) {
    try {
      await checkShowExpression(token.expression, token.variable);
    } catch (error) {
      if (error instanceof ShowExpressionError) {
        throw new BadRequestException(`The show expression of ${token.raw} ${error.message}`);
      }
      throw error;
    }
  }
}

/** The identity of what a token asks for: the same reactions read by different tokens share it. */
export const trackingKey = (token: Pick<DynamicToken, 'ref' | 'emoji'>) =>
  `${token.ref}|${token.emoji}`;

/**
 * Changes when someone reacts, un-reacts, renames themselves or their characters change: what "nothing changed"
 * means. Server nicknames are left out: they cost a lookup each, so they are only fetched once this
 * has changed.
 */
export function hashReactors(reactors: readonly Reactor[]): string {
  const sorted = [...reactors].sort((a, b) => a.id.localeCompare(b.id));
  return createHash('sha256')
    .update(JSON.stringify(sorted.map((r) => [r.id, r.name, r.characters ?? []])))
    .digest('hex');
}

/** What a tag's expression works with; a failing expression shows as a warning, not a broken post. */
async function tagText(token: DynamicToken, reactors: readonly Reactor[]): Promise<string> {
  try {
    return await runShowExpression(
      token.expression,
      reactors.map((reactor) => ({
        id: reactor.id,
        tag: `<@${reactor.id}>`,
        name: reactor.name,
        displayName: reactor.displayName ?? reactor.name,
        characters: reactor.characters ?? [],
      })),
    );
  } catch (error) {
    if (error instanceof ShowExpressionError) return `⚠️ (${error.message})`;
    throw error;
  }
}

/**
 * The template with every tag replaced by what its expression makes of the people (and, for
 * `{{roster …}}` tags, of the guild's characters; for `{{link …}}` tags, by the link to the message
 * they point at, or nothing). A tag whose
 * people are unknown (its message is gone or not posted yet) sees nobody. A result that would not fit
 * in a Discord message is cut.
 */
export async function renderContent(
  template: string,
  tokens: readonly DynamicToken[],
  people: ReadonlyMap<string, readonly Reactor[]>,
  roster?: RosterData,
  links?: LinkData,
): Promise<string> {
  let rendered = template;
  // Links first: they are plain text, so nothing another tag writes can be mistaken for one.
  for (const token of links?.tokens ?? []) {
    rendered = rendered.split(token.raw).join(linkText(token, links?.urls.get(linkKey(token))));
  }
  for (const token of tokens) {
    const text = await tagText(token, people.get(trackingKey(token)) ?? []);
    rendered = rendered.split(token.raw).join(text);
  }
  for (const token of roster?.tokens ?? []) {
    let text: string;
    try {
      text = await runShowExpression(token.expression, roster?.entries ?? [], 'roster');
    } catch (error) {
      if (!(error instanceof ShowExpressionError)) throw error;
      text = `⚠️ (${error.message})`;
    }
    rendered = rendered.split(token.raw).join(text);
  }
  return rendered.length <= MAX_POST_LENGTH ? rendered : rendered.slice(0, MAX_POST_LENGTH);
}
