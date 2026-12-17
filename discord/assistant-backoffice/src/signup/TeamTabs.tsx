import type { ReactNode } from 'react';
import { Select } from '../Select';
import { teamLabel } from './labels';

/**
 * The teams of a split event (one raid each, sharing the sign-ups and the bench): tabs above the
 * raid setup and the assignments, or a dropdown on a phone, then `children` (the setup's team
 * buttons). Shows only `children` while the event isn't split.
 */
export function TeamTabs({
  count,
  team,
  onTeam,
  children,
}: {
  count: number;
  team: number;
  onTeam: (team: number) => void;
  children?: ReactNode;
}) {
  if (count < 2 && !children) return null;
  const teams = Array.from({ length: count }, (_, i) => i + 1);
  return (
    <div className="team-tabs">
      {count > 1 && (
        <>
          <div className="signup-segments wide-only" role="tablist" aria-label="Teams">
            {teams.map((number) => (
              <button
                key={number}
                type="button"
                role="tab"
                aria-selected={team === number}
                onClick={() => onTeam(number)}
              >
                {teamLabel(number)}
              </button>
            ))}
          </div>
          <div className="phone-only">
            <Select aria-label="Team" value={String(team)} onChange={(v) => onTeam(Number(v))}>
              {teams.map((number) => (
                <option key={number} value={String(number)}>
                  {teamLabel(number)}
                </option>
              ))}
            </Select>
          </div>
        </>
      )}
      {children}
    </div>
  );
}
