import { Fragment, useState } from 'react';
import { Lightbox } from '../Lightbox';
import { AssignmentLineView, AssignmentSentence } from './AssignmentLineView';
import { groupLines } from './assignmentLines';
import { DiscordMarkdown } from './DiscordMarkdown';
import { MARKERS } from './labels';
import { MarkerMark } from './MarkerMark';
import { MARKER_CODES, MAX_CHAT, chatBytes, raidWarnings } from './raidWarning';
import type { Assignment, Entry } from './signupApi';

/** How an assignment is shown: as its Discord message, or as the raid warnings posted in game. */
export type PreviewView = 'discord' | 'game';

type Previewed = Pick<Assignment, 'scope' | 'scopeLabel' | 'title' | 'marker' | 'lines' | 'notes'>;

/**
 * An assignment's heading as Discord shows it: a boss's or raid's name; everyone's, its title (the
 * API's `assignmentHeading`).
 */
export function AssignmentHeading({ assignment }: { assignment: Previewed }) {
  const label = assignment.scope === 'GLOBAL' ? '' : assignment.scopeLabel.trim();
  return (
    <div className="assignment-heading">
      <h4>{label || assignment.title || 'Title'}</h4>
    </div>
  );
}

/**
 * What an assignment says, in Discord (its lines with the players tagged, its notes in Markdown,
 * its images) or in game (its raid warnings, each with how much of the chat's 255 it takes, in
 * bytes and in characters).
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
  // The picture being shown large, if any. A hook, so it is declared before the game view returns.
  const [shown, setShown] = useState<string | null>(null);
  if (view === 'game') {
    const warnings = raidWarnings(assignment, entries);
    // Lines Autosort marked for Discord alone: say so, or they look as though they went missing.
    const held = assignment.lines.filter((line) => line.discordOnly).length;
    const heldNote = held > 0 && (
      <p className="muted">
        {held === 1 ? 'One line is' : `${held} lines are`} shown in Discord only.
      </p>
    );
    if (warnings.length === 0) {
      return (
        <>
          <p className="muted">Nothing to post in game.</p>
          {heldNote}
        </>
      );
    }
    return (
      <>
        <ol className="raid-warnings">
          {warnings.map((text, i) => (
            <li key={i}>
              <span className="raid-warning-text">
                <WarningText text={text} gameVersion={gameVersion} />
              </span>
              <WarningSize text={text} />
            </li>
          ))}
        </ol>
        {heldNote}
      </>
    );
  }
  const lines = assignment.lines.filter(
    (line) => line.entryIds.some((id) => entries.some((e) => e.id === id)) || line.task.trim(),
  );
  const notes = assignment.notes.trim();
  // The same grouping the API posts: categories as headings, sentences under them.
  const groups = groupLines(lines);
  return (
    <>
      {lines.length === 0 && notes === '' ? (
        <p className="muted">No lines yet.</p>
      ) : (
        lines.length > 0 && (
          <ul className="assignment-lines">
            {groups.map((group, i) =>
              group.kind === 'heading' ? (
                <li key={i} className="assignment-lines-heading">
                  {group.text}
                </li>
              ) : (
                <li key={i}>
                  {group.kind === 'sentence' ? (
                    <AssignmentSentence group={group} entries={entries} gameVersion={gameVersion} />
                  ) : (
                    <AssignmentLineView line={group.line} entries={entries} />
                  )}
                </li>
              ),
            )}
          </ul>
        )
      )}
      {notes !== '' && <DiscordMarkdown text={notes} />}
      {imageUrls.length > 0 && (
        <div className="assignment-images">
          {imageUrls.map((url) => (
            <button
              key={url}
              type="button"
              className="assignment-image"
              title="Show it larger"
              aria-label="Show the picture larger"
              onClick={() => setShown(url)}
            >
              <img src={url} alt="" />
            </button>
          ))}
        </div>
      )}
      {shown !== null && <Lightbox src={shown} onClose={() => setShown(null)} />}
    </>
  );
}

/**
 * How much of the chat's 255 a warning takes: in characters, and in bytes when they differ ("Mírel"
 * is 5 characters, 6 bytes). Packed by bytes, the stricter: which one the game cuts at is to be seen.
 */
function WarningSize({ text }: { text: string }) {
  const bytes = chatBytes(text);
  const characters = [...text].length;
  return (
    <span
      className={bytes > MAX_CHAT ? 'raid-warning-size status-error' : 'raid-warning-size muted'}
    >
      {characters}/{MAX_CHAT}
      {bytes !== characters && ` (${bytes} bytes)`}
    </span>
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
