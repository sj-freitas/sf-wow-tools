import type { ReactNode } from 'react';
import { teamLabel } from './labels';
import { SegmentTabs } from './SegmentTabs';

/**
 * The teams of a split raid (sharing the sign-ups and the bench): tabs above the raid setup and
 * the assignments, or a dropdown on a phone, then `children` (the setup's team buttons). Shows
 * only `children` while the raid isn't split.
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
  return (
    <div className="team-tabs">
      {count > 1 && (
        <SegmentTabs
          label="Teams"
          options={Array.from({ length: count }, (_, i) => ({
            value: i + 1,
            label: teamLabel(i + 1),
          }))}
          value={team}
          onChange={onTeam}
        />
      )}
      {children}
    </div>
  );
}
