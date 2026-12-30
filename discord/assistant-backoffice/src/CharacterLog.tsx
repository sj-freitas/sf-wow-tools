import { useEffect, useState } from 'react';
import { fetchCharacterLog } from './api';
import { Help } from './Help';
import { SkeletonLines } from './Loading';
import { formatWhen } from './time';
import type { CharacterLogEntry } from './types';

/**
 * What people changed about a character in the guild (its roles, tags, player, Officer note, its
 * applications), the latest first, with who did it. Officers only, like the note it sits under.
 */
export function CharacterLog({
  guildId,
  characterId,
  timezone,
}: {
  guildId: string;
  characterId: string;
  timezone: string;
}) {
  const [entries, setEntries] = useState<CharacterLogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    fetchCharacterLog(guildId, characterId)
      .then((loaded) => current && setEntries(loaded.entries))
      .catch(
        (err: unknown) => current && setError(err instanceof Error ? err.message : String(err)),
      );
    return () => {
      current = false;
    };
  }, [guildId, characterId]);

  return (
    <section className="card-body character-log">
      <h3 className="field-label">
        Log
        <Help>
          What people changed about this character in the guild: its roles, tags, player, Officer
          note and applications. The 200 latest changes. Only Officers can see it.
        </Help>
      </h3>
      {entries === null ? (
        error ? (
          <p className="status-error">{error}</p>
        ) : (
          <SkeletonLines count={3} />
        )
      ) : entries.length === 0 ? (
        <p className="muted">Nothing logged yet.</p>
      ) : (
        <ol>
          {entries.map((entry) => (
            <li key={entry.id}>
              <span>{entry.text}</span>
              <span className="muted">
                {formatWhen(entry.createdAt, timezone)}
                {entry.byName && ` by ${entry.byName}`}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
