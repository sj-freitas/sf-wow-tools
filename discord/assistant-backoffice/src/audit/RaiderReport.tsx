import type { ReactNode } from 'react';
import { AlertTriangleIcon, CheckCircleIcon, XCircleIcon } from '../Icons';
import { showToast } from '../toast';
import { ROLE_LABELS } from '../types';
import type { PullSummary, RaiderAudit, RaiderPullAudit } from './auditApi';
import {
  consumableBreakdown,
  elixirPointsOf,
  pointsLost,
  type ConsumableSlot,
  type PullRef,
} from './consumableBreakdown';

/** Green when it was there every pull, gold when it was there but short, red when it was not. */
type MarkState = 'yes' | 'part' | 'no';

const MARK_ICONS: Record<MarkState, ReactNode> = {
  yes: <CheckCircleIcon />,
  part: <AlertTriangleIcon />,
  no: <XCircleIcon />,
};

/**
 * A verdict, as one of the site's own icons in its colour, saying what it stands for.
 *
 * `what` is the whole answer, not a column heading: "Sharpened +8" on a tick, "No weapon oil or
 * stone" on a cross. It is the tooltip, and a tap shows it as a toast, because the backoffice's
 * first rule is that nothing may be reachable by hover alone — on a phone there is no hover.
 */
function Mark({ state, what }: { state: MarkState; what: string }) {
  return (
    <button
      type="button"
      className={`audit-mark audit-mark-${state}`}
      title={what}
      aria-label={what}
      onClick={(event) => {
        event.stopPropagation();
        showToast(what);
      }}
    >
      {MARK_ICONS[state]}
    </button>
  );
}

/**
 * The fights behind a number, one chip each.
 *
 * Not a comma-joined sentence: a boss can have a comma in its name ("Bandalar, Summit Guardian"),
 * so joining ten of them with commas reads as eleven. The same trap as in the parser, one layer up.
 */
function Fights({ of, count }: { of: PullRef[]; count: number }) {
  // Every pull they were there for: saying so beats listing all fourteen.
  if (of.length === count) return <span className="audit-fights-all">every pull</span>;
  return (
    <span className="audit-fights">
      {of.map((ref) => (
        <span className="audit-fight" key={ref.pull}>
          {pullName(ref)}
        </span>
      ))}
    </span>
  );
}

const minutes = (ms: number | null): string => {
  if (ms === null) return '—';
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** The clock the log was written by; a combat log carries no timezone. */
const clockOf = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
  });

/** A pull as every list here names it: the boss, which try, and whether it died. */
const pullName = (ref: PullRef): string =>
  `${ref.boss}${ref.attempt > 1 ? ` (try ${ref.attempt})` : ''}${ref.kill === false ? ' · wipe' : ''}`;

/** What the elixir slot held at a pull, named, for the mark beside it. */
function elixirOf(pull: RaiderPullAudit): string {
  if (pull.consumables.flask) return `${pull.consumables.flask} — the whole slot`;
  if (pull.consumables.elixirs.length === 1) {
    return `${pull.consumables.elixirs[0]} — one elixir, so half the slot`;
  }
  if (pull.consumables.elixirs.length > 1) return pull.consumables.elixirs.join(', ');
  return 'No flask or elixir';
}

/** What a raider had up at a pull, in one line of plain words. */
function describe(pull: RaiderPullAudit): string {
  const parts: string[] = [];
  if (pull.consumables.flask) parts.push(pull.consumables.flask);
  parts.push(...pull.consumables.elixirs);
  parts.push(...pull.consumables.others);
  return parts.length > 0 ? parts.join(', ') : 'Nothing';
}

/** One scored slot over the night: how often it earned its points, and which fights it did not. */
function SlotRow({ slot }: { slot: ConsumableSlot }) {
  return (
    <li className={slot.full ? 'audit-slot' : 'audit-slot audit-slot-short'}>
      <span className="audit-slot-head">
        <Mark
          state={slot.full ? 'yes' : slot.had === 0 ? 'no' : 'part'}
          what={
            slot.full
              ? `${slot.label}: every pull`
              : `${slot.label}: ${slot.had} of ${slot.total} pulls, ${slot.points} of ${slot.max} points`
          }
        />
        <span className="audit-slot-label">{slot.label}</span>
        <span className="audit-dim">
          {slot.had} of {slot.total} pull{slot.total === 1 ? '' : 's'} &middot; {slot.points}/
          {slot.max} point{slot.max === 1 ? '' : 's'}
        </span>
      </span>
      {slot.missing.length > 0 ? (
        <span className="audit-slot-miss">
          <strong>Nothing at all at {slot.missing.length}:</strong>{' '}
          <Fights of={slot.missing} count={slot.total} />
        </span>
      ) : null}
      {slot.short.length > 0 ? (
        <span className="audit-slot-miss">
          <strong>Only half the slot at {slot.short.length}</strong> (one elixir where two score):{' '}
          <Fights of={slot.short} count={slot.total} />
        </span>
      ) : null}
    </li>
  );
}

/**
 * One raider's whole night, laid out flat under their row.
 *
 * Nothing in here folds. The first cut put this behind a side drawer and three nested folds, so
 * reading why one number was low took four clicks; it is all on screen now and the page scrolls.
 */
export function RaiderReport({ raider, pulls }: { raider: RaiderAudit; pulls: PullSummary[] }) {
  const breakdown = consumableBreakdown(raider, pulls);
  const bare = (raider.enchants?.slots ?? []).filter((slot) => slot.verdict === 'bare');

  if (raider.perPull.length === 0) {
    return <p className="audit-dim">They were not logged at any pull of this night.</p>;
  }

  return (
    <div className="audit-report">
      <p className="audit-report-score">
        Grade <strong>{raider.grade}</strong> &middot; consumables {raider.consumables.percent}% (
        {raider.consumables.points}/{raider.consumables.max})
        {raider.enchants ? (
          <>
            {' '}
            &middot; enchants {raider.enchants.percent}% ({raider.enchants.points}/
            {raider.enchants.max})
          </>
        ) : null}{' '}
        &middot; {raider.pulls} of {pulls.length} pull{pulls.length === 1 ? '' : 's'}
        {raider.className ? <span className="audit-dim"> &middot; {raider.className}</span> : null}
        {raider.mainSpec ? (
          <span className="audit-dim"> &middot; {ROLE_LABELS[raider.mainSpec]}</span>
        ) : null}
        {raider.playerName ? (
          <span className="audit-dim"> &middot; {raider.playerName}</span>
        ) : null}
        {raider.attributes.length > 0 ? (
          <span className="audit-dim"> &middot; {raider.attributes.join(', ')}</span>
        ) : null}
      </p>

      <h4 className="audit-report-title">Consumables, and the fights they were missing at</h4>
      <ul className="audit-slots">
        {breakdown.slots.map((slot) => (
          <SlotRow key={slot.key} slot={slot} />
        ))}
      </ul>
      {breakdown.empty.length > 0 ? (
        <p className="audit-slot-miss audit-slot-none">
          <strong>Nothing up at all at {breakdown.empty.length}:</strong>{' '}
          <Fights of={breakdown.empty} count={raider.perPull.length} />
        </p>
      ) : null}
      <p className="audit-report-line">
        <strong>Had up:</strong>{' '}
        {breakdown.had.length === 0
          ? 'nothing, at any pull'
          : breakdown.had
              .map((one) => `${one.item} (${one.pulls} pull${one.pulls === 1 ? '' : 's'})`)
              .join(', ')}
      </p>
      <p className="audit-report-line">
        <strong>Drunk during a fight:</strong>{' '}
        {breakdown.used.length === 0 ? (
          <span className="audit-dim">
            nothing &mdash; mid-fight potions are listed, never scored
          </span>
        ) : (
          breakdown.used
            .map(
              (one) =>
                `${one.item} ×${one.times} over ${one.pulls} pull${one.pulls === 1 ? '' : 's'}`,
            )
            .join(', ')
        )}
      </p>

      <h4 className="audit-report-title">Each pull</h4>
      <div className="table-wrap audit-drill-table">
        <table>
          <colgroup>
            <col className="col-drill-boss" />
            <col className="col-drill-marks" />
            <col className="col-drill-what" />
          </colgroup>
          <thead>
            <tr>
              <th>Boss</th>
              <th>Flask / elixir, food, oil</th>
              <th>What they had, and used</th>
            </tr>
          </thead>
          <tbody>
            {raider.perPull.map((pull) => {
              const boss = pulls[pull.pull];
              const elixir = elixirPointsOf(pull);
              const lost = pointsLost(pull);
              return (
                <tr key={pull.pull}>
                  <td data-label="Boss" className="cell-name">
                    <span className="audit-drill-boss">{boss?.name ?? 'Unknown boss'}</span>
                    <span className="audit-dim">
                      {boss && boss.attempt > 1 ? ` try ${boss.attempt}` : ''}
                      {boss?.kill === false ? ' · wipe' : ''} · {minutes(boss?.durationMs ?? null)}
                      {boss ? ` · ${clockOf(boss.startedAt)}` : ''}
                    </span>
                  </td>
                  <td data-label="Flask / elixir, food, oil" className="cell-compact">
                    <span className="audit-marks">
                      <Mark
                        state={elixir === 2 ? 'yes' : elixir === 0 ? 'no' : 'part'}
                        what={elixirOf(pull)}
                      />
                      <Mark
                        state={pull.consumables.fed ? 'yes' : 'no'}
                        what={pull.consumables.fed ? 'Well Fed' : 'No food buff'}
                      />
                      <Mark
                        state={pull.consumables.weapon === null ? 'no' : 'yes'}
                        what={pull.consumables.weapon ?? 'No weapon oil or stone'}
                      />
                      <span className="audit-dim audit-drill-points">
                        {pull.points}/{pull.max}
                      </span>
                    </span>
                    {/* The number alone never says which point went. */}
                    {lost.length > 0 ? (
                      <span className="audit-drill-lost">{lost.join(', ')}</span>
                    ) : null}
                  </td>
                  <td data-label="What they had, and used" className="audit-drill-what">
                    {describe(pull)}
                    {pull.consumables.weapon ? (
                      <span className="audit-dim"> &middot; {pull.consumables.weapon}</span>
                    ) : null}
                    {pull.used.length > 0 ? (
                      <span className="audit-drill-used">
                        Used:{' '}
                        {pull.used
                          .map((use) => (use.times > 1 ? `${use.item} ×${use.times}` : use.item))
                          .join(', ')}
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h4 className="audit-report-title">Enchants, as worn at the first pull</h4>
      {!raider.enchants ? (
        <p className="audit-dim">
          This log carried no gear, so there is nothing to say about enchants.
        </p>
      ) : (
        <>
          <div className="table-wrap audit-drill-table">
            <table>
              <colgroup>
                <col className="col-ench-slot" />
                <col className="col-ench-what" />
                <col className="col-ench-points" />
              </colgroup>
              <thead>
                <tr>
                  <th>Slot</th>
                  <th>Enchant</th>
                  <th>Points</th>
                </tr>
              </thead>
              <tbody>
                {raider.enchants.slots.map((slot) => (
                  <tr key={slot.slot} className={slot.verdict === 'bare' ? 'audit-slot-bare' : ''}>
                    <td data-label="Slot" className="cell-compact">
                      {slot.slotName}
                      {slot.item ? (
                        <span className="audit-dim audit-item-id">
                          {slot.item.name ?? `item ${slot.item.id}`}
                        </span>
                      ) : null}
                    </td>
                    <td data-label="Enchant" className="audit-drill-what">
                      {slot.enchant ?? (
                        <span className="audit-dim">
                          {slot.verdict === 'none' ? 'Nothing to enchant' : 'Not enchanted'}
                        </span>
                      )}
                    </td>
                    <td data-label="Points" className="cell-compact">
                      {slot.verdict === 'none' ? (
                        <span className="audit-dim">—</span>
                      ) : (
                        <>
                          {slot.points}/{slot.maxPoints}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {bare.length > 0 ? (
            <p className="audit-report-line">
              <strong>Not enchanted:</strong> {bare.map((slot) => slot.slotName).join(', ')}.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
