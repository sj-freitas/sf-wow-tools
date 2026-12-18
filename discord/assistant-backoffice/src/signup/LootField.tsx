import { useGames } from '../game';
import { Help } from '../Help';
import { OneLine } from '../OneLine';
import { formatWhen } from '../time';
import { raidOf } from './raids';
import type { EventLoot, RaidConfigs } from './signupApi';

/** What the tick box will do, in one line: the raid it found and its loot system. */
function noteOf({
  configs,
  raidName,
  checked,
  usesCharacters,
}: {
  configs: RaidConfigs | null | undefined;
  raidName: string | null;
  checked: boolean;
  usesCharacters: boolean;
}): string {
  if (configs === undefined) return '';
  if (configs === null) return 'Couldn’t read the raids’ loot systems.';
  if (!usesCharacters) return 'Only for events people sign up to with characters.';
  if (!configs.pluginOn) return 'Needs the Loot System plugin (Plugins tab).';
  if (!checked) return 'Off: no soft-reserves for this event.';
  if (!raidName) return 'Name the raid in Location to use its loot system.';
  const raid = configs.raids.find((r) => r.raidName === raidName);
  if (!raid || raid.lootSystem === 'NONE') {
    return `${raidName} has no loot system: Officers set one on Raid Instance Config.`;
  }
  return `${raidName}: ${raid.softReserves} soft-reserve${raid.softReserves === 1 ? '' : 's'} per character on softres.it, one sheet per lockout.`;
}

/**
 * **Soft-reserve**: the event uses its raid's loot system (the Loot System plugin, set per raid on
 * the Raid Instance Config tab). On by default. Shared by the event form and Recurring Event
 * plugins. Always shown, locked while it can't apply (a members event, the plugin off), with one
 * line under it saying what it will do, so typing the location or loading moves nothing.
 */
export function LootField({
  guild,
  configs,
  checked,
  onChange,
  usesCharacters,
  location,
  title,
  loot,
  timezone,
}: {
  guild: { gameVersion: string };
  configs: RaidConfigs | null | undefined;
  checked: boolean;
  onChange: (checked: boolean) => void;
  usesCharacters: boolean;
  /** The event's location and name: the raid is read from them, as the API does. */
  location: string;
  title: string;
  /** Editing an event: its sheet, once it has one. */
  loot?: EventLoot | null;
  /** The guild's server time, for the closing time. */
  timezone: string;
}) {
  const games = useGames();
  const raidName = raidOf(games, guild.gameVersion, location, title)?.name ?? null;
  const locked = !usesCharacters || !configs?.pluginOn;
  const note = noteOf({ configs, raidName, checked, usesCharacters });
  return (
    <div className="field field-wide signup-loot">
      <span className="field-label">
        Loot
        <Help>
          Uses the raid’s loot system, which Officers set on Raid Instance Config. With
          soft-reserves, the raid’s events of a lockout share one softres.it sheet, linked on the
          post and closed before the raid, and the bot reminds who hasn’t reserved yet.
        </Help>
      </span>
      <label className="field-toggle">
        <input
          type="checkbox"
          checked={checked}
          disabled={locked}
          onChange={(e) => onChange(e.target.checked)}
        />
        Soft-reserve
      </label>
      {/* One line whatever it says, cut short with … (a tap shows all of it): typing or
          ticking moves nothing. */}
      <small className="signup-loot-note">
        {loot && checked && !locked ? (
          <>
            <a href={loot.url} target="_blank" rel="noreferrer">
              Its softres.it sheet
            </a>
            <OneLine
              text={
                loot.closed
                  ? 'closed.'
                  : `${loot.softReserves} per character, closes ${formatWhen(loot.closesAt, timezone)}.`
              }
            />
          </>
        ) : (
          <OneLine text={note || '\u00a0'} />
        )}
      </small>
    </div>
  );
}
