import { Drawer } from '../Drawer';
import { CheckCircleIcon, XCircleIcon } from '../Icons';
import { ROLE_LABELS } from '../types';
import type { PullSummary, RaiderAudit, RaiderPullAudit } from './auditApi';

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

/** What a raider had up at a pull, in one line of plain words. */
function describe(pull: RaiderPullAudit): string {
  const parts: string[] = [];
  if (pull.consumables.flask) parts.push(pull.consumables.flask);
  parts.push(...pull.consumables.elixirs);
  parts.push(...pull.consumables.others);
  return parts.length > 0 ? parts.join(', ') : 'Nothing';
}

/**
 * One raider's night, boss by boss: what they had up at each pull, what they drank during it, and
 * the enchants they turned up with.
 *
 * It is a drawer rather than an expanding row so that opening it moves nothing on the page behind
 * it, which is the backoffice's third rule.
 */
export function RaiderDrawer({
  raider,
  pulls,
  onClose,
}: {
  raider: RaiderAudit;
  pulls: PullSummary[];
  onClose: () => void;
}) {
  const name = `${raider.firstName ?? raider.guid}${raider.lastName ? ` ${raider.lastName}` : ''}`;
  const bare = (raider.enchants?.slots ?? []).filter((slot) => slot.verdict === 'bare');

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
          ) : null}
        </p>

        <h4 className="audit-drawer-title">Each pull</h4>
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
                        </span>
                      </td>
                      <td data-label="Flask / elixir, food, oil" className="cell-compact">
                        <span className="audit-marks">
                          <Mark
                            on={hasElixirSlot}
                            label={pull.consumables.flask ? 'Flask' : 'Elixir'}
                          />
                          <Mark on={pull.consumables.fed} label="Food" />
                          <Mark on={pull.consumables.weapon !== null} label="Weapon oil or stone" />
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

        <h4 className="audit-drawer-title">Enchants, as worn at the first pull</h4>
        {!raider.enchants ? (
          <p className="audit-dim">
            This log carried no gear, so there is nothing to say about enchants.
          </p>
        ) : (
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
        )}
        {bare.length > 0 ? (
          <p className="audit-drawer-foot">
            Not enchanted: {bare.map((slot) => slot.slotName).join(', ')}.
          </p>
        ) : null}
      </div>
    </Drawer>
  );
}
