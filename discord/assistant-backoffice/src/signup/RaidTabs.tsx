import type { RaidEvent } from './eventRaids';
import { SegmentTabs } from './SegmentTabs';

/**
 * The raids of an event with several (Onyxia, then Barrow Deeps), above the teams of the one
 * shown: each has its own setup and assignments. Nothing while the event has one.
 */
export function RaidTabs({ event, onRaid }: { event: RaidEvent; onRaid: (raid: number) => void }) {
  if (event.raids.length < 2) return null;
  return (
    <div className="team-tabs">
      <SegmentTabs
        label="Raids"
        options={event.raids.map((raid) => ({ value: raid.raid, label: raid.name }))}
        value={event.raid}
        onChange={onRaid}
      />
    </div>
  );
}
