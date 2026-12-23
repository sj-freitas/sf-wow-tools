import { useState } from 'react';
import { ChannelSelect } from '../ChannelSelect';
import { splitChannelKey } from '../channelKey';
import { DiscordMarkdown, type MentionNames } from '../DiscordMarkdown';
import { Drawer } from '../Drawer';
import { ExternalIcon } from '../Icons';
import { InlineSpinner } from '../Loading';
import { showToast } from '../toast';
import { useChannels } from '../useChannels';
import { useConfirm } from '../useConfirm';
import { postEnchantAudit } from './auditApi';

/** The report mentions nobody, so there are no ids to put names to. */
const NO_MENTIONS: MentionNames = { users: new Map(), roles: new Map(), channels: new Map() };

/** Discord's limit for one message, the same one the API splits the report at. */
const MAX_MESSAGE = 2000;

/**
 * The enchant audit as it would read in Discord: one block per message, drawn the way the post
 * editor draws a post, with a Copy button each.
 *
 * It can also post the report to a channel of the guild. That always means someone pressing **Post
 * to Discord** and confirming it here — nothing posts the report on a schedule, and opening this
 * drawer or reading the report sends nothing. The messages cannot be taken back from Discord, so
 * the confirmation names the channel and how many messages it will put there.
 */
export function DiscordPreviewDrawer({
  guildId,
  message,
  onClose,
}: {
  guildId: string;
  message: string[];
  onClose: () => void;
}) {
  const { channels } = useChannels(guildId);
  const [where, setWhere] = useState('');
  const [posting, setPosting] = useState(false);
  const [posted, setPosted] = useState<string[] | null>(null);
  const { confirm, dialog } = useConfirm();

  const copy = (text: string, what: string) =>
    navigator.clipboard
      .writeText(text)
      .then(() => showToast(`Copied ${what}: paste it into the officers’ channel`))
      .catch(() => showToast('Couldn’t copy: select the text and copy it instead'));

  const channelName = (key: string): string => {
    const { serverId, channelId } = splitChannelKey(key);
    for (const group of channels) {
      const found = group.channels.find((channel) => channel.id === channelId);
      if (group.serverId === serverId && found) return `#${found.name}`;
    }
    return 'the channel';
  };

  const post = async () => {
    const { serverId, channelId } = splitChannelKey(where);
    if (!serverId || !channelId) return;
    const ok = await confirm({
      title: 'Post the enchant audit?',
      message:
        `${message.length === 1 ? 'One message' : `${message.length} messages`} will be posted to ` +
        `${channelName(where)}, naming everyone on the roster and their score. ` +
        'Guild Assistant cannot take a message back once Discord has it.',
      confirmLabel: 'Post it',
    });
    if (!ok) return;
    setPosting(true);
    try {
      const result = await postEnchantAudit(guildId, { serverId, channelId });
      setPosted(result.urls);
      showToast(`Posted to ${channelName(where)}`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    } finally {
      setPosting(false);
    }
  };

  return (
    <Drawer title="Preview for Discord" onClose={onClose}>
      <p className="audit-preview-intro">
        How the report would read in a channel. Post it straight to a channel, or copy it and paste
        it yourself. It covers the whole roster bar the characters a hidden attribute keeps out
        (&ldquo;PuG&rdquo;, &ldquo;Alt&rdquo;), whatever the page is filtered to.
      </p>

      {message.length > 0 ? (
        <section className="audit-post audit-post-top">
          <h3 className="audit-post-title">Post it to a channel</h3>
          <ChannelSelect
            groups={channels}
            value={where}
            onChange={setWhere}
            disabled={posting}
            check={{ guildId, use: 'post' }}
          />
          <button
            type="button"
            className="btn btn-primary audit-post-button"
            disabled={!where || posting}
            onClick={() => void post()}
          >
            {posting ? <InlineSpinner label="Posting…" /> : 'Post to Discord'}
          </button>
          {/* Shown under the button, where appearing pushes only the preview below it. */}
          {posted ? (
            <p className="audit-posted">
              {posted.map((url, index) => (
                <a key={url} href={url} target="_blank" rel="noreferrer">
                  <ExternalIcon />
                  {posted.length > 1 ? `Message ${index + 1} in Discord` : 'See it in Discord'}
                </a>
              ))}
            </p>
          ) : null}
        </section>
      ) : null}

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
          className="btn audit-preview-all"
          onClick={() => copy(message.join('\n\n'), 'all the messages')}
        >
          Copy all {message.length} messages
        </button>
      ) : null}

      {dialog}
    </Drawer>
  );
}
