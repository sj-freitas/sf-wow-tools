import { useEffect, useState } from 'react';
import { fetchAttributes, type ChannelUse } from '../api';
import { channelKey, splitChannelKey } from '../channelKey';
import { ChannelSelect } from '../ChannelSelect';
import { Help } from '../Help';
import { InlineSpinner } from '../Loading';
import { FormStatus } from '../OneLine';
import { Select } from '../Select';
import { showToast } from '../toast';
import type { Guild, GuildAttribute, ServerChannels } from '../types';
import { useChannels } from '../useChannels';
import {
  saveApplicationSettings,
  type ApplicationSettings,
  type ChannelTarget,
} from './applicationsApi';

const keyOf = (channel: ChannelTarget | null): string =>
  channel ? channelKey(channel.serverId, channel.channelId) : '';
const targetOf = (key: string): ChannelTarget | null => (key ? splitChannelKey(key) : null);

/** Where applications are posted, and the tags they give. Officers. */
export function ApplicationSettingsCard({
  guild,
  settings,
  onSaved,
}: {
  guild: Guild;
  settings: ApplicationSettings;
  onSaved: () => void;
}) {
  const { channels: forums } = useChannels(guild.id, 'forum');
  const { channels } = useChannels(guild.id);
  const [attributes, setAttributes] = useState<GuildAttribute[]>([]);
  const [publicChannel, setPublicChannel] = useState(keyOf(settings.publicChannel));
  const [privateChannel, setPrivateChannel] = useState(keyOf(settings.privateChannel));
  const [applicantId, setApplicantId] = useState(settings.applicantAttributeId ?? '');
  const [rejectedId, setRejectedId] = useState(settings.rejectedAttributeId ?? '');
  const [saving, setSaving] = useState(false);
  // A failed save: one line kept under the button. A saved one is a note.
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchAttributes(guild.id)
      .then(setAttributes)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [guild.id]);

  const save = () => {
    setSaving(true);
    setError(null);
    saveApplicationSettings(guild.id, {
      publicChannel: targetOf(publicChannel),
      privateChannel: targetOf(privateChannel),
      applicantAttributeId: applicantId || null,
      rejectedAttributeId: rejectedId || null,
    })
      .then(() => {
        showToast('Application settings saved', 3000);
        onSaved();
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setSaving(false));
  };

  return (
    <details
      className="task-card application-settings"
      open={!settings.publicChannel && !settings.privateChannel}
    >
      <summary>
        <strong>Application settings</strong>
      </summary>
      <div className="form-grid">
        <ChannelField
          label="Public applications"
          help="A forum channel: each application is a post in it, where players can comment. The bot needs to create and manage posts there."
          guildId={guild.id}
          use="application-forum"
          groups={forums}
          value={publicChannel}
          onChange={setPublicChannel}
        />
        <ChannelField
          label="Private applications"
          help="A text channel only Officers can see: each application is a message in it with its own thread. The bot needs to send messages, and to create and manage threads there."
          guildId={guild.id}
          use="application"
          groups={channels}
          value={privateChannel}
          onChange={setPrivateChannel}
        />
        <TagField
          label="Applicant tag"
          help="The character has it while its application is open. Make one with Attributes on the roster; a hidden one keeps applicants out of the roster until it is picked there."
          attributes={attributes}
          value={applicantId}
          onChange={setApplicantId}
        />
        <TagField
          label="Rejected tag"
          help="The character gets it when its application is rejected, and stays on the roster."
          attributes={attributes}
          value={rejectedId}
          onChange={setRejectedId}
        />
      </div>
      <div className="form-actions">
        <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>
          {saving ? <InlineSpinner label="Saving…" /> : 'Save settings'}
        </button>
      </div>
      <FormStatus error={error} />
    </details>
  );
}

function ChannelField({
  label,
  help,
  guildId,
  use,
  groups,
  value,
  onChange,
}: {
  label: string;
  help: string;
  guildId: string;
  use: ChannelUse;
  groups: ServerChannels[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span className="field-label">
        {label}
        <Help>{help}</Help>
      </span>
      <div className="application-channel">
        <ChannelSelect groups={groups} value={value} onChange={onChange} check={{ guildId, use }} />
        {/* Always there, usable once a channel is picked: picking one moves nothing. */}
        <button
          type="button"
          className="btn"
          disabled={value === ''}
          onClick={() => onChange('')}
          aria-label={`Clear: ${label}`}
        >
          Clear
        </button>
      </div>
    </div>
  );
}

function TagField({
  label,
  help,
  attributes,
  value,
  onChange,
}: {
  label: string;
  help: string;
  attributes: GuildAttribute[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span className="field-label">
        {label}
        <Help>{help}</Help>
      </span>
      <Select value={value} onChange={onChange}>
        <option value="">None</option>
        {attributes.map((attribute) => (
          <option key={attribute.id} value={attribute.id}>
            {attribute.name}
            {attribute.hidden ? ' (hidden)' : ''}
          </option>
        ))}
      </Select>
    </label>
  );
}
