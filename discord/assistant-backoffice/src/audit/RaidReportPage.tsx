import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fetchAttributes } from '../api';
import { ClassMark } from '../ClassMark';

import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ChevronIcon,
  EyeOffIcon,
  HelpCircleIcon,
  XCircleIcon,
} from '../Icons';
import { SkeletonRows } from '../Loading';
import { guildPath } from '../guildPath';
import { ROLE_LABELS, type Guild, type GuildAttribute } from '../types';
import { AuditFilters } from './AuditFilters';
import { AuditTabs } from './AuditTabs';
import { Disclosure } from './Disclosure';
import { RaiderReport } from './RaiderReport';
import { isFiltering, keepRow } from './filterRows';
import { useAuditFilters } from './useAuditFilters';
import { clockOf, minutes, whenOf } from './raidFormat';
import { fetchRaidAudit, type RaidAudit, type RaiderAudit } from './auditApi';
import './audit.css';

/** How a score reads at a glance; the same bands the enchant audit uses. */
type Band = 'good' | 'fair' | 'poor' | 'unknown';

const bandOf = (raider: RaiderAudit): Band =>
  raider.unknown
    ? 'unknown'
    : raider.percent >= 80
      ? 'good'
      : raider.percent >= 50
        ? 'fair'
        : 'poor';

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
 * One raid's report: the page an upload lands on, and the link anyone can keep.
 *
 * Everything here is that one night — the gear and enchants everyone was wearing when each boss
 * was pulled, the flask, elixirs, food and weapon oil they had up, and what they drank during the
 * fight. Nothing on it is the guild's standing state: across the nights is the Trends tab, and
 * right now from the armory is the Enchants tab. The list of nights is a click away.
 *
 * An Officer sees every raider, the raid's own figures and what the log itself had to say. Anyone
 * else in the guild sees their own characters' rows and nothing more — the API sends them no other
 * raider, so a night none of their characters was at is simply not found.
 */
export function RaidReportPage({ guild }: { guild: Guild }) {
  const officer = guild.isOfficer;
  const { auditId } = useParams<{ auditId: string }>();
  const [audit, setAudit] = useState<RaidAudit | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attributes, setAttributes] = useState<GuildAttribute[]>([]);
  // Which raider's report is open under their row, by GUID. One at a time: a night's report is
  // long, and two open at once makes the table impossible to scan.
  const [openRaider, setOpenRaider] = useState<string | null>(null);

  // The filters live in the address, as the roster's and the enchant audit's do.
  const filters = useAuditFilters();
  const back = guildPath(guild, 'audit');

  useEffect(() => {
    if (!auditId) return;
    let live = true;
    setLoading(true);
    setError(null);
    setOpenRaider(null);
    fetchRaidAudit(guild.id, auditId)
      .then((found) => {
        if (live) setAudit(found);
      })
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [guild.id, auditId]);

  // The guild's attributes are the filter pills' names, so only the filtering view needs them.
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

  // Memoised so the empty-list fallback is not a new array on every render, which would redo the
  // filtering below each time.
  const raiders = useMemo(() => audit?.report.raiders ?? [], [audit]);
  // Only an Officer filters: the filters drop a row carrying a hidden attribute (Alt, PuG) until
  // it is picked, and your own character is yours to see whatever the guild marked it.
  const shown = useMemo(
    () =>
      !officer
        ? raiders
        : raiders.filter((raider) =>
            keepRow(filters, attributes, {
              mainSpec: raider.mainSpec,
              attributes: raider.attributes,
              searchable: [
                raider.logName,
                raider.firstName,
                raider.lastName,
                raider.className,
                raider.playerName,
                raider.mainSpec ? ROLE_LABELS[raider.mainSpec] : null,
                ...raider.attributes,
              ],
            }),
          ),
    [officer, raiders, attributes, filters],
  );

  const filtering = isFiltering(filters);
  const report = audit?.report;

  return (
    <div className="audit-page">
      <div className="audit-head">
        <Link className="back-link" to={back}>
          &larr; Back to the raid logs
        </Link>
        <h2>{audit?.raidName ?? report?.raid ?? 'Raid report'}</h2>
        {/* When the raid was, and nothing else: one line at every width, so the night arriving
            never pushes the page about. Its figures are in the summary a few lines below. */}
        <p className="audit-intro">
          {audit ? (
            whenOf(audit.raidedAt)
          ) : (
            <span className="audit-dim">
              {loading ? 'Reading the report…' : 'This report could not be read.'}
            </span>
          )}
        </p>
      </div>

      <AuditTabs guild={guild} current="raids" />

      {/* At the top, where it pushes nothing below a row. */}
      {error ? (
        <p className="audit-error" role="alert">
          {error}{' '}
          <Link className="btn btn-small" to={back}>
            Back to the raid logs
          </Link>
        </p>
      ) : null}

      {report?.notes.length ? (
        <p className="audit-note" role="status">
          {report.notes.join(' ')}
        </p>
      ) : null}

      {/* Filtering is for a table of forty raiders: your own rows are a handful. */}
      {officer ? (
        <AuditFilters
          guild={guild}
          attributes={attributes}
          state={filters}
          placeholder="Search name, class, main spec, attribute or Discord name…"
          label="Search the raiders"
        />
      ) : null}

      {/* Always rendered, so figures arriving never push the table down. The raid's own score is
          an Officer's; a raider is told how much of the night is theirs, and their score is on
          their own row below. */}
      <div className="audit-summary">
        <p className="audit-summary-text">
          {!report ? (
            <span className="audit-dim">
              {loading ? 'Reading the report…' : 'No report is open.'}
            </span>
          ) : report.totals ? (
            <>
              <strong>{report.totals.percent}% on consumables</strong> &middot;{' '}
              {report.pulls.length} pull{report.pulls.length === 1 ? '' : 's'} &middot;{' '}
              {report.totals.counted} raider{report.totals.counted === 1 ? '' : 's'}
              {filtering ? (
                <span className="audit-dim"> &middot; showing {shown.length}</span>
              ) : null}
              {report.totals.hiddenCount > 0 ? (
                <span className="audit-dim audit-hidden-note">
                  {' '}
                  &middot; <EyeOffIcon /> {report.totals.hiddenCount} hidden
                </span>
              ) : null}
            </>
          ) : (
            <>
              <strong>
                {raiders.length} of your character{raiders.length === 1 ? '' : 's'}
              </strong>{' '}
              &middot; {report.pulls.length} pull{report.pulls.length === 1 ? '' : 's'}
              <span className="audit-dim"> &middot; your own rows of this night</span>
            </>
          )}
        </p>
      </div>

      {report ? (
        <>
          <Disclosure
            title="Every pull"
            detail={
              <>
                {report.pulls.length} pull{report.pulls.length === 1 ? '' : 's'} &middot;{' '}
                {report.kills} killed
                {report.wipes > 0 ? `, ${report.wipes} wiped` : ''}
              </>
            }
          >
            <div className="table-wrap audit-drill-table">
              <table>
                <thead>
                  <tr>
                    <th>Boss</th>
                    <th>Try</th>
                    <th>Outcome</th>
                    <th>Started</th>
                    <th>Length</th>
                    <th>Raiders</th>
                  </tr>
                </thead>
                <tbody>
                  {report.pulls.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="audit-empty">
                        The log held no boss pull.
                      </td>
                    </tr>
                  ) : (
                    report.pulls.map((pull, index) => (
                      <tr key={`${pull.encounterId}-${pull.attempt}-${index}`}>
                        <td data-label="Boss" className="cell-name">
                          {pull.name}
                        </td>
                        <td data-label="Try" className="cell-compact">
                          {pull.attempt}
                        </td>
                        <td data-label="Outcome" className="cell-compact">
                          {pull.kill === null ? (
                            <span className="audit-dim">unfinished</span>
                          ) : pull.kill ? (
                            'Killed'
                          ) : (
                            <span className="audit-fold-warn">Wiped</span>
                          )}
                        </td>
                        <td data-label="Started" className="cell-compact">
                          {clockOf(pull.startedAt)}
                        </td>
                        <td data-label="Length" className="cell-compact">
                          {minutes(pull.durationMs)}
                        </td>
                        <td data-label="Raiders" className="cell-compact">
                          {pull.raiders}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Disclosure>

          <Disclosure title="This night in full" detail="what the log said">
            <dl className="audit-facts">
              <dt>Raid</dt>
              <dd>{report.raid ?? 'none the version knows'}</dd>
              <dt>Raid size</dt>
              <dd>{report.size}</dd>
              <dt>Bosses</dt>
              <dd>
                {report.bosses} &middot; {report.kills} killed, {report.wipes} wiped
              </dd>
              <dt>Log starts</dt>
              <dd>{report.startedAt ? whenOf(report.startedAt) : 'unknown'}</dd>
              <dt>Log ends</dt>
              <dd>{report.endedAt ? whenOf(report.endedAt) : 'unknown'}</dd>
              {report.totals ? (
                <>
                  <dt>Consumables</dt>
                  <dd>
                    {report.totals.points}/{report.totals.max} &middot; {report.totals.percent}%
                    over {report.totals.counted} raider{report.totals.counted === 1 ? '' : 's'}
                  </dd>
                  <dt>Left out</dt>
                  <dd>
                    {report.totals.hiddenCount} with a hidden attribute (PuG, Alt, Social, Missing
                    Info)
                  </dd>
                  <dt>File</dt>
                  <dd>{audit?.fileName ?? 'not recorded'}</dd>
                  <dt>Uploaded</dt>
                  <dd>{audit ? whenOf(audit.uploadedAt) : 'unknown'}</dd>
                </>
              ) : null}
            </dl>
            <p className="audit-dim">
              Times are the clock of whoever was logging: a combat log carries no timezone, so they
              are shown exactly as the file wrote them.
            </p>
          </Disclosure>
        </>
      ) : null}

      <div className="table-wrap audit-raiders-table">
        <table>
          <colgroup>
            <col className="col-raider" />
            <col className="col-raider-spec" />
            <col className="col-raider-cons" />
            <col className="col-raider-ench" />
            <col className="col-raider-grade" />
          </colgroup>
          <thead>
            <tr>
              <th>Raider</th>
              <th>Main spec</th>
              <th>Consumables</th>
              <th>Enchants</th>
              <th>Grade</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <SkeletonRows columns={5} rows={6} />
            ) : !report ? (
              <tr>
                <td colSpan={5} className="audit-empty">
                  No report is open.
                </td>
              </tr>
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={5} className="audit-empty">
                  {raiders.length > 0
                    ? 'No raider matches these filters.'
                    : officer
                      ? 'Nobody was logged at a pull.'
                      : 'None of your characters was logged at this raid.'}
                </td>
              </tr>
            ) : (
              shown.map((raider) => {
                const open = openRaider === raider.guid;
                const panel = `raider-${raider.guid}`;
                const toggle = () => setOpenRaider(open ? null : raider.guid);
                const name = `${raider.firstName ?? raider.guid}${raider.lastName ? ` ${raider.lastName}` : ''}`;
                return (
                  <Fragment key={raider.guid}>
                    <tr
                      className={open ? 'audit-raider-row audit-raider-open' : 'audit-raider-row'}
                    >
                      <td data-label="Raider" className="cell-name">
                        <button
                          type="button"
                          className="audit-raider-name"
                          aria-expanded={open}
                          aria-controls={panel}
                          onClick={toggle}
                        >
                          <span className="select-chevron audit-fold-chevron" aria-hidden="true">
                            <ChevronIcon />
                          </span>
                          {raider.className ? (
                            <ClassMark
                              gameVersion={guild.gameVersion}
                              className={raider.className}
                            />
                          ) : null}
                          <span className="audit-character-name">{name}</span>
                        </button>
                        {raider.unknown ? (
                          <span className="audit-dim audit-unknown"> not on the roster</span>
                        ) : null}
                      </td>
                      <td data-label="Main spec" className="cell-compact">
                        {raider.mainSpec ? (
                          ROLE_LABELS[raider.mainSpec]
                        ) : (
                          <span className="audit-dim">Not set</span>
                        )}
                      </td>
                      <td data-label="Consumables" className="cell-compact">
                        <button
                          type="button"
                          className="audit-cell-button"
                          aria-expanded={open}
                          aria-controls={panel}
                          title={`${open ? 'Close' : 'Open'} ${name}'s report`}
                          onClick={toggle}
                        >
                          {raider.consumables.percent}%
                          <span className="audit-dim">
                            {' '}
                            &middot; {raider.pulls} pull{raider.pulls === 1 ? '' : 's'}
                          </span>
                        </button>
                      </td>
                      <td data-label="Enchants" className="cell-compact">
                        {raider.enchants ? (
                          <button
                            type="button"
                            className="audit-cell-button"
                            aria-expanded={open}
                            aria-controls={panel}
                            title={`${open ? 'Close' : 'Open'} ${name}'s report`}
                            onClick={toggle}
                          >
                            {raider.enchants.percent}%
                            <span className="audit-dim">
                              {' '}
                              &middot; {raider.enchants.enchanted}/{raider.enchants.counted}
                            </span>
                          </button>
                        ) : (
                          <span className="audit-dim">No gear in the log</span>
                        )}
                      </td>
                      <td data-label="Grade" className="cell-compact audit-score-cell">
                        <BandIcon band={bandOf(raider)} />
                        <span className="audit-score">
                          {raider.grade}
                          <span className="audit-dim"> &middot; {raider.percent}%</span>
                        </span>
                      </td>
                    </tr>
                    {open ? (
                      <tr className="audit-detail-row">
                        <td colSpan={5} id={panel}>
                          <RaiderReport raider={raider} pulls={report.pulls} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
