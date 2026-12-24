import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { BinIcon } from '../Icons';
import { InlineSpinner, SkeletonRows } from '../Loading';
import { guildPath } from '../guildPath';
import { useConfirm } from '../useConfirm';
import { showToast } from '../toast';
import type { Guild } from '../types';
import { AuditTabs } from './AuditTabs';
import { megabytes, whenOf } from './raidFormat';
import { deleteRaidAudit, fetchRaidAudits, uploadRaidLog, type RaidAuditSummary } from './auditApi';
import { canCompress, filterCombatLog, gzipBase64 } from './filterCombatLog';
import './audit.css';

/** What the page is doing with a file right now. One line, always the same height. */
type Upload =
  | { state: 'idle' }
  | { state: 'reading'; name: string; fraction: number }
  | { state: 'sending'; name: string; kept: number; bytes: number }
  | { state: 'done'; name: string; kept: number; bytes: number };

/**
 * The raid logs: every night that was read, newest first.
 *
 * An officer uploads the `WoWCombatLog-*.txt` the game wrote and lands on that raid's own report,
 * which keeps its own link — this page is the way back to it, and to every night before it. The
 * file is 150 MB or so, so the page keeps only the lines the audit reads and gzips them before
 * sending: see `filterCombatLog.ts`.
 *
 * Anyone else in the guild gets the nights one of their own characters was logged at, and opens
 * their own report of each: no upload, no deleting, and none of the raid's own figures, which the
 * API does not send them in the first place.
 */
export function RaidAuditPage({ guild }: { guild: Guild }) {
  const officer = guild.isOfficer;
  const [nights, setNights] = useState<RaidAuditSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [upload, setUpload] = useState<Upload>({ state: 'idle' });
  const file = useRef<HTMLInputElement>(null);
  const { confirm, dialog } = useConfirm();
  const navigate = useNavigate();

  const reportPath = useCallback((id: string) => guildPath(guild, `audit/raids/${id}`), [guild]);

  const loadNights = useCallback(() => {
    setError(null);
    fetchRaidAudits(guild.id)
      .then(setNights)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [guild.id]);
  useEffect(loadNights, [loadNights]);

  // Where a report used to live: `?night=<id>` on this page. Anything shared before the reports
  // had their own address still lands on the right one.
  const [params] = useSearchParams();
  const asked = params.get('night');
  useEffect(() => {
    if (asked) navigate(reportPath(asked), { replace: true });
  }, [asked, navigate, reportPath]);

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
      setUpload({ state: 'done', name: chosen.name, kept: filtered.kept, bytes: filtered.bytes });
      showToast(`Read ${chosen.name}: ${audit.bosses} bosses, ${audit.raiderCount} raiders.`);
      // Straight to that raid's report, which is where the answer is; the list is a click back.
      navigate(reportPath(audit.id));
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
      showToast('The raid audit was deleted.');
      loadNights();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const busy = upload.state === 'reading' || upload.state === 'sending';
  // An Officer's table has the raid's score and a way to forget a night; a raider's has neither.
  const columns = officer ? 5 : 3;

  return (
    <div className="audit-page">
      <div className="audit-head">
        <h2>{officer ? 'Raid audit' : 'My raid audit'}</h2>
        <p className="audit-intro">
          {officer ? (
            <>
              Every raid whose log was read, newest first. Open one for that night&rsquo;s report:
              the gear and enchants everyone was wearing when each boss was pulled, the flask,
              elixirs, food and weapon oil they had up, and what they drank during the fight. In
              game, type <code>/combatlog</code> before the first pull and again at the end, then
              upload <code>World of Warcraft/_forever_/Logs/WoWCombatLog-*.txt</code>.
            </>
          ) : (
            <>
              The raid nights one of your characters was logged at, newest first. Open one for your
              own report of it: the gear and enchants that character was wearing when each boss was
              pulled, the flask, elixirs, food and weapon oil it had up, and what it drank during
              the fight. Only an Officer sees the rest of the raid.
            </>
          )}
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

      {officer ? (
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
                The file stays on your computer: only the few thousand lines the audit reads are
                sent.
              </span>
            )}
          </p>
        </div>
      ) : null}

      <div className="table-wrap audit-nights-table">
        <table>
          <colgroup>
            <col className="col-night" />
            <col className="col-night-when" />
            <col className="col-night-fight" />
            {/* The raid's own score, and forgetting a night: an Officer's columns. A raider's own
                score for the night is in their report, which the raid's name opens. */}
            {officer ? <col className="col-night-score" /> : null}
            {officer ? <col className="col-night-act" /> : null}
          </colgroup>
          <thead>
            <tr>
              <th>Raid</th>
              <th>Pulled</th>
              <th>Bosses</th>
              {officer ? <th>Consumables</th> : null}
              {officer ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {!nights ? (
              <SkeletonRows columns={columns} rows={2} />
            ) : nights.length === 0 ? (
              <tr>
                <td colSpan={columns} className="audit-empty">
                  {officer
                    ? 'No raid log has been uploaded yet.'
                    : 'None of your characters has been logged at a raid yet.'}
                </td>
              </tr>
            ) : (
              nights.map((night) => (
                <tr key={night.id}>
                  <td data-label="Raid" className="cell-name">
                    <Link className="audit-night-name" to={reportPath(night.id)}>
                      {night.raidName ?? 'Unknown raid'}
                    </Link>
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
                  {night.percent === null ? null : (
                    <td data-label="Consumables" className="cell-compact">
                      <Link className="audit-cell-link" to={reportPath(night.id)}>
                        {night.percent}%
                        <span className="audit-dim"> &middot; {night.raiderCount} raiders</span>
                      </Link>
                    </td>
                  )}
                  {officer ? (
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
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {dialog}
    </div>
  );
}
