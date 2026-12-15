import { useState } from 'react';
import { ArrowDownIcon, ArrowUpIcon } from '../Icons';
import { InlineSpinner } from '../Loading';
import { showToast } from '../toast';
import type { Guild } from '../types';
import { useConfirm } from '../useConfirm';
import { AssignmentEditor } from './AssignmentEditor';
import { AssignmentBody, AssignmentHeading, type PreviewView } from './AssignmentPreview';
import { CopyAssignmentsDrawer } from './CopyAssignmentsDrawer';
import { errorText } from './labels';
import {
  assignmentImageUrl,
  deleteAssignment,
  postAssignments,
  removeAssignmentPosts,
  reorderAssignments,
  type Assignment,
  type SignupEvent,
} from './signupApi';

/** What the page says above the assignments, for each view. */
const VIEW_HINTS: Record<PreviewView, string> = {
  discord:
    'Each assignment is its own message in the event’s channel. While they are posted, saving one edits its message.',
  game: 'In game, Raid Sort posts each assignment as these raid warnings (Export for addon in the setup). Each holds 255 bytes, the marker codes included.',
};

/**
 * The event's assignments, in the order they are posted (everyone's, then per raid, then per
 * boss), as their Discord messages or as the raid warnings Raid Sort posts in game. Everyone sees
 * them; organisers write, order, post and remove them.
 */
export function AssignmentsTab({
  guild,
  event,
  onChanged,
}: {
  guild: Guild;
  event: SignupEvent;
  onChanged: () => Promise<unknown>;
}) {
  const organize = event.permissions.canOrganize;
  const [editing, setEditing] = useState<Assignment | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [copying, setCopying] = useState(false);
  const [view, setView] = useState<PreviewView>('discord');
  const { confirm, dialog } = useConfirm();
  const assignments = event.assignments;
  const posted = assignments.filter((a) => a.postUrl).length;

  const run = (action: () => Promise<unknown>) => {
    setBusy(true);
    // A failure is a note over the page: a line above the assignments would push them down.
    action()
      .then(onChanged)
      .catch((err: unknown) => showToast(errorText(err), 8000))
      .finally(() => setBusy(false));
  };

  /** Swaps with the neighbour of the same kind (the order across kinds is fixed). */
  const move = (index: number, direction: -1 | 1) => {
    const ids = assignments.map((a) => a.id);
    let other = index + direction;
    while (other >= 0 && other < assignments.length) {
      if (assignments[other].scope === assignments[index].scope) break;
      other += direction;
    }
    if (other < 0 || other >= assignments.length) return;
    [ids[index], ids[other]] = [ids[other], ids[index]];
    run(() => reorderAssignments(guild.id, event.id, ids));
  };

  return (
    <div className="tasks">
      {dialog}
      <div className="tasks-head">
        <div className="assignment-view">
          <div className="signup-segments" role="tablist" aria-label="Show the assignments">
            {(
              [
                ['discord', 'Discord'],
                ['game', 'In game'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={view === value}
                onClick={() => setView(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="muted">{VIEW_HINTS[view]}</span>
        </div>
        {organize && (
          <div className="settings-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => setEditing('new')}
              disabled={editing !== null}
            >
              + Assignment
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setCopying(true)}
              disabled={editing !== null}
            >
              Copy from another event
            </button>
            {posted < assignments.length && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy || event.publishAt !== null}
                title={event.publishAt ? 'The event isn’t posted yet: post it first.' : undefined}
                onClick={() => run(() => postAssignments(guild.id, event.id))}
              >
                {busy ? (
                  <InlineSpinner label="Posting…" />
                ) : posted === 0 ? (
                  'Post to Discord'
                ) : (
                  `Post the ${assignments.length - posted} not posted`
                )}
              </button>
            )}
            {posted > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={busy}
                onClick={() =>
                  void confirm({
                    title: 'Remove the assignments from Discord?',
                    message:
                      'Every assignment message is deleted. The assignments stay here and can be posted again.',
                    confirmLabel: 'Remove messages',
                    danger: true,
                  }).then((ok) => ok && run(() => removeAssignmentPosts(guild.id, event.id)))
                }
              >
                Remove from Discord
              </button>
            )}
          </div>
        )}
      </div>
      {copying && (
        <CopyAssignmentsDrawer
          guild={guild}
          event={event}
          onClose={() => setCopying(false)}
          onCopied={(message) => {
            showToast(message, 6000);
            void onChanged();
          }}
        />
      )}

      {editing === 'new' && (
        <AssignmentEditor
          guild={guild}
          event={event}
          assignment={null}
          onDone={(saved) => {
            setEditing(null);
            if (saved) void onChanged();
          }}
        />
      )}

      {assignments.length === 0
        ? editing === null && (
            <p className="empty">
              No assignments yet.
              {organize && ' Give some of the signed-up players a task: heal someone, tank a mark…'}
            </p>
          )
        : assignments.map((assignment, index) =>
            editing !== 'new' && editing?.id === assignment.id ? (
              <AssignmentEditor
                key={assignment.id}
                guild={guild}
                event={event}
                assignment={assignment}
                onDone={(saved) => {
                  setEditing(null);
                  if (saved) void onChanged();
                }}
              />
            ) : (
              <article key={assignment.id} className="task-card assignment-card">
                <div className="assignment-head">
                  <AssignmentHeading assignment={assignment} />
                  {assignment.postUrl ? (
                    <a
                      className="badge badge-live"
                      href={assignment.postUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Posted
                    </a>
                  ) : (
                    <span className="badge">Not posted</span>
                  )}
                </div>
                <AssignmentBody
                  assignment={assignment}
                  entries={event.entries}
                  gameVersion={guild.gameVersion}
                  view={view}
                  imageUrls={assignment.imageIds.map((id) =>
                    assignmentImageUrl(guild.id, event.id, id),
                  )}
                />
                {organize && (
                  <div className="settings-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={editing !== null}
                      onClick={() => setEditing(assignment)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      title="Move up"
                      aria-label="Move up"
                      disabled={busy}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUpIcon />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      title="Move down"
                      aria-label="Move down"
                      disabled={busy}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDownIcon />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      disabled={busy}
                      onClick={() =>
                        void confirm({
                          title: `Delete “${assignment.title}”?`,
                          message: assignment.postUrl
                            ? 'The assignment and its message in Discord are deleted.'
                            : 'The assignment is deleted.',
                          confirmLabel: 'Delete',
                          danger: true,
                        }).then(
                          (ok) =>
                            ok && run(() => deleteAssignment(guild.id, event.id, assignment.id)),
                        )
                      }
                    >
                      Delete
                    </button>
                  </div>
                )}
              </article>
            ),
          )}
    </div>
  );
}
