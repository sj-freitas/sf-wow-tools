import { BLESSING_CLASSES, type Blessings } from './blessings.ts';
import { entryName } from './labels.ts';
import type { Assignment, AssignmentLine, Entry } from './signupApi';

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
 *   }
 *
 * The times are Unix seconds, the same moment in any timezone: GuildAssistant RaidSort's Auto-Invite invites
 * from `invitesAt` until `startsAt`. Only people in a group are in it (not the bench). The addon
 * also takes `mainTanks`,
 * `mainAssists` and per-player marks, which the setup doesn't have.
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
 * The event's assignments go in as `messages`, in posting order, each a title and its lines as
 * text (players by name, a marker as the chat's icon code, {skull}). The addon lists them in its
 * window (/ga-rs) and posts the one clicked as raid warnings:
 *
 *   messages = {
 *     {
 *       title = "Buffs",
 *       lines = {
 *         "Dark Shivan casts Prayer of Fortitude",
 *       },
 *     },
 *   },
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
  leaderDiscordUserId: string;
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

/** The chat's raid target codes, which show as the icons in a raid warning. */
const MARKER_CODES: Record<string, string> = {
  SKULL: '{skull}',
  CROSS: '{cross}',
  SQUARE: '{square}',
  MOON: '{moon}',
  TRIANGLE: '{triangle}',
  DIAMOND: '{diamond}',
  CIRCLE: '{circle}',
  STAR: '{star}',
};

/**
 * An assignment's line as the addon posts it: "Dark Shivan, Tearyn heal Wwolf Test", as Discord
 * shows it without the formatting. Anyone no longer signed up is left out; null for nothing.
 */
export function lineText(line: AssignmentLine, entries: readonly Entry[]): string | null {
  const nameOf = (id: string) => {
    const entry = entries.find((e) => e.id === id);
    return entry ? entryName(entry) : null;
  };
  const players = line.entryIds.map(nameOf).filter((name): name is string => name !== null);
  const target =
    line.target?.kind === 'marker'
      ? (MARKER_CODES[line.target.marker] ?? '')
      : line.target?.kind === 'player'
        ? (nameOf(line.target.entryId) ?? '')
        : '';
  const text = [players.join(', '), line.task.trim(), target]
    .filter((part) => part !== '')
    .join(' ');
  return text === '' ? null : text;
}

/** An assignment's title as a message's: "Buffs", or "Naxxramas: Tanks" for a raid's or boss's. */
const messageTitle = (assignment: Assignment): string =>
  assignment.scope !== 'GLOBAL' && assignment.scopeLabel.trim() !== ''
    ? `${assignment.scopeLabel.trim()}: ${assignment.title}`
    : assignment.title;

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

  const leader = inGroup(input.leaderDiscordUserId);
  if (leader) lines.push(`  leader = ${luaString(entryName(leader))},`);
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
    const texts = assignment.lines
      .map((line) => lineText(line, input.entries))
      .filter((text): text is string => text !== null);
    return texts.length === 0 ? [] : [{ title: messageTitle(assignment), texts }];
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
