import { useGames } from '../game';
import { Help } from '../Help';
import { OneLine } from '../OneLine';
import { Select } from '../Select';
import { formatWhen } from '../time';
import { raidOf } from './raids';
import type { EventLoot, LootInfo } from './signupApi';

/** What the field will do, in one line: the Loot System picked and the raid it found. */
function noteOf({
  info,
  value,
  raidName,
  usesCharacters,
  readOnly,
}: {
  info: LootInfo | null | undefined;
  value: string | null;
  raidName: string | null;
  usesCharacters: boolean;
  readOnly: boolean;
}): string {
  if (info === undefined) return '';
  if (info === null) return 'Couldn’t read the guild’s Loot Systems.';
  if (!usesCharacters) return 'Only for events people sign up to with characters.';
  if (info.groups.length === 0) return 'Add a Loot System on the Plugins tab to use soft-reserves.';
  const group = info.groups.find((g) => g.id === value);
  if (readOnly) {
    return group
      ? `Set on the Loot System “${group.name}” (Plugins tab), which covers this Recurring Event.`
      : 'No Loot System covers this Recurring Event: add it to one on the Plugins tab.';
  }
  if (value === null) return 'No soft-reserves.';
  if (!group) return 'That Loot System is gone: pick another.';
  if (!raidName) return 'Name the raid in Location to use soft-reserves.';
  const system = info.systems.find((s) => s.id === group.lootSystem);
  if (!system?.raids.includes(raidName)) {
    return `${system?.name ?? 'Its loot system'} doesn’t have ${raidName}.`;
  }
  if (!group.enabled) return `${group.name} is paused: no sheet until it is resumed.`;
  return `${raidName}: ${group.softReserves} soft-reserve${group.softReserves === 1 ? '' : 's'} per character on ${system.name}, ${group.name}’s sheet for the lockout.`;
}

/**
 * **Soft-reserve**: the Loot System plugin whose soft-reserves the event uses, or none (each Loot
 * System is a group with its own sheets, settings and Recurring Events). On the event form it is
 * picked (none by default; an event a Recurring Event posts gets the one that covers it). On a
 * Recurring Event's form it is read-only (`onChange` left out): the Loot System says which
 * Recurring Events it covers. Always shown, locked while it can't apply (a members event, no Loot
 * System yet), with one line under it saying what it will do, so typing the location or loading
 * moves nothing.
 */
export function LootField({
  guild,
  info,
  value,
  onChange,
  usesCharacters,
  location,
  title,
  loot,
  timezone,
}: {
  guild: { gameVersion: string };
  /** The guild's Loot Systems (`useLoot`). */
  info: LootInfo | null | undefined;
  /** The Loot System's plugin id, null for none. */
  value: string | null;
  /** Left out: read-only (a Recurring Event's form). */
  onChange?: (value: string | null) => void;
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
  const groups = info?.groups ?? [];
  const readOnly = !onChange;
  const locked = readOnly || !usesCharacters || groups.length === 0;
  const note = noteOf({ info, value, raidName, usesCharacters, readOnly });
  return (
    <div className="field field-wide signup-loot">
      <span className="field-label">
        Soft-reserve
        <Help>
          The Loot System whose soft-reserves on softres.it it uses. Each Loot System (Plugins tab)
          has its own settings and sheets: its raids of one lockout share a sheet, linked on the
          post and closed before the raid, and the bot reminds who hasn’t reserved yet.
        </Help>
      </span>
      <Select
        value={value ?? ''}
        onChange={(v) => onChange?.(v === '' ? null : v)}
        disabled={locked}
        aria-label="Soft-reserve"
      >
        <option value="">None</option>
        {groups.map((group) => (
          <option key={group.id} value={group.id}>
            {group.enabled ? group.name : `${group.name} (paused)`}
          </option>
        ))}
        {/* One that is gone still shows, so the form doesn't change it on its own. */}
        {value !== null && info && !groups.some((group) => group.id === value) && (
          <option value={value}>Removed Loot System</option>
        )}
      </Select>
      {/* One line whatever it says, cut short with … (a tap shows all of it): typing or picking
          moves nothing. */}
      <small className="signup-loot-note">
        {loot && value !== null && !readOnly ? (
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
          <OneLine text={note || ' '} />
        )}
      </small>
    </div>
  );
}
