import { useEffect, useRef, useState } from 'react';
import { ChevronIcon } from '../Icons';
import { MARKERS } from './labels';
import { MarkerMark } from './MarkerMark';
import type { Marker } from './signupApi';

/**
 * The raid marker in front of an assignment line, labelling its job ({square}: a magic dispel), or
 * none: each shown as its icon, which a native dropdown can't do. The menu opens over the page.
 */
export function MarkerPicker({
  gameVersion,
  value,
  onChange,
}: {
  gameVersion: string;
  value: Marker | null;
  onChange: (marker: Marker | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const label = (marker: Marker) => MARKERS.find((m) => m.marker === marker)?.label ?? marker;
  const pick = (marker: Marker | null) => {
    onChange(marker);
    setOpen(false);
  };

  return (
    <div className="dropdown marker-picker" ref={root}>
      <button
        type="button"
        className="dropdown-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={value ? `Marker: ${label(value)}` : 'No marker'}
        onClick={() => setOpen((current) => !current)}
      >
        <span>
          {value ? (
            <MarkerMark gameVersion={gameVersion} label={label(value)} />
          ) : (
            <span className="muted">None</span>
          )}
        </span>
        <span className="select-chevron" aria-hidden="true">
          <ChevronIcon />
        </span>
      </button>
      {open && (
        <div className="dropdown-menu" role="listbox">
          <button
            type="button"
            className="dropdown-item dropdown-option"
            onClick={() => pick(null)}
          >
            <span className="muted">No marker</span>
          </button>
          {MARKERS.map(({ marker, label: name }) => (
            <button
              key={marker}
              type="button"
              className="dropdown-item dropdown-option"
              onClick={() => pick(marker)}
            >
              <span className="player-mark">
                <MarkerMark gameVersion={gameVersion} label={name} />
                {name}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
