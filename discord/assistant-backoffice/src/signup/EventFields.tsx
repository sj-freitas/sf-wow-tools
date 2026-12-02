import { EVENT_KIND_LABELS, type EventKind } from './signupApi';
import { Help } from '../Help';
import { MultiSelect } from '../MultiSelect';
import { Select } from '../Select';
import { ATTRIBUTE_COLORS, type GuildAttribute } from '../types';

export const MAX_TITLE = 100;
export const MAX_DESCRIPTION = 2000;
/** The levels a minimum can be: the same range the roster's own Level field takes. */
export const MIN_LEVEL = 1;
export const MAX_LEVEL = 100;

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

/**
 * Who may sign up, as the form holds it: the lowest level ('' for any) and the flags a character
 * needs one of (empty for any). Shared by the event form and Recurring Event plugins.
 */
export interface CriteriaValue {
  minLevel: string;
  allowedAttributeIds: string[];
}

/**
 * The event's sign-up criteria: a minimum character level and which of the guild's flags may come.
 * Both optional; with neither, anyone signs up, as before they existed. Always shown (locked on a
 * members event, where people sign up as themselves), so picking a type moves nothing.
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
        <label className="field">
          Lowest level
          <input
            type="number"
            min={MIN_LEVEL}
            max={MAX_LEVEL}
            step={1}
            value={value.minLevel}
            disabled={locked}
            placeholder="Any"
            onChange={(e) => set({ minLevel: e.target.value })}
          />
        </label>
        <label className="field">
          Flags
          <MultiSelect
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
            value={value.allowedAttributeIds}
            onChange={(ids) => set({ allowedAttributeIds: ids })}
            placeholder={locked ? 'Not used' : flags.length === 0 ? 'No flags yet' : 'Any'}
            disabled={locked || flags.length === 0}
          />
        </label>
      </div>
      <small>Leave them empty to let anyone sign up. Flags come from the roster.</small>
    </fieldset>
  );
}
