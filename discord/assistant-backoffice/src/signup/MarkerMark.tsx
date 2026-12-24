import { useImageFailed } from '../useImageFailed';

/** Served by the API from `src/game/<version>/raid-markers/<Marker>.png`. */
const markerUrl = (gameVersion: string, marker: string): string =>
  `/api/public/games/${encodeURIComponent(gameVersion)}/markers/${encodeURIComponent(marker)}/icon`;

/** A raid marker (`Skull`, …) as its icon, or "[Skull]" when it has none (as in Discord). */
export function MarkerMark({ gameVersion, label }: { gameVersion: string; label: string }) {
  const src = markerUrl(gameVersion, label);
  const { src: showing, failed, onError } = useImageFailed(src);
  if (failed) return <>[{label}]</>;
  return <img className="marker-icon" src={showing} alt={label} title={label} onError={onError} />;
}
