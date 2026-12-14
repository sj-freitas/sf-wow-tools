import {
  BLESSING_LABEL,
  blessingClassOf,
  isPaladin,
  type Blessing,
  type BlessingClass,
  type Blessings,
} from './blessings.ts';
import { CLASS_BLESSINGS, ROLE_EXCEPTIONS } from './blessingRules.ts';
import { entryName } from './labels.ts';
import type { Entry } from './signupApi';

/**
 * **Suggest** for the raid setup's Pally Power config: who buffs what, worked out from the people in
 * the groups and the rules in `blessingRules.ts`. What it decides, and how to change it, is in
 * `blessings.md` next to this file. The organiser can change anything afterwards: this only fills
 * the drawer in, and the drawer saves as it always does.
 *
 * Every class wants its blessings in an order (`CLASS_BLESSINGS`). The paladins in the groups are
 * taken in setup order and each hands out one step of that order: the first paladin gives every
 * class its first want, the second gives the next, and so on. So one paladin covers what each class
 * lives on, two add Kings, and three fill in the rest. A paladin past the third has nothing left to
 * give and is left empty.
 *
 * Someone whose role wants something else than their class (`ROLE_EXCEPTIONS`: a Retribution
 * paladin, a feral druid) gets it as a per-player assignment from whichever paladin would have
 * given them their class's first want.
 */

/** What a suggestion did, for the note the drawer shows. */
export interface BlessingPlan {
  blessings: Blessings;
  /** The paladins it gave something, in setup order, with what they hand out. */
  paladins: { name: string; blessings: Blessing[] }[];
  /** Paladins in the groups with nothing left to give (a fourth one, and beyond). */
  spare: string[];
  /** The players given their own blessing, as "Feral druids: Name" lines. */
  exceptions: string[];
  /** Classes in the groups Pally Power has no column for; empty on every version so far. */
  unknown: string[];
}

const wants = (className: string | null, allowed: readonly Blessing[]): Blessing[] => {
  const name = blessingClassOf(className);
  if (!name) return [];
  return CLASS_BLESSINGS[name].filter((blessing) => allowed.includes(blessing));
};

/** The exception a player falls under, if any: the first one that matches their class and role. */
const exceptionFor = (entry: Entry, allowed: readonly Blessing[]) => {
  const name = blessingClassOf(entry.characterClass);
  return ROLE_EXCEPTIONS.find(
    (exception) =>
      exception.className === name &&
      entry.role !== null &&
      exception.roles.includes(entry.role) &&
      allowed.includes(exception.wants),
  );
};

/**
 * Works out a whole config for the people in the groups. `placed` is everyone in them, in setup
 * order; `allowed` the blessings this version of the game has (`blessingsOf`).
 */
export function planBlessings(
  placed: readonly Entry[],
  allowed: readonly Blessing[],
): BlessingPlan {
  const paladins = placed.filter(isPaladin);
  const plan: BlessingPlan = {
    blessings: {},
    paladins: [],
    spare: [],
    exceptions: [],
    unknown: [],
  };

  // The classes in the groups, each with what it wants in order. A class nobody brought needs
  // nothing, so the config stays as short as the raid is.
  const classes = new Map<BlessingClass, Blessing[]>();
  for (const entry of placed) {
    const className = blessingClassOf(entry.characterClass);
    if (!className) {
      if (entry.characterClass && !plan.unknown.includes(entry.characterClass)) {
        plan.unknown.push(entry.characterClass);
      }
      continue;
    }
    if (!classes.has(className)) classes.set(className, wants(entry.characterClass, allowed));
  }

  // Each paladin hands out one step of every class's order.
  paladins.forEach((paladin, step) => {
    const given: Partial<Record<BlessingClass, Blessing>> = {};
    for (const [className, order] of classes) {
      const blessing = order[step];
      if (blessing) given[className] = blessing;
    }
    if (Object.keys(given).length === 0) {
      plan.spare.push(entryName(paladin));
      return;
    }
    plan.blessings[paladin.id] = { classes: given, players: {} };
    plan.paladins.push({
      name: entryName(paladin),
      // In the order the classes want them, without repeats, so the note reads "Wisdom, Might".
      blessings: [...new Set(Object.values(given))] as Blessing[],
    });
  });

  // Whoever wants something else than their class: from the paladin who gives that class its
  // first want, so they get their own blessing instead of it and the rest still follows.
  const first = paladins[0];
  if (first && plan.blessings[first.id]) {
    const byException = new Map<string, string[]>();
    for (const entry of placed) {
      const exception = exceptionFor(entry, allowed);
      const className = blessingClassOf(entry.characterClass);
      if (!exception || !className) continue;
      // Nothing to override when the class already gives them what they want.
      if (plan.blessings[first.id].classes[className] === exception.wants) continue;
      plan.blessings[first.id].players[entry.id] = exception.wants;
      byException.set(exception.label, [
        ...(byException.get(exception.label) ?? []),
        entryName(entry),
      ]);
    }
    plan.exceptions = [...byException].map(([label, names]) => `${label}: ${names.join(', ')}`);
  }

  return plan;
}

/** The note the drawer shows after a suggestion: what went where, in one or two short lines. */
export function describePlan(plan: BlessingPlan): string {
  if (plan.paladins.length === 0) return 'No paladin is in the groups, so there is nothing to set.';
  const lines = plan.paladins.map(
    (paladin) =>
      `${paladin.name}: ${paladin.blessings.map((blessing) => BLESSING_LABEL[blessing]).join(', ')}`,
  );
  if (plan.exceptions.length > 0) lines.push(plan.exceptions.join('; '));
  if (plan.spare.length > 0) {
    lines.push(`Nothing left to give: ${plan.spare.join(', ')}`);
  }
  return `${lines.join('. ')}.`;
}
