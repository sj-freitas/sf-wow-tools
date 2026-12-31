import { Select } from '../Select';

/**
 * A choice of a few things shown one at a time (an event's raids, a raid's teams): tabs, or a
 * dropdown on a phone.
 */
export function SegmentTabs({
  label,
  options,
  value,
  onChange,
}: {
  /** What they are, for a screen reader: "Teams". */
  label: string;
  options: { value: number; label: string }[];
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <>
      <div className="signup-segments wide-only" role="tablist" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="phone-only">
        <Select aria-label={label} value={String(value)} onChange={(v) => onChange(Number(v))}>
          {options.map((option) => (
            <option key={option.value} value={String(option.value)}>
              {option.label}
            </option>
          ))}
        </Select>
      </div>
    </>
  );
}
