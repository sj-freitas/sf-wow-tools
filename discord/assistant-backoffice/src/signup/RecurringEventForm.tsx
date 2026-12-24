import { useEffect, useState, type FormEvent } from 'react';
import { channelKey, splitChannelKey } from '../channelKey';
import { ChannelSelect } from '../ChannelSelect';
import { PluginFormFrame, type PluginFormProps } from '../plugins/PluginFormFrame';
import { usePluginSave } from '../plugins/usePluginSave';
import { ScheduleFields } from '../plugins/PluginSchedule';
import {
  WEEKDAYS,
  describeSchedule,
  scheduleInput,
  scheduleOf,
  type ScheduleValue,
} from '../plugins/scheduleValue';
import { Help } from '../Help';
import { useChannels } from '../useChannels';
import { TimezoneField } from '../TimezoneField';
import { fetchAttributes } from '../api';
import type { GuildAttribute } from '../types';
import type { RaidSize } from './signupApi';
import {
  EventCriteriaFields,
  RaidSizeField,
  EventTextFields,
  type CriteriaValue,
  type EventText,
} from './EventFields';
import { LootField } from './LootField';
import { useLoot } from './useLoot';
import './signup.css';
import { Select } from '../Select';

/**
 * A Recurring Event plugin (event sign-ups' plugin kind, shown in the Plugins tab): when it runs
 * (weekly), it archives the events still open in its channel, deletes all its other messages (pinned
 * ones too) and posts the next one from this
 * form. Changes apply to the events it posts from then on; Pause in the Plugins tab suspends it.
 */
export function RecurringEventForm({
  guild,
  timezone,
  editing,
}: PluginFormProps<'RECURRING_EVENT'>) {
  const { channels, channelName } = useChannels(guild.id);
  const { save, busy, error, dialog, back } = usePluginSave(guild, 'RECURRING_EVENT', editing);
  const config = editing?.config;
  const [name, setName] = useState(editing?.name ?? '');
  const [channel, setChannel] = useState(
    config ? channelKey(config.serverId, config.channelId) : '',
  );
  const [text, setText] = useState<EventText>({
    kind: config?.kind ?? 'CHARACTERS',
    title: config?.title ?? '',
    location: config?.location ?? '',
    description: config?.description ?? '',
  });
  // Who may sign up to each event it posts (empty = anyone), and the guild's flags to choose from.
  const [criteria, setCriteria] = useState<CriteriaValue>({
    minLevel: config?.minLevel == null ? '' : String(config.minLevel),
    allowedAttributeIds: config?.allowedAttributeIds ?? [],
    // Missing on a plugin saved before flags could be left out.
    excludedAttributeIds: config?.excludedAttributeIds ?? [],
  });
  // How many people each event is for (a plugin saved before sizes: 40).
  const [raidSize, setRaidSize] = useState<RaidSize>(config?.raidSize ?? 40);
  // The Loot System that covers it (its events use that one's soft-reserves): set on that plugin.
  const lootInfo = useLoot(guild.id);
  const lootPluginId =
    lootInfo?.groups.find((group) => editing && group.recurringEventIds.includes(editing.id))?.id ??
    null;
  const [flags, setFlags] = useState<GuildAttribute[]>([]);
  useEffect(() => {
    fetchAttributes(guild.id)
      .then(setFlags)
      .catch(() => setFlags([]));
  }, [guild.id]);
  const [eventWeekday, setEventWeekday] = useState(config?.weekday ?? 3);
  const [eventTime, setEventTime] = useState(config?.time ?? '20:00');
  // When invites start before each event it posts; '' (or a plugin saved before this) = none.
  const [inviteTime, setInviteTime] = useState(config?.inviteTime ?? '');
  const [eventTimezone, setEventTimezone] = useState(config?.timezone ?? 'ST');
  const [schedule, setSchedule] = useState<ScheduleValue>(
    editing
      ? scheduleOf(editing)
      : { frequency: 'WEEKLY', timeOfDay: '23:00', weekday: 3, dayOfMonth: 1 },
  );

  // The schedule's timezone (also the first post's date and time).
  const [zone, setZone] = useState(editing?.timezone ?? 'ST');
  const zoneLabel = zone === 'ST' ? timezone : zone;
  // Adding one: post the first event right away, or at a date and time picked here (guild time).
  const [firstLater, setFirstLater] = useState(false);
  const [firstDate, setFirstDate] = useState('');
  const [firstTime, setFirstTime] = useState('18:00');

  const usable = channels.filter((group) => group.channels.length > 0 || !group.error);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const { serverId, channelId } = splitChannelKey(channel);
    const where = `#${channelName(serverId, channelId) ?? channelId}`;
    const next = `“${text.title}” for the next ${WEEKDAYS[eventWeekday - 1]} at ${eventTime}`;
    const first = firstLater
      ? `On ${firstDate} at ${firstTime} (${zoneLabel}) it posts ${next} after that.`
      : `It posts ${next} within a minute.`;
    save(
      {
        name: name.trim() || text.title.trim(),
        ...scheduleInput(schedule),
        timezone: zone,
        ...(editing ? {} : { firstRun: firstLater ? `${firstDate}T${firstTime}` : 'now' }),
        config: {
          serverId,
          channelId,
          ...text,
          weekday: eventWeekday,
          time: eventTime,
          inviteTime,
          timezone: eventTimezone,
          // A members event has no characters to judge, so it never carries criteria.
          ...(text.kind === 'CHARACTERS'
            ? {
                minLevel: criteria.minLevel === '' ? null : Number(criteria.minLevel),
                allowedAttributeIds: criteria.allowedAttributeIds,
                excludedAttributeIds: criteria.excludedAttributeIds,
                raidSize,
              }
            : { minLevel: null, allowedAttributeIds: [], excludedAttributeIds: [] }),
        },
      },
      {
        title: 'Add Recurring Event?',
        message: `${first} Then, ${describeSchedule(schedule)} (${zoneLabel}), it archives the events still open in ${where}, deletes every other message there, pinned ones too, and posts the next one. Deleted messages can’t be brought back.`,
        danger: true,
      },
    );
  };

  return (
    <>
      {dialog}
      <PluginFormFrame
        title={editing ? `Edit ${editing.name}` : 'New Recurring Event'}
        intro="Posts the same sign-up event every week. Each time it runs, it archives the events still open in its channel, deletes every other message there, pinned ones too, and posts the next one. Changes here apply to the events it posts from then on, not to the one already posted. Pause it in the Plugins tab to suspend it."
        back={back}
        busy={busy}
        error={error}
        editing={!!editing}
        onSubmit={handleSubmit}
      >
        <h4 className="tasks-section">The event</h4>
        <div className="form-grid">
          <EventTextFields value={text} onChange={setText} showKind />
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
            usesCharacters={text.kind === 'CHARACTERS'}
            location={text.location}
            title={text.title}
            timezone={timezone}
          />
          <label className="field">
            Event day
            <Select value={eventWeekday} onChange={(v) => setEventWeekday(Number(v))}>
              {WEEKDAYS.map((day, index) => (
                <option key={day} value={index + 1}>
                  {day}
                </option>
              ))}
            </Select>
            <small>Each post is for the next one of these days.</small>
          </label>
          <label className="field">
            Event time
            <input
              type="time"
              value={eventTime}
              onChange={(e) => setEventTime(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span className="field-label">
              Invites start (optional)
              <Help>
                Before each event it posts, e.g. 15 minutes; shown on the post, and GuildAssistant
                RaidSort can invite from then. A time later than the event’s own is the evening
                before it.
              </Help>
            </span>
            <input type="time" value={inviteTime} onChange={(e) => setInviteTime(e.target.value)} />
          </label>
          <TimezoneField
            value={eventTimezone}
            onChange={setEventTimezone}
            serverTimezone={timezone}
          />
          <div className="field field-wide">
            Sign-up channel
            <ChannelSelect
              groups={usable}
              value={channel}
              onChange={setChannel}
              required
              check={{ guildId: guild.id, use: 'recurring' }}
            />
            <small>
              Emptied each time, pinned messages too: use a channel for this event only.
            </small>
          </div>
        </div>
        <h4 className="tasks-section">When to post the next one</h4>
        <div className="form-grid form-grid-3">
          <label className="field">
            Plugin name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder={text.title || 'Recurring Event'}
            />
          </label>
          <ScheduleFields
            value={schedule}
            onChange={setSchedule}
            frequencies={['WEEKLY']}
            dayLabel="Every"
            timeLabel="At"
          />
          <TimezoneField value={zone} onChange={setZone} serverTimezone={timezone} />
        </div>
        {!editing && (
          <fieldset className="field signup-post-when">
            <legend>First event</legend>
            <label className="field-toggle">
              <input
                type="radio"
                name="first-event"
                checked={!firstLater}
                onChange={() => setFirstLater(false)}
              />
              Post it now
            </label>
            <label className="field-toggle">
              <input
                type="radio"
                name="first-event"
                checked={firstLater}
                onChange={() => setFirstLater(true)}
              />
              At a date and time
            </label>
            {/* Always there (usable once "At a date and time" is picked), so choosing moves
                nothing. */}
            <div className="signup-post-at">
              <input
                type="date"
                aria-label="First post date"
                value={firstDate}
                onChange={(e) => setFirstDate(e.target.value)}
                disabled={!firstLater}
                required={firstLater}
              />
              <input
                type="time"
                aria-label="First post time"
                value={firstTime}
                onChange={(e) => setFirstTime(e.target.value)}
                disabled={!firstLater}
                required={firstLater}
              />
            </div>
            <small>
              {firstLater
                ? `Then (${zoneLabel}) it posts the event for the next ${WEEKDAYS[eventWeekday - 1]} at ${eventTime}. `
                : `Within a minute it posts the event for the next ${WEEKDAYS[eventWeekday - 1]} at ${eventTime}. `}
              The first post archives and deletes nothing; after it, the weekly schedule above takes
              over.
            </small>
          </fieldset>
        )}
      </PluginFormFrame>
    </>
  );
}
