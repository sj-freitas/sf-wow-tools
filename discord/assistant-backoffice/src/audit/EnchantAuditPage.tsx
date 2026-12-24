import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchAttributes } from '../api';
import { AttributeChip } from '../AttributeChip';
import { ClassMark } from '../ClassMark';
import { DiscordName } from '../DiscordName';
import { characterPath } from '../format';
import { characterPagePath } from '../guildPath';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  EyeOffIcon,
  HelpCircleIcon,
  XCircleIcon,
} from '../Icons';
import { SkeletonRows } from '../Loading';
import { RoleMark } from '../RoleMark';
import { ROLE_LABELS, type Guild, type GuildAttribute, type Role } from '../types';
import { AuditTabs } from './AuditTabs';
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
 * itself.
 *
 * An Officer sees the whole roster, its figures, and can post the report to Discord. Anyone else in
 * the guild sees their own characters' scores: the API sends them nobody else's, and no figure
 * about the roster.
 */
export function EnchantAuditPage({ guild }: { guild: Guild }) {
  const officer = guild.isOfficer;
  const [data, setData] = useState<GuildEnchantAudit | null>(null);
  const [attributes, setAttributes] = useState<GuildAttribute[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The Discord preview is a drawer, so opening it moves nothing on the page behind it.
  const [previewing, setPreviewing] = useState(false);
  // The filters live in the address (`?q=warr&attr=Main&role=TANK`), as the roster's do, so a
  // filtered audit can be linked to and is still filtered when you come back to it.
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';

  const load = useCallback(() => {
    setError(null);
    fetchEnchantAudit(guild.id)
      .then(setData)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [guild.id]);
  useEffect(load, [load]);
  // The guild's attributes, for the filter pills; without them the page still works unfiltered.
  useEffect(() => {
    if (!officer) return;
    let live = true;
    fetchAttributes(guild.id)
      .then((found) => live && setAttributes(found))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [guild.id, officer]);

  const setQuery = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('q', value);
    else next.delete('q');
    setParams(next, { replace: true });
  };
  const toggle = (key: 'attr' | 'role', value: string) => {
    const current = params.getAll(key);
    const next = new URLSearchParams(params);
    next.delete(key);
    for (const kept of current.includes(value)
      ? current.filter((one) => one !== value)
      : [...current, value]) {
      next.append(key, kept);
    }
    setParams(next, { replace: true });
  };

  const attributeKey = params.getAll('attr').join('\u0000');
  const roleKey = params.getAll('role').join('\u0000');
  // Rebuilt from the address, so the memo below can depend on the two keys above rather than on
  // arrays that are new objects on every render.
  const pickedAttributes = useMemo(
    () =>
      (attributeKey ? attributeKey.split('\u0000') : []).filter((name) =>
        attributes.some((attribute) => attribute.name === name),
      ),
    [attributeKey, attributes],
  );
  const pickedRoles = useMemo(
    () =>
      (roleKey ? roleKey.split('\u0000') : []).filter((role): role is Role =>
        Object.hasOwn(ROLE_LABELS, role),
      ),
    [roleKey],
  );

  const shown = useMemo(() => {
    if (!data) return [];
    // Only an Officer filters: a character carrying a hidden attribute (Alt, PuG) is out of the
    // roster's report until it is picked, and your own character is yours to see regardless.
    if (!officer) return data.characters;
    const hiddenNames = new Set(
      attributes.filter((attribute) => attribute.hidden).map((attribute) => attribute.name),
    );
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return data.characters.filter((entry) => {
      // A character with a hidden attribute ("PuG") is out until that attribute is picked.
      if (entry.hidden && !entry.attributes.some((name) => pickedAttributes.includes(name))) {
        return false;
      }
      // Every picked attribute must be on it, as the roster's filter does it.
      const visiblePicked = pickedAttributes.filter((name) => !hiddenNames.has(name));
      if (!visiblePicked.every((name) => entry.attributes.includes(name))) return false;
      if (pickedRoles.length > 0 && (!entry.mainSpec || !pickedRoles.includes(entry.mainSpec))) {
        return false;
      }
      if (words.length === 0) return true;
      const haystack = [
        entry.firstName,
        entry.lastName,
        entry.class,
        entry.mainSpec ? ROLE_LABELS[entry.mainSpec] : '',
        entry.player?.displayName ?? '',
        entry.player?.username ?? '',
        ...entry.attributes,
      ]
        .join(' ')
        .toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }, [officer, data, attributes, query, pickedAttributes, pickedRoles]);

  const filtering =
    query.trim().length > 0 || pickedAttributes.length > 0 || pickedRoles.length > 0;

  return (
    <div className="audit-page">
      <div className="audit-head">
        <h2>{officer ? 'Enchant audit' : 'My enchants'}</h2>
        <p className="audit-intro">
          {officer ? 'Every character on the roster' : 'Your characters'}, scored on the slots this
          version expects enchanted: an enchanted slot is a point, and two where a slot has a list
          of good enchants to beat. Worst first. The gear is the armory&rsquo;s latest, so it is
          where {officer ? 'someone' : 'the character'} last logged out, not the raid itself.
        </p>
      </div>

      <AuditTabs guild={guild} current="enchants" />

      {/* At the top, where it pushes nothing below a row. */}
      {error ? (
        <p className="audit-error" role="alert">
          {error}{' '}
          <button type="button" className="btn btn-small" onClick={load}>
            Try again
          </button>
        </p>
      ) : null}

      {/* The roster's own filter row, so the two pages read the same: search, the roles, then the
          guild's attributes. A hidden one ("PuG") is off until it is picked, as on the roster.
          Filtering is for a roster of forty: your own characters are a handful. */}
      {officer ? (
        <div className="roster-filters">
          <div className="search-field">
            <input
              className="post-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, class, main spec, attribute or Discord name…"
              aria-label="Search the audit"
            />
          </div>
          <div className="roster-attribute-filter">
            <span className="roster-pill-group" role="group" aria-label="Filter by main spec">
              {(Object.keys(ROLE_LABELS) as Role[]).map((role) => (
                <button
                  key={role}
                  type="button"
                  aria-pressed={pickedRoles.includes(role)}
                  className={
                    pickedRoles.includes(role)
                      ? 'attribute-toggle attribute-toggle-on'
                      : 'attribute-toggle'
                  }
                  onClick={() => toggle('role', role)}
                >
                  <span className="role-chip">
                    <RoleMark gameVersion={guild.gameVersion} role={role} label="" />
                    {ROLE_LABELS[role]}
                  </span>
                </button>
              ))}
            </span>
            {attributes.length > 0 && (
              <span className="roster-pill-group" role="group" aria-label="Filter by attribute">
                {attributes.map((attribute) => (
                  <button
                    key={attribute.id}
                    type="button"
                    aria-pressed={pickedAttributes.includes(attribute.name)}
                    className={
                      pickedAttributes.includes(attribute.name)
                        ? 'attribute-toggle attribute-toggle-on'
                        : 'attribute-toggle'
                    }
                    onClick={() => toggle('attr', attribute.name)}
                  >
                    <AttributeChip
                      name={attribute.name}
                      color={attribute.color}
                      hidden={attribute.hidden}
                    />
                  </button>
                ))}
              </span>
            )}
          </div>
        </div>
      ) : null}

      {/* Always rendered, so the figures arriving don't push the table down. The button keeps its
          place whether or not there is anything to preview yet. */}
      <div className="audit-summary">
        <p className="audit-summary-text">
          {!data ? (
            <span className="audit-dim">Reading the armory&hellip;</span>
          ) : data.totals ? (
            <>
              <strong>
                {data.totals.points} of {data.totals.max} points
              </strong>{' '}
              &middot; {data.totals.percent}% &middot; {data.totals.enchanted} of{' '}
              {data.totals.counted} slots enchanted
              {filtering ? (
                <span className="audit-dim"> &middot; showing {shown.length}</span>
              ) : null}
              {data.totals.unknown > 0 ? (
                <span className="audit-dim"> &middot; {data.totals.unknown} not in the armory</span>
              ) : null}
              {data.totals.hiddenCount > 0 ? (
                <span className="audit-dim audit-hidden-note">
                  {' '}
                  &middot; <EyeOffIcon /> {data.totals.hiddenCount} hidden
                </span>
              ) : null}
            </>
          ) : (
            <>
              <strong>
                {shown.length} of your character{shown.length === 1 ? '' : 's'}
              </strong>
              <span className="audit-dim">
                {' '}
                &middot; scored on what this version expects enchanted
              </span>
            </>
          )}
        </p>
        {/* Putting the report in a channel is an Officer's; the button keeps its place whether or
            not there is anything to preview yet. */}
        {officer ? (
          <button
            type="button"
            className="btn btn-small"
            disabled={!data}
            onClick={() => setPreviewing(true)}
          >
            Preview for Discord
          </button>
        ) : null}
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
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={5} className="audit-empty">
                  {data.characters.length > 0
                    ? 'No character matches these filters.'
                    : officer
                      ? 'Nobody is on the roster yet.'
                      : 'You have no character on this roster yet.'}
                </td>
              </tr>
            ) : (
              shown.map((character) => {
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
