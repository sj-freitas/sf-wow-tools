import type { GuildAttribute, Role } from '../types';

/** The filters an audit page keeps in the address, so a filtered view can be pasted to someone. */
export interface AuditFilterState {
  query: string;
  pickedAttributes: string[];
  pickedRoles: Role[];
}

/** What `keepRow` needs of a row, whichever audit it came from. */
export interface FilterableRow {
  mainSpec: Role | null;
  attributes: readonly string[];
  /** Everything the search box looks through; nulls are ignored. */
  searchable: readonly (string | null | undefined)[];
}

/**
 * Whether a row survives the filters, the way the roster decides it.
 *
 * The rule worth knowing: a character carrying an attribute the guild marked hidden (PuG, Alt,
 * Social) is **out by default** and comes back only when that attribute is picked — a guild is not
 * judged on people it does not kit.
 */
export function keepRow(
  state: AuditFilterState,
  attributes: readonly GuildAttribute[],
  row: FilterableRow,
): boolean {
  if (state.pickedRoles.length > 0 && !state.pickedRoles.includes(row.mainSpec as Role)) {
    return false;
  }
  const hiddenNames = row.attributes.filter((name) =>
    attributes.some((attribute) => attribute.name === name && attribute.hidden),
  );
  if (state.pickedAttributes.length > 0) {
    if (!row.attributes.some((name) => state.pickedAttributes.includes(name))) return false;
  } else if (hiddenNames.length > 0) return false;

  const words = state.query.trim().toLowerCase();
  if (words === '') return true;
  return row.searchable
    .filter((field): field is string => Boolean(field))
    .some((field) => field.toLowerCase().includes(words));
}

/** Whether anything is filtered at all, for the "showing N" note. */
export const isFiltering = (state: AuditFilterState): boolean =>
  state.query.trim().length > 0 ||
  state.pickedAttributes.length > 0 ||
  state.pickedRoles.length > 0;
