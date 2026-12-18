import { useEffect, useState, type FormEvent } from 'react';
import { Help } from '../Help';
import { MultiSelect } from '../MultiSelect';
import { PluginFormFrame, type PluginFormProps } from '../plugins/PluginFormFrame';
import { fetchPlugins, type Plugin } from '../plugins/pluginsApi';
import { WEEKDAYS } from '../plugins/scheduleValue';
import { usePluginSave } from '../plugins/usePluginSave';
import { Select } from '../Select';
import { formatWhen } from '../time';
import type { LootSheet, LootSystemId } from './signupApi';
import { useLoot } from './useLoot';

/** What the API takes (its loot-rules.ts `LOOT_LIMITS`). */
const LIMITS = {
  softReserves: { min: 1, max: 10 },
  closeMinutes: { min: 0, max: 1440 },
  remindMinutes: { min: 1, max: 1440 },
};
const LINK_TEXT_MAX = 80;

type Numbers = Record<keyof typeof LIMITS, number>;

/**
 * A Loot System plugin (event sign-ups' plugin kind, shown in the Plugins tab): a group of raids
 * with its own loot system (only soft-reserves on softres.it so far), settings, link text on the
 * posts, and the Recurring Events whose events use it. One per group that keeps its own reserves:
 * a main raid on Wednesday and Sunday, an alt raid on Tuesday in the same instance. A Recurring
 * Event is in one Loot System at most. Editing one also lists its newest sheets.
 */
export function LootSystemForm({ guild, timezone, editing }: PluginFormProps<'LOOT_SYSTEM'>) {
  const { save, busy, error, dialog, back } = usePluginSave(guild, 'LOOT_SYSTEM', editing);
  const config = editing?.config;
  const [name, setName] = useState(editing?.name ?? '');
  const [lootSystem, setLootSystem] = useState<LootSystemId>(config?.lootSystem ?? 'SOFTRES');
  const [linkText, setLinkText] = useState(config?.linkText ?? '');
  const [numbers, setNumbers] = useState<Numbers>({
    softReserves: config?.softReserves ?? 1,
    closeMinutes: config?.closeMinutes ?? 5,
    remindMinutes: config?.remindMinutes ?? 60,
  });
  const [recurringEventIds, setRecurringEventIds] = useState<string[]>(
    config?.recurringEventIds ?? [],
  );
  // The loot systems there are, the region's lockout reset, and this one's sheets.
  const loot = useLoot(guild.id);
  // The guild's plugins: its Recurring Events, and the other Loot Systems (whose ones aren't offered).
  const [plugins, setPlugins] = useState<Plugin[] | null>(null);
  useEffect(() => {
    fetchPlugins(guild.id)
      .then(setPlugins)
      .catch(() => setPlugins([]));
  }, [guild.id]);

  const takenElsewhere = new Set(
    (plugins ?? []).flatMap((plugin) =>
      plugin.kind === 'LOOT_SYSTEM' && plugin.id !== editing?.id
        ? plugin.config.recurringEventIds
        : [],
    ),
  );
  const recurring = (plugins ?? []).filter(
    (plugin) => plugin.kind === 'RECURRING_EVENT' && !takenElsewhere.has(plugin.id),
  );
  const options = recurring.map((plugin) => ({
    value: plugin.id,
    label:
      plugin.kind === 'RECURRING_EVENT' && plugin.config.title !== plugin.name
        ? `${plugin.name} (${plugin.config.title})`
        : plugin.name,
  }));
  const system = loot?.systems.find((s) => s.id === lootSystem);
  const site = system?.name ?? 'softres.it';
  const shownName = name.trim() || 'Loot System';
  const reset = loot?.lockoutReset;
  const sheets = editing ? (loot?.sheets ?? []).filter((s) => s.pluginId === editing.id) : [];

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    // A Recurring Event removed since (or now in another Loot System) is left out, once the
    // guild's plugins are known.
    const picked =
      plugins === null
        ? recurringEventIds.map((id) => ({ value: id, label: 'a Recurring Event' }))
        : options.filter((option) => recurringEventIds.includes(option.value));
    const names = picked.map((option) => option.label);
    save(
      {
        name: shownName,
        config: {
          lootSystem,
          linkText: linkText.trim(),
          ...numbers,
          recurringEventIds: picked.map((option) => option.value),
        },
      },
      {
        title: 'Add Loot System?',
        message: `${
          names.length > 0
            ? `The events ${names.join(', ')} post from now on will use it`
            : 'Events will use it once you pick it on their form'
        }: for each raid and lockout the bot makes a ${site} sheet with ${numbers.softReserves} soft-reserve${numbers.softReserves === 1 ? '' : 's'} per character, links it on their posts as “${linkText.trim() || shownName}”, closes it ${numbers.closeMinutes} minutes before the raid, and ${numbers.remindMinutes} minutes before each raid replies to its post mentioning who hasn’t reserved.`,
      },
    );
  };

  const number = (key: keyof typeof LIMITS) => (
    <input
      type="number"
      inputMode="numeric"
      min={LIMITS[key].min}
      max={LIMITS[key].max}
      step={1}
      value={numbers[key]}
      required
      onChange={(e) => setNumbers({ ...numbers, [key]: Number(e.target.value) })}
    />
  );

  return (
    <>
      {dialog}
      <PluginFormFrame
        title={editing ? `Edit ${editing.name}` : 'New Loot System'}
        intro={
          <>
            A loot system for a group of raids: its events of one raid between two weekly lockout
            resets share a sheet. Add one per group that keeps its own reserves, such as a main raid
            and an alt raid.
          </>
        }
        back={back}
        busy={busy}
        error={error}
        editing={!!editing}
        onSubmit={handleSubmit}
      >
        <div className="form-grid">
          <label className="field">
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder="Loot System"
            />
            <small>Shown on events’ forms, e.g. “Main raid”.</small>
          </label>
          <label className="field">
            Loot system
            <Select
              value={lootSystem}
              onChange={(v) => setLootSystem(v as LootSystemId)}
              disabled={!loot || loot.systems.length < 2}
            >
              {(loot?.systems ?? [{ id: lootSystem, label: 'Soft-reserve on softres.it' }]).map(
                (option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ),
              )}
            </Select>
            <small>Only softres.it so far.</small>
          </label>
          <label className="field">
            <span className="field-label">
              Link text
              <Help>
                The sign-up posts show the Master Looter icon and this text, linking to the sheet.
                Left empty, the name.
              </Help>
            </span>
            <input
              value={linkText}
              onChange={(e) => setLinkText(e.target.value)}
              maxLength={LINK_TEXT_MAX}
              placeholder={shownName}
            />
            <small>On the sign-up posts. Empty: the name.</small>
          </label>
          <label className="field">
            Soft-reserves
            {number('softReserves')}
            <small>Per character, on {site}.</small>
          </label>
          <label className="field">
            <span className="field-label">
              Closes
              <Help>
                Minutes before the first of its raids in the lockout
                {reset
                  ? ` (lockouts reset every ${WEEKDAYS[reset.weekday - 1]} at ${reset.time} server time)`
                  : ''}
                . {site} locks the sheet then, and the posts say it closed.
              </Help>
            </span>
            {number('closeMinutes')}
            <small>Minutes before the raid.</small>
          </label>
          <label className="field">
            <span className="field-label">
              Reminder
              <Help>
                Minutes before each raid, the bot replies to its post mentioning who signed up and
                hasn’t reserved (the bench too, and the late or tentative once they are in the raid
                setup), and updates that reply as they do, until the sheet closes.
              </Help>
            </span>
            {number('remindMinutes')}
            <small>Minutes before the raid.</small>
          </label>
          <div className="field field-wide">
            <span className="field-label">
              Recurring Events
              <Help>
                The events these post from now on use this Loot System. For an event already posted,
                or one made by hand, pick it on the event’s form.
              </Help>
            </span>
            <MultiSelect
              options={options}
              value={recurringEventIds}
              onChange={setRecurringEventIds}
              placeholder={
                plugins === null ? 'Loading…' : options.length === 0 ? 'None to pick' : 'None'
              }
              disabled={plugins === null || options.length === 0}
            />
            <small>Those another Loot System covers aren’t listed.</small>
          </div>
          {editing && (
            <div className="field field-wide">
              <span className="field-label">
                Sheets
                <Help>
                  Its newest sheet for each raid. The bot makes one once an event of the raid uses
                  this Loot System.
                </Help>
              </span>
              {/* Changes only when the bot makes or closes a sheet, never as you type. */}
              <div className="muted loot-sheets">
                {loot === undefined
                  ? 'Loading…'
                  : sheets.length === 0
                    ? 'None yet.'
                    : sheets.map((sheet) => (
                        <div key={`${sheet.raidName}-${sheet.lockout}`}>
                          <SheetLine sheet={sheet} timezone={timezone} />
                        </div>
                      ))}
              </div>
            </div>
          )}
        </div>
      </PluginFormFrame>
    </>
  );
}

/** A sheet in one line: its raid and lockout, its links, or why it has none yet. */
function SheetLine({ sheet, timezone }: { sheet: LootSheet; timezone: string }) {
  const head = `${sheet.raidName}, lockout of ${sheet.lockout}: `;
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
