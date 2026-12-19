import { EVENT_KIND_LABELS, RAID_SIZES, type EventKind, type RaidSize } from './signupApi';
import { Help } from '../Help';
import { Select } from '../Select';
import { TriStateSelect } from '../TriStateSelect';
import { ATTRIBUTE_COLORS, type GuildAttribute } from '../types';

export const MAX_TITLE = 100;
export const MAX_DESCRIPTION = 2000;
/** The level the tick box asks for: the game's cap, which is what a raid wants. */
export const ONLY_LEVEL = 60;

/** What an event says about itself: shared by the event form and Recurring Event plugins. */
export interface EventText {
  kind: EventKind;
  title: string;
  location: string;
  description: string;
}

/** Type (when it can still be picked), name, location and description. */
export function EventTextFields({
  value,
  onChange,
  showKind,
}: {
  value: EventText;
  onChange: (value: EventText) => void;
  showKind: boolean;
}) {
  const set = (patch: Partial<EventText>) => onChange({ ...value, ...patch });
  return (
    <>
      {showKind && (
        <label className="field field-wide">
          <span className="field-label">
            Type <Help>Can’t be changed later.</Help>
          </span>
          <Select value={value.kind} onChange={(v) => set({ kind: v as EventKind })}>
            <option value="CHARACTERS">{EVENT_KIND_LABELS.CHARACTERS}</option>
            <option value="MEMBERS">{EVENT_KIND_LABELS.MEMBERS}</option>
          </Select>
        </label>
      )}
      <label className="field field-wide">
        Name
        <input
          value={value.title}
          onChange={(e) => set({ title: e.target.value })}
          maxLength={MAX_TITLE}
          placeholder="e.g. Molten Core, Warsong Gulch, Guild Meeting"
          required
        />
      </label>
      <label className="field field-wide">
        Location (optional)
        <input
          value={value.location}
          onChange={(e) => set({ location: e.target.value })}
          maxLength={100}
          placeholder="e.g. Naxxramas, or Goldshire inn"
        />
      </label>
      <label className="field field-wide">
        Description
        <textarea
          value={value.description}
          onChange={(e) => set({ description: e.target.value })}
          maxLength={MAX_DESCRIPTION}
          rows={5}
          placeholder="Shown in the post. Discord formatting works (**bold**, lists, links)."
        />
        <small>
          {value.description.length} / {MAX_DESCRIPTION}
        </small>
      </label>
    </>
  );
}

/** What each size is, in the picker. */
const RAID_SIZE_LABELS: Record<RaidSize, string> = {
  5: '5 (a dungeon)',
  10: '10',
  20: '20',
  40: '40',
};

/**
 * How many people the event is for. The setup always shows its 8 groups; Autosort fills them up to
 * this size, with the tanks, healers and DPS it wants (raidComposition.md). Always shown, locked on
 * a members event (no groups to fill), so picking a type moves nothing.
 */
export function RaidSizeField({
  value,
  onChange,
  usesCharacters,
}: {
  value: RaidSize;
  onChange: (value: RaidSize) => void;
  usesCharacters: boolean;
}) {
  return (
    <label className="field field-wide">
      <span className="field-label">
        Raid size
        <Help>
          How many people it is for. The setup still shows all 8 groups; Autosort fills them up to
          this size, with the tanks, healers and DPS it wants.
        </Help>
      </span>
      <Select
        value={String(value)}
        onChange={(v) => onChange(Number(v) as RaidSize)}
        disabled={!usesCharacters}
      >
        {RAID_SIZES.map((size) => (
          <option key={size} value={size}>
            {RAID_SIZE_LABELS[size]}
          </option>
        ))}
      </Select>
    </label>
  );
}

/**
 * Who may sign up, as the form holds it: the lowest level ('' for any), the flags a character
 * needs one of (empty for any) and those it must have none of (empty for none). Shared by the
 * event form and Recurring Event plugins.
 */
export interface CriteriaValue {
  minLevel: string;
  allowedAttributeIds: string[];
  excludedAttributeIds: string[];
}

/**
 * The event's sign-up criteria: **Level 60 only** (a tick box; the API stores it as the lowest
 * level, so an event made through the MCP tools could ask for another, which the tick box then
 * names and keeps) and the guild's flags, each off, ticked (a character needs one of the ticked
 * ones) or crossed out (it must have none of those): "Main, not PuG". Both optional; with neither,
 * anyone signs up, as before they existed. Always shown (locked on a members event, where people
 * sign up as themselves), so picking a type moves nothing.
 */
export function EventCriteriaFields({
  value,
  onChange,
  flags,
  usesCharacters,
}: {
  value: CriteriaValue;
  onChange: (value: CriteriaValue) => void;
  /** The guild's flags (its attributes), to choose from. */
  flags: GuildAttribute[];
  /** False on a members event: there are no characters to judge, so the fields are locked. */
  usesCharacters: boolean;
}) {
  const set = (patch: Partial<CriteriaValue>) => onChange({ ...value, ...patch });
  const locked = !usesCharacters;
  // The level the tick box asks for: the event's own when it has one (an event made elsewhere
  // could ask for another), else the game's cap.
  const level = value.minLevel === '' ? ONLY_LEVEL : Number(value.minLevel);
  return (
    <fieldset className="field field-wide signup-criteria">
      <legend className="field-label">
        Who can sign up
        <Help>
          Only characters that meet these are offered in Discord. Officers can still sign up one
          that doesn’t on this website, where it is shown with a warning. Changing them re-judges
          the sign-ups already made.
        </Help>
      </legend>
      <div className="signup-criteria-fields">
        <label className="field-toggle">
          <input
            type="checkbox"
            checked={value.minLevel !== ''}
            disabled={locked}
            onChange={(e) => set({ minLevel: e.target.checked ? String(level) : '' })}
          />
          Level {level} only
        </label>
        <label className="field">
          Flags
          <TriStateSelect
            options={flags.map((flag) => ({
              value: flag.id,
              label: flag.name,
              icon: (
                <span
                  className="attribute-dot"
                  style={{ background: ATTRIBUTE_COLORS[flag.color] }}
                />
              ),
            }))}
            value={{ included: value.allowedAttributeIds, excluded: value.excludedAttributeIds }}
            onChange={({ included, excluded }) =>
              set({ allowedAttributeIds: included, excludedAttributeIds: excluded })
            }
            placeholder={locked ? 'Not used' : flags.length === 0 ? 'No flags yet' : 'Any'}
            disabled={locked || flags.length === 0}
            hint="Click once for only these, twice for not these."
          />
        </label>
      </div>
      <small>Leave both off to let anyone sign up. Flags come from the roster.</small>
    </fieldset>
  );
}
