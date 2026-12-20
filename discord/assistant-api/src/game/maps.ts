import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { decodePng, isPng, type Bitmap } from './images/png';

/**
 * A version's fight maps: `src/game/<version>/maps/<name>.png`, a picture of where a fight is
 * fought. A raid's `map` assignment names one, and Autosort writes the tanks' names onto a copy
 * of it for Discord (`raid-scripts/map-drawing.ts`).
 *
 * Every file is read and decoded when the versions load, so a map saved in a way the drawing
 * can't read (16 bits a channel, a palette, interlaced) stops start-up with a reason instead of
 * breaking Autosort on a raid night.
 */

export const MAPS_FOLDER = 'maps';
/** A map is a screenshot: big next to an icon, but it still has to be sent to Discord. */
export const MAX_MAP_BYTES = 4 * 1024 * 1024;

export interface FightMapFile {
  /** Its name as a raid's config writes it: "council-of-thorns.png". */
  name: string;
  /** Where the file is (in the source tree, or `dist/` once built). */
  file: string;
}

/** Reads a version's maps (no folder = none), with what is wrong in it. */
export function readMaps(versionDirectory: string): {
  maps: Map<string, FightMapFile>;
  problems: string[];
} {
  const maps = new Map<string, FightMapFile>();
  const problems: string[] = [];
  const folder = join(versionDirectory, MAPS_FOLDER);
  if (!existsSync(folder)) return { maps, problems };

  for (const name of readdirSync(folder).sort()) {
    const file = join(folder, name);
    if (name.startsWith('.') || name.toLowerCase() === 'readme.md' || !statSync(file).isFile()) {
      continue;
    }
    const where = `${MAPS_FOLDER}/${name}`;
    if (extname(name).toLowerCase() !== '.png') {
      problems.push(`${where} must be a .png`);
      continue;
    }
    const data = readFileSync(file);
    if (!isPng(data)) {
      problems.push(`${where} is not a PNG image`);
      continue;
    }
    if (data.length > MAX_MAP_BYTES) {
      problems.push(`${where} is larger than ${MAX_MAP_BYTES / 1024 / 1024} MB`);
      continue;
    }
    try {
      decodePng(data);
    } catch (error) {
      problems.push(`${where} cannot be drawn on: ${(error as Error).message}`);
      continue;
    }
    maps.set(name, { name, file });
  }
  return { maps, problems };
}

/** Decoded maps, kept by file: a raid night draws the same one again and again. */
const decoded = new Map<string, Bitmap>();

/** A map's pixels, decoded once and kept. */
export function mapBitmap(map: FightMapFile): Bitmap {
  const already = decoded.get(map.file);
  if (already) return already;
  const bitmap = decodePng(readFileSync(map.file));
  decoded.set(map.file, bitmap);
  return bitmap;
}
