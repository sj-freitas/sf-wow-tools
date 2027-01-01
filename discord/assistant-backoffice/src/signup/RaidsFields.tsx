import { Help } from '../Help';
import { Select } from '../Select';
import type { Guild } from '../types';
import { useConfirm } from '../useConfirm';
import { RaidSizeField } from './EventFields';
import { MAX_RAIDS, newRaid, type RaidValue } from './eventRaids';
import { LootField } from './LootField';
import { MAX_TEAMS, type EventRaid, type LootInfo } from './signupApi';

/**
 * Where an event goes, one block per raid: its location, raid size, teams and Loot System. Most
 * have one; **Add another raid** is for a night with more (Onyxia with everyone, then Barrow Deeps
 * in two teams), which share the sign-ups and nothing else. Shared by the event form and Recurring
 * Event plugins. On a members event only the location counts: the rest stays there, locked.
 */
export function RaidsFields({
  guild,
  value,
  onChange,
  usesCharacters,
  title,
  lootInfo,
  timezone,
  lootUrls = false,
  saved = [],
}: {
  guild: Guild;
  /** At least one. */
  value: RaidValue[];
  onChange: (value: RaidValue[]) => void;
  usesCharacters: boolean;
  /** The event's name: with one raid, it can name it when the location doesn't. */
  title: string;
  /** The guild's Loot Systems (`useLoot`). */
  lootInfo: LootInfo | null | undefined;
  /** The guild's server time, for when a sheet closes. */
  timezone: string;
  /** Whether a raid can link its own loot URL: an event's can, a Recurring Event's can't. */
  lootUrls?: boolean;
  /** Editing an event: its raids as they are now, for their teams and sheets. */
  saved?: EventRaid[];
}) {
  const { confirm, dialog } = useConfirm();
  const several = value.length > 1;
  const set = (index: number, patch: Partial<RaidValue>) =>
    onChange(value.map((raid, i) => (i === index ? { ...raid, ...patch } : raid)));
  const drop = (index: number) => onChange(value.filter((_, i) => i !== index));
  // One the event already has goes with its setup, assignments and messages, once saved.
  const remove = (index: number) => {
    const raid = value[index];
    if (raid.raid === undefined) return drop(index);
    void confirm({
      title: `Remove ${raid.location.trim() || `raid ${index + 1}`}?`,
      message:
        'When you save, its groups and assignments are deleted, with their messages in Discord. The sign-ups stay.',
      confirmLabel: 'Remove raid',
      danger: true,
    }).then((ok) => ok && drop(index));
  };

  return (
    <div className="field-wide event-raids">
      {dialog}
      {value.map((raid, index) => {
        const now = saved.find((one) => raid.raid !== undefined && one.raid === raid.raid);
        // A members event has one place: the other raids don't count (they aren't saved).
        const locked = !usesCharacters && index > 0;
        return (
          <section key={index} className="event-raid">
            <div className="event-raid-head">
              <h4>{!usesCharacters ? 'Where' : several ? `Raid ${index + 1}` : 'Raid'}</h4>
              {/* The event's first raid is the event itself: it can be changed, not removed. */}
              {several && raid.raid !== 1 && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => remove(index)}
                >
                  Remove
                </button>
              )}
            </div>
            <div className="event-raid-fields">
              <label className="field event-raid-location">
                {several ? 'Location' : 'Location (optional)'}
                <input
                  value={raid.location}
                  onChange={(e) => set(index, { location: e.target.value })}
                  maxLength={100}
                  placeholder="e.g. Naxxramas, or Goldshire inn"
                  disabled={locked}
                  required={several && usesCharacters}
                />
              </label>
              <RaidSizeField
                value={raid.raidSize}
                onChange={(raidSize) => set(index, { raidSize })}
                usesCharacters={usesCharacters}
              />
              <TeamsField
                value={now ? now.teams.length : raid.teams}
                raidSize={raid.raidSize}
                onChange={(teams) => set(index, { teams })}
                usesCharacters={usesCharacters}
                locked={raid.raid !== undefined}
              />
              <LootField
                guild={guild}
                info={lootInfo}
                value={raid.lootPluginId}
                link={raid.lootLink ?? null}
                onChange={(lootPluginId, lootLink) => set(index, { lootPluginId, lootLink })}
                canLink={lootUrls}
                usesCharacters={usesCharacters}
                location={raid.location}
                title={several ? '' : title}
                loot={now?.lootPluginId === raid.lootPluginId ? now?.loot : null}
                timezone={timezone}
              />
            </div>
          </section>
        );
      })}
      <div className="event-raids-add">
        <button
          type="button"
          className="btn btn-sm"
          disabled={!usesCharacters || value.length >= MAX_RAIDS}
          onClick={() => onChange([...value, newRaid()])}
        >
          Add another raid
        </button>
        <Help>
          For a night with more than one raid, such as Onyxia with everyone and then Barrow Deeps in
          two teams. They share the sign-ups; each has its own size, teams, soft-reserves, groups
          and assignments, so the same people can be in all of them. Up to {MAX_RAIDS}.
        </Help>
      </div>
    </div>
  );
}

/**
 * How many teams a raid starts with, each of its raid size. Always shown; locked on a members event
 * and on a raid the event already has, whose teams are added and removed in the raid setup.
 */
function TeamsField({
  value,
  raidSize,
  onChange,
  usesCharacters,
  locked,
}: {
  value: number;
  raidSize: number;
  onChange: (value: number) => void;
  usesCharacters: boolean;
  locked: boolean;
}) {
  return (
    <label className="field">
      <span className="field-label">
        Teams
        <Help>
          More than one runs the raid that many times at once: each team has its own groups, leader,
          setup post and assignments, and they share the bench.{' '}
          {locked
            ? 'Add or remove teams in the raid setup.'
            : 'They can be added and removed later, in the raid setup.'}
        </Help>
      </span>
      <Select
        value={String(value)}
        onChange={(v) => onChange(Number(v))}
        disabled={!usesCharacters || locked}
      >
        {Array.from({ length: MAX_TEAMS }, (_, i) => i + 1).map((teams) => (
          <option key={teams} value={teams}>
            {teams === 1 ? '1' : `${teams} × ${raidSize}`}
          </option>
        ))}
      </Select>
    </label>
  );
}
