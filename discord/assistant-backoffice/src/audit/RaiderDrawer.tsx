import { Drawer } from '../Drawer';
import { CheckCircleIcon, XCircleIcon } from '../Icons';
import { ROLE_LABELS } from '../types';
import type { PullSummary, RaiderAudit, RaiderPullAudit } from './auditApi';
import { consumableBreakdown, type ConsumableSlot, type PullRef } from './consumableBreakdown';
import { Disclosure } from './Disclosure';

/** Which part of the night the drawer opens on, so a cell drills into its own thing. */
export type RaiderFocus = 'consumables' | 'pulls' | 'enchants';

/** A yes or a no as one of the site's own icons, in its colour. */
function Mark({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={on ? 'audit-mark audit-mark-on' : 'audit-mark audit-mark-off'} title={label}>
      {on ? <CheckCircleIcon /> : <XCircleIcon />}
    </span>
  );
}

const minutes = (ms: number | null): string => {
  if (ms === null) return '—';
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** A pull named the way every list in the drawer names it: the boss, which try, and whether it died. */
const pullName = (ref: PullRef): string =>
  `${ref.boss}${ref.attempt > 1 ? ` (try ${ref.attempt})` : ''}${ref.kill === false ? ' · wipe' : ''}`;

/** The clock the log was written by, as text; a combat log carries no timezone. */
const clockOf = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
  });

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
  const detail = (
    <>
      {slot.had} of {slot.total} pull{slot.total === 1 ? '' : 's'} &middot; {slot.points}/{slot.max}{' '}
      point{slot.max === 1 ? '' : 's'}
    </>
  );
  // Nothing to open only when every pull earned full marks. A raider on one elixir has it up at
  // every pull and still earns half, so that case folds open like a miss, not a tick.
  if (slot.full) {
    return (
      <p className="audit-slot-row">
        <Mark on label={slot.label} />
        <span className="audit-slot-label">{slot.label}</span>
        <span className="audit-dim">{detail}</span>
      </p>
    );
  }
  return (
    <Disclosure
      tone="warn"
      title={
        <>
          <Mark on={false} label={slot.label} />
          <span className="audit-slot-label">{slot.label}</span>
        </>
      }
      detail={detail}
    >
      {slot.total === 0 ? <p className="audit-dim">They were not logged at any pull.</p> : null}
      {slot.missing.length > 0 ? (
        <>
          <p className="audit-missing-head">
            Nothing at all at {slot.missing.length} pull{slot.missing.length === 1 ? '' : 's'}:
          </p>
          <ul className="audit-missing">
            {slot.missing.map((ref) => (
              <li key={`missing-${ref.pull}`}>{pullName(ref)}</li>
            ))}
          </ul>
        </>
      ) : null}
      {slot.short.length > 0 ? (
        <>
          <p className="audit-missing-head">
            Only half the slot at {slot.short.length} pull{slot.short.length === 1 ? '' : 's'} — one
            elixir where two score, or a flask would fill both:
          </p>
          <ul className="audit-missing">
            {slot.short.map((ref) => (
              <li key={`short-${ref.pull}`}>{pullName(ref)}</li>
            ))}
          </ul>
        </>
      ) : null}
    </Disclosure>
  );
}

/**
 * One raider's night, every way round: by consumable (which fights each was missing at), boss by
 * boss, and the enchants they turned up with.
 *
 * It is a drawer rather than an expanding row so that opening it moves nothing on the page behind
 * it. Inside it, each section folds, because the point of a drill-down is to go as deep as the
 * reader wants and no deeper.
 */
export function RaiderDrawer({
  raider,
  pulls,
  focus = 'consumables',
  onClose,
}: {
  raider: RaiderAudit;
  pulls: PullSummary[];
  focus?: RaiderFocus;
  onClose: () => void;
}) {
  const name = `${raider.firstName ?? raider.guid}${raider.lastName ? ` ${raider.lastName}` : ''}`;
  const bare = (raider.enchants?.slots ?? []).filter((slot) => slot.verdict === 'bare');
  const breakdown = consumableBreakdown(raider, pulls);

  return (
    <Drawer title={name} onClose={onClose}>
      <div className="audit-drawer">
        <p className="audit-drawer-head">
          <strong>{name}</strong>
          {raider.className ? (
            <span className="audit-dim"> &middot; {raider.className}</span>
          ) : null}
          {raider.mainSpec ? (
            <span className="audit-dim"> &middot; {ROLE_LABELS[raider.mainSpec]}</span>
          ) : null}
          {raider.playerName ? (
            <span className="audit-dim"> &middot; {raider.playerName}</span>
          ) : null}
          {raider.unknown ? <span className="audit-dim"> &middot; not on the roster</span> : null}
        </p>
        <p className="audit-drawer-score">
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
          {raider.attributes.length > 0 ? (
            <span className="audit-dim"> &middot; {raider.attributes.join(', ')}</span>
          ) : null}
        </p>

        <Disclosure
          title="Consumables, by consumable"
          detail={`${raider.consumables.percent}%`}
          startOpen={focus === 'consumables'}
        >
          {raider.perPull.length === 0 ? (
            <p className="audit-dim">They were not logged at any pull.</p>
          ) : (
            <>
              <div className="audit-slots">
                {breakdown.slots.map((slot) => (
                  <SlotRow key={slot.key} slot={slot} />
                ))}
              </div>
              {breakdown.empty.length > 0 ? (
                <Disclosure
                  tone="warn"
                  title="Pulls with nothing up at all"
                  detail={`${breakdown.empty.length}`}
                >
                  <ul className="audit-missing">
                    {breakdown.empty.map((ref) => (
                      <li key={ref.pull}>{pullName(ref)}</li>
                    ))}
                  </ul>
                </Disclosure>
              ) : null}
              <Disclosure title="Everything they had up" detail={`${breakdown.had.length}`}>
                {breakdown.had.length === 0 ? (
                  <p className="audit-dim">Nothing, at any pull.</p>
                ) : (
                  <ul className="audit-tally">
                    {breakdown.had.map((one) => (
                      <li key={one.item}>
                        <span className="audit-tally-item">{one.item}</span>
                        <span className="audit-dim">
                          {one.kind} &middot; {one.pulls} pull{one.pulls === 1 ? '' : 's'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Disclosure>
              <Disclosure title="Drunk during a fight" detail={`${breakdown.used.length}`}>
                {breakdown.used.length === 0 ? (
                  <p className="audit-dim">
                    Nothing. Mid-fight potions are listed, never scored: not needing one is no
                    fault.
                  </p>
                ) : (
                  <ul className="audit-tally">
                    {breakdown.used.map((one) => (
                      <li key={one.item}>
                        <span className="audit-tally-item">{one.item}</span>
                        <span className="audit-dim">
                          {one.kind} &middot; {one.times} time{one.times === 1 ? '' : 's'} over{' '}
                          {one.pulls} pull{one.pulls === 1 ? '' : 's'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Disclosure>
            </>
          )}
        </Disclosure>

        <Disclosure
          title="Each pull"
          detail={`${raider.perPull.length}`}
          startOpen={focus === 'pulls'}
        >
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
                {raider.perPull.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="audit-empty">
                      They were not logged at any pull.
                    </td>
                  </tr>
                ) : (
                  raider.perPull.map((pull) => {
                    const boss = pulls[pull.pull];
                    const hasElixirSlot =
                      pull.consumables.flask !== null || pull.consumables.elixirs.length > 0;
                    return (
                      <tr key={pull.pull}>
                        <td data-label="Boss" className="cell-name">
                          <span className="audit-drill-boss">{boss?.name ?? 'Unknown boss'}</span>
                          <span className="audit-dim">
                            {boss && boss.attempt > 1 ? ` try ${boss.attempt}` : ''}
                            {boss?.kill === false ? ' · wipe' : ''} ·{' '}
                            {minutes(boss?.durationMs ?? null)}
                            {boss ? ` · ${clockOf(boss.startedAt)}` : ''}
                          </span>
                        </td>
                        <td data-label="Flask / elixir, food, oil" className="cell-compact">
                          <span className="audit-marks">
                            <Mark
                              on={hasElixirSlot}
                              label={pull.consumables.flask ? 'Flask' : 'Elixir'}
                            />
                            <Mark on={pull.consumables.fed} label="Food" />
                            <Mark
                              on={pull.consumables.weapon !== null}
                              label="Weapon oil or stone"
                            />
                            <span className="audit-dim audit-drill-points">
                              {pull.points}/{pull.max}
                            </span>
                          </span>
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
                                .map((use) =>
                                  use.times > 1 ? `${use.item} ×${use.times}` : use.item,
                                )
                                .join(', ')}
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Disclosure>

        <Disclosure
          title="Enchants, as worn at the first pull"
          detail={raider.enchants ? `${raider.enchants.percent}%` : 'no gear'}
          startOpen={focus === 'enchants'}
        >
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
                      <tr
                        key={slot.slot}
                        className={slot.verdict === 'bare' ? 'audit-slot-bare' : ''}
                      >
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
                <p className="audit-drawer-foot">
                  Not enchanted: {bare.map((slot) => slot.slotName).join(', ')}.
                </p>
              ) : null}
            </>
          )}
        </Disclosure>
      </div>
    </Drawer>
  );
}
