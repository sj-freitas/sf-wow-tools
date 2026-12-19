import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { fetchAttributes } from '../api';
import { guildPath } from '../guildPath';
import { Spinner } from '../Loading';
import { Select } from '../Select';
import { EventCriteriaFields, type CriteriaValue } from '../signup/EventFields';
import { RAID_SIZES } from '../signup/signupApi';
import type { GuildAttribute, Guild } from '../types';
import { PluginFormFrame } from '../plugins/PluginFormFrame';
import {
  createSimulation,
  fetchSimulation,
  updateSimulation,
  type RosterSimulationDetail,
} from './simulatorApi';

/**
 * `/plugins/create/simulator` and `/plugins/simulator/:id/edit`: a Roster Simulator's name, how
 * many people it is for, and the filters that fill its bench — the same flags and level an event
 * asks for (`EventCriteriaFields`), read against the roster instead of against who signs up.
 */
export function SimulatorForm({ guild }: { guild: Guild }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const back = guildPath(guild, 'plugins');

  const [editing, setEditing] = useState<RosterSimulationDetail | null | undefined>(
    id ? null : undefined,
  );
  const [flags, setFlags] = useState<GuildAttribute[] | null>(null);
  const [name, setName] = useState('');
  const [raidSize, setRaidSize] = useState(40);
  const [criteria, setCriteria] = useState<CriteriaValue>({
    minLevel: '',
    allowedAttributeIds: [],
    excludedAttributeIds: [],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchAttributes(guild.id)
      .then(setFlags)
      .catch(() => setFlags([]));
  }, [guild.id]);

  useEffect(() => {
    if (!id) return;
    fetchSimulation(id)
      .then((simulation) => {
        setEditing(simulation);
        setName(simulation.name);
        setRaidSize(simulation.raidSize);
        setCriteria({
          minLevel: simulation.minLevel === null ? '' : String(simulation.minLevel),
          allowedAttributeIds: simulation.allowedAttributeIds,
          excludedAttributeIds: simulation.excludedAttributeIds,
        });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [id]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const input = {
      name: name.trim(),
      raidSize,
      minLevel: criteria.minLevel === '' ? null : Number(criteria.minLevel),
      allowedAttributeIds: criteria.allowedAttributeIds,
      excludedAttributeIds: criteria.excludedAttributeIds,
    };
    (id ? updateSimulation(id, input) : createSimulation(guild.id, input))
      .then((saved) => navigate(guildPath(guild, `plugins/simulator/${saved.id}`)))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
        setBusy(false);
      });
  };

  if (error !== null && editing === null) return <p className="status-error">{error}</p>;
  if (editing === null || flags === null) return <Spinner />;

  return (
    <PluginFormFrame
      title={id ? 'Roster Simulator' : 'Add a Roster Simulator'}
      intro="A raid setup with nobody signing up: everyone on the roster who passes the filters sits on the bench, and you put them in groups to try a composition. It never posts anything."
      back={back}
      busy={busy}
      error={error}
      editing={Boolean(id)}
      disabled={name.trim() === ''}
      onSubmit={handleSubmit}
    >
      <div className="form-grid form-grid-2">
        <label className="field">
          Name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            placeholder="Ideal 40-man"
          />
        </label>
        <label className="field">
          Raid size
          <Select value={String(raidSize)} onChange={(next) => setRaidSize(Number(next))}>
            {RAID_SIZES.map((size) => (
              <option key={size} value={String(size)}>
                {size}-man
              </option>
            ))}
          </Select>
        </label>
        <EventCriteriaFields value={criteria} onChange={setCriteria} flags={flags} usesCharacters />
      </div>
    </PluginFormFrame>
  );
}
