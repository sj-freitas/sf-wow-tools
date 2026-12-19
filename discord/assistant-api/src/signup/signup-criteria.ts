import { BadRequestException } from '@nestjs/common';

/**
 * Who may sign up to an event. An event can ask for a minimum character level, for one of a set of
 * the guild's flags (its attributes: "Main", "Switcher", …), and for none of another set ("not
 * PuG"); each part is optional, and an event with none of them behaves exactly as events did
 * before. With only flags to leave out, everyone else may sign up.
 *
 * The criteria are always read as they are now, never as they were when someone signed up, so
 * changing them re-judges every sign-up already made (`reasonFor` is the sentence the backoffice's
 * warning shows). Where they bite:
 *
 *   - Discord's sign-up menu only offers characters that meet them: nothing else can be picked,
 *     and a sign-up made through it (or by a member on the website) is refused with the reason.
 *   - Officers on the website may still sign up a character that doesn't meet them; it is shown
 *     with a warning triangle and `reasonFor`'s sentence.
 *
 * A flag the guild has since deleted is ignored: the ids are kept as plain ids (see
 * prisma/signup.prisma) so sign-ups stay removable on their own, and `criteriaOf` drops any that
 * no longer exist. An event whose every chosen flag is gone has no flag restriction left.
 */

/** As the event stores them: null and an empty list mean "no restriction". */
export interface EventCriteria {
  minLevel: number | null;
  /** Guild attribute ids; the character needs at least one of them. */
  allowedAttributeIds: readonly string[];
  /**
   * Guild attribute ids the character must have none of. Missing on criteria saved before they
   * could leave flags out (a Recurring Event plugin's config), which leave none out.
   */
  excludedAttributeIds?: readonly string[];
}

/** A guild flag (one of its attributes) as the reasons name it. */
export interface CriteriaFlag {
  id: string;
  name: string;
}

/** The event's criteria against the flags the guild has now. */
export interface Criteria {
  minLevel: number | null;
  /** Only flags that still exist, in the guild's own order; empty = no flag restriction. */
  allowedFlags: readonly CriteriaFlag[];
  /** The flags it leaves out, likewise; empty = none. */
  excludedFlags: readonly CriteriaFlag[];
  /** Every flag the guild has, to name the ones a character carries in a reason. */
  guildFlags: readonly CriteriaFlag[];
}

/** What a character is judged by. */
export interface CriteriaCharacter {
  level: number;
  /** The guild attributes it has (ids). */
  attributeIds: readonly string[];
}

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 255;

/** No criteria at all: every character may sign up, as before this existed. */
export const isUnrestricted = (criteria: Criteria): boolean =>
  criteria.minLevel === null &&
  criteria.allowedFlags.length === 0 &&
  criteria.excludedFlags.length === 0;

/**
 * The event's criteria against the guild's flags as they are now: ids whose flag is gone are
 * dropped, and the rest keep the order `guildFlags` is in.
 */
export const criteriaOf = (
  stored: EventCriteria,
  guildFlags: readonly CriteriaFlag[] = [],
): Criteria => {
  const wanted = new Set(stored.allowedAttributeIds);
  const unwanted = new Set(stored.excludedAttributeIds ?? []);
  return {
    minLevel: stored.minLevel,
    allowedFlags: guildFlags.filter((flag) => wanted.has(flag.id)),
    excludedFlags: guildFlags.filter((flag) => unwanted.has(flag.id)),
    guildFlags,
  };
};

/** "Main", "Main or Switcher", "Main, Switcher or Raider". */
export function flagList(flags: readonly { name: string }[]): string {
  const names = flags.map((flag) => flag.name);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

/**
 * The criteria in one phrase, for the event's page: "Main or Switcher, level 60 or higher",
 * "Main, not PuG", "not PuG or Alt".
 */
export function describeCriteria(criteria: Criteria): string {
  return [
    criteria.allowedFlags.length > 0 ? flagList(criteria.allowedFlags) : '',
    criteria.excludedFlags.length > 0 ? `not ${flagList(criteria.excludedFlags)}` : '',
    criteria.minLevel !== null ? `level ${criteria.minLevel} or higher` : '',
  ]
    .filter((part) => part !== '')
    .join(', ');
}

/**
 * Why the character doesn't meet the criteria, as the sentence after "This character does not
 * fulfil the criteria: "; null when it meets them (including when nothing is asked for).
 */
export function reasonFor(criteria: Criteria, character: CriteriaCharacter): string | null {
  const reasons: string[] = [];
  if (criteria.minLevel !== null && character.level < criteria.minLevel) {
    reasons.push(`level ${character.level}, and the event needs level ${criteria.minLevel}`);
  }
  const has = new Set(character.attributeIds);
  // None of the flags it needs one of, and those it carries that the event leaves out.
  const lacks =
    criteria.allowedFlags.length > 0 && !criteria.allowedFlags.some((flag) => has.has(flag.id));
  const barred = criteria.excludedFlags.filter((flag) => has.has(flag.id));
  if (lacks || barred.length > 0) {
    // Its own flags by name, so the reason says what it is as well as what was asked for.
    const mine = criteria.guildFlags.filter((flag) => has.has(flag.id));
    const what = mine.length > 0 ? `flagged ${mine.map((f) => f.name).join(', ')}` : 'not flagged';
    const asks = [
      lacks ? `needs ${flagList(criteria.allowedFlags)}` : '',
      barred.length > 0 ? `doesn’t take ${flagList(barred)}` : '',
    ]
      .filter((part) => part !== '')
      .join(' and ');
    reasons.push(`${what}, and the event ${asks}`);
  }
  return reasons.length === 0 ? null : reasons.join('; ');
}

export const meetsCriteria = (criteria: Criteria, character: CriteriaCharacter): boolean =>
  reasonFor(criteria, character) === null;

/**
 * The criteria as a form sends them (the event form and the Recurring Event plugin's):
 * `minLevel` a whole number, '' or null, and `allowedAttributeIds` and `excludedAttributeIds`
 * lists of attribute ids (either left out = empty, as a form saved before exclusions sends).
 * `guildFlags` are the guild's own, and an id that isn't one of them is refused, as is a flag both
 * asked for and left out.
 */
export function parseCriteria(
  body: { minLevel?: unknown; allowedAttributeIds?: unknown; excludedAttributeIds?: unknown },
  guildFlags: readonly CriteriaFlag[],
): Required<EventCriteria> {
  let minLevel: number | null = null;
  const raw = body.minLevel;
  if (raw !== undefined && raw !== null && raw !== '') {
    const level = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isInteger(level) || level < MIN_LEVEL || level > MAX_LEVEL) {
      throw new BadRequestException(
        `The minimum level must be a whole number from ${MIN_LEVEL} to ${MAX_LEVEL}.`,
      );
    }
    minLevel = level;
  }
  const known = new Set(guildFlags.map((flag) => flag.id));
  const ids = (sent: unknown, what: string): string[] => {
    if (sent !== undefined && sent !== null && !Array.isArray(sent)) {
      throw new BadRequestException(`The ${what} flags must be a list.`);
    }
    const list = [
      ...new Set(((sent as unknown[]) ?? []).filter((id): id is string => typeof id === 'string')),
    ];
    if (list.some((id) => !known.has(id))) {
      throw new BadRequestException(`One of the ${what} flags is not one of the guild’s.`);
    }
    return list;
  };
  const allowedAttributeIds = ids(body.allowedAttributeIds, 'allowed');
  const excludedAttributeIds = ids(body.excludedAttributeIds, 'excluded');
  if (excludedAttributeIds.some((id) => allowedAttributeIds.includes(id))) {
    throw new BadRequestException('A flag can’t be both asked for and left out.');
  }
  return { minLevel, allowedAttributeIds, excludedAttributeIds };
}
