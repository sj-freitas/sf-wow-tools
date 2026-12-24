import type { Bitmap } from './png';

/**
 * Painting on a `Bitmap`. Everything is drawn through a coverage mask — how much of each pixel
 * the shape covers, 0 to 1 — and the mask is painted on in one go. Filling each letter straight
 * onto the image would darken every place two shapes meet, which on a name is every pair of
 * letters that touch. `text.ts` fills the letters; this paints the result.
 */

/** How much of each pixel a shape covers: one number a pixel, 0 to 1. */
export interface Mask {
  width: number;
  height: number;
  data: Float32Array;
}

export const newMask = (width: number, height: number): Mask => ({
  width,
  height,
  data: new Float32Array(width * height),
});

/** A colour to paint with: red, green, blue (0–255) and how opaque it is (0–1). */
export interface Paint {
  colour: readonly [number, number, number];
  alpha?: number;
}

const clamp = (value: number, low: number, high: number): number =>
  value < low ? low : value > high ? high : value;

/** Paints a colour wherever the mask covers, over what is already there. */
export function paint(image: Bitmap, mask: Mask, { colour, alpha = 1 }: Paint): void {
  const [red, green, blue] = colour;
  for (let i = 0; i < mask.data.length; i++) {
    const coverage = mask.data[i] * alpha;
    if (coverage <= 0) continue;
    const p = i * 4;
    image.data[p] = image.data[p] + (red - image.data[p]) * coverage;
    image.data[p + 1] = image.data[p + 1] + (green - image.data[p + 1]) * coverage;
    image.data[p + 2] = image.data[p + 2] + (blue - image.data[p + 2]) * coverage;
    image.data[p + 3] = Math.max(image.data[p + 3], Math.round(coverage * 255));
  }
}

/**
 * Another image drawn on top, scaled to `width` × `height` (its own size when they are left out)
 * with its own transparency. Sampled between its pixels, so a raid marker's small icon grows to
 * label size without turning into squares.
 */
export function drawImage(
  image: Bitmap,
  overlay: Bitmap,
  x: number,
  y: number,
  width = overlay.width,
  height = overlay.height,
): void {
  const left = Math.round(x);
  const top = Math.round(y);
  for (let row = 0; row < Math.round(height); row++) {
    const py = top + row;
    if (py < 0 || py >= image.height) continue;
    for (let column = 0; column < Math.round(width); column++) {
      const px = left + column;
      if (px < 0 || px >= image.width) continue;
      const [red, green, blue, alpha] = sample(
        overlay,
        ((column + 0.5) / width) * overlay.width - 0.5,
        ((row + 0.5) / height) * overlay.height - 0.5,
      );
      if (alpha <= 0) continue;
      const to = (py * image.width + px) * 4;
      const over = alpha / 255;
      image.data[to] = image.data[to] + (red - image.data[to]) * over;
      image.data[to + 1] = image.data[to + 1] + (green - image.data[to + 1]) * over;
      image.data[to + 2] = image.data[to + 2] + (blue - image.data[to + 2]) * over;
      image.data[to + 3] = Math.max(image.data[to + 3], Math.round(alpha));
    }
  }
}

/** The colour at a point between an image's pixels, mixed from the four around it. */
function sample(image: Bitmap, x: number, y: number): [number, number, number, number] {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (ix: number, iy: number, channel: number): number => {
    const cx = clamp(ix, 0, image.width - 1);
    const cy = clamp(iy, 0, image.height - 1);
    return image.data[(cy * image.width + cx) * 4 + channel];
  };
  const mixed: number[] = [];
  for (let channel = 0; channel < 4; channel++) {
    const top = at(x0, y0, channel) * (1 - fx) + at(x0 + 1, y0, channel) * fx;
    const bottom = at(x0, y0 + 1, channel) * (1 - fx) + at(x0 + 1, y0 + 1, channel) * fx;
    mixed.push(top * (1 - fy) + bottom * fy);
  }
  return mixed as [number, number, number, number];
}
