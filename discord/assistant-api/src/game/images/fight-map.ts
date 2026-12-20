import { drawImage, fillRoundedRect, newMask, paint, strokePolyline } from './draw';
import { blankBitmap, decodePng, encodePng, type Bitmap } from './png';
import { layOut, plainCapitals, textWidth } from './stroke-font';

/**
 * A fight's map with a name written on each spot: the picture Autosort puts under a boss's
 * assignment in Discord (`map` in `raid-scripts/scripts.ts`). The map itself ships with the
 * version (`src/game/<version>/maps/`), and the raid's config says where the spots are, in the
 * map's own pixels. The drawing is all ours (`png.ts`, `draw.ts`, `stroke-font.ts`), so this runs
 * the same on a laptop and in the container, with nothing to install.
 */

/** A name to write on the map, and where. */
export interface MapLabel {
  /** Where its plate is centred, in the map's own pixels. */
  x: number;
  y: number;
  /** Who is on the spot, as it is written ("Shivan Darkwhisp"); drawn in capitals. */
  name: string;
  /** Its raid marker's icon, as a PNG, drawn before the name. A marker without one is left off. */
  markerIcon?: Buffer;
}

export interface FightMapOptions {
  /** The map to draw on, as a PNG. */
  base: Buffer | Bitmap;
  labels: readonly MapLabel[];
  /** The height of a capital letter, in the map's pixels. */
  size?: number;
}

/** Discord shows an image about this wide in the message, which is what the sizes below suit. */
const PLATE = {
  /** Room around the text inside a plate. */
  padding: 11,
  radius: 9,
  /** Between the marker's icon and the name. */
  gap: 9,
  /** How black the plate is. */
  alpha: 0.66,
} as const;

const WHITE: readonly [number, number, number] = [250, 250, 250];
const BLACK: readonly [number, number, number] = [8, 10, 14];

/** The cap height a map's names are drawn at unless the raid says otherwise. */
export const DEFAULT_LABEL_SIZE = 30;

/**
 * The map as a PNG, with each label on its spot: a dark plate with rounded corners, the raid
 * marker's icon if it has one, and the name in capitals. A plate is centred on its spot and
 * nudged back inside the picture if it would hang over an edge, so a spot near the bottom still
 * reads. A marker the version has no icon for is left off the picture rather than spelled out:
 * the word on its own says nothing on a map (Sérgio, 2026-12-20).
 */
export function drawFightMap({ base, labels, size = DEFAULT_LABEL_SIZE }: FightMapOptions): Buffer {
  const image = Buffer.isBuffer(base) ? decodePng(base) : copyOf(base);
  for (const label of labels) {
    const name = plainCapitals(label.name);
    const icon = label.markerIcon ? decodePng(label.markerIcon) : null;
    const iconSize = icon ? Math.round(size * 1.25) : 0;
    const nameWidth = textWidth(name, size);
    const inner = nameWidth + (icon ? iconSize + PLATE.gap : 0);
    const width = inner + PLATE.padding * 2;
    // Room under the baseline for the letters that drop below it (Q, the comma).
    const height = Math.round(size * 1.12) + PLATE.padding * 2;
    const left = place(label.x - width / 2, width, image.width);
    const top = place(label.y - height / 2, height, image.height);

    const plate = newMask(image.width, image.height);
    fillRoundedRect(plate, left, top, width, height, PLATE.radius);
    paint(image, plate, { colour: BLACK, alpha: PLATE.alpha });

    if (icon) {
      drawImage(
        image,
        icon,
        left + PLATE.padding,
        top + (height - iconSize) / 2,
        iconSize,
        iconSize,
      );
    }
    const text = newMask(image.width, image.height);
    const baseline = top + PLATE.padding + size;
    const textLeft = left + PLATE.padding + (icon ? iconSize + PLATE.gap : 0);
    for (const stroke of layOut(name, textLeft, baseline, size).strokes) {
      strokePolyline(text, stroke, Math.max(2, size * 0.105));
    }
    paint(image, text, { colour: WHITE });
  }
  return encodePng(image);
}

/** Keeps a plate inside the picture: nudged in when it would hang over an edge. */
const place = (at: number, length: number, limit: number): number =>
  Math.round(Math.max(4, Math.min(at, limit - length - 4)));

const copyOf = (bitmap: Bitmap): Bitmap => {
  const copy = blankBitmap(bitmap.width, bitmap.height);
  copy.data.set(bitmap.data);
  return copy;
};
