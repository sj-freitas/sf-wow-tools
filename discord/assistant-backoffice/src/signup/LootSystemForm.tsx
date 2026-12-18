import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { guildPath } from '../guildPath';
import { PluginFormFrame, type PluginFormProps } from '../plugins/PluginFormFrame';
import { usePluginSave } from '../plugins/usePluginSave';

/**
 * A Loot System plugin (event sign-ups' plugin kind, shown in the Plugins tab): only its name. Each
 * raid's loot system is set on the Raid Instance Config tab, and each event ticks Soft-reserve.
 */
export function LootSystemForm({ guild, editing }: PluginFormProps<'LOOT_SYSTEM'>) {
  const { save, busy, error, dialog, back } = usePluginSave(guild, 'LOOT_SYSTEM', editing);
  const [name, setName] = useState(editing?.name ?? '');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    save(
      { name: name.trim() || 'Loot System', config: {} },
      {
        title: 'Add Loot System?',
        message:
          'For the raids with a loot system on Raid Instance Config, the bot will make a softres.it sheet per lockout for the events that tick Soft-reserve, link it on their posts, close it before the raid, and reply to each post mentioning who hasn’t reserved.',
      },
    );
  };

  return (
    <>
      {dialog}
      <PluginFormFrame
        title={editing ? `Edit ${editing.name}` : 'New Loot System'}
        intro={
          <>
            Soft-reserves on softres.it for your raids. Set each raid’s on the{' '}
            <Link to={guildPath(guild, 'signup/raids')}>Raid Instance Config</Link> tab; events tick
            Soft-reserve (on by default) to use it. Pause it here to stop making sheets and
            reminders.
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
          </label>
        </div>
      </PluginFormFrame>
    </>
  );
}
