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
  type LootSheet,
  type RaidConfigs,
  type RaidLootConfig,
  type RaidLootConfigInput,
} from './signupApi';

/**
 * `/signup/raids`, the Raid Instance Config tab (Officers): each raid of the guild's game version,
 * when its lockout resets (a Loot System's events in one lockout share a sheet), and each Loot
 * System's newest sheet for it. The soft-reserve settings are on each Loot System plugin.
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
              Each raid’s lockout, used by its events. Events pick their raid from their location,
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
          <p className="muted">
            {configs.groups.length === 0 ? (
              <>
                No Loot System yet: add one on the{' '}
                <Link to={guildPath(guild, 'plugins')}>Plugins</Link> tab for soft-reserves.
              </>
            ) : (
              <>
                Soft-reserves, their closing and reminder are set on each Loot System on the{' '}
                <Link to={guildPath(guild, 'plugins')}>Plugins</Link> tab.
              </>
            )}
          </p>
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

/** A raid's lockout reset, saved on its own, and its Loot Systems' newest sheets. */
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
    resetWeekday: raid.resetWeekday,
    resetTime: raid.resetTime,
  };
  const [value, setValue] = useState<RaidLootConfigInput>(saved);
  const [savedValue, setSavedValue] = useState(JSON.stringify(saved));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<RaidLootConfigInput>) => setValue({ ...value, ...patch });
  const changed = JSON.stringify(value) !== savedValue;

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

  return (
    <form className="task-card" onSubmit={submit}>
      <div className="card-head">
        <strong className="card-name">{raid.raidName}</strong>
      </div>
      <div className="raid-config-fields">
        <div className="field">
          <span className="field-label">
            Lockout resets
            <Help>
              In server time. A Loot System’s events of this raid between two resets share one
              sheet, so a raid that carries on another day keeps its reserves.
            </Help>
          </span>
          <div className="raid-config-reset">
            <Select
              value={value.resetWeekday}
              onChange={(v) => set({ resetWeekday: Number(v) })}
              disabled={!canEdit}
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
              disabled={!canEdit}
              required
              onChange={(e) => set({ resetTime: e.target.value })}
            />
          </div>
          <small>
            {raid.softresSupported
              ? 'Server time. softres.it has this raid.'
              : 'Server time. softres.it doesn’t have this raid yet.'}
          </small>
        </div>
      </div>
      {/* Each Loot System's newest sheet: changes only when the bot makes or closes one, never
          as you type. */}
      <div className="muted card-meta raid-config-sheet">
        {raid.sheets.length === 0
          ? 'No sheet yet: one is made once an event of this raid uses a Loot System.'
          : raid.sheets.map((sheet) => (
              <div key={`${sheet.group}-${sheet.lockout}`}>
                <SheetLine sheet={sheet} timezone={timezone} />
              </div>
            ))}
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

/** A Loot System's sheet in one line: its links, or why it has none yet. */
function SheetLine({ sheet, timezone }: { sheet: LootSheet; timezone: string }) {
  const head = `${sheet.group}, lockout of ${sheet.lockout}: `;
  if (!sheet.url) {
    return (
      <>
        {head}
        {sheet.error
          ? `softres.it hasn’t made the sheet yet (${sheet.error}).`
          : 'the sheet is being made.'}
      </>
    );
  }
  return (
    <>
      {head}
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
  );
}
