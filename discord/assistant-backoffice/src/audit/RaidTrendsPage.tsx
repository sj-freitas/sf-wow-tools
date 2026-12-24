import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAttributes } from '../api';
import { ClassMark } from '../ClassMark';
import { guildPath } from '../guildPath';
import { ArrowDownIcon, ArrowUpIcon, EyeOffIcon } from '../Icons';
import { SkeletonRows } from '../Loading';
import { ROLE_LABELS, type Guild, type GuildAttribute } from '../types';
import { AuditFilters } from './AuditFilters';
import { AuditTabs } from './AuditTabs';
import { isFiltering, keepRow } from './filterRows';
import { useAuditFilters } from './useAuditFilters';
import { fetchRaidTrends, type RaidTrendRaider, type RaidTrends } from './auditApi';
import { Disclosure } from './Disclosure';
import './audit.css';

const whenOf = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/** Which way a raider moved since the night before, as one of the site's icons in its colour. */
function Change({ change }: { change: number | null }) {
  if (change === null) return <span className="audit-dim">first night</span>;
  if (change === 0) return <span className="audit-dim">no change</span>;
  const up = change > 0;
  return (
    <span className={up ? 'audit-change audit-change-up' : 'audit-change audit-change-down'}>
      {up ? <ArrowUpIcon /> : <ArrowDownIcon />}
      <span>
        {up ? '+' : ''}
        {change}
      </span>
    </span>
  );
}

/** One raider's nights, newest at the bottom so the series reads the way time runs. */
function RaiderTrend({
  raider,
  guild,
  nights,
}: {
  raider: RaidTrendRaider;
  guild: Guild;
  nights: RaidTrends['nights'];
}) {
  const name = `${raider.firstName ?? raider.key}${raider.lastName ? ` ${raider.lastName}` : ''}`;
  const latest = raider.points[raider.points.length - 1];
  const nightOf = (id: string) => nights.find((night) => night.id === id);

  return (
    <Disclosure
      title={
        <span className="audit-trend-name">
          {raider.className ? (
            <ClassMark gameVersion={guild.gameVersion} className={raider.className} />
          ) : null}
          <span className="audit-character-name">{name}</span>
          {raider.unknown ? (
            <span className="audit-dim audit-unknown">not on the roster</span>
          ) : null}
        </span>
      }
      detail={
        <span className="audit-trend-figures">
          <span>
            <strong>{raider.average}%</strong> average
          </span>
          <span className="audit-dim">
            {raider.points.length} of {nights.length} night{nights.length === 1 ? '' : 's'}
          </span>
          {latest ? <span className="audit-dim">latest {latest.percent}%</span> : null}
          <Change change={raider.change} />
        </span>
      }
    >
      <ul className="audit-trend-nights">
        {raider.points.map((point) => {
          const night = nightOf(point.night);
          return (
            <li key={point.night}>
              <Link
                className="audit-trend-night-link"
                to={`${guildPath(guild, 'audit')}?night=${point.night}`}
              >
                {night ? whenOf(night.raidedAt) : 'That night'}
              </Link>
              <span className="audit-dim">
                {night?.raidName ?? 'Unknown raid'} &middot; {point.pulls} pull
                {point.pulls === 1 ? '' : 's'}
              </span>
              <span>
                <strong>{point.percent}%</strong>
                <span className="audit-dim">
                  {' '}
                  grade {point.grade} &middot; consumables {point.consumables}%
                  {point.enchants === null ? '' : ` · enchants ${point.enchants}%`}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}

/**
 * The nights that were kept, side by side.
 *
 * This is what saving every audit is for: the reports are read back, so nobody needs the log files
 * again. Each raider is a fold rather than a row in a twenty-column table, because twenty nights
 * across a phone would be a sideways scroll, and the backoffice does not have those.
 *
 * Officers only.
 */
export function RaidTrendsPage({ guild }: { guild: Guild }) {
  const [trends, setTrends] = useState<RaidTrends | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attributes, setAttributes] = useState<GuildAttribute[]>([]);
  const filters = useAuditFilters();

  useEffect(() => {
    let live = true;
    setError(null);
    fetchRaidTrends(guild.id)
      .then((found) => live && setTrends(found))
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      live = false;
    };
  }, [guild.id]);

  useEffect(() => {
    let live = true;
    fetchAttributes(guild.id)
      .then((found) => live && setAttributes(found))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [guild.id]);

  const shown = useMemo(
    () =>
      (trends?.raiders ?? []).filter((raider) =>
        keepRow(filters, attributes, {
          mainSpec: raider.mainSpec,
          attributes: raider.attributes,
          searchable: [
            raider.firstName,
            raider.lastName,
            raider.className,
            raider.mainSpec ? ROLE_LABELS[raider.mainSpec] : null,
            ...raider.attributes,
          ],
        }),
      ),
    [trends, attributes, filters],
  );

  const hiddenCount = (trends?.raiders.length ?? 0) - shown.length;
  const nights = trends?.nights ?? [];
  const raidAverage =
    nights.length === 0
      ? null
      : Math.round(nights.reduce((sum, night) => sum + night.percent, 0) / nights.length);

  return (
    <div className="audit-page">
      <div className="audit-head">
        <h2>Raid audit</h2>
        <p className="audit-intro">
          Every night that has been uploaded is kept, so the reports can be read back side by side.
          Worst average first. Open a raider to see each night, or a night to open its report.
        </p>
      </div>

      <AuditTabs guild={guild} current="trends" />

      {error ? (
        <p className="audit-error" role="alert">
          {error}
        </p>
      ) : null}

      <Disclosure
        title="The nights"
        detail={
          trends === null ? (
            ''
          ) : nights.length === 0 ? (
            'none yet'
          ) : (
            <>
              {nights.length} night{nights.length === 1 ? '' : 's'}
              {raidAverage === null ? '' : ` · ${raidAverage}% average`}
            </>
          )
        }
        startOpen
      >
        <div className="table-wrap audit-nights-table">
          <table>
            <thead>
              <tr>
                <th>Raid</th>
                <th>Pulled</th>
                <th>Bosses</th>
                <th>Consumables</th>
              </tr>
            </thead>
            <tbody>
              {trends === null ? (
                <SkeletonRows columns={4} rows={2} />
              ) : nights.length === 0 ? (
                <tr>
                  <td colSpan={4} className="audit-empty">
                    No raid log has been uploaded yet.
                  </td>
                </tr>
              ) : (
                // Newest first here, which is how a list of nights is usually read.
                [...nights].reverse().map((night) => (
                  <tr key={night.id}>
                    <td data-label="Raid" className="cell-name">
                      <Link to={`${guildPath(guild, 'audit')}?night=${night.id}`}>
                        {night.raidName ?? 'Unknown raid'}
                      </Link>
                    </td>
                    <td data-label="Pulled" className="cell-detail">
                      {whenOf(night.raidedAt)}
                    </td>
                    <td data-label="Bosses" className="cell-compact">
                      {night.kills} of {night.bosses}
                    </td>
                    <td data-label="Consumables" className="cell-compact">
                      {night.percent}%
                      <span className="audit-dim"> &middot; {night.raiderCount} raiders</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Disclosure>

      <AuditFilters
        guild={guild}
        attributes={attributes}
        state={filters}
        placeholder="Search name, class, main spec or attribute…"
        label="Search the raiders"
      />

      <div className="audit-summary">
        <p className="audit-summary-text">
          {trends === null ? (
            <span className="audit-dim">Reading the nights&hellip;</span>
          ) : trends.raiders.length === 0 ? (
            <span className="audit-dim">Nothing to compare yet.</span>
          ) : (
            <>
              <strong>{shown.length}</strong> raider{shown.length === 1 ? '' : 's'} over{' '}
              {nights.length} night{nights.length === 1 ? '' : 's'}
              {isFiltering(filters) || hiddenCount > 0 ? (
                <span className="audit-dim audit-hidden-note">
                  {' '}
                  &middot; <EyeOffIcon /> {hiddenCount} left out
                </span>
              ) : null}
            </>
          )}
        </p>
      </div>

      <div className="audit-trends">
        {trends !== null && shown.length === 0 && trends.raiders.length > 0 ? (
          <p className="audit-empty">No raider matches these filters.</p>
        ) : (
          shown.map((raider) => (
            <RaiderTrend key={raider.key} raider={raider} guild={guild} nights={nights} />
          ))
        )}
      </div>
    </div>
  );
}
