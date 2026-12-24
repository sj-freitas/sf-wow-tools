import { Fragment } from 'react';
import { MARKERS } from './labels';
import { MarkerMark } from './MarkerMark';
import type { LineGroup } from './assignmentLines';
import type { AssignmentLine, Entry } from './signupApi';

/** A player tagged in Discord: "@name", as Discord shows a mention. */
function Mention({ entry }: { entry: Entry }) {
  return <span className="discord-mention">@{entry.discordName}</span>;
}

/**
 * A sentence the way Discord shows it since 2026-12-21: the raid markers, the subject in bold,
 * then each part's verb and its players — "{diamond} **Baelin** tanked by @a healed by @b." The
 * markers are the site's own icons here, the guild's emojis in Discord.
 */
export function AssignmentSentence({
  group,
  entries,
  gameVersion,
}: {
  group: Extract<LineGroup, { kind: 'sentence' }>;
  entries: Entry[];
  gameVersion: string;
}) {
  const find = (id: string) => entries.find((e) => e.id === id) ?? null;
  const said = group.parts
    .map((part) => ({
      verb: part.verb,
      players: part.line.entryIds.map(find).filter((e): e is Entry => e !== null),
    }))
    .filter((part) => part.players.length > 0);
  return (
    <>
      {group.markers.length > 0 && (
        <span className="assignment-line-markers">
          {group.markers.map((marker) => (
            <MarkerMark
              key={marker}
              gameVersion={gameVersion}
              label={MARKERS.find((m) => m.marker === marker)?.label ?? marker}
            />
          ))}
        </span>
      )}
      <strong className="assignment-line-task">{group.subject}</strong>
      <span className="assignment-sentence-said">
        {said.map((part, p) => (
          <Fragment key={p}>
            {part.verb !== '' && ` ${part.verb}`}
            {part.players.map((entry) => (
              <Fragment key={entry.id}>
                {' '}
                <Mention entry={entry} />
              </Fragment>
            ))}
          </Fragment>
        ))}
        {said.length > 0 && '.'}
      </span>
    </>
  );
}

/**
 * One assignment line the way Discord shows it (the API's `renderLine`): the job in bold, a
 * target after it (a raid marker by name, or another player tagged), then the players tagged.
 * "**Dispel Curse:** @Dat @Kumen".
 */
export function AssignmentLineView({ line, entries }: { line: AssignmentLine; entries: Entry[] }) {
  const find = (id: string) => entries.find((e) => e.id === id) ?? null;
  const players = line.entryIds.map(find).filter((e): e is Entry => e !== null);
  const target = line.target;
  const targetPlayer = target?.kind === 'player' ? find(target.entryId) : null;
  const task = line.task.trim();
  const markerName =
    target?.kind === 'marker'
      ? (MARKERS.find((m) => m.marker === target.marker)?.label ?? target.marker)
      : '';
  const hasLabel = task !== '' || markerName !== '' || targetPlayer !== null;
  // In a sentence on a wide screen (as in Discord); on a phone signup.css lays the parts out as a
  // card: the job on top, the players under it.
  return (
    <>
      {hasLabel && (
        <strong className="assignment-line-task">
          {[task.charAt(0).toUpperCase() + task.slice(1), markerName]
            .filter((p) => p !== '')
            .join(' ')}
          {targetPlayer && (
            <>
              {task !== '' || markerName !== '' ? ' ' : ''}
              <Mention entry={targetPlayer} />
            </>
          )}
          {players.length > 0 && ':'}
        </strong>
      )}
      {players.length > 0 && (
        <span className="assignment-line-players">
          {players.map((entry, i) => (
            <Fragment key={entry.id}>
              {(i > 0 || hasLabel) && ' '}
              <Mention entry={entry} />
            </Fragment>
          ))}
        </span>
      )}
    </>
  );
}
