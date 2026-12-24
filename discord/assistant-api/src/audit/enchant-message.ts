import type { CharacterEnchantAuditDto } from './enchant-audit.service';

/** Discord's limit for one message. */
export const MAX_MESSAGE = 2000;

/** What the audit is called wherever it is written out. */
const TITLE = '# Enchant audit';

/**
 * The bands the report groups people into. Worst first, because the point of posting it is to see
 * who needs a nudge. The same bands the backoffice's Audit tab colours its rows by.
 */
const BANDS: { upTo: number; heading: string }[] = [
  { upTo: 0, heading: 'Nothing enchanted' },
  { upTo: 39, heading: 'Under half' },
  { upTo: 79, heading: 'Over half' },
  { upTo: 100, heading: 'Well kitted' },
];

/** The figures the report needs about a guild; `GuildEnchantAuditDto` has all of them. */
export interface EnchantAuditSummary {
  takenAt: string;
  characters: CharacterEnchantAuditDto[];
  points: number;
  max: number;
  percent: number;
  unknown: number;
}

/** "Shivan Darkwhisp — 82% (3 bare)"; the bare count is left off when there is nothing bare. */
function line(entry: CharacterEnchantAuditDto): string {
  const score = entry.score!;
  const bare = score.slots.filter((slot) => slot.verdict === 'bare').length;
  const name = `${entry.firstName} ${entry.lastName}`.trim();
  return `- ${name} — ${score.percent}%${bare > 0 ? ` (${bare} bare)` : ''}`;
}

/** "23 December 2026 at 16:07 UTC": when the armory was read, said plainly. */
const checkedAt = (takenAt: string): string => {
  const at = new Date(takenAt);
  const day = at.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const time = at.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  return `${day} at ${time} UTC`;
};

/**
 * The lines of the report, in order: what it is, when it was checked, the roster's own figures,
 * then a group per band worst first, and a note on how it is scored.
 *
 * `auditUrl` links to the Audit tab; left out, no link is written.
 *
 * Deliberately plain Discord: no `-#` small text and no `<t:…>` timestamp, though the professions
 * post uses both. The backoffice's preview draws a message with `DiscordMarkdown`, which knows
 * neither, so using them would show the reader a literal "-#" and "<t:…:R>" in the very preview
 * that is meant to be what Discord will show. The date is written out instead.
 */
export function enchantAuditLines(audit: EnchantAuditSummary, auditUrl?: string): string[] {
  const scored = audit.characters.filter((entry) => entry.score && entry.score.counted > 0);
  const lines: string[] = [TITLE];
  lines.push(`*Checked ${checkedAt(audit.takenAt)}*`);

  if (scored.length === 0) {
    lines.push('Nobody on the roster is in the armory yet, so there is nothing to score.');
    return lines;
  }

  const spotless = scored.filter((entry) =>
    entry.score!.slots.every((slot) => slot.verdict !== 'bare'),
  ).length;
  lines.push(
    `The roster is at **${audit.percent}%** of its enchant points (${audit.points} of ${audit.max}). ` +
      `${spotless} of ${scored.length} characters have every slot enchanted.`,
  );

  let from = -1;
  for (const band of BANDS) {
    const inBand = scored.filter(
      (entry) => entry.score!.percent > from && entry.score!.percent <= band.upTo,
    );
    from = band.upTo;
    if (inBand.length === 0) continue;
    lines.push('', `**${band.heading} — ${inBand.length}**`);
    for (const entry of inBand) lines.push(line(entry));
  }

  if (audit.unknown > 0) {
    lines.push(
      '',
      `${audit.unknown} character${audit.unknown === 1 ? ' is' : 's are'} not in the armory and could not be scored.`,
    );
  }
  lines.push(
    '',
    '*An enchanted slot is a point and a good enchant two. Head, neck and legs count any enchant; ' +
      'shoulder and the ranged slot are not counted.*' +
      (auditUrl ? ` [Open the audit](<${auditUrl}>)` : ''),
  );
  return lines;
}

/**
 * The report as Discord messages, split at line ends so a character's line is never cut in half,
 * the way the professions post splits its list. A single line longer than a message would be its
 * own message; none of these lines can be, since the longest is one character's name and score.
 */
export function enchantAuditMessages(audit: EnchantAuditSummary, auditUrl?: string): string[] {
  const messages: string[] = [];
  let current = '';
  for (const line of enchantAuditLines(audit, auditUrl)) {
    const next = current ? `${current}\n${line}` : line;
    if (next.length <= MAX_MESSAGE) {
      current = next;
      continue;
    }
    if (current) messages.push(current);
    current = line.length <= MAX_MESSAGE ? line : line.slice(0, MAX_MESSAGE);
  }
  // A blank line at the end of a message would be trailing whitespace Discord keeps.
  if (current.trim()) messages.push(current.replace(/\n+$/, ''));
  return messages;
}
