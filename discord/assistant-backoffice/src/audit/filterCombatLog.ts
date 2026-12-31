/**
 * Cuts a raid's combat log down to the lines the audit reads, and gzips what is left, so a night
 * can be uploaded at all.
 *
 * A night of Hyjal is a **160 MB** `WoWCombatLog-*.txt` with half a million lines, and nearly all of
 * it is damage. The audit only wants the header, the boss pulls, the `COMBATANT_INFO` that carries
 * everyone's gear and buffs, and what a raider used on themselves: their own buffs going up and
 * coming off (the `COMBATANT_INFO` leaves some elixirs out), and the spells they cast at themselves
 * or at nobody, which is what drinking a potion looks like. That is about 74,000 lines of
 * a long night: 17 MB of text, 1.3 MB gzipped.
 *
 * The file is read and filtered in slices so the whole 160 MB is never held in memory at once, and
 * `onProgress` is called as it goes, because reading one takes a few seconds.
 *
 * The API's copy of the event list is `assistant-api/src/audit/combat-log/parse-combat-log.ts`
 * (`LOG_EVENTS`): change one and change the other. Sending more than this is harmless — the parser
 * ignores what it does not need — but sending less loses part of the report.
 */

/** Events kept whatever they say: the header, the pulls, and everyone's gear at each pull. */
const ALWAYS = new Set([
  'COMBAT_LOG_VERSION',
  'ENCOUNTER_START',
  'ENCOUNTER_END',
  'COMBATANT_INFO',
]);

/**
 * Events kept only where a raider is the source and the target is themselves or nobody, which is
 * what a consumable is.
 */
const SELF_CAST = new Set([
  'SPELL_CAST_SUCCESS',
  'SPELL_AURA_APPLIED',
  'SPELL_AURA_REFRESH',
  'SPELL_AURA_REMOVED',
]);

/** What a log writes for a spell cast at nobody, as every potion is. */
const NO_TARGET = '0000000000000000';

/** How much of the file to read at a time. */
const SLICE_BYTES = 8 * 1024 * 1024;

export interface FilteredLog {
  /** The kept lines, joined with newlines. */
  text: string;
  /** How many lines the file had, and how many were kept. */
  lines: number;
  kept: number;
  /** The file's size in bytes, for telling the officer what was skipped. */
  bytes: number;
}

/**
 * Whether a line is one the audit needs.
 *
 * A combat log line is a timestamp, two spaces, then comma-separated fields. The event is the first
 * field. For a spell event, field 2 is the source's GUID and field 6 the target's, and neither a
 * GUID nor a player's name ever holds a comma, so these can be read by counting commas without the
 * quote-aware splitting the API does.
 */
export function keepLine(line: string): boolean {
  const start = line.indexOf('  ');
  if (start === -1) return false;
  const body = line.slice(start + 2);
  const firstComma = body.indexOf(',');
  const event = firstComma === -1 ? body : body.slice(0, firstComma);
  if (ALWAYS.has(event)) return true;
  if (!SELF_CAST.has(event)) return false;
  const fields = body.split(',', 6);
  return fields[1].startsWith('Player-') && (fields[5] === fields[1] || fields[5] === NO_TARGET);
}

/** Reads `file`, keeping only the lines the audit needs. */
export async function filterCombatLog(
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<FilteredLog> {
  const decoder = new TextDecoder('utf-8');
  const kept: string[] = [];
  let lines = 0;
  // What was left over from the last slice: a slice almost never ends on a line break.
  let tail = '';

  const take = (line: string): void => {
    if (line === '') return;
    lines++;
    // The game writes CRLF; the API strips a stray \r too, but there is no reason to send it.
    const clean = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (keepLine(clean)) kept.push(clean);
  };

  for (let at = 0; at < file.size; at += SLICE_BYTES) {
    const slice = file.slice(at, Math.min(at + SLICE_BYTES, file.size));
    const text = tail + decoder.decode(await slice.arrayBuffer(), { stream: true });
    const parts = text.split('\n');
    tail = parts.pop() ?? '';
    for (const line of parts) take(line);
    onProgress?.(Math.min(1, (at + SLICE_BYTES) / file.size));
  }
  take(tail);
  onProgress?.(1);

  return { text: kept.join('\n'), lines, kept: kept.length, bytes: file.size };
}

/** Whether this browser can gzip in the page. */
export const canCompress = (): boolean => typeof CompressionStream !== 'undefined';

/**
 * Gzips text and returns it base64'd, which is how the log travels: the API's request body is
 * capped at 4 MB and a night's filtered slice is up to 17 MB of text, so sending it as it is would
 * be refused. A browser without `CompressionStream` falls back to sending the text, which works for
 * a short raid.
 */
export async function gzipBase64(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const packed = new Uint8Array(await new Response(stream).arrayBuffer());
  // btoa works on binary strings, and a megabyte at a time keeps the argument list short enough.
  let binary = '';
  const CHUNK = 0x8000;
  for (let at = 0; at < packed.length; at += CHUNK) {
    binary += String.fromCharCode(...packed.subarray(at, at + CHUNK));
  }
  return btoa(binary);
}
