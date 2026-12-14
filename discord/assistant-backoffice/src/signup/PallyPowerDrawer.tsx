import { Drawer } from '../Drawer';
import { useGames } from '../game';
import { Help } from '../Help';
import { ClassMark } from '../ClassMark';
import { WandIcon, XCircleIcon } from '../Icons';
import { Select } from '../Select';
import { showToast } from '../toast';
import type { Guild } from '../types';
import { useConfirm } from '../useConfirm';
import { describePlan, planBlessings } from './blessingPlan';
import {
  BLESSING_CLASSES,
  BLESSING_LABEL,
  blessingClassOf,
  blessingsOf,
  isPaladin,
  type Blessing,
  type BlessingClass,
  type Blessings,
} from './blessings';
import { entryName } from './labels';
import type { Entry } from './signupApi';

/**
 * The Pally Power config of the setup: for each paladin in the groups, which blessing each class
 * gets, and the players who get something else. It is saved with the setup, carried by "Export for
 * addon", and sent to PallyPower in game by Raid Sort's Send Blessings.
 *
 * Everything shown is already in the groups: `placed`, in the setup's order. Changes go straight to
 * `onChange`, which saves with the rest of the setup, so there is nothing to confirm here.
 */
export function PallyPowerDrawer({
  guild,
  placed,
  everyone,
  blessings,
  onChange,
  onClose,
}: {
  guild: Guild;
  placed: readonly Entry[];
  /** Everyone who answered: a player can be benched after a blessing was set for them. */
  everyone: readonly Entry[];
  blessings: Blessings;
  onChange: (blessings: Blessings) => void;
  onClose: () => void;
}) {
  const games = useGames();
  const { confirm, dialog } = useConfirm();
  // Only the blessings this version of the game has (Forever: Wisdom, Might and Kings).
  const offered = (set?: Blessing | '') => blessingsOf(games, guild.gameVersion, set);
  const paladins = placed.filter(isPaladin);
  // Only the classes actually in the groups: a class nobody brings needs no blessing.
  const classes = BLESSING_CLASSES.filter((name) =>
    placed.some((entry) => blessingClassOf(entry.characterClass) === name),
  );

  const configOf = (paladinId: string) => blessings[paladinId] ?? { classes: {}, players: {} };
  const update = (paladinId: string, change: (was: Blessings[string]) => Blessings[string]) =>
    onChange({ ...blessings, [paladinId]: change(configOf(paladinId)) });

  const setClass = (paladinId: string, name: BlessingClass, blessing: string) =>
    update(paladinId, (was) => {
      const next = { ...was.classes };
      if (blessing) next[name] = blessing as Blessing;
      else delete next[name];
      return { ...was, classes: next };
    });

  /**
   * Fills the whole config in from the people in the groups (blessingPlan.ts), for the organiser to
   * change afterwards. It replaces what is there, so anything already set is confirmed first.
   */
  const suggest = async () => {
    const plan = planBlessings(placed, offered());
    const alreadySet = Object.keys(blessings).length > 0;
    if (
      alreadySet &&
      !(await confirm({
        title: 'Suggest blessings',
        message:
          'This replaces the blessings set here with suggested ones. You can change them afterwards.',
        confirmLabel: 'Suggest',
      }))
    ) {
      return;
    }
    onChange(plan.blessings);
    // A note over the page: a line in the drawer would push the paladins down.
    showToast(describePlan(plan), 8000);
  };

  const setPlayer = (paladinId: string, entryId: string, blessing: string) =>
    update(paladinId, (was) => {
      const next = { ...was.players };
      if (blessing) next[entryId] = blessing as Blessing;
      else delete next[entryId];
      return { ...was, players: next };
    });

  return (
    <Drawer title="Pally Power" onClose={onClose}>
      {dialog}
      <div className="pally">
        {paladins.length > 0 && (
          <div className="settings-actions">
            <button type="button" className="btn btn-sm" onClick={() => void suggest()}>
              <WandIcon /> Suggest
            </button>
            <Help>
              Works the whole config out from who is in the groups: every class gets what it lives
              on from the first paladin, Kings from the second, and the rest from a third. A
              Retribution paladin and a feral druid get Might of their own. Change anything
              afterwards: nothing here is final.
            </Help>
          </div>
        )}
        <p className="muted">
          What each paladin in the groups buffs. It goes out with <strong>Export for addon</strong>;
          in game, Raid Sort&rsquo;s <strong>Send Blessings</strong> loads it into PallyPower and
          sends it to every paladin in the raid.
          <Help>
            Sending it needs PallyPower running and the raid leader or an assistant: PallyPower
            takes a config from nobody else. A paladin this says nothing about is cleared, as
            PallyPower&rsquo;s own Preset button does. Send it once everyone is in the raid.
          </Help>
        </p>
        {paladins.length === 0 ? (
          <p className="muted">No paladin is in the groups yet.</p>
        ) : (
          paladins.map((paladin) => {
            const config = configOf(paladin.id);
            const overridden = Object.keys(config.players);
            // Everyone in the groups who has no blessing of their own from this paladin yet, and
            // whose class Pally Power has a column for.
            const addable = placed.filter(
              (entry) =>
                !overridden.includes(entry.id) && blessingClassOf(entry.characterClass) !== null,
            );
            return (
              <section key={paladin.id} className="pally-paladin">
                <h4 className="pally-paladin-name">
                  <ClassMark gameVersion={guild.gameVersion} className={paladin.characterClass} />
                  <span>{entryName(paladin)}</span>
                </h4>

                <div className="pally-grid">
                  {classes.map((name) => (
                    <label key={name} className="field pally-class">
                      <span className="pally-class-label">
                        {name.charAt(0) + name.slice(1).toLowerCase()}
                      </span>
                      <Select
                        value={config.classes[name] ?? ''}
                        onChange={(value) => setClass(paladin.id, name, value)}
                        aria-label={`${entryName(paladin)}: ${name.toLowerCase()}`}
                      >
                        <option value="">None</option>
                        {offered(config.classes[name]).map((blessing) => (
                          <option key={blessing} value={blessing}>
                            {BLESSING_LABEL[blessing]}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ))}
                </div>

                <strong className="field-label pally-players-title">
                  Players
                  <Help>
                    One player getting something else than their class does. In game it is sent as
                    PallyPower&rsquo;s own per-player assignment.
                  </Help>
                </strong>
                {overridden.map((entryId) => {
                  const player = everyone.find((entry) => entry.id === entryId);
                  // Benched (or gone) since it was set: said inline, so the row keeps its height.
                  const benched = player && !placed.some((entry) => entry.id === entryId);
                  return (
                    <div key={entryId} className="pally-player">
                      <span className="pally-player-name">
                        <ClassMark
                          gameVersion={guild.gameVersion}
                          className={player?.characterClass ?? null}
                        />
                        {/* A long name wraps rather than hiding behind a tooltip. */}
                        <span>
                          {player ? entryName(player) : 'No longer signed up'}
                          {benched && <span className="muted"> (not in the groups)</span>}
                        </span>
                      </span>
                      <Select
                        value={config.players[entryId] ?? ''}
                        onChange={(value) => setPlayer(paladin.id, entryId, value)}
                        aria-label={`${player ? entryName(player) : 'Player'}: blessing`}
                      >
                        {offered(config.players[entryId]).map((blessing) => (
                          <option key={blessing} value={blessing}>
                            {BLESSING_LABEL[blessing]}
                          </option>
                        ))}
                      </Select>
                      <button
                        type="button"
                        className="btn btn-sm btn-icon"
                        onClick={() => setPlayer(paladin.id, entryId, '')}
                        aria-label={`Remove ${player ? entryName(player) : 'this player'}`}
                        title="Remove"
                      >
                        <XCircleIcon />
                      </button>
                    </div>
                  );
                })}
                {/* Always here, so adding or removing a player doesn't move what is below. */}
                <div className="pally-player pally-player-add">
                  <Select
                    value=""
                    onChange={(entryId) => {
                      const player = placed.find((entry) => entry.id === entryId);
                      const name = blessingClassOf(player?.characterClass ?? null);
                      // Starts at what their class already gets, which is usually what you want to
                      // change by one step.
                      setPlayer(
                        paladin.id,
                        entryId,
                        (name && config.classes[name]) || offered()[0],
                      );
                    }}
                    disabled={addable.length === 0}
                    searchable={addable.length > 8}
                    aria-label={`${entryName(paladin)}: add a player`}
                  >
                    <option value="">
                      {addable.length === 0 ? 'Everyone has one' : 'Add a player…'}
                    </option>
                    {addable.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entryName(entry)}
                      </option>
                    ))}
                  </Select>
                </div>
              </section>
            );
          })
        )}
      </div>
    </Drawer>
  );
}
