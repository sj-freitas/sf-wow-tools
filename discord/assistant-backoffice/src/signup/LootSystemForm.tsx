import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { guildPath } from '../guildPath';
import { Help } from '../Help';
import { MultiSelect } from '../MultiSelect';
import { PluginFormFrame, type PluginFormProps } from '../plugins/PluginFormFrame';
import { fetchPlugins, type Plugin } from '../plugins/pluginsApi';
import { usePluginSave } from '../plugins/usePluginSave';

/** What the API takes (its loot-rules.ts `LOOT_LIMITS`). */
const LIMITS = {
  softReserves: { min: 1, max: 10 },
  closeMinutes: { min: 0, max: 1440 },
  remindMinutes: { min: 1, max: 1440 },
};

type Numbers = Record<keyof typeof LIMITS, number>;

/**
 * A Loot System plugin (event sign-ups' plugin kind, shown in the Plugins tab): a group of
 * soft-reserves on softres.it, with its own settings and the Recurring Events whose events use
 * it. One per group that keeps its own reserves: a main raid on Wednesday and Sunday, an alt raid
 * on Tuesday in the same instance. A Recurring Event is in one Loot System at most.
 */
export function LootSystemForm({ guild, editing }: PluginFormProps<'LOOT_SYSTEM'>) {
  const { save, busy, error, dialog, back } = usePluginSave(guild, 'LOOT_SYSTEM', editing);
  const config = editing?.config;
  const [name, setName] = useState(editing?.name ?? '');
  const [numbers, setNumbers] = useState<Numbers>({
    softReserves: config?.softReserves ?? 1,
    closeMinutes: config?.closeMinutes ?? 5,
    remindMinutes: config?.remindMinutes ?? 60,
  });
  const [recurringEventIds, setRecurringEventIds] = useState<string[]>(
    config?.recurringEventIds ?? [],
  );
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
        name: name.trim() || 'Loot System',
        config: {
          lootSystem: 'SOFTRES',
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
        }: for each raid and lockout the bot makes a softres.it sheet with ${numbers.softReserves} soft-reserve${numbers.softReserves === 1 ? '' : 's'} per character, links it on their posts, closes it ${numbers.closeMinutes} minutes before the raid, and ${numbers.remindMinutes} minutes before each raid replies to its post mentioning who hasn’t reserved.`,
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
            Soft-reserves on softres.it for a group of raids: its events of one raid and lockout
            share a sheet. Add one per group that keeps its own reserves, such as a main raid and an
            alt raid. When each raid’s lockout resets is on the{' '}
            <Link to={guildPath(guild, 'signup/raids')}>Raid Instance Config</Link> tab.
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
            Soft-reserves
            {number('softReserves')}
            <small>Per character, on softres.it.</small>
          </label>
          <label className="field">
            <span className="field-label">
              Closes
              <Help>
                Minutes before the first of its raids in the lockout. softres.it locks the sheet
                then, and the posts say it closed.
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
        </div>
      </PluginFormFrame>
    </>
  );
}
