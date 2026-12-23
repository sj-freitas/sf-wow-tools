import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClassMark } from '../ClassMark';
import { DiscordName } from '../DiscordName';
import { characterPath } from '../format';
import { characterPagePath } from '../guildPath';
import { AlertTriangleIcon, CheckCircleIcon, HelpCircleIcon, XCircleIcon } from '../Icons';
import { SkeletonRows } from '../Loading';
import { ROLE_LABELS, type Guild } from '../types';
import { DiscordPreviewDrawer } from './DiscordPreviewDrawer';
import { fetchEnchantAudit, type CharacterEnchantAudit, type GuildEnchantAudit } from './auditApi';
import './audit.css';

/** How a score reads at a glance. The bands are the report's own, not the game's. */
type Band = 'good' | 'fair' | 'poor' | 'unknown';

const bandOf = (character: CharacterEnchantAudit): Band => {
  if (!character.score) return 'unknown';
  if (character.score.counted === 0) return 'unknown';
  return character.score.percent >= 80 ? 'good' : character.score.percent >= 40 ? 'fair' : 'poor';
};

const BAND_ICONS = {
  good: <CheckCircleIcon />,
  fair: <AlertTriangleIcon />,
  poor: <XCircleIcon />,
  unknown: <HelpCircleIcon />,
};

/** The band as one of the site's line icons in its colour, never an emoji. */
function BandIcon({ band }: { band: Band }) {
  return <span className={`audit-band audit-band-${band}`}>{BAND_ICONS[band]}</span>;
}

/**
 * The enchant audit: every character on the roster scored on the slots Forever expects enchanted,
 * worst first, so an Officer can see who to talk to. An enchanted slot is a point and a good
 * enchant two (`src/game/forever/enchants.ts` in the API says which, and is the only place to
 * change what is expected).
 *
 * The gear is whatever the armory has, which is a character's last logout rather than the raid
 * itself. Officers only.
 */
export function EnchantAuditPage({ guild }: { guild: Guild }) {
  const [data, setData] = useState<GuildEnchantAudit | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The Discord preview is a drawer, so opening it moves nothing on the page behind it.
  const [previewing, setPreviewing] = useState(false);

  const load = useCallback(() => {
    setError(null);
    fetchEnchantAudit(guild.id)
      .then(setData)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [guild.id]);
  useEffect(load, [load]);

  return (
    <div className="audit-page">
      <div className="audit-head">
        <h2>Enchant audit</h2>
        <p className="audit-intro">
          Every character on the roster, scored on the slots this version expects enchanted: an
          enchanted slot is a point, and two where a slot has a list of good enchants to beat. Worst
          first. The gear is the armory&rsquo;s latest, so it is where someone last logged out, not
          the raid itself.
        </p>
      </div>

      {/* At the top, where it pushes nothing below a row. */}
      {error ? (
        <p className="audit-error" role="alert">
          {error}{' '}
          <button type="button" className="btn btn-small" onClick={load}>
            Try again
          </button>
        </p>
      ) : null}

      {/* Always rendered, so the figures arriving don't push the table down. The button keeps its
          place whether or not there is anything to preview yet. */}
      <div className="audit-summary">
        <p className="audit-summary-text">
          {data ? (
            <>
              <strong>
                {data.points} of {data.max} points
              </strong>{' '}
              &middot; {data.percent}% &middot; {data.enchanted} of {data.counted} slots enchanted
              across {data.characters.length - data.unknown} characters
              {data.unknown > 0 ? ` (${data.unknown} not in the armory)` : ''}
            </>
          ) : (
            <span className="audit-dim">Reading the armory&hellip;</span>
          )}
        </p>
        <button
          type="button"
          className="btn btn-small"
          disabled={!data}
          onClick={() => setPreviewing(true)}
        >
          Preview for Discord
        </button>
      </div>

      {previewing && data ? (
        <DiscordPreviewDrawer
          guildId={guild.id}
          message={data.message}
          onClose={() => setPreviewing(false)}
        />
      ) : null}

      <div className="table-wrap audit-table">
        <table>
          <colgroup>
            <col className="col-name" />
            <col className="col-player" />
            <col className="col-spec" />
            <col className="col-score" />
            <col className="col-missing" />
          </colgroup>
          <thead>
            <tr>
              <th>Character</th>
              <th>Discord user</th>
              <th>Main spec</th>
              <th>Score</th>
              <th>Not enchanted</th>
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <SkeletonRows columns={5} rows={6} />
            ) : (
              data.characters.map((character) => {
                const band = bandOf(character);
                const bare = (character.score?.slots ?? []).filter(
                  (slot) => slot.verdict === 'bare',
                );
                return (
                  <tr key={character.characterId}>
                    <td data-label="Character" className="cell-name">
                      <Link
                        to={characterPagePath(guild, characterPath(character))}
                        className="audit-character"
                      >
                        <ClassMark gameVersion={guild.gameVersion} className={character.class} />
                        <span className="audit-character-name">
                          {character.firstName} {character.lastName}
                        </span>
                      </Link>
                    </td>
                    <td data-label="Discord user" className="cell-detail">
                      {character.player ? (
                        <DiscordName
                          label={
                            character.player.displayName ??
                            character.player.username ??
                            character.player.discordUserId
                          }
                          id={character.player.discordUserId}
                        />
                      ) : (
                        <span className="audit-dim">Unclaimed</span>
                      )}
                    </td>
                    <td data-label="Main spec" className="cell-compact">
                      {character.mainSpec ? (
                        ROLE_LABELS[character.mainSpec]
                      ) : (
                        <span className="audit-dim">Not set</span>
                      )}
                    </td>
                    <td data-label="Score" className="cell-compact audit-score-cell">
                      <BandIcon band={band} />
                      <span className="audit-score">
                        {character.score && character.score.counted > 0 ? (
                          <>
                            {character.score.points}/{character.score.max}
                            <span className="audit-dim"> &middot; {character.score.percent}%</span>
                          </>
                        ) : (
                          <span className="audit-dim">Not in the armory</span>
                        )}
                      </span>
                    </td>
                    <td data-label="Not enchanted" className="audit-missing">
                      {!character.score || character.score.counted === 0 ? (
                        <span className="audit-dim">Not scored</span>
                      ) : bare.length === 0 ? (
                        <span className="audit-all-done">All enchanted</span>
                      ) : (
                        bare.map((slot) => slot.slotName).join(', ')
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
