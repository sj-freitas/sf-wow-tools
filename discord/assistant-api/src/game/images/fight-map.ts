import { newMask, paint } from './draw';
import { blankBitmap, decodePng, encodePng, type Bitmap } from './png';
import { fillText, textWidth, type TextAlign } from './text';

/**
 * A fight's map with names written on it: the picture Autosort puts under a boss's assignment in
 * Discord (`map` in `raid-scripts/scripts.ts`). The map itself ships with the version
 * (`src/game/<version>/maps/`), and the raid's config says where the spots are, in the map's own
 * pixels.
 *
 * **The base image carries everything but the names** (Sérgio, 2026-12-21): its raid markers,
 * its role icons and the boss names are drawn into the picture already, so all this does is
 * write names at the spots the art leaves for them. No plates, no icons, no outlines — plain
 * bold text, the way his slides have it.
 *
 * The drawing is all ours (`png.ts`, `draw.ts`, `text.ts`, `truetype.ts`), so this runs the same
 * on a laptop and in the container, with nothing to install.
 */

/** A place on the picture, and the names written there. */
export interface MapSpot {
  /** Where the names line up, in the map's own pixels. */
  x: number;
  /** The baseline of the first name; the rest follow underneath. */
  y: number;
  /** Who is on the spot, as it is written ("Shivan Darkwhisp"), one under the other. */
  names: readonly string[];
  /** Whether `x` is the text's left edge, its right edge or its middle. Left unless said. */
  align?: TextAlign;
  /**
   * How much room the spot has, in pixels. A name wider than this is written smaller so it still
   * fits: character names are not all as short as the examples, and the base image's icons sit
   * right next to the text. Left out, it is how far the spot is from the picture's near edge, so
   * a name can never run off it.
   */
  room?: number;
}

export interface FightMapOptions {
  /** The map to draw on, as a PNG. */
  base: Buffer | Bitmap;
  spots: readonly MapSpot[];
  /** The em size of the names, in the map's pixels: capitals come out about 0.72 of it. */
  size?: number;
  /** Dark text for a light picture (Minderel's snow), light for a dark one. */
  ink?: MapInk;
}

/** Which colour the names are written in. The picture decides: the raid's config says which. */
export type MapInk = 'light' | 'dark';

const INK: Record<MapInk, readonly [number, number, number]> = {
  light: [255, 255, 255],
  dark: [0, 0, 0],
};

/** The em size a map's names are drawn at unless the raid says otherwise. */
export const DEFAULT_LABEL_SIZE = 28;

/** How far apart stacked names sit, as a share of the em size (measured off his slides). */
const LINE_HEIGHT = 1.29;

/** However long the name, it is never written smaller than this share of the spot's size. */
const MIN_SHRINK = 0.6;

/** Room left between a name and the edge of the picture when the spot doesn't say. */
const EDGE = 6;

/**
 * The map as a PNG, with each spot's names written on it. Everything is written into one
 * coverage mask and painted once, so two names that touch don't darken where they overlap. A
 * name that would run off the picture is simply clipped: the raid's config picks spots that fit,
 * and `align` is there so a spot near a margin can grow the other way.
 */
export function drawFightMap({
  base,
  spots,
  size = DEFAULT_LABEL_SIZE,
  ink = 'light',
}: FightMapOptions): Buffer {
  const image = Buffer.isBuffer(base) ? decodePng(base) : copyOf(base);
  const mask = newMask(image.width, image.height);
  let wrote = false;

  for (const spot of spots) {
    const align = spot.align ?? 'left';
    const room = spot.room ?? roomTo(spot.x, align, image.width);
    spot.names
      .map((name) => name.trim())
      .filter((name) => name !== '')
      .forEach((name, row) => {
        const baseline = spot.y + row * size * LINE_HEIGHT;
        fillText(mask, name, spot.x, baseline, fitted(name, size, room), align);
        wrote = true;
      });
  }
  if (wrote) paint(image, mask, { colour: INK[ink] });
  return encodePng(image);
}

/**
 * The size a name is written at: the spot's size, or as much smaller as it takes to fit the room
 * it has — down to {@link MIN_SHRINK} of it, past which a very long name is left to overrun
 * rather than shrink to nothing.
 */
function fitted(name: string, size: number, room: number): number {
  if (room <= 0) return size;
  const width = textWidth(name, size);
  return width <= room ? size : Math.max(size * MIN_SHRINK, (size * room) / width);
}

/** How far a spot is from the edge its text grows towards. */
const roomTo = (x: number, align: TextAlign, width: number): number =>
  align === 'left'
    ? width - x - EDGE
    : align === 'right'
      ? x - EDGE
      : 2 * Math.min(x, width - x) - EDGE;

const copyOf = (bitmap: Bitmap): Bitmap => {
  const copy = blankBitmap(bitmap.width, bitmap.height);
  copy.data.set(bitmap.data);
  return copy;
};
