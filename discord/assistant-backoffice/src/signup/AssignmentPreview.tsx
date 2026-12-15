import { Fragment } from 'react';
import { AssignmentLineView } from './AssignmentLineView';
import { DiscordMarkdown } from './DiscordMarkdown';
import { MARKERS } from './labels';
import { MarkerMark } from './MarkerMark';
import { MARKER_CODES, MAX_CHAT, chatBytes, raidWarnings } from './raidWarning';
import type { Assignment, Entry } from './signupApi';

/** How an assignment is shown: as its Discord message, or as the raid warnings posted in game. */
export type PreviewView = 'discord' | 'game';

type Previewed = Pick<Assignment, 'scope' | 'scopeLabel' | 'title' | 'lines' | 'notes'>;

/**
 * An assignment's heading as Discord shows it: a boss's or raid's name, the title under it in
 * small print; everyone's, its title alone (the API's `assignmentHeading`).
 */
export function AssignmentHeading({ assignment }: { assignment: Previewed }) {
  const label = assignment.scope === 'GLOBAL' ? '' : assignment.scopeLabel.trim();
  return (
    <div className="assignment-heading">
      <h4>{label || assignment.title || 'Title'}</h4>
      {label && <span className="muted">{assignment.title || 'Title'}</span>}
    </div>
  );
}

/**
 * What an assignment says, in Discord (its lines, its notes in Markdown, its images) or in game
 * (its raid warnings, each with how much of the chat's 255 bytes it takes).
 */
export function AssignmentBody({
  assignment,
  entries,
  gameVersion,
  view,
  imageUrls = [],
}: {
  assignment: Previewed;
  entries: Entry[];
  gameVersion: string;
  view: PreviewView;
  imageUrls?: string[];
}) {
  if (view === 'game') {
    const warnings = raidWarnings(assignment, entries);
    if (warnings.length === 0) return <p className="muted">Nothing to post in game.</p>;
    return (
      <ol className="raid-warnings">
        {warnings.map((text, i) => (
          <li key={i}>
            <span className="raid-warning-text">
              <WarningText text={text} gameVersion={gameVersion} />
            </span>
            <span
              className={
                chatBytes(text) > MAX_CHAT
                  ? 'raid-warning-size status-error'
                  : 'raid-warning-size muted'
              }
            >
              {chatBytes(text)}/{MAX_CHAT}
            </span>
          </li>
        ))}
      </ol>
    );
  }
  const lines = assignment.lines.filter(
    (line) => line.entryIds.some((id) => entries.some((e) => e.id === id)) || line.task.trim(),
  );
  const notes = assignment.notes.trim();
  return (
    <>
      {lines.length === 0 && notes === '' ? (
        <p className="muted">No lines yet.</p>
      ) : (
        lines.length > 0 && (
          <ul className="assignment-lines">
            {lines.map((line, i) => (
              <li key={i} className={line.marker ? 'assignment-line-marked' : undefined}>
                <AssignmentLineView line={line} entries={entries} gameVersion={gameVersion} />
              </li>
            ))}
          </ul>
        )
      )}
      {notes !== '' && <DiscordMarkdown text={notes} />}
      {imageUrls.length > 0 && (
        <div className="assignment-images">
          {imageUrls.map((url) => (
            <a key={url} href={url} target="_blank" rel="noreferrer">
              <img src={url} alt="" />
            </a>
          ))}
        </div>
      )}
    </>
  );
}

const CODES = Object.entries(MARKER_CODES).map(([marker, code]) => ({
  code,
  label: MARKERS.find((m) => m.marker === marker)?.label ?? marker,
}));

/** A raid warning's text with its marker codes ({skull}) drawn as the markers, as the game does. */
function WarningText({ text, gameVersion }: { text: string; gameVersion: string }) {
  const parts = text.split(/(\{[a-z]+\})/);
  return (
    <>
      {parts.map((part, i) => {
        const marker = CODES.find((c) => c.code === part);
        return marker ? (
          <MarkerMark key={i} gameVersion={gameVersion} label={marker.label} />
        ) : (
          <Fragment key={i}>{part}</Fragment>
        );
      })}
    </>
  );
}
