import { useState } from 'react';
import { showToast } from './toast';

/** Each role's icon file (`src/game/<version>/role-icons/<name>.png`) and its emoji fallback. */
const ROLE_ICONS: Record<string, { file: string; emoji: string; label: string }> = {
  TANK: { file: 'Tank', emoji: '🛡️', label: 'Tank' },
  HEALER: { file: 'Healer', emoji: '💚', label: 'Healer' },
  MELEE_DPS: { file: 'Melee', emoji: '⚔️', label: 'Melee' },
  RANGED_DPS: { file: 'Ranged', emoji: '🏹', label: 'Ranged' },
  LEADER: { file: 'Leader', emoji: '👑', label: 'Leader' },
  ASSIST: { file: 'Assist', emoji: '🥈', label: 'Assist' },
  MASTER_LOOTER: { file: 'MasterLooter', emoji: '💰', label: 'Master looter' },
};

const iconUrl = (gameVersion: string, file: string): string =>
  `/api/public/games/${encodeURIComponent(gameVersion)}/roles/${file}/icon`;

/**
 * A raid role (or `LEADER`, `ASSIST`, `MASTER_LOOTER`) as its icon from the game config, or its emoji (🛡️ 💚 ⚔️ 🏹 👑) when
 * the version has none — the same as in Discord. `label` replaces its short name ("Melee") in the
 * tooltip. `tip`: the page's own tooltip, shown at once on hover (`.tip`), instead of the
 * browser's, which comes late or, in some browsers, not at all.
 *
 * `onClick` makes the icon a button (the roster, where clicking a role makes it the main spec):
 * its tooltip then says what the click does, and since a phone has no hover, what happened is
 * said afterwards instead (a toast). It keeps the icon's size, so a row with buttons is exactly
 * as tall as one without.
 */
export function RoleMark({
  gameVersion,
  role,
  label,
  tip = false,
  onClick,
  disabled = false,
}: {
  gameVersion: string;
  role: string;
  label?: string;
  tip?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}) {
  const [noIcon, setNoIcon] = useState(false);
  const icon = ROLE_ICONS[role];
  if (!icon) return null;
  const name = label ?? icon.label;
  const title = tip || onClick ? undefined : name;
  const mark = noIcon ? (
    <span title={title} aria-label={name} role="img">
      {icon.emoji}
    </span>
  ) : (
    <img
      className="role-icon"
      src={iconUrl(gameVersion, icon.file)}
      alt={name}
      title={title}
      onError={() => setNoIcon(true)}
    />
  );
  if (onClick) {
    return (
      <button
        type="button"
        className="tip role-button"
        data-tip={name}
        disabled={disabled}
        onClick={onClick}
      >
        {mark}
      </button>
    );
  }
  // The tooltip on hover or keyboard focus; a tap (a phone has no hover) shows the role as a note.
  return tip ? (
    <span className="tip" data-tip={name} tabIndex={0} onClick={() => showToast(name)}>
      {mark}
    </span>
  ) : (
    mark
  );
}
