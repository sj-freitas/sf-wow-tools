import { showToast } from './toast';
import { useImageFailed } from './useImageFailed';

/** Each role's icon file (`src/game/<version>/role-icons/<name>.png`) and its short name. */
const ROLE_ICONS: Record<string, { file: string; label: string }> = {
  TANK: { file: 'Tank', label: 'Tank' },
  HEALER: { file: 'Healer', label: 'Healer' },
  MELEE_DPS: { file: 'Melee', label: 'Melee' },
  RANGED_DPS: { file: 'Ranged', label: 'Ranged' },
  LEADER: { file: 'Leader', label: 'Leader' },
  ASSIST: { file: 'Assist', label: 'Assist' },
  MASTER_LOOTER: { file: 'MasterLooter', label: 'Master looter' },
};

const iconUrl = (gameVersion: string, file: string): string =>
  `/api/public/games/${encodeURIComponent(gameVersion)}/roles/${file}/icon`;

/**
 * A raid role (or `LEADER`, `ASSIST`, `MASTER_LOOTER`) as its icon from the game config, or its
 * short name ("Melee") when the version has none or it doesn't load. `label` replaces its short name ("Melee") in the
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
  const icon = ROLE_ICONS[role];
  const src = icon ? iconUrl(gameVersion, icon.file) : '';
  const { src: showing, failed, onError } = useImageFailed(src);
  if (!icon) return null;
  const name = label ?? icon.label;
  const title = tip || onClick ? undefined : name;
  const mark = failed ? (
    <span className="role-name" title={title} aria-label={name}>
      {icon.label}
    </span>
  ) : (
    <img className="role-icon" src={showing} alt={name} title={title} onError={onError} />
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
