import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import {
  createCharacter,
  fetchAttributes,
  fetchMigratableCharacters,
  migrateCharacter,
  setCharacterAttributes,
  updateCharacter,
} from './api';
import { AttributeChip } from './AttributeChip';
import { MultiSelect } from './MultiSelect';
import { fetchArmoryCharacter } from './api';
import { DiscordName } from './DiscordName';
import {
  classNamesOf,
  gameOf,
  racesOf,
  requiresLastName,
  rolesOfClass,
  useArmory,
  useGames,
} from './game';
import { LockIcon } from './Icons';
import { InlineSpinner, Spinner } from './Loading';
import { FormStatus, OneLine } from './OneLine';
import { PlayerPicker } from './PlayerPicker';
import {
  ROLE_LABELS,
  type ArmorySpec,
  type Character,
  type Guild,
  type GuildAttribute,
  type Role,
  type User,
} from './types';
import { Select } from './Select';

interface Props {
  guild: Guild;
  /** The logged-in user: Officers add characters for themselves unless they pick someone else. */
  currentUser: User;
  /** When set the form edits this character instead of adding one. */
  /** `playerId` is '' for an unclaimed character (no player yet): an Officer may give it one, or not. */
  editing?: { character: Character; playerLabel: string; playerId: string };
  onSaved: () => void;
  onCancel: () => void;
}

const ROLE_OPTIONS = (Object.keys(ROLE_LABELS) as Role[]).map((role) => ({
  value: role,
  label: ROLE_LABELS[role],
}));

// Letters of any alphabet (combining marks allowed), no digits or punctuation; the API is the
// authority, this only gives early feedback.
const NAME_PATTERN = '\\p{L}[\\p{L}\\p{M}]*';
const NAME_HINT = 'Letters only (any alphabet), 2 to 12 letters.';

export function CharacterForm({ guild, currentUser, editing, onSaved, onCancel }: Props) {
  const initial = editing?.character;
  const games = useGames();
  const game = gameOf(games, guild.gameVersion);
  const lastNameRequired = requiresLastName(games, guild.gameVersion);
  // The races of the guild's faction, and which classes each can be. Adding a character starts with
  // the race: the class is locked until one is chosen, and then offers what that race can be.
  const races = racesOf(game, guild.faction);
  const [race, setRace] = useState(initial?.race ?? '');
  const allClasses = classNamesOf(game);
  // A character must have a race before a class.
  const classLocked = races.length > 0 && race === '';
  const classOptions = classLocked
    ? []
    : race
      ? (races.find((r) => r.race === race)?.classes ?? allClasses)
      : allClasses;
  // Only versions that say so have last names; for the others the field is not there.
  const showLastName = lastNameRequired;

  /**
   * A character its player verified on Battle.net is theirs to describe: its name, class, race and
   * level, and who plays it. What the guild makes of it — the roles it plays here, its main spec
   * and its attributes — stays the guild's, so an Officer editing someone else's verified
   * character changes those and sees the rest as its player left it (the API draws the same line).
   */
  const lockedToPlayer = Boolean(initial?.verified) && editing?.playerId !== currentUser.discordId;

  // Who plays it: the logged-in user for a new character, the current owner when editing.
  const [discordUserId, setDiscordUserId] = useState(editing?.playerId ?? currentUser.discordId);
  const [firstName, setFirstName] = useState(initial?.firstName ?? '');
  const [lastName, setLastName] = useState(initial?.lastName ?? '');
  const [characterClass, setCharacterClass] = useState<string>(initial?.class ?? '');
  // The roles it plays in THIS guild (the API keeps them on the membership as well as on the
  // character, so another guild that has set its own keeps those).
  const [roles, setRoles] = useState<Role[]>(initial?.roles ?? []);
  // The spec it mainly plays in THIS guild (the API keeps it on the membership, not the character):
  // '' is "not set". Always one of the roles above, so dropping a role drops the main spec with it.
  const [mainSpec, setMainSpec] = useState<Role | ''>(initial?.mainSpec ?? '');
  const applyRoles = (next: Role[]) => {
    setRoles(next);
    setMainSpec((current) => (current !== '' && next.includes(current) ? current : ''));
  };

  // Roles depend on the class the way the class depends on the race: locked until a class is
  // chosen, then only what the class can play (every role when the version does not say).
  const roleOptionsFor = (className: string) => {
    const allowed = rolesOfClass(game, className);
    return allowed.length > 0
      ? ROLE_OPTIONS.filter((option) => allowed.includes(option.value))
      : ROLE_OPTIONS;
  };
  const roleLocked = characterClass === '';
  const roleOptions = roleLocked ? [] : roleOptionsFor(characterClass);

  /**
   * Changing the class keeps the roles the new class can play and drops the others. A class that
   * plays only one role gets it selected: there is nothing else to choose.
   */
  const applyClass = (next: string) => {
    setCharacterClass(next);
    const options = next === '' ? [] : roleOptionsFor(next);
    setRoles((current) => {
      const next =
        options.length === 1
          ? [options[0].value]
          : current.filter((role) => options.some((option) => option.value === role));
      setMainSpec((spec) => (spec !== '' && next.includes(spec) ? spec : ''));
      return next;
    });
  };

  /** Changing the race keeps the class only if the new race can be it; otherwise it is cleared. */
  const changeRace = (next: string) => {
    setRace(next);
    const allowed = races.find((r) => r.race === next)?.classes ?? [];
    applyClass(allowed.includes(characterClass) ? characterClass : '');
  };
  const [level, setLevel] = useState(initial ? String(initial.level) : '');
  // Editing: the guild's attributes and which this character has. Officers set them (a guild says
  // with them what a main, a switcher… is); everyone else sees them.
  const [attributes, setAttributes] = useState<GuildAttribute[]>([]);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  // Editing, the form waits for them: arriving later, they would push the buttons down.
  const [attributesLoaded, setAttributesLoaded] = useState(false);
  const initialId = initial?.id;
  useEffect(() => {
    if (!initialId) return;
    fetchAttributes(guild.id)
      .then((all) => {
        setAttributes(all);
        setPicked(new Set(all.filter((a) => a.characterIds.includes(initialId)).map((a) => a.id)));
      })
      .catch(() => setAttributes([]))
      .finally(() => setAttributesLoaded(true));
  }, [guild.id, initialId]);
  const togglePicked = (id: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const [error, setError] = useState<string | null>(null);

  // Adding a character: the chosen player's characters already on this server and faction, not in
  // this guild yet — "migrate" one instead of creating a duplicate of the same character.
  const [migratable, setMigratable] = useState<Character[]>([]);
  const [toMigrate, setToMigrate] = useState('');
  const [migrating, setMigrating] = useState(false);
  useEffect(() => {
    if (initial || discordUserId === '') {
      setMigratable([]);
      return;
    }
    let current = true;
    fetchMigratableCharacters(guild.id, discordUserId)
      .then((found) => {
        if (!current) return;
        setMigratable(found);
        setToMigrate(found[0]?.id ?? '');
      })
      .catch(() => current && setMigratable([]));
    return () => {
      current = false;
    };
  }, [guild.id, discordUserId, initial]);

  const runMigrate = () => {
    if (toMigrate === '') return;
    setError(null);
    setMigrating(true);
    migrateCharacter(guild.id, toMigrate)
      .then(onSaved)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setMigrating(false));
  };

  // Fill race, class and level from the armory of the guild's version, with the name typed above
  // (anyone adding or editing a character; only when the version has an armory to ask). Adding
  // one, it is also looked up by itself once the name has been typed (a pause in typing).
  const armory = Boolean(useArmory() && game?.armoryNamespace);
  const nameTyped = firstName.trim().length >= 2 && (!showLastName || lastName.trim().length >= 2);
  const [armoryBusy, setArmoryBusy] = useState(false);
  const [armoryNote, setArmoryNote] = useState<{
    kind: 'ok' | 'error' | 'muted';
    text: string;
  } | null>(null);
  // Race, class, roles or level chosen by hand: a lookup made by itself then doesn't overwrite them.
  const [handPicked, setHandPicked] = useState(false);
  // Only the answer for the name as it is now counts (typing on makes earlier ones stale).
  const lookupId = useRef(0);
  const loadFromArmory = (auto = false) => {
    const id = ++lookupId.current;
    setArmoryBusy(true);
    setArmoryNote(null);
    fetchArmoryCharacter(guild.id, firstName.trim(), showLastName ? lastName.trim() : '')
      .then((found) => {
        if (id !== lookupId.current) return;
        if (auto && handPicked) {
          setArmoryNote({
            kind: 'muted',
            text: `In the armory: ${found.name}, ${found.race} ${found.class}, level ${found.level}. Load from armory fills it in.`,
          });
          return;
        }
        const raceEntry = races.find((r) => r.race.toLowerCase() === found.race.toLowerCase());
        const className = allClasses.find((c) => c.toLowerCase() === found.class.toLowerCase());
        const problems: string[] = [];
        if (raceEntry) setRace(raceEntry.race);
        else if (races.length > 0)
          problems.push(`${found.race} is not a race of this guild's faction`);
        const classFits = className && (!raceEntry || raceEntry.classes.includes(className));
        applyClass(classFits ? className : '');
        if (!className) problems.push(`${guild.gameVersion} has no ${found.class} class`);
        else if (!classFits)
          problems.push(`${found.race} cannot be a ${found.class} in ${guild.gameVersion}`);
        setLevel(String(Math.min(100, Math.max(1, found.level))));
        // EXPERIMENTAL: the roles of its specs, worked out from its talents (those the class can
        // play here; the class's first spec when the talents didn't tell).
        const playable = classFits ? roleOptionsFor(className).map((option) => option.value) : [];
        const roles = found.specs.roles.filter((role) => playable.includes(role));
        if (roles.length > 0) applyRoles(roles);
        const specText = (spec: ArmorySpec) =>
          `${spec.spec} (${ROLE_LABELS[spec.role]}${spec.guessed ? ', assumed' : `, ${spec.points} points`})`;
        const specsText = found.specs.main
          ? ` Specs (experimental): ${specText(found.specs.main)}${found.specs.secondary ? `, then ${specText(found.specs.secondary)}` : ''}.`
          : '';
        const summary = `${found.name}: ${found.race} ${found.class}, level ${found.level}.${specsText}`;
        setArmoryNote(
          problems.length === 0
            ? { kind: 'ok', text: `Loaded ${summary}` }
            : { kind: 'error', text: `Loaded ${summary} Not filled in: ${problems.join('; ')}.` },
        );
      })
      .catch((err: unknown) => {
        if (id !== lookupId.current) return;
        const message = err instanceof Error ? err.message : String(err);
        // Looked up by itself: a name not (yet) in the armory is no error, just a note.
        setArmoryNote({
          kind: auto ? 'muted' : 'error',
          text: `${message} Fill the character in by hand.`,
        });
      })
      .finally(() => id === lookupId.current && setArmoryBusy(false));
  };
  const autoLoad = useRef(loadFromArmory);
  useEffect(() => {
    autoLoad.current = loadFromArmory;
  });
  const nameLooksUp =
    armory &&
    !initial &&
    /^\p{L}{2,12}$/u.test(firstName.trim()) &&
    (!showLastName || /^\p{L}{2,12}$/u.test(lastName.trim()));
  useEffect(() => {
    if (!nameLooksUp) return;
    // After a pause in typing, not on every key.
    const timer = setTimeout(() => autoLoad.current(true), 700);
    return () => clearTimeout(timer);
  }, [nameLooksUp, firstName, lastName]);

  // A full name pasted into either name field ("Shivan Darkwhisp", or "Shivan-Darkwhisp") fills
  // both: the first name in one, the last name in the other.
  const pasteFullName = (event: ClipboardEvent<HTMLInputElement>) => {
    if (!showLastName) return;
    const parts = event.clipboardData
      .getData('text')
      .trim()
      .split(/[\s-]+/);
    if (parts.length !== 2) return;
    event.preventDefault();
    setFirstName(parts[0]);
    setLastName(parts[1]);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    // An unclaimed character can stay unclaimed; anything else needs its player.
    const stillUnclaimed = editing?.playerId === '' && discordUserId === '';
    if (guild.isOfficer && discordUserId === '' && !stillUnclaimed) {
      setError('Pick a player from the search results, or paste their Discord user ID.');
      return;
    }
    // A character that already has a last name keeps it when its version no longer shows the field.
    const last = showLastName ? lastName.trim() : (initial?.lastName ?? '');
    if (lastNameRequired && last === '') {
      setError(`Characters in ${guild.gameVersion} need a last name.`);
      return;
    }
    const fields = {
      // The API takes `Name` or `Name-Lastname`.
      name: last === '' ? firstName.trim() : `${firstName.trim()}-${last}`,
      class: characterClass,
      race,
      roles,
      level: level === '' ? undefined : Number(level),
    };
    // Only an Officer who picked someone else moves the character (or gives an unclaimed one its player).
    const moved =
      editing && guild.isOfficer && discordUserId !== '' && discordUserId !== editing.playerId
        ? discordUserId
        : undefined;
    (initial
      ? // Officers: its attributes first. A new name another character already has on the server
        // merges this one into that one, which takes them along (and this id is gone after).
        Promise.resolve(
          guild.isOfficer && picked
            ? setCharacterAttributes(guild.id, initial.id, [...picked])
            : undefined,
        ).then(() =>
          updateCharacter(guild.id, initial.id, {
            // Verified: only what the guild owns is sent. The rest is its player's, so it isn't
            // editable above and the API would refuse the edit for naming it at all.
            ...(lockedToPlayer ? { roles } : fields),
            // This guild's own: '' clears it. Sent after the roles, which the API checks it against.
            mainSpec: mainSpec === '' ? null : mainSpec,
            ...(moved ? { discordUserId: moved } : {}),
          }),
        )
      : createCharacter(guild.id, { ...fields, discordUserId: discordUserId || undefined })
    )
      .then(onSaved)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  };

  if (initial && !attributesLoaded) return <Spinner />;

  // Under "Load from armory", always one line: what the armory said (cut short; a tap shows all
  // of it), or what the button does, so a lookup never pushes the fields below it.
  const armoryLine = armoryBusy ? (
    <InlineSpinner className="muted" label="Looking it up in the armory…" />
  ) : armoryNote ? (
    <OneLine
      text={armoryNote.text}
      className={
        armoryNote.kind === 'ok' ? 'run-ok' : armoryNote.kind === 'error' ? 'status-error' : 'muted'
      }
    />
  ) : (
    <span className="muted">Fills race, class and level from the armory, with the name above.</span>
  );

  return (
    <form className="card-body" onSubmit={handleSubmit}>
      {/* At the top of the form, where it pushes none of the fields. */}
      {lockedToPlayer && (
        <p className="form-locked-note">
          <LockIcon />
          <span>
            Its player verified it on Battle.net, so what it is — its name, class, race and level —
            is theirs to change. The roles it plays in {guild.name}, its main spec and its
            attributes are yours.
          </span>
        </p>
      )}
      <div className="form-grid form-grid-3">
        {(editing || guild.isOfficer) && (
          <div className="field field-wide">
            Discord user
            {editing && (!guild.isOfficer || lockedToPlayer) ? (
              <div className="picked-player">
                <DiscordName label={editing.playerLabel} id={editing.playerId} />
              </div>
            ) : (
              <PlayerPicker
                guildId={guild.id}
                value={discordUserId}
                onChange={setDiscordUserId}
                self={{ discordId: currentUser.discordId, label: currentUser.displayName }}
                initial={
                  editing ? { discordId: editing.playerId, label: editing.playerLabel } : undefined
                }
              />
            )}
          </div>
        )}
        <label className="field">
          {showLastName ? 'First name' : 'Name'}
          <input
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            onPaste={pasteFullName}
            pattern={NAME_PATTERN}
            minLength={2}
            maxLength={12}
            title={NAME_HINT}
            disabled={lockedToPlayer}
            required
          />
        </label>
        {showLastName && (
          <label className="field">
            Last name
            <input
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              onPaste={pasteFullName}
              pattern={NAME_PATTERN}
              minLength={2}
              maxLength={12}
              title={NAME_HINT}
              disabled={lockedToPlayer}
              required={lastNameRequired}
            />
          </label>
        )}
        {armory && (
          // Under the name it reads: unlocked once the name is typed (both parts when the version
          // has last names).
          <div className="field field-wide armory-load">
            <span>
              <button
                type="button"
                className="btn"
                disabled={armoryBusy || !nameTyped || lockedToPlayer}
                title="Fills race, class and level from the armory, using the name above"
                onClick={() => loadFromArmory()}
              >
                {armoryBusy ? 'Loading…' : 'Load from armory'}
              </button>
            </span>
            <span className="armory-load-status" role="status">
              {armoryLine}
            </span>
          </div>
        )}
        {races.length > 0 && (
          <label className="field">
            Race
            <Select
              value={race}
              onChange={(v) => {
                setHandPicked(true);
                changeRace(v);
              }}
              disabled={lockedToPlayer}
              required
            >
              <option value="" disabled>
                Choose a race…
              </option>
              {races.map((r) => (
                <option key={r.race}>{r.race}</option>
              ))}
            </Select>
          </label>
        )}
        <label className="field">
          Class
          <Select
            value={characterClass}
            onChange={(v) => {
              setHandPicked(true);
              applyClass(v);
            }}
            disabled={classLocked || lockedToPlayer}
            required
            title={classLocked ? 'Choose a race first' : undefined}
          >
            <option value="" disabled>
              {classLocked ? 'Choose a race first' : 'Choose a class…'}
            </option>
            {classOptions.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </label>
        <div
          className="field"
          title={`The roles it plays in ${guild.name}; its other guilds keep their own`}
        >
          Roles in {guild.name}
          <MultiSelect
            options={roleOptions}
            value={roles}
            onChange={(next) => {
              setHandPicked(true);
              applyRoles(next);
            }}
            placeholder={roleLocked ? 'Choose a class first' : 'Select roles'}
            disabled={roleLocked}
          />
        </div>
        {initial && (
          <label className="field">
            Main spec in {guild.name}
            <Select
              value={mainSpec}
              onChange={(next) => setMainSpec(next as Role | '')}
              disabled={roles.length === 0}
              title={`The role it mainly plays in ${guild.name}; its other guilds keep their own`}
            >
              {/* With no role picked the reason sits inside the control, like the Roles field's
                  placeholder, so nothing has to appear beside it to explain the disabled state. */}
              <option value="">{roles.length === 0 ? 'Pick a role first' : 'Not set'}</option>
              {roles.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          </label>
        )}
        <label className="field">
          Level (optional)
          <input
            type="number"
            min={1}
            max={100}
            value={level}
            disabled={lockedToPlayer}
            onChange={(e) => {
              setHandPicked(true);
              setLevel(e.target.value);
            }}
          />
        </label>
      </div>
      {initial && attributes.length > 0 && picked && (
        <div className="field">
          Attributes
          {guild.isOfficer ? (
            <div className="roster-attribute-filter" role="group" aria-label="Attributes">
              {attributes.map((attribute) => (
                <button
                  key={attribute.id}
                  type="button"
                  aria-pressed={picked.has(attribute.id)}
                  className={
                    picked.has(attribute.id)
                      ? 'attribute-toggle attribute-toggle-on'
                      : 'attribute-toggle'
                  }
                  onClick={() => togglePicked(attribute.id)}
                >
                  <AttributeChip name={attribute.name} color={attribute.color} />
                </button>
              ))}
            </div>
          ) : picked.size > 0 ? (
            <div className="attribute-chips">
              {attributes
                .filter((attribute) => picked.has(attribute.id))
                .map((attribute) => (
                  <AttributeChip key={attribute.id} name={attribute.name} color={attribute.color} />
                ))}
            </div>
          ) : (
            <span className="muted">None. Officers set them.</span>
          )}
        </div>
      )}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={roles.length === 0}>
          {initial ? 'Save changes' : 'Add character'}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <FormStatus error={error} />
      {/* Found once a player is picked: under the buttons, where it pushes none of the fields. */}
      {!initial && migratable.length > 0 && (
        <div className="field migrate-list">
          <span>
            Already on this server: migrate an existing character instead of creating a new one
          </span>
          <div className="migrate-row">
            <Select value={toMigrate} onChange={(v) => setToMigrate(v)}>
              {migratable.map((character) => (
                <option key={character.id} value={character.id}>
                  {`${character.firstName} ${character.lastName}`.trim()} — {character.class}
                </option>
              ))}
            </Select>
            <button
              type="button"
              className="btn btn-sm"
              disabled={migrating || toMigrate === ''}
              onClick={runMigrate}
            >
              {migrating ? 'Migrating…' : 'Migrate'}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
