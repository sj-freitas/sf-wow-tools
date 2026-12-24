import { BLESSING_CLASSES, type Blessings } from './blessings.ts';
import { entryName } from './labels.ts';
import { raidWarnings } from './raidWarning.ts';
import type { Assignment, Entry } from './signupApi';
import type { Role } from '../types';

/**
 * The raid setup as the GuildAssistant RaidSort addon reads it (addons/Raidsort, see its README): a Lua table
 * of the groups, each a list of character names, plus the raid roles:
 *
 *   -- Molten Core, Tue 20 Oct 2026, 20:00 (Guild Assistant)
 *   {
 *     event = "Molten Core",
 *     startsAt = 1792519200,  -- the event's start (Unix time)
 *     invitesAt = 1792518300, -- when invites start (only when the event has an invite time)
 *     { "Dark Shivan", "Wwolf Test" }, -- Group 1
 *     { "Some Name" },                 -- Group 2
 *     leader = "Dark Shivan",
 *     masterLooter = "Some Name",
 *     assists = { "Wwolf Test" },
 *     tanks = { "Wwolf Test" },
 *     healers = { "Some Name" },
 *     dps = { "Dark Shivan" },
 *     mainTanks = { "Wwolf Test" },
 *   }
 *
 * The times are Unix seconds, the same moment in any timezone: GuildAssistant RaidSort's Auto-Invite invites
 * from `invitesAt` until `startsAt`. Only people in a group are in it (not the bench).
 *
 * `tanks`, `healers` and `dps` are everyone's role in the setup (melee and ranged are both DPS),
 * which the addon sets as their group role (the raid frames' icons), and the tanks are the
 * `mainTanks` (the raid frames' main tank list). The addon also takes `mainAssists` and
 * per-player marks, which the setup doesn't have.
 *
 * The event's Pally Power config, when it has one, goes in as `blessings`, by paladin:
 *
 *   blessings = {
 *     ["Holy Hands"] = {
 *       classes = { WARRIOR = "might" },
 *       players = { ["Tearyn"] = "salvation" },
 *     },
 *   }
 *
 * The addon's Send Blessings hands that to PallyPower. Only paladins and players in a group are in
 * it, the same as the roles.
 *
 * The event's assignments go in as `messages`, in posting order, each a title (its button's
 * label) and its raid warnings (`raidWarning.ts`: as few as hold it, each at most 255 bytes,
 * players by name and markers as the chat's codes, {square}). The addon lists them in its window
 * (/ga-rs) and posts the warnings of the one clicked:
 *
 *   messages = {
 *     {
 *       title = "Kathris the Haunted: Interrupts, curses",
 *       lines = {
 *         "[Kathris the Haunted] {diamond} Interrupt (Shriek): Wwolf Grimm, Effe Ill / Dispel Curse: …",
 *       },
 *     },
 *   },
 *
 * A message whose lines mark mobs carries `marks` as well: the mob's name as the game gives it
 * and the marker to put on it. Raid Sort puts them on when the message's button is pressed, so
 * the raid sees the same marker on the boss as the fight's map shows (Sérgio, 2026-12-21):
 *
 *   marks = { { name = "Baelin Ashleaf", mark = "diamond" }, … },
 */
export interface AddonExport {
  text: string;
  /** Things the export left out, to tell the organiser. */
  notes: string[];
}

export interface AddonExportInput {
  title: string;
  /** "Tue 20 Oct 2026, 20:00", for the comment at the top. */
  when: string;
  /** The event's start, and when invites start (null for none), as ISO times. */
  startsAt: string;
  invitesAt: string | null;
  entries: readonly Entry[];
  /** entry id -> its place (group from 1, slot from 0). */
  places: Readonly<Record<string, { group: number; slot: number }>>;
  groupCount: number;
  /** Null for a later team of a split event that has none picked. */
  leaderDiscordUserId: string | null;
  masterLooterDiscordUserId: string | null;
  assistEntryIds: readonly string[];
  /** The Pally Power config, by sign-up id; empty for an event that has none. */
  blessings?: Blessings;
  /** The event's assignments, in posting order: the addon's raid-warning messages. */
  assignments?: readonly Assignment[];
}

/** A Lua string literal. */
export const luaString = (text: string): string =>
  `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;

/** An assignment's title as a message's: "Totems", or "Naxxramas: Tanks" for a raid's or boss's. */
const messageTitle = (assignment: Assignment): string =>
  assignment.scope !== 'GLOBAL' && assignment.scopeLabel.trim() !== ''
    ? `${assignment.scopeLabel.trim()}: ${assignment.title}`
    : assignment.title;

/**
 * The mobs an assignment's markers go on in game, each once: the lines of a fight's map say which
 * boss carries which marker, and Raid Sort puts them on when the message is posted.
 */
const marksOf = (assignment: Assignment): { name: string; marker: string }[] => {
  const seen = new Map<string, { name: string; marker: string }>();
  for (const line of assignment.lines) {
    for (const mark of line.marks ?? []) {
      if (!seen.has(mark.name)) seen.set(mark.name, mark);
    }
  }
  return [...seen.values()];
};

export function toAddonSetup(input: AddonExportInput): AddonExport {
  const notes: string[] = [];
  const placed = input.entries.filter((entry) => input.places[entry.id]);
  const groups = Array.from({ length: input.groupCount }, (_, i) =>
    placed
      .filter((entry) => input.places[entry.id].group === i + 1)
      .sort((a, b) => input.places[a.id].slot - input.places[b.id].slot),
  );
  const last = groups.reduce((end, group, i) => (group.length > 0 ? i + 1 : end), 0);

  const lines = [`-- ${input.title}, ${input.when} (Guild Assistant)`, '{'];
  lines.push(`  event = ${luaString(input.title)},`);
  const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
  lines.push(`  startsAt = ${unix(input.startsAt)}, -- the event's start (Unix time)`);
  if (input.invitesAt) {
    lines.push(`  invitesAt = ${unix(input.invitesAt)}, -- when invites start`);
  }
  const rows = groups
    .slice(0, last)
    .map((group) =>
      group.length === 0
        ? '{},'
        : `{ ${group.map((entry) => luaString(entryName(entry))).join(', ')} },`,
    );
  // Line the group comments up.
  const width = Math.max(0, ...rows.map((row) => row.length));
  rows.forEach((row, i) => lines.push(`  ${row.padEnd(width)} -- Group ${i + 1}`));

  // Roles go to people in a group: the addon only knows them.
  const inGroup = (discordUserId: string) =>
    placed.find((entry) => entry.discordUserId === discordUserId);
  const someone = (discordUserId: string) =>
    input.entries.find((entry) => entry.discordUserId === discordUserId);

  const leader = input.leaderDiscordUserId ? inGroup(input.leaderDiscordUserId) : undefined;
  if (leader) lines.push(`  leader = ${luaString(entryName(leader))},`);
  else if (!input.leaderDiscordUserId) notes.push('Nobody is picked to lead, so no leader is set.');
  else {
    const who = someone(input.leaderDiscordUserId);
    notes.push(
      who
        ? `The leader (${entryName(who)}) isn't in a group, so no leader is set.`
        : 'The leader isn’t signed up, so no leader is set.',
    );
  }

  if (input.masterLooterDiscordUserId) {
    const looter = inGroup(input.masterLooterDiscordUserId);
    if (looter) lines.push(`  masterLooter = ${luaString(entryName(looter))},`);
    else notes.push('The master looter isn’t in a group, so no master looter is set.');
  }

  const assists = placed.filter((entry) => input.assistEntryIds.includes(entry.id));
  if (assists.length > 0) {
    lines.push(
      `  assists = { ${assists.map((entry) => luaString(entryName(entry))).join(', ')} },`,
    );
  }
  const benchedAssists = input.assistEntryIds.length - assists.length;
  if (benchedAssists > 0) {
    notes.push(
      `${benchedAssists} ${benchedAssists === 1 ? 'person' : 'people'} with assist ${benchedAssists === 1 ? 'isn’t' : 'aren’t'} in a group, so ${benchedAssists === 1 ? 'isn’t' : 'aren’t'} in it.`,
    );
  }
  // Group roles and main tanks, in group order: everyone in a group with a role.
  const inGroupOrder = groups.flat();
  const withRole = (...roles: Role[]) =>
    inGroupOrder.filter((entry) => entry.role !== null && roles.includes(entry.role));
  const tanks = withRole('TANK');
  const roleLists: [string, Entry[]][] = [
    ['tanks', tanks],
    ['healers', withRole('HEALER')],
    ['dps', withRole('MELEE_DPS', 'RANGED_DPS')],
    ['mainTanks', tanks],
  ];
  for (const [key, list] of roleLists) {
    if (list.length > 0) {
      lines.push(`  ${key} = { ${list.map((entry) => luaString(entryName(entry))).join(', ')} },`);
    }
  }
  // `blessings`: what each paladin buffs (PallyPowerDrawer.tsx). Written by name, as the rest of
  // the setup is, and only for people in a group: in game the addon matches names against the raid.
  const blessingLines: string[] = [];
  let leftOut = 0;
  for (const [paladinId, config] of Object.entries(input.blessings ?? {})) {
    const paladin = placed.find((entry) => entry.id === paladinId);
    if (!paladin) {
      leftOut += 1;
      continue;
    }
    const parts: string[] = [];
    // Always in the same order (the classes as Pally Power lists them, players by name), so the
    // same setup exports the same text whatever order it was set in.
    const classes = BLESSING_CLASSES.filter((name) => config.classes[name]);
    if (classes.length > 0) {
      const set = classes.map((name) => `${name} = ${luaString(config.classes[name]!)}`);
      parts.push(`classes = { ${set.join(', ')} }`);
    }
    const players = Object.entries(config.players)
      .map(([entryId, blessing]) => ({ who: placed.find((e) => e.id === entryId), blessing }))
      .filter((player) => player.who && player.blessing)
      .sort((a, b) => entryName(a.who!).localeCompare(entryName(b.who!)));
    leftOut += Object.keys(config.players).length - players.length;
    if (players.length > 0) {
      const set = players.map(
        (player) => `[${luaString(entryName(player.who!))}] = ${luaString(player.blessing!)}`,
      );
      parts.push(`players = { ${set.join(', ')} }`);
    }
    if (parts.length > 0) {
      blessingLines.push(`    [${luaString(entryName(paladin))}] = { ${parts.join(', ')} },`);
    }
  }
  if (blessingLines.length > 0) lines.push('  blessings = {', ...blessingLines, '  },');
  if (leftOut > 0) {
    notes.push(
      `${leftOut} ${leftOut === 1 ? 'person' : 'people'} in the Pally Power config ${leftOut === 1 ? 'isn’t' : 'aren’t'} in a group, so ${leftOut === 1 ? 'isn’t' : 'aren’t'} in it.`,
    );
  }
  // `messages`: the assignments, for the addon to post as raid warnings. Text about anyone signed
  // up (a name needn't be in a group: it is only read out).
  const messages = (input.assignments ?? []).flatMap((assignment) => {
    const texts = raidWarnings(assignment, input.entries);
    return texts.length === 0
      ? []
      : [{ title: messageTitle(assignment), texts, marks: marksOf(assignment) }];
  });
  if (messages.length > 0) {
    lines.push('  messages = {');
    for (const message of messages) {
      lines.push(
        '    {',
        `      title = ${luaString(message.title)},`,
        '      lines = {',
        ...message.texts.map((text) => `        ${luaString(text)},`),
        '      },',
        ...(message.marks.length > 0
          ? [
              '      marks = {',
              ...message.marks.map(
                (mark) =>
                  `        { name = ${luaString(mark.name)}, mark = ${luaString(mark.marker.toLowerCase())} },`,
              ),
              '      },',
            ]
          : []),
        '    },',
      );
    }
    lines.push('  },');
  }
  lines.push('}');

  const bench = input.entries.length - placed.length;
  if (placed.length === 0) notes.unshift('Nobody is in a group yet: put people in groups first.');
  else if (bench > 0) notes.push(`The bench (${bench}) isn’t in it: only people in groups are.`);
  return { text: lines.join('\n'), notes };
}
