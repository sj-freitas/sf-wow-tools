import { groupLines, type LineGroup } from './assignmentLines.ts';
import { entryName } from './labels.ts';
import type { Assignment, AssignmentLine, Entry, Marker } from './signupApi';

/**
 * An assignment as raid warnings in game: as few messages as hold it, each at most `MAX_CHAT`
 * bytes, the raid marker codes ({diamond}) included. Raid Sort posts them (`messages` in the
 * export, `addonExport.ts`), and the Assignments page previews them. One for a boss, usually:
 *
 *   [Kathris the Haunted] {diamond} Interrupt (Shriek): Wwolf Grimm, Effe Ill / Dispel Curse:
 *   Dat Otus, Kumen Lunaris
 *
 * The boss (or the title) in brackets, its marker after it, then each job and who, " / " between
 * them (Sérgio, 2026-12-16). An assignment that doesn't fit goes on in another message with the
 * same start, split between lines (a line too long on its own, between words). Discord says more:
 * its notes (Markdown) are never in game.
 *
 * **A sentence is its own message** (Sérgio, 2026-12-21): the lines about one council member read
 * as one in Discord, and in game each becomes a raid warning of its own, markers and all —
 *
 *   {diamond} Baelin tanked by Shivan Darkwhisp healed by Cassian Sanctiel
 *
 * with no boss in brackets: the member is named already, and the 255 bytes are better spent on
 * who. They come first, then one message (or more) holding the plain lines as before.
 *
 * Counted in bytes, which is never less than characters: Sérgio counts the limit as 255
 * characters, and which of the two the game cuts at hasn't been seen yet. Bytes is the safe one
 * (only accented letters differ: "Mírel" is 5 characters, 6 bytes).
 */

/** The most one chat message holds, in bytes (Raid Sort's `Core.MAX_CHAT`). */
export const MAX_CHAT = 255;

/** The chat's raid target codes, which show as the icons in a raid warning. */
export const MARKER_CODES: Record<Marker, string> = {
  SKULL: '{skull}',
  CROSS: '{cross}',
  SQUARE: '{square}',
  MOON: '{moon}',
  TRIANGLE: '{triangle}',
  DIAMOND: '{diamond}',
  CIRCLE: '{circle}',
  STAR: '{star}',
};

const encoder = new TextEncoder();

/** How many bytes the chat counts: "Mírel" is 6. */
export const chatBytes = (text: string): number => encoder.encode(text).length;

/**
 * Text as the chat can show it: dashes, curly quotes and "…" plain (the game's font may lack
 * them), and no "|", which starts the chat's own codes.
 */
const plain = (text: string): string =>
  text
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/\|/g, '/')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * A line as the chat shows it, the job first: "Dispel Magic: Zilloa Flintridge, Elistrasza
 * Emberspark", "Tank Bandalar {skull}: Shivan Darkwhisp" (a target marker as its code). Anyone no
 * longer signed up is left out (someone on the bench is still named: it is only read out); null
 * when nothing is left to say.
 */
export function warningLine(line: AssignmentLine, entries: readonly Entry[]): string | null {
  const nameOf = (id: string) => {
    const entry = entries.find((e) => e.id === id);
    return entry ? entryName(entry) : null;
  };
  const players = plain(
    line.entryIds
      .map(nameOf)
      .filter((name): name is string => name !== null)
      .join(', '),
  );
  const target =
    line.target?.kind === 'marker'
      ? MARKER_CODES[line.target.marker]
      : line.target?.kind === 'player'
        ? (nameOf(line.target.entryId) ?? '')
        : '';
  const task = plain(line.task);
  const label = plain(
    [task.charAt(0).toUpperCase() + task.slice(1), target].filter((p) => p.trim()).join(' '),
  );
  if (label === '') return players === '' ? null : players;
  return players === '' ? label : `${label}: ${players}`;
}

/**
 * What each warning starts with: the boss's name in brackets ("[Kathris the Haunted]"), else the
 * title ("[Totems]"), then the assignment's marker when it has one ("[Totems] {square}").
 */
export const warningStart = (
  assignment: Pick<Assignment, 'scope' | 'scopeLabel' | 'title' | 'marker'>,
) => {
  const name = plain(
    assignment.scope !== 'GLOBAL' && assignment.scopeLabel.trim()
      ? assignment.scopeLabel
      : assignment.title,
  );
  return assignment.marker ? `[${name}] ${MARKER_CODES[assignment.marker]}` : `[${name}]`;
};

/** Cuts `text` into pieces of at most `room` bytes, between words where it can. */
function cut(text: string, room: number): string[] {
  const pieces: string[] = [];
  let current = '';
  for (const word of text.split(' ')) {
    const next = current === '' ? word : `${current} ${word}`;
    if (chatBytes(next) <= room) {
      current = next;
      continue;
    }
    if (current !== '') pieces.push(current);
    // A word longer than the room on its own: by characters.
    let rest = word;
    while (chatBytes(rest) > room) {
      let end = rest.length;
      while (end > 1 && chatBytes(rest.slice(0, end)) > room) end--;
      pieces.push(rest.slice(0, end));
      rest = rest.slice(end);
    }
    current = rest;
  }
  if (current !== '') pieces.push(current);
  return pieces;
}

/**
 * One sentence as the chat shows it: its markers, the subject, then each part's verb and who.
 * "{diamond} Baelin tanked by Shivan Darkwhisp healed by Cassian Sanctiel". Null when nobody on
 * it is still signed up.
 */
export function sentenceWarning(
  group: Extract<LineGroup, { kind: 'sentence' }>,
  entries: readonly Entry[],
): string | null {
  const said = group.parts.flatMap((part) => {
    const players = part.line.entryIds
      .map((id) => entries.find((entry) => entry.id === id))
      .filter((entry): entry is Entry => entry !== undefined)
      .map(entryName)
      .join(', ');
    return players === '' ? [] : [plain([part.verb, players].filter((bit) => bit).join(' '))];
  });
  if (said.length === 0) return null;
  const markers = group.markers.map((marker) => MARKER_CODES[marker]).join('');
  return plain([markers, plain(group.subject), ...said].filter((bit) => bit !== '').join(' '));
}

/** The assignment's raid warnings, each at most MAX_CHAT bytes; none when no line says anything. */
export function raidWarnings(
  assignment: Pick<Assignment, 'scope' | 'scopeLabel' | 'title' | 'marker' | 'lines'>,
  entries: readonly Entry[],
): string[] {
  const start = warningStart(assignment);
  const room = MAX_CHAT - chatBytes(start) - 1;
  // A Discord-only line is not said in game at all; the rest are grouped as Discord groups them,
  // so a sentence is one message of its own and the plain lines are packed as they always were.
  const groups = groupLines(assignment.lines.filter((line) => !line.discordOnly));
  const sentences = groups.flatMap((group) => {
    if (group.kind !== 'sentence') return [];
    const text = sentenceWarning(group, entries);
    return text === null ? [] : cut(text, MAX_CHAT);
  });
  const plainLines = groups.flatMap((group) => (group.kind === 'plain' ? [group.line] : []));
  // Each piece with what goes before it: a line set apart by " / ", and the rest of a line cut in
  // pieces simply going on.
  const parts = plainLines.flatMap((line) => {
    const text = warningLine(line, entries);
    if (text === null) return [];
    return cut(text, room).map((piece, i) => ({ piece, before: i > 0 ? ' ' : ' / ' }));
  });
  const messages: string[] = [];
  let body = '';
  for (const { piece, before } of parts) {
    const joined = body === '' ? piece : `${body}${before}${piece}`;
    if (chatBytes(joined) <= room) {
      body = joined;
      continue;
    }
    messages.push(`${start} ${body}`);
    body = piece;
  }
  if (body !== '') messages.push(`${start} ${body}`);
  return [...sentences, ...messages];
}
