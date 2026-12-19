import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { channelKey, splitChannelKey } from '../channelKey';
import { ChannelSelect } from '../ChannelSelect';
import { guildPath } from '../guildPath';
import { Help } from '../Help';
import { InlineSpinner, Spinner } from '../Loading';
import { FormStatus } from '../OneLine';
import type { Guild } from '../types';
import { useChannels } from '../useChannels';
import { TimezoneField } from '../TimezoneField';
import { fetchAttributes } from '../api';
import type { GuildAttribute } from '../types';
import {
  EventCriteriaFields,
  RaidSizeField,
  EventTextFields,
  type CriteriaValue,
  type EventText,
} from './EventFields';
import { errorText } from './labels';
import { LootField } from './LootField';
import { useLoot } from './useLoot';
import {
  createEvent,
  fetchEvent,
  fetchSignupSettings,
  updateEvent,
  type EventLoot,
  type SignupSettings,
  type RaidSize,
} from './signupApi';

/**
 * `/signup/create`, and editing an event inside its page (`EventPage`, with `eventId` and
 * `onSaved`): there it is always open, and Save is enabled once something changed. The channel is
 * only chosen when creating.
 */
export function EventFormPage({
  guild,
  serverTimezone,
  eventId: editedId,
  onSaved,
  actions,
}: {
  guild: Guild;
  serverTimezone: string;
  /** Editing this event, inside its page: `onSaved` after each save. */
  eventId?: string;
  onSaved?: () => void;
  /** More buttons for the row of Save (the event's Lock and Archive). */
  actions?: ReactNode;
}) {
  const params = useParams();
  const eventId = editedId ?? params.eventId;
  const embedded = editedId !== undefined;
  const navigate = useNavigate();
  const editing = eventId !== undefined;
  const [settings, setSettings] = useState<SignupSettings | null>(null);
  const [loaded, setLoaded] = useState(!editing);
  const [text, setText] = useState<EventText>({
    kind: 'CHARACTERS',
    title: '',
    location: '',
    description: '',
  });
  // Who may sign up (empty = anyone), and the guild's flags to choose from.
  const [criteria, setCriteria] = useState<CriteriaValue>({
    minLevel: '',
    allowedAttributeIds: [],
    excludedAttributeIds: [],
  });
  const [flags, setFlags] = useState<GuildAttribute[]>([]);
  // How many people it is for: what the setup's Autosort fills the groups up to.
  const [raidSize, setRaidSize] = useState<RaidSize>(40);
  // "Soft-reserve": its Loot System (none by default), the guild's Loot Systems and raids, and the
  // event's sheet when it has one.
  const [lootPluginId, setLootPluginId] = useState<string | null>(null);
  const lootInfo = useLoot(guild.id);
  const [loot, setLoot] = useState<EventLoot | null>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('20:00');
  // When raid invites start (optional): shown on the post, and GuildAssistant RaidSort's Auto-Invite uses it.
  const [inviteTime, setInviteTime] = useState('');
  const [timezone, setTimezone] = useState('ST');
  const [channel, setChannel] = useState('');
  // When the post goes out: now, or later (date and time in the event's timezone). Editing shows
  // it only for an event that is still scheduled.
  const [postLater, setPostLater] = useState(false);
  const [canSchedule, setCanSchedule] = useState(!editing);
  const [publishDate, setPublishDate] = useState('');
  const [publishTime, setPublishTime] = useState('18:00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Editing: the values as last loaded or saved, so Save is only enabled once something changed.
  const values = JSON.stringify([
    text,
    criteria,
    raidSize,
    lootPluginId,
    date,
    time,
    inviteTime,
    timezone,
    postLater,
    publishDate,
    publishTime,
  ]);
  const [savedValues, setSavedValues] = useState<string | null>(null);
  const changed = !editing || (savedValues !== null && values !== savedValues);

  useEffect(() => {
    // Everyone in the guild may read its flags; without them the Flags field just has nothing.
    fetchAttributes(guild.id)
      .then(setFlags)
      .catch(() => setFlags([]));
  }, [guild.id]);

  useEffect(() => {
    fetchSignupSettings(guild.id)
      .then((value) => {
        setSettings(value);
        if (value.channel) setChannel(channelKey(value.channel.serverId, value.channel.channelId));
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [guild.id]);

  useEffect(() => {
    if (!eventId) return;
    fetchEvent(guild.id, eventId)
      .then((event) => {
        setText({
          kind: event.kind,
          title: event.title,
          location: event.location,
          description: event.description,
        });
        setCriteria({
          minLevel: event.criteria.minLevel === null ? '' : String(event.criteria.minLevel),
          allowedAttributeIds: event.criteria.allowedAttributeIds,
          excludedAttributeIds: event.criteria.excludedAttributeIds,
        });
        setRaidSize(event.raidSize);
        setLootPluginId(event.lootPluginId);
        setLoot(event.loot);
        setDate(event.local.date);
        setTime(event.local.time);
        setInviteTime(event.inviteTime ?? '');
        setTimezone(event.timezone === event.serverTimezone ? 'ST' : event.timezone);
        if (event.publishLocal) {
          setCanSchedule(true);
          setPostLater(true);
          setPublishDate(event.publishLocal.date);
          setPublishTime(event.publishLocal.time);
        } else {
          setCanSchedule(false);
        }
        setLoaded(true);
        setBaseline(true);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [guild.id, eventId]);

  // Once the loaded values are in state, they are what "unchanged" means.
  const [baseline, setBaseline] = useState(false);
  useEffect(() => {
    if (!baseline) return;
    setBaseline(false);
    setSavedValues(values);
  }, [baseline, values]);

  const back = guildPath(guild, editing ? `signup/${eventId}` : 'signup');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const form = {
      title: text.title,
      description: text.description,
      location: text.location,
      date,
      time,
      timezone,
      inviteTime,
      // A members event has no characters to judge, so it never carries criteria.
      ...(text.kind === 'CHARACTERS'
        ? {
            minLevel: criteria.minLevel === '' ? ('' as const) : Number(criteria.minLevel),
            allowedAttributeIds: criteria.allowedAttributeIds,
            excludedAttributeIds: criteria.excludedAttributeIds,
            raidSize,
            lootPluginId,
          }
        : { minLevel: '' as const, allowedAttributeIds: [], excludedAttributeIds: [] }),
      ...(!editing && settings?.isOfficer && channel ? { channel: splitChannelKey(channel) } : {}),
      ...(!editing ? { type: text.kind } : {}),
      ...(canSchedule && postLater ? { publishDate, publishTime } : {}),
    };
    const saved = eventId
      ? updateEvent(guild.id, eventId, form).then(() => eventId)
      : createEvent(guild.id, form).then((created) => created.id);
    saved
      .then((id) => {
        if (!onSaved) return navigate(guildPath(guild, `signup/${id}`));
        setSaving(false);
        setSavedValues(values);
        onSaved();
      })
      .catch((err: unknown) => {
        setError(errorText(err));
        setSaving(false);
      });
  };

  if (!loaded || !settings) return error ? <p className="status-error">{error}</p> : <Spinner />;

  return (
    <form className={embedded ? 'signup-form' : 'card-body signup-form'} onSubmit={submit}>
      {!embedded && (
        <Link className="back-link" to={back}>
          ← {editing ? 'Back to the event' : 'Events'}
        </Link>
      )}
      {!embedded && <h3>{editing ? 'Edit event' : 'New event'}</h3>}
      <div className="form-grid">
        <EventTextFields value={text} onChange={setText} showKind={!editing} />
        <RaidSizeField
          value={raidSize}
          onChange={setRaidSize}
          usesCharacters={text.kind === 'CHARACTERS'}
        />
        <EventCriteriaFields
          value={criteria}
          onChange={setCriteria}
          flags={flags}
          usesCharacters={text.kind === 'CHARACTERS'}
        />
        <LootField
          guild={guild}
          info={lootInfo}
          value={lootPluginId}
          onChange={setLootPluginId}
          usesCharacters={text.kind === 'CHARACTERS'}
          location={text.location}
          title={text.title}
          loot={loot}
          timezone={serverTimezone}
        />
        <label className="field">
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className="field">
          Time
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
        </label>
        <TimezoneField value={timezone} onChange={setTimezone} serverTimezone={serverTimezone} />
        <label className="field">
          <span className="field-label">
            Invites start (optional)
            <Help>
              Before the event, e.g. 15 minutes; shown on the post, and GuildAssistant RaidSort can
              invite from then.
            </Help>
          </span>
          <input type="time" value={inviteTime} onChange={(e) => setInviteTime(e.target.value)} />
        </label>
        {canSchedule && (
          <fieldset className="field field-wide signup-post-when">
            <legend className="field-label">
              Post
              <Help>
                {postLater
                  ? 'Saved now and posted then, in the same timezone as the event. Until then only organisers see it, and you can keep editing it and prepare its setup and assignments.'
                  : 'Posted in Discord as soon as you create it.'}
              </Help>
            </legend>
            <label className="field-toggle">
              <input
                type="radio"
                name="post-when"
                checked={!postLater}
                disabled={editing}
                onChange={() => setPostLater(false)}
              />
              {editing ? 'Use “Post now” on the event page' : 'Now'}
            </label>
            <label className="field-toggle">
              <input
                type="radio"
                name="post-when"
                checked={postLater}
                onChange={() => setPostLater(true)}
              />
              At a date and time
            </label>
            {/* Always there (usable once "At a date and time" is picked), so choosing moves
                nothing. */}
            <div className="signup-post-at">
              <input
                type="date"
                aria-label="Posting date"
                value={publishDate}
                max={date || undefined}
                onChange={(e) => setPublishDate(e.target.value)}
                disabled={!postLater}
                required={postLater}
              />
              <input
                type="time"
                aria-label="Posting time"
                value={publishTime}
                onChange={(e) => setPublishTime(e.target.value)}
                disabled={!postLater}
                required={postLater}
              />
            </div>
          </fieldset>
        )}
        {!editing && (
          <ChannelField guild={guild} settings={settings} value={channel} onChange={setChannel} />
        )}
      </div>
      <div className="form-actions">
        <button
          type="submit"
          className={embedded ? 'btn btn-sm btn-primary' : 'btn btn-primary'}
          disabled={saving || !changed}
        >
          {saving ? (
            <InlineSpinner label={editing ? 'Saving…' : 'Posting…'} />
          ) : editing ? (
            'Save'
          ) : postLater ? (
            'Create and schedule'
          ) : (
            'Create and post'
          )}
        </button>
        {!embedded && (
          <Link className="btn" to={back}>
            Cancel
          </Link>
        )}
        {actions}
      </div>
      <FormStatus error={error} />
    </form>
  );
}

/** Officers pick any channel; everyone else posts in the event channel. */
function ChannelField({
  guild,
  settings,
  value,
  onChange,
}: {
  guild: Guild;
  settings: SignupSettings;
  value: string;
  onChange: (value: string) => void;
}) {
  const { channels, channelName } = useChannels(guild.id);
  if (settings.isOfficer) {
    return (
      <label className="field">
        <span className="field-label">
          Channel <Help>Defaults to the event channel.</Help>
        </span>
        <ChannelSelect
          groups={channels}
          value={value}
          onChange={onChange}
          required
          check={{ guildId: guild.id, use: 'post' }}
        />
      </label>
    );
  }
  return (
    <div className="field">
      Channel
      {settings.channel ? (
        <span className="signup-fixed-value">
          #
          {settings.channel.name ??
            channelName(settings.channel.serverId, settings.channel.channelId) ??
            'event channel'}
        </span>
      ) : (
        <span className="status-error">
          No event channel is set. An Officer can set one on the Events page.
        </span>
      )}
    </div>
  );
}
