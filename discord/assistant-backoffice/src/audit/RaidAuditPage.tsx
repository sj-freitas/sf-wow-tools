import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchAttributes } from '../api';
import { ClassMark } from '../ClassMark';

import {
  AlertTriangleIcon,
  BinIcon,
  CheckCircleIcon,
  ChevronIcon,
  EyeOffIcon,
  HelpCircleIcon,
  XCircleIcon,
} from '../Icons';
import { InlineSpinner, SkeletonRows } from '../Loading';
import { useConfirm } from '../useConfirm';
import { showToast } from '../toast';
import { ROLE_LABELS, type Guild, type GuildAttribute } from '../types';
import { AuditFilters } from './AuditFilters';
import { isFiltering, keepRow } from './filterRows';
import { useAuditFilters } from './useAuditFilters';
import { AuditTabs } from './AuditTabs';
import { Disclosure } from './Disclosure';
import { RaiderReport } from './RaiderReport';
import {
  deleteRaidAudit,
  fetchRaidAudit,
  fetchRaidAudits,
  uploadRaidLog,
  type RaidAudit,
  type RaidAuditSummary,
  type RaiderAudit,
} from './auditApi';
import { canCompress, filterCombatLog, gzipBase64 } from './filterCombatLog';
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
 * A log's clock, written out. A combat log carries no timezone — the times in it are the clock of
 * whoever was logging — so they are formatted in UTC, which is what the API stored, and shown
 * without a zone so nobody reads them as their own.
 */
const whenOf = (iso: string): string =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const megabytes = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(0)} MB`;

/** A fight's length as minutes and seconds. */
const minutes = (ms: number | null): string => {
  if (ms === null) return '—';
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** A pull's own clock reading, without the date the table already gives. */
const clockOf = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
  });

/** What the page is doing with a file right now. One line, always the same height. */
type Upload =
  | { state: 'idle' }
  | { state: 'reading'; name: string; fraction: number }
  | { state: 'sending'; name: string; kept: number; bytes: number }
  | { state: 'done'; name: string; kept: number; bytes: number };

/**
 * The raid audit: one night's combat log, read.
 *
 * An officer uploads the `WoWCombatLog-*.txt` the game wrote, and the report says who turned up
 * kitted — the gear and enchants everyone was actually wearing when each boss was pulled, the
 * flask, elixirs, food and weapon oil they had up, and what they drank during the fight. The file
 * is 150 MB or so, so the page keeps only the lines the audit reads and gzips them before sending:
 * see `filterCombatLog.ts`.
 *
 * Officers only.
 */
export function RaidAuditPage({ guild }: { guild: Guild }) {
  const [nights, setNights] = useState<RaidAuditSummary[] | null>(null);
  const [open, setOpen] = useState<RaidAudit | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upload, setUpload] = useState<Upload>({ state: 'idle' });
  const [attributes, setAttributes] = useState<GuildAttribute[]>([]);
  // Which raider's report is open under their row, by GUID. One at a time: a night's report is
  // long, and two open at once makes the table impossible to scan.
  const [openRaider, setOpenRaider] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const { confirm, dialog } = useConfirm();

  // The filters live in the address, as the roster's and the enchant audit's do. `night` is
  // there too, so the Trends tab can link straight at one night's report.
  const [params, setParams] = useSearchParams();
  const filters = useAuditFilters();
  const wanted = params.get('night');

  const loadNights = useCallback(() => {
    setError(null);
    fetchRaidAudits(guild.id)
      .then(setNights)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [guild.id]);
  useEffect(loadNights, [loadNights]);

  useEffect(() => {
    let live = true;
    fetchAttributes(guild.id)
      .then((found) => live && setAttributes(found))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [guild.id]);

  // A night opens by itself, so the page lands on a report rather than a list: the one `?night`
  // asks for, which is how the Trends tab links in, and otherwise the most recent.
  const landOn = nights?.find((night) => night.id === wanted)?.id ?? nights?.[0]?.id;
  useEffect(() => {
    if (!landOn || open) return;
    setLoadingReport(true);
    fetchRaidAudit(guild.id, landOn)
      .then(setOpen)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoadingReport(false));
  }, [landOn, guild.id, open]);

  const show = (id: string) => {
    if (open?.id === id) return;
    // In the address, so a reload or a shared link lands on the same night.
    const next = new URLSearchParams(params);
    next.set('night', id);
    setParams(next, { replace: true });
    setLoadingReport(true);
    setOpenRaider(null);
    fetchRaidAudit(guild.id, id)
      .then(setOpen)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoadingReport(false));
  };

  const onFile = async (chosen: File) => {
    setError(null);
    try {
      setUpload({ state: 'reading', name: chosen.name, fraction: 0 });
      const filtered = await filterCombatLog(chosen, (fraction) =>
        setUpload({ state: 'reading', name: chosen.name, fraction }),
      );
      if (filtered.kept === 0) {
        setUpload({ state: 'idle' });
        setError(
          `${chosen.name} has nothing the audit can read. Combat logging has to be on before the ` +
            'first pull: type /combatlog in game, and again when the raid ends.',
        );
        return;
      }
      setUpload({
        state: 'sending',
        name: chosen.name,
        kept: filtered.kept,
        bytes: filtered.bytes,
      });
      const body = canCompress()
        ? { fileName: chosen.name, gzip: await gzipBase64(filtered.text) }
        : { fileName: chosen.name, log: filtered.text };
      const audit = await uploadRaidLog(guild.id, body);
      setOpen(audit);
      setUpload({ state: 'done', name: chosen.name, kept: filtered.kept, bytes: filtered.bytes });
      showToast(`Read ${chosen.name}: ${audit.bosses} bosses, ${audit.raiderCount} raiders.`);
      loadNights();
    } catch (err: unknown) {
      setUpload({ state: 'idle' });
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (file.current) file.current.value = '';
    }
  };

  const remove = async (night: RaidAuditSummary) => {
    const ok = await confirm({
      title: 'Forget this raid audit?',
      message:
        `The report for ${night.raidName ?? 'this raid'} on ${whenOf(night.raidedAt)} will be ` +
        'deleted. The log itself was never kept, so it can only come back by uploading the file again.',
      confirmLabel: 'Forget it',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteRaidAudit(guild.id, night.id);
      if (open?.id === night.id) setOpen(null);
      showToast('The raid audit was deleted.');
      loadNights();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  // Memoised so the empty-list fallback is not a new array on every render, which would redo the
  // filtering below each time.
  const raiders = useMemo(() => open?.report.raiders ?? [], [open]);
  const shown = useMemo(
    () =>
      raiders.filter((raider) =>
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
    [raiders, attributes, filters],
  );

  const filtering = isFiltering(filters);
  const report = open?.report;
  const busy = upload.state === 'reading' || upload.state === 'sending';

  return (
    <div className="audit-page">
      <div className="audit-head">
        <h2>Raid audit</h2>
        <p className="audit-intro">
          One night&rsquo;s combat log, read: the gear and enchants everyone was wearing when each
          boss was pulled, the flask, elixirs, food and weapon oil they had up, and what they drank
          during the fight. Worst first. In game, type <code>/combatlog</code> before the first pull
          and again at the end, then upload{' '}
          <code>World of Warcraft/_forever_/Logs/WoWCombatLog-*.txt</code>.
        </p>
      </div>

      <AuditTabs guild={guild} current="raids" />

      {/* At the top, where it pushes nothing below a row. */}
      {error ? (
        <p className="audit-error" role="alert">
          {error}{' '}
          <button type="button" className="btn btn-small" onClick={loadNights}>
            Try again
          </button>
        </p>
      ) : null}

      <div className="audit-upload">
        <input
          ref={file}
          type="file"
          accept=".txt,text/plain"
          className="audit-upload-input"
          id="raid-log-file"
          disabled={busy}
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            if (chosen) void onFile(chosen);
          }}
        />
        <label className="btn btn-small audit-upload-button" htmlFor="raid-log-file">
          {busy ? <InlineSpinner label="" /> : null}
          Upload a raid log
        </label>
        {/* Always one line, so reading a 160 MB file never moves the table below. */}
        <p className="audit-upload-status">
          {upload.state === 'reading' ? (
            <>
              Reading {upload.name}&hellip; {Math.round(upload.fraction * 100)}%
            </>
          ) : upload.state === 'sending' ? (
            <>
              Sending {upload.kept.toLocaleString('en-GB')} lines of {megabytes(upload.bytes)}
              &hellip;
            </>
          ) : upload.state === 'done' ? (
            <>
              Read {upload.name}: {upload.kept.toLocaleString('en-GB')} lines of the{' '}
              {megabytes(upload.bytes)} file were what the audit needed.
            </>
          ) : (
            <span className="audit-dim">
              The file stays on your computer: only the few thousand lines the audit reads are sent.
            </span>
          )}
        </p>
      </div>

      <div className="table-wrap audit-nights-table">
        <table>
          <colgroup>
            <col className="col-night" />
            <col className="col-night-when" />
            <col className="col-night-fight" />
            <col className="col-night-score" />
            <col className="col-night-act" />
          </colgroup>
          <thead>
            <tr>
              <th>Raid</th>
              <th>Pulled</th>
              <th>Bosses</th>
              <th>Consumables</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {!nights ? (
              <SkeletonRows columns={5} rows={2} />
            ) : nights.length === 0 ? (
              <tr>
                <td colSpan={5} className="audit-empty">
                  No raid log has been uploaded yet.
                </td>
              </tr>
            ) : (
              nights.map((night) => (
                <tr key={night.id} className={open?.id === night.id ? 'audit-night-open' : ''}>
                  <td data-label="Raid" className="cell-name">
                    <button
                      type="button"
                      className="audit-night-name"
                      aria-pressed={open?.id === night.id}
                      onClick={() => show(night.id)}
                    >
                      {night.raidName ?? 'Unknown raid'}
                    </button>
                  </td>
                  <td data-label="Pulled" className="cell-detail">
                    {whenOf(night.raidedAt)}
                  </td>
                  <td data-label="Bosses" className="cell-compact">
                    {night.kills} of {night.bosses}
                    {night.wipes > 0 ? (
                      <span className="audit-dim">
                        {' '}
                        &middot; {night.wipes} wipe{night.wipes === 1 ? '' : 's'}
                      </span>
                    ) : null}
                  </td>
                  <td data-label="Consumables" className="cell-compact">
                    {night.percent}%
                    <span className="audit-dim"> &middot; {night.raiderCount} raiders</span>
                  </td>
                  <td data-label="Actions" className="cell-actions">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Forget the audit of ${night.raidName ?? 'this raid'}`}
                      title="Forget this audit"
                      onClick={() => void remove(night)}
                    >
                      <BinIcon />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {report?.notes.length ? (
        <p className="audit-note" role="status">
          {report.notes.join(' ')}
        </p>
      ) : null}

      <AuditFilters
        guild={guild}
        attributes={attributes}
        state={filters}
        placeholder="Search name, class, main spec, attribute or Discord name…"
        label="Search the raiders"
      />

      {/* Always rendered, so figures arriving never push the table down. */}
      <div className="audit-summary">
        <p className="audit-summary-text">
          {report ? (
            <>
              <strong>{report.totals.percent}% on consumables</strong> &middot;{' '}
              {report.pulls.length} pull{report.pulls.length === 1 ? '' : 's'} &middot;{' '}
              {report.size}-raider {report.raid ?? 'raid'}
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
            <span className="audit-dim">
              {loadingReport ? 'Reading the report…' : 'Upload a log to see a report.'}
            </span>
          )}
        </p>
      </div>

      {report && open ? (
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
              <dt>Consumables</dt>
              <dd>
                {report.totals.points}/{report.totals.max} &middot; {report.totals.percent}% over{' '}
                {report.totals.counted} raider{report.totals.counted === 1 ? '' : 's'}
              </dd>
              <dt>Left out</dt>
              <dd>
                {report.totals.hiddenCount} with a hidden attribute (PuG, Alt, Social, Missing Info)
              </dd>
              <dt>File</dt>
              <dd>{open.fileName ?? 'not recorded'}</dd>
              <dt>Uploaded</dt>
              <dd>{whenOf(open.uploadedAt)}</dd>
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
            {loadingReport || (!report && nights === null) ? (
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
                  {raiders.length === 0
                    ? 'Nobody was logged at a pull.'
                    : 'No raider matches these filters.'}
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
                    {open && report ? (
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

      {dialog}
    </div>
  );
}
