/**
 * The lines of an assignment, stored as JSON on `SignupAssignment.lines`. A line gives some
 * signed-up players (by sign-up entry id) a task, optionally with a target: a raid marker or
 * another player. It reads task first, then who: "Dispel Curse: Dat Otus, Kumen Lunaris",
 * "Heal Tearyn: Darkshivan", "Tank Skull: Shivan". The raid markers tag a whole assignment (its
 * boss, `SignupAssignment.marker`) or a line's target, never a line itself (Sérgio, 2026-12-16:
 * "Use target markers only for boss tagging"). Lines stored before that may still carry a
 * `marker` of their own: it is no longer read.
 */

export const MARKERS = [
  'SKULL',
  'CROSS',
  'SQUARE',
  'MOON',
  'TRIANGLE',
  'DIAMOND',
  'CIRCLE',
  'STAR',
] as const;
export type Marker = (typeof MARKERS)[number];

/** A marker's name, as Discord shows a target marker (no emojis there). */
export const MARKER_LABELS: Record<Marker, string> = {
  SKULL: 'Skull',
  CROSS: 'Cross',
  SQUARE: 'Square',
  MOON: 'Moon',
  TRIANGLE: 'Triangle',
  DIAMOND: 'Diamond',
  CIRCLE: 'Circle',
  STAR: 'Star',
};

/** A mob to put a raid marker on in game: its name as the game gives it, and which marker. */
export interface AssignmentMark {
  name: string;
  marker: Marker;
}

/** A mob's name is at most this long: the game's are far shorter. */
export const MAX_MARK_NAME = 60;
/** At most the eight markers, one mob each. */
const MAX_MARKS_PER_LINE = 8;

export type AssignmentTarget =
  { kind: 'marker'; marker: Marker } | { kind: 'player'; entryId: string } | null;

export interface AssignmentLine {
  entryIds: string[];
  task: string;
  target: AssignmentTarget;
  /**
   * The `###` heading this line sits under in Discord ("Tank assignments"), and what groups it
   * with the lines around it. Sérgio, 2026-12-21: a boss's post reads as categories of
   * sentences rather than a flat list of jobs.
   */
  category?: string;
  /**
   * Who or what the sentence is about, in bold ("Baelin"). Lines next to each other with the
   * same category and subject are **one sentence**: "{diamond} **Baelin** tanked by @a healed by
   * @b." So a job stays its own line — its own players, its own place on the map, its own line
   * in the raid warning — and only Discord joins them up.
   */
  subject?: string;
  /** How this line reads inside that sentence: "tanked by", "healed and dispelled by". */
  verb?: string;
  /**
   * The raid markers drawn in front of the subject, where the line's own target marker isn't
   * enough: the Council fought with three tanks has one tank on two of them.
   */
  markers?: Marker[];
  /**
   * The **mobs these raid markers go on in game**, by the name the game gives them ("Baelin
   * Ashleaf"). Raid Sort puts them there when the assignment's button is pressed (Sérgio,
   * 2026-12-21), so the raid sees the same marker on the boss as on the picture. Not the same as
   * `markers`, which is only how the line reads.
   */
  marks?: AssignmentMark[];
  /**
   * Said in Discord only, and left out of the raid warning in game (the backoffice's
   * `raidWarning.ts`). What a picture carries is Discord's alone: the `map` script writes the
   * tanks' names onto the fight's map and marks its lines this way, so the warning isn't filled
   * with what the picture already says. A raid's config can put them in game all the same
   * (`inGame`).
   */
  discordOnly?: boolean;
}

export const MAX_LINES = 30;
export const MAX_TASK_LENGTH = 200;
/** A category, a subject or a verb is a few words, not a sentence of its own. */
export const MAX_PHRASE_LENGTH = 80;
const MAX_PLAYERS_PER_LINE = 40;
const MAX_MARKERS_PER_LINE = 4;

/** How a line reads in Discord, or what is wrong with it. Only set when given, so a plain line
 * is stored exactly as it always was. */
function parsePhrases(
  line: Record<string, unknown>,
): Pick<AssignmentLine, 'category' | 'subject' | 'verb' | 'markers' | 'marks'> | string {
  const phrase = (name: 'category' | 'subject' | 'verb'): string | null | string[] => {
    const value = line[name];
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string') return [`A line's ${name} must be text.`];
    const trimmed = value.trim();
    if (trimmed.length > MAX_PHRASE_LENGTH) {
      return [`A line's ${name} can be at most ${MAX_PHRASE_LENGTH} characters.`];
    }
    return trimmed === '' ? null : trimmed;
  };
  const found: Pick<AssignmentLine, 'category' | 'subject' | 'verb' | 'markers' | 'marks'> = {};
  for (const name of ['category', 'subject', 'verb'] as const) {
    const value = phrase(name);
    if (Array.isArray(value)) return value[0];
    if (value !== null) found[name] = value;
  }
  if (line.markers !== undefined && line.markers !== null) {
    if (!Array.isArray(line.markers)) return 'A line’s markers must be a list of raid markers.';
    const markers = (line.markers as unknown[]).filter(isMarker);
    if (markers.length !== line.markers.length || markers.length > MAX_MARKERS_PER_LINE) {
      return 'A line’s markers must be a list of raid markers.';
    }
    if (markers.length > 0) found.markers = markers;
  }
  if (line.marks !== undefined && line.marks !== null) {
    if (!Array.isArray(line.marks) || line.marks.length > MAX_MARKS_PER_LINE) {
      return 'A line’s marks must be the mobs its markers go on.';
    }
    const marks: AssignmentMark[] = [];
    for (const raw of line.marks as unknown[]) {
      const mark = raw as Partial<AssignmentMark> | null;
      if (
        !mark ||
        typeof mark !== 'object' ||
        typeof mark.name !== 'string' ||
        mark.name.trim() === '' ||
        mark.name.length > MAX_MARK_NAME ||
        !isMarker(mark.marker)
      ) {
        return 'A line’s marks must be the mobs its markers go on.';
      }
      marks.push({ name: mark.name.trim(), marker: mark.marker });
    }
    if (marks.length > 0) found.marks = marks;
  }
  return found;
}

/** Only set when it is true, so a line that isn't Discord's alone is stored as it always was. */
const onlyDiscord = (value: unknown): { discordOnly?: true } =>
  value === true ? { discordOnly: true } : {};

export const isMarker = (value: unknown): value is Marker =>
  typeof value === 'string' && (MARKERS as readonly string[]).includes(value);

/** `entryIds` null: any player is accepted (reading stored lines). */
function parseTarget(
  value: unknown,
  entryIds: ReadonlySet<string> | null,
): AssignmentTarget | string {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return 'A target is a raid marker or a player.';
  const target = value as Record<string, unknown>;
  if (target.kind === 'marker' && isMarker(target.marker)) {
    return { kind: 'marker', marker: target.marker };
  }
  if (target.kind === 'player' && typeof target.entryId === 'string') {
    if (entryIds && !entryIds.has(target.entryId)) return 'A target player is no longer signed up.';
    return { kind: 'player', entryId: target.entryId };
  }
  return 'A target is a raid marker or a player.';
}

/**
 * The lines sent by the backoffice, checked against the event's sign-ups (`entryIds`), or what is
 * wrong with them. Empty lines (no players and no task) are dropped.
 */
export function parseLines(
  value: unknown,
  entryIds: ReadonlySet<string>,
): AssignmentLine[] | string {
  if (!Array.isArray(value)) return 'The assignment has no lines.';
  const lines: AssignmentLine[] = [];
  for (const raw of value as unknown[]) {
    if (!raw || typeof raw !== 'object') return 'A line of the assignment is not valid.';
    const line = raw as Record<string, unknown>;
    const ids = Array.isArray(line.entryIds) ? (line.entryIds as unknown[]) : [];
    if (ids.some((id) => typeof id !== 'string')) return 'A line names a player wrongly.';
    const players = [...new Set(ids as string[])];
    if (players.length > MAX_PLAYERS_PER_LINE) return 'A line names too many players.';
    if (players.some((id) => !entryIds.has(id))) {
      return 'A player in the assignment is no longer signed up. Reload the page.';
    }
    const task = typeof line.task === 'string' ? line.task.trim() : '';
    if (task.length > MAX_TASK_LENGTH) {
      return `A line can be at most ${MAX_TASK_LENGTH} characters.`;
    }
    const target = parseTarget(line.target, entryIds);
    if (typeof target === 'string') return target;
    const phrases = parsePhrases(line);
    if (typeof phrases === 'string') return phrases;
    if (players.length === 0 && task === '' && target === null) continue;
    lines.push({ entryIds: players, task, target, ...phrases, ...onlyDiscord(line.discordOnly) });
  }
  if (lines.length > MAX_LINES) return `An assignment can have at most ${MAX_LINES} lines.`;
  return lines;
}

/** Stored lines, read leniently: anything malformed is skipped rather than failing the page. */
export function readLines(value: unknown): AssignmentLine[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const line = raw as Record<string, unknown>;
    const entryIds = Array.isArray(line.entryIds)
      ? (line.entryIds as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];
    const task = typeof line.task === 'string' ? line.task : '';
    const target = parseTarget(line.target, null);
    const phrases = parsePhrases(line);
    return [
      {
        entryIds,
        task,
        target: typeof target === 'string' ? null : target,
        ...(typeof phrases === 'string' ? {} : phrases),
        ...onlyDiscord(line.discordOnly),
      },
    ];
  });
}

/**
 * The players each line names, by the line's task in lower case: "tank baelin ashleaf" →
 * ["Shivan Darkwhisp"]. How a fight's map finds who is on each spot when it is drawn again from
 * an assignment's own lines (Redraw), so a tank swapped there by hand is the one on the picture.
 * A spot can hold several names (Nythus' two tanks, Minderel's three ranged a side), so every
 * player of the line is kept, in order. A player `nameOf` doesn't know (no longer signed up) is
 * passed over, and so is a line left with nobody.
 */
export function namesByTask(
  lines: readonly AssignmentLine[],
  nameOf: (entryId: string) => string | null,
): Map<string, string[]> {
  const named = new Map<string, string[]>();
  for (const line of lines) {
    const task = line.task.trim().toLowerCase();
    if (task === '' || named.has(task)) continue;
    const names = line.entryIds
      .map(nameOf)
      .filter((found): found is string => found !== null && found !== '');
    if (names.length > 0) named.set(task, names);
  }
  return named;
}

/** Every sign-up entry an assignment's lines mention (players and target players). */
export const entriesIn = (lines: readonly AssignmentLine[]): string[] => [
  ...new Set(
    lines.flatMap((line) => [
      ...line.entryIds,
      ...(line.target?.kind === 'player' ? [line.target.entryId] : []),
    ]),
  ),
];

/** The task with a capital first letter: lines read "Dispel Curse: …", whoever typed "dispel curse". */
const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What a line says before its players, the same in Discord and in game: its task, then its target
 * ("Heal Tearyn", "Tank Ragnaros Skull"). `targetText` writes a target: a marker's name or code,
 * a player's name or tag ('' to leave a target player out, someone no longer signed up).
 */
export function lineLabel(
  line: AssignmentLine,
  targetText: (target: NonNullable<AssignmentTarget>) => string,
): string {
  const target = line.target ? targetText(line.target) : '';
  return [capitalized(line.task.trim()), target].filter((part) => part !== '').join(' ');
}

/**
 * One line as Discord shows it: "**Dispel Curse:** <@1> <@2>", each player as `personOf` writes
 * them (their user tag). No emojis: a target marker is its name ("Tank Ragnaros Skull"). Players
 * who are no longer signed up (`personOf` gives null) are left out; null when nothing is left.
 */
export function renderLine(
  line: AssignmentLine,
  personOf: (entryId: string) => string | null,
): string | null {
  const players = line.entryIds
    .map(personOf)
    .filter((person): person is string => person !== null)
    .join(' ');
  const label = lineLabel(line, (target) =>
    target.kind === 'marker' ? MARKER_LABELS[target.marker] : (personOf(target.entryId) ?? ''),
  );
  if (label === '') return players === '' ? null : players;
  return players === '' ? `**${label}**` : `**${label}:** ${players}`;
}

/**
 * Every line of an assignment as Discord shows them: the categories as `###` headings, the lines
 * under each as sentences, and the plain lines as they always were.
 *
 * Lines next to each other that share a category and a subject become **one** sentence, in the
 * order they were written: "{diamond} **Baelin** tanked by @a healed by @b." A line with a
 * category but no subject keeps the old shape under the heading; a line with neither is written
 * exactly as before, so nothing that doesn't ask for the new format changes.
 *
 * `markerText` writes a raid marker — the guild's own emoji in Discord, its name where there are
 * none. Players nobody can be found for are left out, and a line left with nobody is dropped.
 */
export function renderLines(
  lines: readonly AssignmentLine[],
  personOf: (entryId: string) => string | null,
  markerText: (marker: Marker) => string,
): string[] {
  const written: string[] = [];
  let heading: string | null = null;
  let sentence: { category: string; subject: string; at: number } | null = null;

  for (const line of lines) {
    const players = line.entryIds
      .map(personOf)
      .filter((person): person is string => person !== null);
    const category = line.category?.trim() ?? '';
    const subject = line.subject?.trim() ?? '';

    if (category === '' && subject === '') {
      sentence = null;
      const plain = renderLine(line, personOf);
      if (plain !== null) written.push(plain);
      continue;
    }
    if (category !== heading) {
      heading = category;
      sentence = null;
      if (category !== '') written.push(`### ${category}:`);
    }
    if (subject === '') {
      sentence = null;
      const plain = renderLine(line, personOf);
      if (plain !== null) written.push(plain);
      continue;
    }
    // Nobody on the line: the sentence it would join still reads, so skip it.
    if (players.length === 0) continue;
    const said = [line.verb?.trim(), players.join(' ')].filter((part) => part).join(' ');
    if (sentence && sentence.category === category && sentence.subject === subject) {
      // Another part of the sentence already written: put it before the full stop.
      written[sentence.at] = `${written[sentence.at].slice(0, -1)} ${said}.`;
      continue;
    }
    const markers = (line.markers ?? (line.target?.kind === 'marker' ? [line.target.marker] : []))
      .map(markerText)
      .filter((text) => text !== '')
      .join('');
    written.push(`- ${markers === '' ? '' : `${markers} `}**${subject}** ${said}.`);
    sentence = { category, subject, at: written.length - 1 };
  }
  return written;
}

/**
 * Lines copied to another event: each player (a sign-up entry of the old event) becomes their
 * entry in the new one (`mapEntry`, null when they aren't signed up there). Players who aren't are
 * dropped, a target player who isn't loses the target, and a line left with nothing is dropped.
 * `dropped` counts the player references that couldn't be carried over.
 */
export function remapLines(
  lines: readonly AssignmentLine[],
  mapEntry: (entryId: string) => string | null,
): { lines: AssignmentLine[]; dropped: number } {
  let dropped = 0;
  const result: AssignmentLine[] = [];
  for (const line of lines) {
    const entryIds: string[] = [];
    for (const id of line.entryIds) {
      const mapped = mapEntry(id);
      if (mapped === null) dropped++;
      else if (!entryIds.includes(mapped)) entryIds.push(mapped);
    }
    let target = line.target;
    if (target?.kind === 'player') {
      const mapped = mapEntry(target.entryId);
      if (mapped === null) dropped++;
      target = mapped === null ? null : { kind: 'player', entryId: mapped };
    }
    if (entryIds.length === 0 && line.task === '' && target === null) continue;
    result.push({
      entryIds,
      task: line.task,
      target,
      ...(line.category === undefined ? {} : { category: line.category }),
      ...(line.subject === undefined ? {} : { subject: line.subject }),
      ...(line.verb === undefined ? {} : { verb: line.verb }),
      ...(line.markers === undefined ? {} : { markers: [...line.markers] }),
      ...(line.marks === undefined ? {} : { marks: line.marks.map((mark) => ({ ...mark })) }),
      ...onlyDiscord(line.discordOnly),
    });
  }
  return { lines: result, dropped };
}
