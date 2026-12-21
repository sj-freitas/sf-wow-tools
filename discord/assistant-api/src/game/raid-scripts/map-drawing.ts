import { fightMapFile } from '../games';
import { drawFightMap } from '../images/fight-map';
import { mapBitmap } from '../maps';
import type { PlannedMap } from './scripts';

/**
 * Drawing what a `map` assignment asked for: the version's map with the names written on their
 * spots, as a PNG for Discord. The plan itself is plain data (`scripts.ts`); this is the part
 * that touches the version's files, so a script never has to.
 *
 * Since 2026-12-21 the base images carry their own raid markers and role icons (Sérgio's
 * PowerPoint), so nothing is drawn here but the names.
 */

/**
 * The picture a planned map asks for, or null when the version hasn't that map (its raid config
 * is checked at start-up, so this only happens if the file went missing since).
 */
export function drawPlannedMap(gameVersion: string, plan: PlannedMap): Buffer | null {
  const file = fightMapFile(gameVersion, plan.image);
  if (!file) return null;
  return drawFightMap({
    base: mapBitmap(file),
    spots: plan.spots.map((spot) => ({ ...spot })),
    ...(plan.size ? { size: plan.size } : {}),
    ...(plan.ink ? { ink: plan.ink } : {}),
  });
}
