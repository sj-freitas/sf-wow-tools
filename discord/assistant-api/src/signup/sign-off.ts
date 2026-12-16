import type { Role, SignupStatus } from '@prisma/client';
import type { AssignmentLine } from './assignment-lines';

/**
 * When someone in the raid signs off after Autosort wrote the assignments (Sérgio, 2026-12-16:
 * "if someone signs off, and the assignments are already done, can you automatically redo
 * assignments and update the discord posts if they were already out? You can pull someone from
 * the bench if they were assigned to a critical role"). The service is
 * `signup-sign-off.service.ts`; these are its rules, kept pure for the tests.
 */

/** Whether someone has a job in these assignments: named on a line, or its target. */
export function hasJob(entryId: string, assignments: readonly { lines: AssignmentLine[] }[]) {
  return assignments.some((assignment) =>
    assignment.lines.some(
      (line) =>
        line.entryIds.includes(entryId) ||
        (line.target?.kind === 'player' && line.target.entryId === entryId),
    ),
  );
}

/**
 * A 32-bit FNV-1a hash: an event's own pseudo-random order of its sign-ups, the same as the
 * backoffice's Autosort (`raidComposition.ts`, `seededRank`), so both pick alike.
 */
export function seededRank(seed: string, id: string): number {
  let hash = 0x811c9dc5;
  for (const char of `${seed}:${id}`) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export interface BenchEntry {
  id: string;
  discordUserId: string;
  status: SignupStatus;
  role: Role | null;
  characterClass: string | null;
  /** Null on the bench; past the raid's groups, standing by. */
  groupNumber: number | null;
}

/**
 * Who takes the place of someone who signed off with a job: someone on the bench (no group, or a
 * group past the raid's, standing by) who signed up as the same role, so the raid keeps its
 * tanks, healers and DPS. Of those, the same class first, as they can take over the jobs (mine:
 * the jobs are per class); then as Autosort picks (the raid-composition skill): Officers, then
 * Available or Late before Tentative, then the event's own pseudo-random order (`seed`, its id).
 * Null when nobody on the bench plays that role: the jobs then go to those already in the raid.
 */
export function pickStandIn(
  leaver: { id: string; role: Role | null; characterClass: string | null },
  entries: readonly BenchEntry[],
  raidGroups: number,
  officers: ReadonlySet<string>,
  seed: string,
): BenchEntry | null {
  if (leaver.role === null) return null;
  const rank = (entry: BenchEntry): number[] => [
    entry.characterClass === leaver.characterClass ? 0 : 1,
    officers.has(entry.discordUserId) ? 0 : 1,
    entry.status === 'TENTATIVE' ? 1 : 0,
    seededRank(seed, entry.id),
  ];
  const byRank = (a: BenchEntry, b: BenchEntry) => {
    const [ra, rb] = [rank(a), rank(b)];
    const i = ra.findIndex((value, k) => value !== rb[k]);
    return i === -1 ? 0 : ra[i] - rb[i];
  };
  const bench = entries
    .filter(
      (entry) =>
        entry.id !== leaver.id &&
        entry.status !== 'ABSENT' &&
        entry.role === leaver.role &&
        (entry.groupNumber === null || entry.groupNumber > raidGroups),
    )
    .sort(byRank);
  return bench[0] ?? null;
}
