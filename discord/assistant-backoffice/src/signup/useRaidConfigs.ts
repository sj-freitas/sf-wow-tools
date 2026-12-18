import { useEffect, useState } from 'react';
import { fetchRaidConfigs, type RaidConfigs } from './signupApi';

/**
 * The guild's raids and their loot systems (the Raid Instance Config tab), for the Soft-reserve tick
 * box: undefined while loading, null when they couldn't be read.
 */
export function useRaidConfigs(guildId: string): RaidConfigs | null | undefined {
  const [configs, setConfigs] = useState<RaidConfigs | null | undefined>(undefined);
  useEffect(() => {
    fetchRaidConfigs(guildId)
      .then(setConfigs)
      .catch(() => setConfigs(null));
  }, [guildId]);
  return configs;
}
