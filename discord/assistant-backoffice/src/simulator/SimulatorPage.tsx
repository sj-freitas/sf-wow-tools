import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ClassMark } from '../ClassMark';
import { useClassColor } from '../classColor';
import { guildPath } from '../guildPath';
import { WandIcon } from '../Icons';
import { InlineSpinner, Spinner } from '../Loading';
import { RoleMark } from '../RoleMark';
import { showToast } from '../toast';
import type { Guild, Role } from '../types';
import { ROLE_CATEGORIES, ROLE_NAME } from '../signup/labels';
import { pickRaid, type Candidate } from '../signup/raidComposition';
import { arrangeGroups } from '../signup/raidGroups';
import type { RaidSize } from '../signup/signupApi';
import '../signup/signup.css';
import './simulator.css';
import {
  fetchSimulation,
  updateSimulation,
  type Placement,
  type RosterSimulationDetail,
  type SimulationCharacter,
} from './simulatorApi';

/** How long after the last change the arrangement is saved (a few quick moves make one save). */
const SAVE_DELAY_MS = 700;
const GROUP_SIZE = 5;

/** Character id -> where it sits. */
type Places = Record<string, Placement>;

/**
 * `/plugins/simulator/:id`: one Roster Simulator. Its bench is everyone on the roster who passes
 * its filters, read fresh each time this page loads, so it follows the roster; clicking a name
 * picks it up and clicking a place puts it there, which works by touch as well as by mouse.
 * Autosort is the raid setup's own (`pickRaid` and `arrangeGroups`), so a simulation composes
 * exactly as a real raid night would. Nothing here reaches Discord.
 */
export function SimulatorPage({ guild }: { guild: Guild }) {
  const { id } = useParams();
  const [simulation, setSimulation] = useState<RosterSimulationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [places, setPlaces] = useState<Places>({});
  const [picked, setPicked] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sorting, setSorting] = useState(false);
  const classColor = useClassColor(guild.gameVersion);

  // The save is debounced, and only the latest arrangement is kept: a burst of moves is one write.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<Places>({});

  useEffect(() => {
    if (!id) return;
    fetchSimulation(id)
      .then((found) => {
        setSimulation(found);
        setPlaces(found.placements);
        latest.current = found.placements;
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [id]);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const save = useCallback(
    (next: Places) => {
      if (!id) return;
      latest.current = next;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        setSaving(true);
        updateSimulation(id, { placements: latest.current })
          .catch((err: unknown) => showToast(err instanceof Error ? err.message : String(err)))
          .finally(() => setSaving(false));
      }, SAVE_DELAY_MS);
    },
    [id],
  );

  const change = useCallback(
    (next: Places) => {
      setPlaces(next);
      save(next);
    },
    [save],
  );

  const characters = useMemo(() => simulation?.characters ?? [], [simulation]);
  const groupCount = Math.max(1, Math.ceil((simulation?.raidSize ?? 40) / GROUP_SIZE));
  const bench = characters.filter((character) => !places[character.id]);

  /** The role a character counts as here: the spec it mains, else its only role, else none. */
  const roleOf = useCallback(
    (character: SimulationCharacter): Role | null =>
      character.mainSpec ?? (character.roles.length === 1 ? character.roles[0] : null),
    [],
  );

  const inRaid = characters.filter((character) => places[character.id]);
  const countOf = (role: Role) => inRaid.filter((character) => roleOf(character) === role).length;

  /** Picks someone up, or puts whoever is held into this place (empty: swap with what is there). */
  const putAt = (group: number, slot: number) => {
    const here = inRaid.find(
      (character) => places[character.id].group === group && places[character.id].slot === slot,
    );
    if (picked === null) {
      if (here) setPicked(here.id);
      return;
    }
    const from = places[picked];
    const next: Places = { ...places, [picked]: { group, slot } };
    // Someone was already there: they go where the held one came from, or to the bench.
    if (here && here.id !== picked) {
      if (from) next[here.id] = from;
      else delete next[here.id];
    }
    change(next);
    setPicked(null);
  };

  /** Sends whoever is held back to the bench, or picks nobody up. */
  const toBench = () => {
    if (picked === null) return;
    const next = { ...places };
    delete next[picked];
    change(next);
    setPicked(null);
  };

  /** The raid setup's own Autosort: it picks from the bench, then arranges the groups. */
  const autosort = () => {
    if (!simulation) return;
    setSorting(true);
    try {
      const candidates: Candidate[] = characters.map((character) => ({
        id: character.id,
        role: roleOf(character),
        characterRoles: character.roles,
        // Nobody has answered a sign-up here: everyone is simply available.
        status: 'AVAILABLE',
        placed: Boolean(places[character.id]),
      }));
      const pick = pickRaid({
        people: candidates,
        // A simulation has no sign-ups, so nobody outranks anybody.
        officers: new Set<string>(),
        seed: simulation.id,
        size: simulation.raidSize as RaidSize,
      });
      const chosen = new Set([...inRaid.map((character) => character.id), ...pick.chosen]);
      const members = characters
        .filter((character) => chosen.has(character.id))
        .map((character) => ({
          id: character.id,
          characterClass: character.class,
          role: roleOf(character),
          group: places[character.id]?.group ?? null,
        }));
      const { groups } = arrangeGroups(members, GROUP_SIZE, groupCount);
      change(
        Object.fromEntries(
          groups.flatMap((ids, group) =>
            ids.map((memberId, slot) => [memberId, { group: group + 1, slot }]),
          ),
        ),
      );
      setPicked(null);
      showToast(
        pick.missing > 0
          ? `Sorted: ${chosen.size} in, ${pick.missing} ${pick.missing === 1 ? 'place' : 'places'} nobody is left for`
          : `Sorted: ${chosen.size} in the groups`,
      );
    } finally {
      setSorting(false);
    }
  };

  const clear = () => {
    change({});
    setPicked(null);
    showToast('Everyone is back on the bench');
  };

  if (error !== null) return <p className="status-error">{error}</p>;
  if (simulation === null) return <Spinner />;

  /** One name, as the raid setup draws them: class colour, role and class marks. */
  const chip = (character: SimulationCharacter) => {
    const role = roleOf(character);
    return (
      <button
        key={character.id}
        type="button"
        className={
          picked === character.id
            ? 'setup-chip setup-chip-selected'
            : 'setup-chip setup-chip-classed'
        }
        style={{ '--class-color': classColor(character.class) } as React.CSSProperties}
        onClick={() => setPicked(picked === character.id ? null : character.id)}
      >
        {role && (
          <RoleMark gameVersion={guild.gameVersion} role={role} label={ROLE_NAME[role]} tip />
        )}
        <ClassMark gameVersion={guild.gameVersion} className={character.class} />
        <span className="setup-chip-name">{character.name}</span>
      </button>
    );
  };

  return (
    <div className="tasks simulator">
      <Link className="back-link" to={guildPath(guild, 'plugins')}>
        ← Plugins
      </Link>
      <div className="card-body">
        <div className="simulator-head">
          <div>
            <h3>{simulation.name}</h3>
            <p className="muted">
              {simulation.raidSize}-man ·{' '}
              {simulation.filterText === '' ? 'the whole roster' : `only ${simulation.filterText}`}{' '}
              · {simulation.characters.length}{' '}
              {simulation.characters.length === 1 ? 'character' : 'characters'}
            </p>
          </div>
          <div className="simulator-actions">
            <button type="button" className="btn btn-sm" onClick={autosort} disabled={sorting}>
              {sorting ? <InlineSpinner /> : <WandIcon />} Autosort
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={clear}
              disabled={inRaid.length === 0}
            >
              Clear
            </button>
            <Link
              className="btn btn-sm"
              to={guildPath(guild, `plugins/simulator/${simulation.id}/edit`)}
            >
              Filters
            </Link>
          </div>
        </div>

        {/* Always there, so placing someone never moves the board below it. */}
        <div className="setup-counts">
          {ROLE_CATEGORIES.map(({ role, label }) => (
            <span key={role} className="setup-count">
              <RoleMark gameVersion={guild.gameVersion} role={role} label={label} tip />
              <strong className="setup-count-number">{countOf(role)}</strong>
            </span>
          ))}
          <span className="setup-count muted">
            In the raid
            <strong className="setup-count-number setup-count-total">
              {inRaid.length}/{simulation.raidSize}
            </strong>
          </span>
          <span className="setup-count muted">{saving ? <InlineSpinner /> : null}</span>
        </div>

        <div className="setup-board">
          <div className="setup-groups">
            {Array.from({ length: groupCount }, (_, index) => index + 1).map((group) => (
              <div key={group} className="setup-group">
                <h4>Group {group}</h4>
                {Array.from({ length: GROUP_SIZE }, (_, slot) => slot).map((slot) => {
                  const here = inRaid.find(
                    (character) =>
                      places[character.id].group === group && places[character.id].slot === slot,
                  );
                  return (
                    <div
                      key={slot}
                      className={
                        picked !== null && !here ? 'setup-slot setup-slot-target' : 'setup-slot'
                      }
                      onClick={() => putAt(group, slot)}
                    >
                      {here ? (
                        chip(here)
                      ) : (
                        // Always the same word, so picking someone up moves nothing: where they
                        // can go is said by the highlight (`setup-slot-target`), as in the setup.
                        <span className="setup-empty">Empty</span>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div
            className={
              picked !== null && places[picked] ? 'setup-bench setup-slot-target' : 'setup-bench'
            }
            onClick={toBench}
          >
            <h4>
              Bench{' '}
              <span className="muted">
                {bench.length} of {simulation.characters.length}
              </span>
            </h4>
            {bench.length === 0 ? (
              <p className="empty">Everyone who passes the filters is in a group.</p>
            ) : (
              <div className="setup-bench-list">{bench.map(chip)}</div>
            )}
          </div>
        </div>
        <small className="muted">
          Click a name to pick it up, then a place to put it there. Nothing here is posted to
          Discord.
        </small>
      </div>
    </div>
  );
}
