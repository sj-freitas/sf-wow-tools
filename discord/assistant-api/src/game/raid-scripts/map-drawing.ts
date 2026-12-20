import { readFileSync } from 'node:fs';
import { MARKER_LABELS } from '../../signup/assignment-lines';
import { fightMapFile, markerIcon } from '../games';
import { drawFightMap, type MapLabel } from '../images/fight-map';
import { mapBitmap } from '../maps';
import type { PlannedMap } from './scripts';

/**
 * Drawing what a `map` assignment asked for: the version's map with each tank's name on their
 * spot, as a PNG for Discord. The plan itself is plain data (`scripts.ts`); this is the part that
 * touches the version's files, so a script never has to.
 */

/** A marker's icon file, read once: the same eight are drawn on every map. */
const markerFiles = new Map<string, Buffer | null>();

function markerPng(gameVersion: string, marker: string): Buffer | null {
  const key = `${gameVersion}/${marker}`;
  if (!markerFiles.has(key)) {
    const icon = markerIcon(gameVersion, MARKER_LABELS[marker as keyof typeof MARKER_LABELS]);
    // Only a PNG can be drawn on a map; a marker saved as a GIF keeps its name in words.
    const data = icon?.contentType === 'image/png' ? readFileSync(icon.file) : null;
    markerFiles.set(key, data);
  }
  return markerFiles.get(key) ?? null;
}

/**
 * The picture a planned map asks for, or null when the version hasn't that map (its raid config
 * is checked at start-up, so this only happens if the file went missing since). A marker without
 * an icon is written before the name instead ("Circle Shivan Darkwhisp").
 */
export function drawPlannedMap(gameVersion: string, plan: PlannedMap): Buffer | null {
  const file = fightMapFile(gameVersion, plan.image);
  if (!file) return null;
  const labels: MapLabel[] = plan.labels.map((label) => {
    const icon = label.marker ? markerPng(gameVersion, label.marker) : null;
    return {
      x: label.x,
      y: label.y,
      name: label.name,
      ...(icon ? { markerIcon: icon } : {}),
      ...(label.marker && !icon ? { markerLabel: MARKER_LABELS[label.marker] } : {}),
    };
  });
  return drawFightMap({ base: mapBitmap(file), labels, ...(plan.size ? { size: plan.size } : {}) });
}
