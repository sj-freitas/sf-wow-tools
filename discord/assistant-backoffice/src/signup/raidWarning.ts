import { entryName } from './labels.ts';
import type { Assignment, AssignmentLine, Entry, Marker } from './signupApi';

/**
 * An assignment as raid warnings in game: as few messages as hold it, each at most `MAX_CHAT`
 * bytes, the raid marker codes ({square}) included. Raid Sort posts them (`messages` in the
 * export, `addonExport.ts`), and the Assignments page previews them. One for a boss, usually:
 *
 *   Kathris the Haunted: {cross} Wwolf Grimm, Effe Ill interrupt Shriek {diamond} Kumen Lunaris,
 *   Dat Otus, Sizzle Finger remove Tortured Mind (curse)
 *
 * Each line goes behind its marker; a line without one after a " / ". An assignment that doesn't
 * fit goes on in another message with the same start, split between lines (a line too long on its
 * own, between words). Discord says more: its notes (Markdown) are never in game.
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
 * A line as the chat shows it: "{square} Zilloa Flintridge removes Fel Kindling (magic)", a target
 * marker as its code. Anyone no longer signed up is left out (someone on the bench is still named:
 * it is only read out); null when nothing is left to say.
 */
export function warningLine(line: AssignmentLine, entries: readonly Entry[]): string | null {
  const nameOf = (id: string) => {
    const entry = entries.find((e) => e.id === id);
    return entry ? entryName(entry) : null;
  };
  const players = line.entryIds.map(nameOf).filter((name): name is string => name !== null);
  const target =
    line.target?.kind === 'marker'
      ? MARKER_CODES[line.target.marker]
      : line.target?.kind === 'player'
        ? (nameOf(line.target.entryId) ?? '')
        : '';
  const text = plain([players.join(', '), line.task, target].filter((p) => p.trim()).join(' '));
  if (text === '') return null;
  return line.marker ? `${MARKER_CODES[line.marker]} ${text}` : text;
}

/** What each warning starts with: the boss's name ("Kathris the Haunted:"), else the title. */
export const warningStart = (assignment: Pick<Assignment, 'scope' | 'scopeLabel' | 'title'>) =>
  `${plain(assignment.scope === 'BOSS' && assignment.scopeLabel.trim() ? assignment.scopeLabel : assignment.title)}:`;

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

/** The assignment's raid warnings, each at most MAX_CHAT bytes; none when no line says anything. */
export function raidWarnings(
  assignment: Pick<Assignment, 'scope' | 'scopeLabel' | 'title' | 'lines'>,
  entries: readonly Entry[],
): string[] {
  const start = warningStart(assignment);
  const room = MAX_CHAT - chatBytes(start) - 1;
  // Each piece with what goes before it: a line behind a marker reads on its own, one without is
  // set apart, and the rest of a line cut in pieces simply goes on.
  const parts = assignment.lines.flatMap((line) => {
    const text = warningLine(line, entries);
    if (text === null) return [];
    return cut(text, room).map((piece, i) => ({
      piece,
      before: i > 0 || line.marker ? ' ' : ' / ',
    }));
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
  return messages;
}
