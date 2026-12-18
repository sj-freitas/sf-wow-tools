import { useEffect, useState } from 'react';
import { fetchLoot, type LootInfo } from './signupApi';

/**
 * The guild's Loot Systems, their loot systems' raids and sheets, for the Soft-reserve field and
 * the Loot System form: undefined while loading, null when they couldn't be read.
 */
export function useLoot(guildId: string): LootInfo | null | undefined {
  const [loot, setLoot] = useState<LootInfo | null | undefined>(undefined);
  useEffect(() => {
    fetchLoot(guildId)
      .then(setLoot)
      .catch(() => setLoot(null));
  }, [guildId]);
  return loot;
}
