import { useClassColor } from './classColor';
import { useImageFailed } from './useImageFailed';

/** Served by the API from `src/game/<version>/class-icons/<Class>.png`. */
const iconUrl = (gameVersion: string, className: string): string =>
  `/api/public/games/${encodeURIComponent(gameVersion)}/classes/${encodeURIComponent(className)}/icon`;

/**
 * A class, shown as its icon (roster, character page, sign-ups) — or, for a class without one, a dot in its colour (both from the
 * game config, the same as in Discord). Its name is the tooltip.
 */
export function ClassMark({
  gameVersion,
  className,
}: {
  gameVersion: string;
  className: string | null;
}) {
  const colorOf = useClassColor(gameVersion);
  const src = className ? iconUrl(gameVersion, className) : '';
  const { src: showing, failed, onError } = useImageFailed(src);
  if (!className) return null;
  if (!failed) {
    return (
      <img
        className="class-icon"
        src={showing}
        alt={className}
        title={className}
        onError={onError}
      />
    );
  }
  return (
    <span
      className="class-dot"
      style={{ background: colorOf(className) }}
      title={className}
      aria-label={className}
      role="img"
    />
  );
}
