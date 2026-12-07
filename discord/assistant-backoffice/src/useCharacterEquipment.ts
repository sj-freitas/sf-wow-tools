import { useEffect, useState } from 'react';
import { fetchCharacterEquipment } from './api';
import type { CharacterEquipment } from './types';

/**
 * A character's gear, stats and pictures from the armory, asked once for its page: the portrait
 * in its header and its gear share the answer. A null id asks nothing (its version has no armory).
 */
export function useCharacterEquipment(characterId: string | null) {
  const [equipment, setEquipment] = useState<CharacterEquipment | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEquipment(null);
    setError(null);
    if (!characterId) return;
    // An answer for a character the page has moved on from is dropped.
    let current = true;
    fetchCharacterEquipment(characterId)
      .then((answer) => {
        if (current) setEquipment(answer);
      })
      .catch((err: unknown) => {
        if (current) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      current = false;
    };
  }, [characterId]);

  return { equipment, error };
}
