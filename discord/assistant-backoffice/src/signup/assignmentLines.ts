import type { AssignmentLine, Marker } from './signupApi';

/**
 * How an assignment's lines read in Discord, grouped the way the API groups them
 * (`assignment-lines.ts`'s `renderLines`): categories as headings, and lines next to each other
 * that share a category and a subject as **one sentence** — "{diamond} **Baelin** tanked by @a
 * healed by @b." A line with neither reads as it always did.
 *
 * The preview and Discord have to agree, so this follows the same rules; only the drawing
 * differs (the site shows a marker as its own icon, Discord as the guild's emoji).
 */
export type LinePart = { verb: string; line: AssignmentLine };

export type LineGroup =
  | { kind: 'heading'; text: string }
  | { kind: 'sentence'; markers: Marker[]; subject: string; parts: LinePart[] }
  | { kind: 'plain'; line: AssignmentLine };

export function groupLines(lines: readonly AssignmentLine[]): LineGroup[] {
  const groups: LineGroup[] = [];
  let heading: string | null = null;
  let sentence: { category: string; subject: string; at: number } | null = null;

  for (const line of lines) {
    const category = line.category?.trim() ?? '';
    const subject = line.subject?.trim() ?? '';
    if (category === '' && subject === '') {
      sentence = null;
      groups.push({ kind: 'plain', line });
      continue;
    }
    if (category !== heading) {
      heading = category;
      sentence = null;
      if (category !== '') groups.push({ kind: 'heading', text: category });
    }
    if (subject === '') {
      sentence = null;
      groups.push({ kind: 'plain', line });
      continue;
    }
    const part = { verb: line.verb?.trim() ?? '', line };
    const open = sentence ? groups[sentence.at] : null;
    if (
      sentence &&
      open?.kind === 'sentence' &&
      sentence.category === category &&
      sentence.subject === subject
    ) {
      open.parts.push(part);
      continue;
    }
    groups.push({
      kind: 'sentence',
      markers: line.markers ?? (line.target?.kind === 'marker' ? [line.target.marker] : []),
      subject,
      parts: [part],
    });
    sentence = { category, subject, at: groups.length - 1 };
  }
  return groups;
}
