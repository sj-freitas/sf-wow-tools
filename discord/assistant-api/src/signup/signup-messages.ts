import type { Role, SignupAssignmentScope, SignupStatus } from '@prisma/client';
import type { APIEmbed, APIEmbedField } from 'discord-api-types/v10';
import type { RichMessage } from '../discord/discord-bot.service';
import { renderLines, type AssignmentLine, type Marker } from './assignment-lines';
import { PREFIX, compactId, customId } from './signup-ids';
import { groupLabel, type EventKindConfig } from './event-kinds';
import { ROLE_CATEGORIES, ROLE_EMOJI, STATUS_CATEGORIES } from './signup-rules';
import { discordTimestamp } from './signup-time';
import { DateTime } from 'luxon';
import { linkLabel } from './loot/loot-rules';
import type { EventLoot } from './loot/loot-view';
import { teamLabel } from './teams';

/**
 * What the bot posts for events, built from plain data (no I/O): the sign-up post with its
 * buttons, the raid setup, the assignments and the reminder sent by DM.
 */

/** The site's purple. */
const COLOR = 0x6d43c2;
/** Discord refuses embed fields longer than this. */
const MAX_FIELD = 1024;
const MAX_CONTENT = 2000;
/** Discord refuses embed titles longer than this. */
const MAX_TITLE = 256;
/** Discord refuses button labels longer than this. */
const MAX_BUTTON_LABEL = 80;

export interface EventView {
  id: string;
  title: string;
  description: string;
  /** Where (a dungeon, raid or any place); empty when not given. */
  location: string;
  startsAt: Date;
  /** When raid invites start; null for none. */
  invitesAt: Date | null;
  closed: boolean;
  createdByName: string;
  /** Who leads it (its creator unless changed) and who is master looter, by Discord account. */
  leaderDiscordUserId: string;
  masterLooterDiscordUserId: string | null;
  /** Characters or members (`event-kinds.ts`). */
  kind: EventKindConfig;
  /** On the website: the event's page and the guild's "add a character" page. */
  eventUrl: string;
  addCharacterUrl: string;
  /**
   * Its raid's soft-reserve sheet (the Loot System plugin), once made, or its own loot link;
   * missing or null: none.
   */
  loot?: PostLoot | null;
  /**
   * An event with several raids (`raids.ts`): what each is called (its place) and its sheet, in the
   * order they are run in. Missing: it has one, whose place and sheet are the ones above.
   */
  raids?: readonly { name: string; loot: PostLoot | null }[];
}

/** The sheet as the post shows it, with the guild's server time for when it locks. */
export interface PostLoot extends EventLoot {
  /** The guild's server time (`regions.ts`): the lock time in the icon's hover text. */
  zone: string;
}

export interface EntryView {
  id: string;
  discordUserId: string;
  discordName: string;
  /** Null for someone absent who picked no character. */
  characterName: string | null;
  characterClass: string | null;
  role: Role | null;
  status: SignupStatus;
  groupNumber: number | null;
  groupSlot: number | null;
  /** Whose groups those are, when the event is split into teams (`teams.ts`); missing: team 1. */
  team?: number;
  /** Has raid assist. */
  assist: boolean;
}

/** "Darkshivan", or the person's Discord name when they gave no character. */
export const entryName = (entry: EntryView): string => entry.characterName ?? entry.discordName;

/** A class's colour dot as message text (`<:c_druid_ff7c0a:123>`), or '' when there is none. */
export type ClassDot = (className: string | null) => string;

/**
 * The pictures a post uses, as message text: each class's icon or dot, each role's icon, and the
 * leader's. Anything left out falls back to plain emoji (🛡️ 💚 🏹 ⚔️ 👑) or nothing (classes).
 */
export interface Look {
  dot?: ClassDot;
  /** `<:r_tank_…:id>`, or '' to use the role's emoji. */
  role?: (role: Role) => string;
  /** `<:r_leader_…:id>`, or '' for 👑. */
  leader?: string;
  /** `<:r_assist_…:id>`, or '' for 🥈. */
  assist?: string;
  /** `<:r_masterlooter_…:id>`, or '' for 💰. */
  masterLooter?: string;
}

const dotOf = (look: Look): ClassDot => look.dot ?? (() => '');
const roleIconOf = (look: Look, role: Role): string => look.role?.(role) || ROLE_EMOJI[role];

/**
 * A blank line under a column's names, so the next row of columns (Ranged, Melee under Tank,
 * Healer) and the lists below don't sit right against it.
 */
const GAP = '\n\u200b';

/**
 * Items joined by `separator`, cut short with "+N more" so the field stays within Discord's limit.
 * "—" when there are none.
 */
export function nameList(names: readonly string[], limit = MAX_FIELD, separator = '\n'): string {
  if (names.length === 0) return '—';
  const items: string[] = [];
  let length = 0;
  for (const [index, name] of names.entries()) {
    const more = `+${names.length - index} more`;
    if (length + name.length + separator.length + more.length > limit) {
      items.push(more);
      break;
    }
    items.push(name);
    length += name.length + separator.length;
  }
  return items.join(separator);
}

/** One person in a list: their sign-up number, class icon and name. "`12` 🟠 Darkshivan" */
const personLine = (entry: EntryView, number: number, dot: ClassDot): string =>
  [`\`${number}\``, dot(entry.characterClass), entryName(entry)]
    .filter((part) => part !== '')
    .join(' ');

/** An empty cell, to keep the role columns two to a row. */
const SPACER = { name: '\u200b', value: '\u200b', inline: true };

/**
 * A full-width empty field, to end a row of inline fields early. Discord puts up to three inline
 * fields in a row and shares the width between however many the row has, so a row of two gives
 * each half the width.
 */
const ROW_BREAK = { name: '\u200b', value: '\u200b', inline: false };

/**
 * A raid setup's groups, two to a row: each gets half the width, so a long name stays on one line
 * (at three to a row, "Solace Cinderwoods" broke in two). The break between rows is the space
 * between them; the last row ends with a blank line, before the raid roles or the bench.
 */
function groupRows(
  groups: readonly { name: string; value: string }[],
): NonNullable<APIEmbed['fields']> {
  const lastRow = Math.floor((groups.length - 1) / 2) * 2;
  return groups.flatMap((group, index) => [
    { ...group, value: group.value + (index >= lastRow ? GAP : ''), inline: true },
    ...(index % 2 === 1 && index < groups.length - 1 ? [ROW_BREAK] : []),
  ]);
}

/** The role names the role columns are titled with. */
const ROLE_TITLES: Record<Role, string> = Object.fromEntries(
  ROLE_CATEGORIES.map(({ role, label }) => [role, label.split(' ').slice(1).join(' ')]),
) as Record<Role, string>;

/**
 * A long list as up to three columns side by side (inline fields), the first one titled. Short
 * lists stay one column.
 */
function columns(title: string, lines: readonly string[]): NonNullable<APIEmbed['fields']> {
  const count = lines.length <= 8 ? 1 : Math.min(3, Math.ceil(lines.length / 8));
  const perColumn = Math.max(1, Math.ceil(lines.length / count));
  return Array.from({ length: count }, (_, column) => ({
    name: column === 0 ? title : '\u200b',
    value:
      nameList(lines.slice(column * perColumn, (column + 1) * perColumn), MAX_FIELD - GAP.length) +
      GAP,
    inline: true,
  }));
}

/**
 * The sign-up post: the event; who leads it, when, and how many are coming; then one column per
 * role (🛡️ Tank, 💚 Healer, 🏹 Ranged, ⚔️ Melee) listing who signed up, each with their sign-up
 * number and class colour; then Late, Tentative and Absent as short lists; and the buttons.
 * `entries` come in sign-up order (that is where the numbers come from).
 *
 * The title carries the count, "Name - 👥 N (+M)": N signed up, M late or tentative.
 */
export function renderEventMessage(
  event: EventView,
  entries: readonly EntryView[],
  look: Look = {},
): RichMessage {
  const dot = dotOf(look);
  const numbered = entries.map((entry, index) => ({ entry, number: index + 1 }));
  const inStatus = (status: SignupStatus) =>
    numbered.filter(({ entry }) => entry.status === status);
  const available = inStatus('AVAILABLE');
  // Signed up, and maybe (late or tentative).
  const coming = available.length;
  const maybe = inStatus('LATE').length + inStatus('TENTATIVE').length;

  const fields: NonNullable<APIEmbed['fields']> = [];
  if (event.kind.usesCharacters) {
    for (const [index, { role }] of ROLE_CATEGORIES.entries()) {
      const inRole = available.filter(({ entry }) => entry.role === role);
      fields.push({
        name: `${roleIconOf(look, role)} ${ROLE_TITLES[role]} (${inRole.length})`,
        value:
          nameList(
            inRole.map(({ entry, number }) => personLine(entry, number, dot)),
            MAX_FIELD - GAP.length,
          ) + GAP,
        inline: true,
      });
      if (index % 2 === 1) fields.push(SPACER);
    }
  } else {
    // A members event: everyone coming in one list, by server nickname.
    fields.push(
      ...columns(
        `✅ Signed up (${available.length})`,
        available.map(({ entry, number }) => personLine(entry, number, dot)),
      ),
    );
  }
  for (const { status, label } of STATUS_CATEGORIES) {
    const people = inStatus(status);
    if (people.length === 0) continue;
    fields.push({
      name: `${label} (${people.length})`,
      value:
        nameList(
          people.map(({ entry, number }) => personLine(entry, number, dot)),
          MAX_FIELD - GAP.length,
          ', ',
        ) + GAP,
      inline: false,
    });
  }

  // Right under the title, before the description: where (each raid, when it has several), then
  // when, then each raid's soft-reserves.
  const places = event.raids?.map((raid) => raid.name) ?? [event.location.trim()];
  const sheets = event.raids
    ? event.raids.flatMap(({ name, loot }) => (loot ? [{ name, loot }] : []))
    : event.loot
      ? [{ name: '', loot: event.loot }]
      : [];
  const header = [
    ...places.filter((place) => place !== '').map((place) => `📍 ${place}`),
    // Just the date: Discord shows it in each reader's own timezone, and the full date on hover.
    `🗓️ ${discordTimestamp(event.startsAt, 'F')}`,
    ...(event.invitesAt ? [`📨 Invites from ${discordTimestamp(event.invitesAt, 't')}`] : []),
    ...sheets.map(({ name, loot }) => lootLine(loot, look, name)),
  ].join('\n');
  // How many are coming goes in the title (the link): "First Guild Meeting - 👥 8 (+2)".
  const count = ` - 👥 ${coming}${maybe > 0 ? ` (+${maybe})` : ''}`;
  const embed: APIEmbed = {
    title: event.title.slice(0, MAX_TITLE - count.length) + count,
    url: event.eventUrl,
    // Ends with a blank line (GAP; Discord drops plain trailing ones) so the lists below don't
    // sit right against it.
    description:
      [header, event.description.trim()].filter((part) => part !== '').join('\n\n') + GAP,
    color: COLOR,
    fields,
    ...(event.closed ? { footer: { text: '🔒 Sign-ups are closed' } } : {}),
  };

  const id = compactId(event.id);
  const button = (label: string, prefix: string, style: number) => ({
    type: 2,
    style,
    label,
    custom_id: customId(prefix, id),
    disabled: event.closed,
  });
  const link = (label: string, url: string) => ({
    type: 2,
    style: 5,
    label: label.slice(0, MAX_BUTTON_LABEL),
    url,
  });
  const links = [
    ...(event.kind.usesCharacters ? [link('Add character', event.addCharacterUrl)] : []),
    ...sheets.map(({ name, loot }) => {
      // A raid's own link says what it was given to say: it may not be soft-reserves.
      const label = loot.closesAt ? 'Soft-reserve' : loot.linkText;
      return link(name === '' ? label : `${label}: ${name}`, loot.url);
    }),
    link('Open on the website', event.eventUrl),
  ];
  // Discord takes five buttons to a row.
  const linkRows = Array.from({ length: Math.ceil(links.length / 5) }, (_, row) => ({
    type: 1,
    components: links.slice(row * 5, row * 5 + 5),
  }));
  return {
    embeds: [embed],
    components: [
      {
        type: 1,
        components: [
          button('Sign up', PREFIX.join, 3),
          button('Late', PREFIX.late, 2),
          button('Tentative', PREFIX.tentative, 2),
          button('Absent', PREFIX.absent, 4),
        ],
      },
      ...linkRows,
    ],
  };
}

/**
 * The loot line under the date: the Master Looter icon and its Loot System's link to the sheet,
 * "💰 [Main raid](https://softres.it/raid/…)" (Sérgio, 2026-12-18), and "· closed" once it is (the
 * sheet still opens, to see who reserved what). The icon links to the sheet too, its hover text
 * saying when the sheet locks, in server time (a hover text is plain text: no Discord timestamp);
 * not when the reminder goes out. Square brackets would end the link's text early. On an event
 * with several raids it says which one's it is: "💰 Onyxia's Lair: [Main raid](…)". A raid's own
 * link ("Add Loot URL") is the same line, with nothing about locking: we don't know when it does.
 */
function lootLine(loot: PostLoot, look: Look, raid = ''): string {
  const text = linkLabel(loot.linkText, 'Soft-reserve');
  const when =
    loot.closesAt &&
    DateTime.fromJSDate(loot.closesAt, { zone: loot.zone }).toFormat('ccc d LLL, HH:mm');
  const hover = when
    ? ` "Soft-reserves ${loot.closed ? 'locked' : 'lock'} ${when} server time"`
    : '';
  const icon = `[${look.masterLooter || '💰'}](${loot.url}${hover})`;
  const whose = raid === '' ? '' : `${raid}: `;
  return `${icon} ${whose}[${text}](${loot.url})${loot.closed ? ' · closed' : ''}`;
}

/**
 * Under the setup's groups, who of the placed has a raid role, one line each and left out when
 * nobody has it: "👑 **Raid leader:** Name", "💰 **Master Looter:** Name", "🥈 **Assists:** Name,
 * Name" (the leader isn't repeated as an assist), each label bold so it reads at a glance. Apart from the groups, whose columns are narrow, so an icon
 * after a name never wraps onto a line of its own. '' on members events (no raid roles).
 */
function raidRoles(
  event: Pick<EventView, 'kind'> & {
    leaderDiscordUserId: string | null;
    masterLooterDiscordUserId: string | null;
  },
  placed: readonly EntryView[],
  look: Look,
): string {
  if (!event.kind.hasRaidRoles) return '';
  const isLeader = (entry: EntryView) =>
    event.leaderDiscordUserId !== null && entry.discordUserId === event.leaderDiscordUserId;
  const roles = [
    { icon: look.leader || '👑', label: 'Raid leader', people: placed.filter(isLeader) },
    {
      icon: look.masterLooter || '💰',
      label: 'Master Looter',
      people: placed.filter(
        (entry) =>
          event.masterLooterDiscordUserId !== null &&
          entry.discordUserId === event.masterLooterDiscordUserId,
      ),
    },
    {
      icon: look.assist || '🥈',
      label: 'Assists',
      people: placed.filter((entry) => entry.assist && !isLeader(entry)),
    },
  ];
  const lines: string[] = [];
  for (const { icon, label, people } of roles) {
    if (people.length === 0) continue;
    const prefix = `${icon} **${label}:** `;
    // Whatever room the lines before it leave, so a long list of assists is cut, not refused.
    const room = MAX_FIELD - lines.reduce((length, line) => length + line.length + 1, 0);
    lines.push(prefix + nameList(people.map(entryName), room - prefix.length, ', '));
  }
  return lines.join('\n');
}

/** How the setup is posted, as organisers chose on the Raid setup tab (saved with the event). */
export interface SetupPost {
  /** Ping the players in groups. */
  mention: boolean;
  /** List the bench under the groups too (never mentioned). Characters events only. */
  bench?: boolean;
}

const BENCH_STATUS: Partial<Record<SignupStatus, string>> = {
  LATE: ' (late)',
  TENTATIVE: ' (tentative)',
};

/**
 * The bench as the Raid setup tab shows it: whoever answered (not absent) and isn't in a group,
 * by role and then name. "Bench (3):" over "🛡️ Name, 💚 Name (late), 🏹 Name (tentative)"; null
 * when nobody is.
 */
function benchField(entries: readonly EntryView[], look: Look): APIEmbedField | null {
  const roleOrder = (entry: EntryView) =>
    entry.role ? ROLE_CATEGORIES.findIndex(({ role }) => role === entry.role) : 9;
  const bench = entries
    .filter((entry) => entry.groupNumber === null && entry.status !== 'ABSENT')
    .sort((a, b) => roleOrder(a) - roleOrder(b) || entryName(a).localeCompare(entryName(b)));
  if (bench.length === 0) return null;
  const names = bench.map(
    (entry) =>
      (entry.role ? `${roleIconOf(look, entry.role)} ` : '') +
      entryName(entry) +
      (BENCH_STATUS[entry.status] ?? ''),
  );
  return {
    name: `Bench (${bench.length}):`,
    value: nameList(names, MAX_FIELD, ', '),
    inline: false,
  };
}

/** Which team a setup post is for, of how many: { number: 1, count: 1 } when not split. */
export interface SetupTeam {
  number: number;
  count: number;
  /** What its raid is called, on an event with several (`raids.ts`); '' or missing on one. */
  raid?: string;
}

/**
 * The raid setup: its groups (as many as the raid size takes) with whoever is in them, who has a
 * raid role, and the bench when asked. Mentions ping the players in groups only, never the bench.
 * A split event has one per team: "Raid setup · Team 2 · <title>", with that team's groups and
 * raid roles; the bench is every team's. On an event with several raids it says which one's:
 * "Raid setup · Barrow Deeps · Team 2 · <title>".
 */
export function renderSetupMessage(
  event: Pick<EventView, 'title' | 'startsAt' | 'eventUrl' | 'kind'> & {
    leaderDiscordUserId: string | null;
    masterLooterDiscordUserId: string | null;
  },
  entries: readonly EntryView[],
  { mention, bench = false }: SetupPost,
  look: Look = {},
  team: SetupTeam = { number: 1, count: 1 },
): RichMessage {
  const dot = dotOf(look);
  const fields: NonNullable<APIEmbed['fields']> = [];
  const placed: EntryView[] = [];
  const groups: { name: string; value: string }[] = [];
  for (let group = 1; group <= event.kind.groupCount; group++) {
    const members = entries
      .filter((entry) => entry.groupNumber === group && (entry.team ?? 1) === team.number)
      .sort((a, b) => (a.groupSlot ?? 0) - (b.groupSlot ?? 0));
    if (members.length === 0) continue;
    placed.push(...members);
    const lines = members.map((entry) =>
      // "<role icon> <class icon> Name"; the raid roles are listed under the groups.
      [entry.role ? roleIconOf(look, entry.role) : '', dot(entry.characterClass), entryName(entry)]
        .filter((part) => part !== '')
        .join(' '),
    );
    const label = groupLabel(event.kind, group);
    // "Group 1:", two to a row; or for one unlimited group (a members event's invited)
    // "Invited (7):", spread over columns since it can be long.
    if (event.kind.groupSize === null) {
      fields.push(...columns(`${label} (${members.length}):`, lines));
    } else {
      groups.push({ name: `${label}:`, value: nameList(lines, MAX_FIELD - GAP.length) });
    }
  }
  fields.push(...groupRows(groups));
  const roles = raidRoles(event, placed, look);
  // A field of its own across the whole width, under the last row of groups.
  if (roles !== '') fields.push({ name: '\u200b', value: roles, inline: false });
  // Asked for, and only where people bring characters: a members event's bench is who wasn't
  // invited.
  const benched = bench && event.kind.usesCharacters ? benchField(entries, look) : null;
  if (benched) fields.push(benched);
  const embed: APIEmbed = {
    title: [
      event.kind.setupTitle,
      team.raid ?? '',
      team.count > 1 ? teamLabel(team.number) : '',
      event.title,
    ]
      .filter(Boolean)
      .join(' · ')
      .slice(0, MAX_TITLE),
    url: event.eventUrl,
    description:
      placed.length === 0
        ? event.kind.groupSize === null
          ? 'Nobody has been invited yet.'
          : 'Nobody has been placed in a group yet.'
        : `🗓️ ${discordTimestamp(event.startsAt, 'F')}`,
    color: COLOR,
    fields,
  };
  return {
    content: mention ? mentionsOf(placed.map((entry) => entry.discordUserId)) : '',
    embeds: [embed],
    mention,
  };
}

export interface AssignmentView {
  scope: SignupAssignmentScope;
  scopeLabel: string;
  title: string;
  lines: AssignmentLine[];
  /** Markdown under the lines, said only in Discord; '' or missing for none. */
  notes?: string;
  mentions: boolean;
}

/**
 * An assignment's heading: the boss's or raid's name ("## Kathris the Haunted"), or the title for
 * everyone's ("## Totems"). The title of a boss's assignment ("Interrupts, curses") isn't said:
 * the lines say it (Sérgio, 2026-12-16: less verbose). It is a `##` since 2026-12-21, so the
 * categories under it can be `###`.
 */
export function assignmentHeading(
  assignment: Pick<AssignmentView, 'scope' | 'scopeLabel' | 'title'>,
): string {
  const label = assignment.scopeLabel.trim();
  return assignment.scope === 'GLOBAL' || label === '' ? `## ${assignment.title}` : `## ${label}`;
}

/**
 * An assignment as a plain message (so its images, such as a map, can sit under it): a heading,
 * its lines, then the notes (Markdown, Discord only). A plain line reads "**Dispel Curse:** <@1>
 * <@2>"; lines that carry a category and a subject read as sentences under a `###` heading
 * (Sérgio, 2026-12-21). Each player is their Discord user tag, and the tags ping only when the
 * assignment says so (`mentions`); otherwise they are just names. In a split event the heading
 * says whose team it is for ("## Totems · Team 2"), and on an event with several raids, everyone's
 * says whose raid ("## Totems · Barrow Deeps · Team 2"): a boss's name says its own.
 *
 * `markerText` writes a raid marker in front of a sentence's subject: the guild's own emoji
 * (`ClassEmojiService.markersFor`). Left out, nothing is written for one.
 */
export function renderAssignmentMessage(
  assignment: AssignmentView,
  entries: readonly EntryView[],
  team: SetupTeam = { number: 1, count: 1 },
  markerText: (marker: Marker) => string = () => '',
): RichMessage {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const tagged = new Set<string>();
  const personOf = (entryId: string) => {
    const entry = byId.get(entryId);
    if (!entry) return null;
    tagged.add(entry.discordUserId);
    return `<@${entry.discordUserId}>`;
  };
  const lines = renderLines(assignment.lines, personOf, markerText);
  const heading = [
    assignmentHeading(assignment),
    assignment.scope === 'GLOBAL' ? (team.raid ?? '') : '',
    team.count > 1 ? teamLabel(team.number) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const notes = assignment.notes?.trim() ?? '';
  let body = [heading, ...lines].join('\n') + (notes === '' ? '' : `\n\n${notes}`);
  if (body.length > MAX_CONTENT) body = `${body.slice(0, MAX_CONTENT - 1)}…`;
  return { content: body, mention: assignment.mentions && tagged.size > 0 };
}

const mentionsOf = (discordUserIds: readonly string[]): string =>
  [...new Set(discordUserIds)].map((id) => `<@${id}>`).join(' ');

/** The DM reminding someone to answer an event, with a button to the sign-up post. */
export function renderReminder(
  event: Pick<EventView, 'title' | 'startsAt'>,
  guildName: string,
  senderName: string,
  postUrl: string,
): { embed: APIEmbed; components: unknown[] } {
  return {
    embed: {
      title: event.title,
      description: `${senderName} from **${guildName}** asks you to sign up for this event (or say you can't come).\n\n🗓️ ${discordTimestamp(event.startsAt, 'F')} · ${discordTimestamp(event.startsAt, 'R')}`,
      color: COLOR,
    },
    components: [
      { type: 1, components: [{ type: 2, style: 5, label: 'Open the sign-up', url: postUrl }] },
    ],
  };
}

export const messageUrl = (serverId: string, channelId: string, messageId: string): string =>
  `https://discord.com/channels/${serverId}/${channelId}/${messageId}`;
