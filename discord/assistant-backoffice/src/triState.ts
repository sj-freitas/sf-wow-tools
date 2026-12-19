/**
 * A three-state choice per option, as `TriStateSelect` shows it: off (doesn't filter), included
 * ("only those with it") or excluded ("not those with it"). Kept as two lists, so a value saved
 * before exclusions existed is just one with nothing excluded.
 */
export type TriState = 'off' | 'include' | 'exclude';

export interface TriValue<T extends string> {
  included: T[];
  excluded: T[];
}

export const stateOf = <T extends string>(value: TriValue<T>, option: T): TriState =>
  value.excluded.includes(option) ? 'exclude' : value.included.includes(option) ? 'include' : 'off';

/** One click on an option: off, then included, then excluded, then off again. */
export function cycle<T extends string>(value: TriValue<T>, option: T): TriValue<T> {
  const included = value.included.filter((v) => v !== option);
  const excluded = value.excluded.filter((v) => v !== option);
  switch (stateOf(value, option)) {
    case 'off':
      return { included: [...included, option], excluded };
    case 'include':
      return { included, excluded: [...excluded, option] };
    case 'exclude':
      return { included, excluded };
  }
}

/**
 * The choice in a few words, in the options' order: the included ones, then each excluded one
 * with "not" ("Main, not PuG"); '' when nothing is picked.
 */
export function triSummary<T extends string>(
  options: readonly { value: T; label: string }[],
  value: TriValue<T>,
): string {
  return [
    ...options.filter((o) => stateOf(value, o.value) === 'include').map((o) => o.label),
    ...options.filter((o) => stateOf(value, o.value) === 'exclude').map((o) => `not ${o.label}`),
  ].join(', ');
}
