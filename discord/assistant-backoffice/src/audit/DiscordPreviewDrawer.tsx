import { DiscordMarkdown, type MentionNames } from '../DiscordMarkdown';
import { Drawer } from '../Drawer';
import { showToast } from '../toast';

/** The report mentions nobody, so there are no ids to put names to. */
const NO_MENTIONS: MentionNames = { users: new Map(), roles: new Map(), channels: new Map() };

/** Discord's limit for one message, the same one the API splits the report at. */
const MAX_MESSAGE = 2000;

/**
 * The enchant audit as it would read in Discord: one block per message, drawn the way the post
 * editor draws a post. **Nothing is posted from here** — this is a preview and a Copy button, so
 * an Officer can put the report in a channel themselves; posting it from Guild Assistant is a
 * separate step that does not exist yet.
 */
export function DiscordPreviewDrawer({
  message,
  onClose,
}: {
  message: string[];
  onClose: () => void;
}) {
  const copy = (text: string, what: string) =>
    navigator.clipboard
      .writeText(text)
      .then(() => showToast(`Copied ${what}: paste it into the officers’ channel`))
      .catch(() => showToast('Couldn’t copy: select the text and copy it instead'));

  return (
    <Drawer title="Preview for Discord" onClose={onClose}>
      <p className="audit-preview-intro">
        How the report would read in a channel. Nothing is posted from here: copy it and paste it
        where the officers should see it.
      </p>
      {message.length === 0 ? (
        <p className="muted">There is nothing to report yet.</p>
      ) : (
        message.map((part, index) => (
          <section className="audit-preview-part" key={index}>
            <header className="audit-preview-head">
              <span className="muted">
                {message.length > 1 ? `Message ${index + 1} of ${message.length} · ` : ''}
                {part.length} of {MAX_MESSAGE} characters
              </span>
              <button
                type="button"
                className="btn btn-small"
                onClick={() =>
                  copy(part, message.length > 1 ? `message ${index + 1}` : 'the report')
                }
              >
                Copy
              </button>
            </header>
            <div className="audit-preview-body">
              <DiscordMarkdown text={part} names={NO_MENTIONS} />
            </div>
          </section>
        ))
      )}
      {message.length > 1 ? (
        <button
          type="button"
          className="btn btn-primary audit-preview-all"
          onClick={() => copy(message.join('\n\n'), 'all the messages')}
        >
          Copy all {message.length} messages
        </button>
      ) : null}
    </Drawer>
  );
}
