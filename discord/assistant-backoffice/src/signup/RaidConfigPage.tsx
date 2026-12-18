import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { guildPath } from '../guildPath';
import { Help } from '../Help';
import { InlineSpinner, Spinner } from '../Loading';
import { FormStatus } from '../OneLine';
import { WEEKDAYS } from '../plugins/scheduleValue';
import { Select } from '../Select';
import { formatWhen } from '../time';
import { showToast } from '../toast';
import type { Guild } from '../types';
import { errorText } from './labels';
import {
  fetchRaidConfigs,
  saveRaidConfig,
  type RaidConfigs,
  type RaidLootConfig,
  type RaidLootConfigInput,
} from './signupApi';

/** What the API takes (its loot-rules.ts `LOOT_LIMITS`). */
const LIMITS = {
  softReserves: { min: 1, max: 10 },
  closeMinutes: { min: 0, max: 1440 },
  remindMinutes: { min: 1, max: 1440 },
};

/**
 * `/signup/raids`, the Raid Instance Config tab (Officers): each raid of the guild's game version
 * and its loot system, for now none or soft-reserves on softres.it, with how many per character,
 * when the sheet closes and the reminder goes out, and when the raid's lockout resets (its events
 * in one lockout share a sheet). Nothing here is used while the Loot System plugin is off.
 */
export function RaidConfigPage({ guild, timezone }: { guild: Guild; timezone: string }) {
  const [configs, setConfigs] = useState<RaidConfigs | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchRaidConfigs(guild.id)
      .then(setConfigs)
      .catch((err: unknown) => setError(errorText(err)));
  }, [guild.id]);
  useEffect(load, [load]);

  return (
    <div className="tasks">
      <div className="tasks-head">
        <div>
          <h3 className="field-label">
            Raid Instance Config
            <Help>
              Each raid’s settings, used by its events. Events pick their raid from their location,
              then their name.
            </Help>
          </h3>
        </div>
      </div>
      {configs === null ? (
        error ? (
          <p className="status-error">{error}</p>
        ) : (
          <Spinner />
        )
      ) : (
        <>
          {!configs.pluginOn && (
            <p className="muted">
              The Loot System plugin is off: nothing here is used until it is added on the{' '}
              <Link to={guildPath(guild, 'plugins')}>Plugins</Link> tab.
            </p>
          )}
          {configs.raids.length === 0 && (
            <p className="empty">This game version has no raids the Guild Assistant knows yet.</p>
          )}
          {configs.raids.map((raid) => (
            <RaidCard
              key={raid.raidName}
              guild={guild}
              raid={raid}
              canEdit={configs.canEdit}
              timezone={timezone}
              onSaved={load}
            />
          ))}
        </>
      )}
    </div>
  );
}

/** A raid's settings, saved on their own. */
function RaidCard({
  guild,
  raid,
  canEdit,
  timezone,
  onSaved,
}: {
  guild: Guild;
  raid: RaidLootConfig;
  canEdit: boolean;
  timezone: string;
  onSaved: () => void;
}) {
  const saved: RaidLootConfigInput = {
    lootSystem: raid.lootSystem,
    softReserves: raid.softReserves,
    closeMinutes: raid.closeMinutes,
    remindMinutes: raid.remindMinutes,
    resetWeekday: raid.resetWeekday,
    resetTime: raid.resetTime,
  };
  const [value, setValue] = useState<RaidLootConfigInput>(saved);
  const [savedValue, setSavedValue] = useState(JSON.stringify(saved));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<RaidLootConfigInput>) => setValue({ ...value, ...patch });
  const changed = JSON.stringify(value) !== savedValue;
  // The soft-reserve fields, locked (not hidden) while the raid has no loot system: nothing moves.
  const locked = !canEdit || value.lootSystem === 'NONE';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    saveRaidConfig(guild.id, raid.raidName, value)
      .then(() => {
        setSavedValue(JSON.stringify(value));
        showToast(`${raid.raidName} saved`, 3000);
        onSaved();
      })
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setSaving(false));
  };

  const number = (key: keyof typeof LIMITS) => (
    <input
      type="number"
      inputMode="numeric"
      min={LIMITS[key].min}
      max={LIMITS[key].max}
      step={1}
      value={value[key]}
      disabled={locked}
      required
      onChange={(e) => set({ [key]: Number(e.target.value) })}
    />
  );

  const sheet = raid.latestSheet;
  return (
    <form className="task-card" onSubmit={submit}>
      <div className="card-head">
        <strong className="card-name">{raid.raidName}</strong>
      </div>
      <div className="raid-config-fields">
        <label className="field">
          Loot system
          <Select
            value={value.lootSystem}
            onChange={(v) => set({ lootSystem: v as RaidLootConfigInput['lootSystem'] })}
            disabled={!canEdit}
          >
            <option value="NONE">None</option>
            <option value="SOFTRES" disabled={!raid.softresSupported}>
              Soft-reserve on softres.it
            </option>
          </Select>
          <small>
            {raid.softresSupported ? 'Only softres.it so far.' : 'softres.it doesn’t have it yet.'}
          </small>
        </label>
        <label className="field">
          Soft-reserves
          {number('softReserves')}
          <small>Per character.</small>
        </label>
        <label className="field">
          <span className="field-label">
            Closes
            <Help>
              Minutes before the raid’s first event of the lockout. softres.it locks the sheet then;
              the post says it closed.
            </Help>
          </span>
          {number('closeMinutes')}
          <small>Minutes before the raid.</small>
        </label>
        <label className="field">
          <span className="field-label">
            Reminder
            <Help>
              Minutes before each event, the bot replies to its post mentioning who signed up and
              hasn’t reserved (the bench too, and the late or tentative once they are in the raid
              setup), and updates that reply as they do, until the sheet closes.
            </Help>
          </span>
          {number('remindMinutes')}
          <small>Minutes before the raid.</small>
        </label>
        <div className="field">
          <span className="field-label">
            Lockout resets
            <Help>
              In server time. The raid’s events between two resets share one sheet, so a raid that
              carries on another day keeps its reserves.
            </Help>
          </span>
          <div className="raid-config-reset">
            <Select
              value={value.resetWeekday}
              onChange={(v) => set({ resetWeekday: Number(v) })}
              disabled={locked}
              aria-label="Reset day"
            >
              {WEEKDAYS.map((day, index) => (
                <option key={day} value={index + 1}>
                  {day}
                </option>
              ))}
            </Select>
            <input
              type="time"
              aria-label="Reset time"
              value={value.resetTime}
              disabled={locked}
              required
              onChange={(e) => set({ resetTime: e.target.value })}
            />
          </div>
          <small>Server time.</small>
        </div>
      </div>
      {/* Its latest sheet: changes only when the bot makes or closes one, never as you type. */}
      <div className="muted card-meta raid-config-sheet">
        {sheet?.url ? (
          <>
            Lockout of {sheet.lockout}:{' '}
            <a href={sheet.url} target="_blank" rel="noreferrer">
              sheet
            </a>
            {sheet.adminUrl && (
              <>
                {' · '}
                <a href={sheet.adminUrl} target="_blank" rel="noreferrer">
                  manage it
                </a>
              </>
            )}
            {' · '}
            {sheet.closed
              ? 'closed'
              : `${sheet.softReserves} per character, closes ${formatWhen(sheet.closesAt, timezone)}`}
          </>
        ) : (
          sheetText(sheet)
        )}
      </div>
      {canEdit && (
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={saving || !changed}>
            {saving ? <InlineSpinner label="Saving…" /> : 'Save'}
          </button>
        </div>
      )}
      <FormStatus error={error} />
    </form>
  );
}

/** Its latest sheet in words, before it has a link: none yet, or softres.it hasn't made it. */
function sheetText(sheet: RaidLootConfig['latestSheet']): string {
  if (!sheet) return 'No sheet yet: one is made once an event of this raid ticks Soft-reserve.';
  return sheet.error
    ? `Lockout of ${sheet.lockout}: softres.it hasn’t made the sheet yet (${sheet.error}).`
    : `Lockout of ${sheet.lockout}: the sheet is being made.`;
}
