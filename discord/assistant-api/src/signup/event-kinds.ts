import type { SignupEventKind } from '@prisma/client';

/**
 * The kinds of event, and what each has. This is the config: changing a group size or count here
 * is all it takes (the backoffice gets it with each event).
 *
 *   CHARACTERS  people sign up with one of their characters and a role; the setup is groups
 *               (a raid composition) and there are assignments. The default.
 *   MEMBERS     people sign up as themselves (their Discord account, shown by server nickname);
 *               the setup is one list of who is invited, with everyone else on the bench, and it
 *               is posted the same way (optionally mentioning the invited). No assignments, and
 *               no raid roles (leader, assists, master looter).
 */
export interface EventKindConfig {
  /** As people see it: in `/create-event type:` and on the website. */
  label: string;
  /** People sign up with a character and a role (else as themselves). */
  usesCharacters: boolean;
  hasAssignments: boolean;
  /** The setup has raid roles: a leader, assists and a master looter (listed under the groups). */
  hasRaidRoles: boolean;
  /**
   * How many groups the setup has, and how many places each; null = no limit. A raid's count here
   * is the most it has (40 people): an event's own is `layoutOf`, from its raid size.
   */
  groupCount: number;
  groupSize: number | null;
  /** "Group" (Group 1, Group 2, …); with a single group, its name alone ("Invited"). */
  groupName: string;
  /** The setup tab and post: "Raid setup", "Invited". */
  setupTitle: string;
}

export const EVENT_KINDS: Record<SignupEventKind, EventKindConfig> = {
  CHARACTERS: {
    label: 'Characters',
    usesCharacters: true,
    hasAssignments: true,
    hasRaidRoles: true,
    groupCount: 8,
    groupSize: 5,
    groupName: 'Group',
    setupTitle: 'Raid setup',
  },
  MEMBERS: {
    label: 'Members',
    usesCharacters: false,
    hasAssignments: false,
    hasRaidRoles: false,
    groupCount: 1,
    groupSize: null,
    groupName: 'Invited',
    setupTitle: 'Invited',
  },
};

export const EVENT_KIND_IDS = Object.keys(EVENT_KINDS) as SignupEventKind[];

export const isEventKind = (value: unknown): value is SignupEventKind =>
  typeof value === 'string' && Object.hasOwn(EVENT_KINDS, value);

/**
 * An event's setup as it is laid out: its kind's, with as many groups of 5 as its raid size takes
 * (Sérgio, 2026-12-17: "change the number of groups to be based on the raid size"): 1 for 5, 2
 * for 10, 4 for 20, 8 for 40. A members event keeps its one unlimited list. A split event has
 * this many groups in each team (`teams.ts`).
 */
export function layoutOf(event: { kind: SignupEventKind; raidSize: number }): EventKindConfig {
  const kind = EVENT_KINDS[event.kind];
  if (kind.groupSize === null) return kind;
  return { ...kind, groupCount: Math.max(1, Math.ceil(event.raidSize / kind.groupSize)) };
}

/**
 * "Group 3", or the one unlimited list's name ("Invited"). A 5-man raid's single group is still
 * "Group 1".
 */
export const groupLabel = (kind: EventKindConfig, group: number): string =>
  kind.groupSize === null ? kind.groupName : `${kind.groupName} ${group}`;
