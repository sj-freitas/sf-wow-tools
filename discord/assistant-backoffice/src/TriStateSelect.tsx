import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronIcon, XIcon } from './Icons';
import { cycle, stateOf, triSummary, type TriValue } from './triState';

interface Props<T extends string> {
  /** `icon`: shown before the label in the list (the button shows labels only). */
  options: { value: T; label: string; icon?: ReactNode }[];
  value: TriValue<T>;
  onChange: (value: TriValue<T>) => void;
  placeholder?: string;
  /** The button is locked (with `placeholder` as its text). */
  disabled?: boolean;
  /** A line at the top of the list saying what the clicks do. */
  hint?: string;
}

/**
 * Like `MultiSelect`, but each option's checkbox has three states, one click each: off, ticked
 * (only those with it) and a red cross (not those with it). The button sums it up ("Main, not
 * PuG"). The checkbox stays in every state and the cross covers it, so no row changes size.
 */
export function TriStateSelect<T extends string>({
  options,
  value,
  onChange,
  placeholder,
  disabled,
  hint,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const summary = triSummary(options, value);

  return (
    <div className="dropdown" ref={root}>
      <button
        type="button"
        className="dropdown-button"
        aria-haspopup="true"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={summary === '' || disabled ? 'muted' : undefined}>
          {summary === '' || disabled ? (placeholder ?? 'Select…') : summary}
        </span>
        <span className="select-chevron" aria-hidden="true">
          <ChevronIcon />
        </span>
      </button>
      {open && (
        <div className="dropdown-menu">
          {hint && <div className="dropdown-hint muted">{hint}</div>}
          {options.map((option) => {
            const state = stateOf(value, option.value);
            return (
              <label key={option.value} className={`dropdown-item tri-${state}`}>
                <span className="tri-check">
                  <input
                    type="checkbox"
                    checked={state !== 'off'}
                    onChange={() => onChange(cycle(value, option.value))}
                    aria-label={state === 'exclude' ? `Not ${option.label}` : option.label}
                  />
                  {state === 'exclude' && (
                    <span className="tri-check-cross" aria-hidden="true">
                      <XIcon />
                    </span>
                  )}
                </span>
                {option.icon}
                {option.label}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
