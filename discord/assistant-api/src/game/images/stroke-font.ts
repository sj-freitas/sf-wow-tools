/**
 * A stroke font: every letter is a few lines and arcs, drawn here by hand. The API draws names on
 * a fight's map (`fight-map.ts`), and a name needs letters; a real font would mean shipping a
 * font file and a drawing library that can rasterise it, and hoping the container has both. A
 * stroke font is a page of coordinates that looks the same everywhere, which is worth more on a
 * map label than a typeface is.
 *
 * Capitals only, which is what a map wants anyway. A name is folded to capitals and its accents
 * dropped (`layOut`), so "Mírel Dawnsong" is drawn MIREL DAWNSONG.
 *
 * Each glyph is drawn on a grid 10 units tall: y 0 is the top of a capital, y 10 the baseline,
 * and x runs from 0 to the glyph's own width. `size` in `layOut` is that cap height in pixels.
 */

/** A glyph: how wide it is, and the strokes that draw it, each a run of points. */
interface Glyph {
  width: number;
  strokes: readonly (readonly (readonly [number, number])[])[];
}

/** A run of points, written out: `line([0, 0], [7, 10])`. */
const line = (...points: readonly (readonly [number, number])[]) => points;

/**
 * Part of an ellipse, as points: the angle turns clockwise on the page (0 is the right, 90 the
 * bottom, 180 the left, 270 the top), so a C is the arc from 40° round to 320°.
 */
function arc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  from: number,
  to: number,
): (readonly [number, number])[] {
  // A point every 15° or so: closer than the line widths we draw at, so the curve reads as one.
  const steps = Math.max(4, Math.round(Math.abs(to - from) / 15));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)] as const;
  });
}

const W = 7;

const GLYPHS: Record<string, Glyph> = {
  A: { width: W, strokes: [line([0, 10], [3.5, 0], [7, 10]), line([1.4, 6.4], [5.6, 6.4])] },
  B: {
    width: W,
    strokes: [
      line([0, 0], [0, 10]),
      line([0, 0], [3.9, 0]),
      arc(3.9, 2.5, 2.6, 2.5, -90, 90),
      line([3.9, 5], [0, 5]),
      line([0, 5], [4.1, 5]),
      arc(4.1, 7.5, 2.8, 2.5, -90, 90),
      line([4.1, 10], [0, 10]),
    ],
  },
  C: { width: W, strokes: [arc(3.6, 5, 3.4, 5, 40, 320)] },
  D: {
    width: W,
    strokes: [
      line([0, 0], [0, 10]),
      line([0, 0], [3, 0]),
      arc(3, 5, 4, 5, -90, 90),
      line([3, 10], [0, 10]),
    ],
  },
  E: { width: 6.4, strokes: [line([6.2, 0], [0, 0], [0, 10], [6.2, 10]), line([0, 5], [4.9, 5])] },
  F: { width: 6.2, strokes: [line([6.2, 0], [0, 0], [0, 10]), line([0, 5], [4.9, 5])] },
  G: {
    width: 7.4,
    strokes: [arc(3.7, 5, 3.5, 5, 35, 320), line([6.6, 7.9], [7.2, 5.6], [4.2, 5.6])],
  },
  H: { width: W, strokes: [line([0, 0], [0, 10]), line([7, 0], [7, 10]), line([0, 5], [7, 5])] },
  I: { width: 1.6, strokes: [line([0.8, 0], [0.8, 10])] },
  J: { width: 5.6, strokes: [line([5, 0], [5, 7.2]), arc(2.5, 7.2, 2.5, 2.8, 0, 160)] },
  K: {
    width: 6.8,
    strokes: [line([0, 0], [0, 10]), line([6.6, 0], [0.4, 5.6]), line([2.3, 4.1], [6.8, 10])],
  },
  L: { width: 5.8, strokes: [line([0, 0], [0, 10], [5.8, 10])] },
  M: { width: 8.6, strokes: [line([0, 10], [0, 0], [4.3, 7], [8.6, 0], [8.6, 10])] },
  N: { width: 7.4, strokes: [line([0, 10], [0, 0], [7.4, 10], [7.4, 0])] },
  O: { width: 7.6, strokes: [arc(3.8, 5, 3.8, 5, 0, 360)] },
  P: {
    width: W,
    strokes: [
      line([0, 10], [0, 0], [3.7, 0]),
      arc(3.7, 2.9, 2.9, 2.9, -90, 90),
      line([3.7, 5.8], [0, 5.8]),
    ],
  },
  Q: { width: 7.6, strokes: [arc(3.8, 5, 3.8, 5, 0, 360), line([4.8, 7.6], [7.8, 10.8])] },
  R: {
    width: W,
    strokes: [
      line([0, 10], [0, 0], [3.7, 0]),
      arc(3.7, 2.9, 2.9, 2.9, -90, 90),
      line([3.7, 5.8], [0, 5.8]),
      line([2.8, 5.8], [7, 10]),
    ],
  },
  S: {
    width: W,
    strokes: [[...arc(3.5, 2.5, 3.3, 2.5, 300, 90), ...arc(3.5, 7.5, 3.3, 2.5, 270, 515)]],
  },
  T: { width: 6.6, strokes: [line([0, 0], [6.6, 0]), line([3.3, 0], [3.3, 10])] },
  U: {
    width: 7.2,
    strokes: [line([0, 0], [0, 6.6]), arc(3.6, 6.6, 3.6, 3.4, 180, 0), line([7.2, 6.6], [7.2, 0])],
  },
  V: { width: 7.2, strokes: [line([0, 0], [3.6, 10], [7.2, 0])] },
  W: { width: 10.4, strokes: [line([0, 0], [2.6, 10], [5.2, 2.6], [7.8, 10], [10.4, 0])] },
  X: { width: 7.2, strokes: [line([0, 0], [7.2, 10]), line([7.2, 0], [0, 10])] },
  Y: { width: 7.2, strokes: [line([0, 0], [3.6, 5.2], [7.2, 0]), line([3.6, 5.2], [3.6, 10])] },
  Z: { width: 6.8, strokes: [line([0, 0], [6.8, 0], [0, 10], [6.8, 10])] },

  '0': { width: 7, strokes: [arc(3.5, 5, 3.5, 5, 0, 360), line([5.6, 2.6], [1.4, 7.4])] },
  '1': { width: 4.4, strokes: [line([0.4, 1.8], [2.4, 0], [2.4, 10]), line([0.5, 10], [4.4, 10])] },
  '2': {
    width: 6.8,
    strokes: [[...arc(3.4, 3.1, 3.4, 3.1, 200, 360), ...line([6.8, 3.1], [0, 10], [6.8, 10])]],
  },
  '3': {
    width: 6.6,
    strokes: [[...arc(3.3, 2.6, 3.3, 2.6, 190, 450), ...arc(3.3, 7.4, 3.3, 2.6, 270, 515)]],
  },
  '4': { width: 7, strokes: [line([5.2, 10], [5.2, 0], [0, 7.1], [7, 7.1])] },
  '5': {
    width: 6.6,
    strokes: [line([6.2, 0], [1, 0], [0.6, 4.4]), arc(3.2, 6.9, 3.4, 3.1, 285, 515)],
  },
  '6': { width: 6.8, strokes: [arc(3.4, 6.6, 3.4, 3.4, 0, 360), line([6.3, 0.9], [1.2, 4.4])] },
  '7': { width: 6.6, strokes: [line([0, 0], [6.6, 0], [2.2, 10])] },
  '8': { width: 6.8, strokes: [arc(3.4, 2.6, 2.9, 2.6, 0, 360), arc(3.4, 7.3, 3.4, 2.7, 0, 360)] },
  '9': { width: 6.8, strokes: [arc(3.4, 3.4, 3.4, 3.4, 0, 360), line([0.9, 9.2], [5.6, 5.6])] },

  ' ': { width: 4, strokes: [] },
  '-': { width: 5.4, strokes: [line([0.4, 5.6], [5, 5.6])] },
  '.': { width: 2.4, strokes: [line([1.2, 9.4], [1.2, 10])] },
  ',': { width: 2.6, strokes: [line([1.6, 9.2], [0.6, 11.2])] },
  ':': { width: 2.4, strokes: [line([1.2, 3.6], [1.2, 4.2]), line([1.2, 9.4], [1.2, 10])] },
  "'": { width: 2.4, strokes: [line([1.2, 0], [1.2, 2.6])] },
  '!': { width: 2.4, strokes: [line([1.2, 0], [1.2, 6.8]), line([1.2, 9.4], [1.2, 10])] },
  '?': {
    width: 6,
    strokes: [
      [...arc(3, 2.6, 2.6, 2.6, 180, 390), ...line([3, 6.2], [3, 7])],
      line([3, 9.4], [3, 10]),
    ],
  },
  '(': { width: 3.6, strokes: [line([3.2, -0.4], [1.5, 2.2], [0.8, 5], [1.5, 7.8], [3.2, 10.4])] },
  ')': { width: 3.6, strokes: [line([0.4, -0.4], [2.1, 2.2], [2.8, 5], [2.1, 7.8], [0.4, 10.4])] },
  '/': { width: 6, strokes: [line([0, 10], [6, 0])] },
  '&': {
    width: 8,
    strokes: [
      [...arc(3, 2.4, 2.4, 2.4, 320, 90), ...arc(3, 7.3, 3, 2.7, 270, 500)],
      line([4.6, 6], [8, 10]),
    ],
  },
  '+': { width: 6.4, strokes: [line([0.4, 5.4], [6, 5.4]), line([3.2, 2.6], [3.2, 8.2])] },
};

/** The space between two letters, in grid units. */
const LETTER_SPACING = 1.7;
/** How much of the cap height a space between words takes on top of the space glyph. */
const WORD_SPACING = 1.4;

/** Capitals, accents dropped: the font has no lower case and no "í". */
export const plainCapitals = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

/** Text drawn as strokes, in pixels, with where it ends up. */
export interface LaidOutText {
  /** Each stroke, as points in pixels, ready to draw. */
  strokes: (readonly [number, number])[][];
  width: number;
  height: number;
}

/**
 * The strokes that draw `text` at `size` pixels of cap height, with its left edge at x and its
 * baseline at y. Letters the font hasn't are left out rather than drawn as a box: a name is
 * better one letter short than wearing a tofu.
 */
export function layOut(text: string, x: number, y: number, size: number): LaidOutText {
  const scale = size / 10;
  const strokes: (readonly [number, number])[][] = [];
  let pen = 0;
  for (const character of plainCapitals(text)) {
    const glyph = GLYPHS[character];
    if (!glyph) continue;
    for (const stroke of glyph.strokes) {
      strokes.push(
        stroke.map(([gx, gy]) => [x + (pen + gx) * scale, y + (gy - 10) * scale] as const),
      );
    }
    pen += glyph.width + LETTER_SPACING + (character === ' ' ? WORD_SPACING : 0);
  }
  const width = Math.max(0, pen - LETTER_SPACING) * scale;
  return { strokes, width, height: size };
}

/** How wide `text` is at `size`, without drawing it. */
export const textWidth = (text: string, size: number): number => layOut(text, 0, 0, size).width;
