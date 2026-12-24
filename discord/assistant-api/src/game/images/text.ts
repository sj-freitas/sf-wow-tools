import type { Mask } from './draw';
import { boldFont, type Contour, type Font } from './truetype';

/**
 * Writing a name onto a fight map: the glyph outlines of `truetype.ts`, scaled to the size asked
 * for, flattened into polygons and filled into a coverage `Mask` (`draw.ts` paints the mask).
 * Pure TypeScript, as everything that draws here is.
 *
 * `size` is the em size, as a stylesheet means it: a 28 px name has capitals about 20 px tall.
 */

/** Where `x` is on the text: its left edge, its right edge, or its middle. */
export type TextAlign = 'left' | 'right' | 'center';

/** How many rows inside each pixel are scanned. Four is enough for text this size. */
const SUBSAMPLES = 4;

const codePointsOf = (text: string): number[] => [...text].map((c) => c.codePointAt(0) ?? 0);

/** How wide the text is at this size, kerning included, in pixels. */
export function textWidth(text: string, size: number, font: Font = boldFont()): number {
  const codes = codePointsOf(text);
  let width = 0;
  for (let i = 0; i < codes.length; i++) {
    width += font.glyph(codes[i]).advance;
    if (i + 1 < codes.length) width += font.kerning(codes[i], codes[i + 1]);
  }
  return (width / font.unitsPerEm) * size;
}

/** An edge of a flattened outline, in the image's own pixels. */
interface Edge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * A contour's points (quadratic, with TrueType's implied on-curve midpoints) as straight edges in
 * image pixels. `at` turns a point in font units into a pixel.
 */
function flatten(
  contour: Contour,
  at: (x: number, y: number) => [number, number],
  steps: number,
  into: Edge[],
): void {
  const points: [number, number][] = [];
  const line = (x: number, y: number): void => {
    points.push(at(x, y));
  };
  const curve = (cx: number, cy: number, x: number, y: number): void => {
    const [fromX, fromY] = last();
    const [pcx, pcy] = at(cx, cy);
    const [toX, toY] = at(x, y);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      points.push([
        u * u * fromX + 2 * u * t * pcx + t * t * toX,
        u * u * fromY + 2 * u * t * pcy + t * t * toY,
      ]);
    }
  };
  const last = (): [number, number] => points[points.length - 1];

  // The contour has to start on the curve. When it doesn't, the midpoint between the last and the
  // first point is on it, which is what TrueType means by an all-off-curve contour.
  const mid = (
    a: { x: number; y: number },
    b: { x: number; y: number },
  ): { x: number; y: number } => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const startAt = contour.findIndex((point) => point.onCurve);
  const start = startAt >= 0 ? contour[startAt] : mid(contour[contour.length - 1], contour[0]);
  const order =
    startAt >= 0 ? [...contour.slice(startAt + 1), ...contour.slice(0, startAt + 1)] : contour;
  line(start.x, start.y);

  for (let i = 0; i < order.length; i++) {
    const point = order[i];
    if (point.onCurve) {
      line(point.x, point.y);
      continue;
    }
    const next = order[(i + 1) % order.length];
    const end = next.onCurve ? next : mid(point, next);
    curve(point.x, point.y, end.x, end.y);
    if (next.onCurve) i++;
  }

  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    if (y0 !== y1) into.push({ x0, y0, x1, y1 });
  }
}

/** Fills the edges into the mask, non-zero winding, with the coverage added up per pixel. */
function fillEdges(mask: Mask, edges: readonly Edge[]): void {
  if (edges.length === 0) return;
  let top = Infinity;
  let bottom = -Infinity;
  for (const edge of edges) {
    top = Math.min(top, edge.y0, edge.y1);
    bottom = Math.max(bottom, edge.y0, edge.y1);
  }
  const firstRow = Math.max(0, Math.floor(top));
  const lastRow = Math.min(mask.height - 1, Math.ceil(bottom));
  const share = 1 / SUBSAMPLES;
  const crossings: { x: number; direction: number }[] = [];

  for (let row = firstRow; row <= lastRow; row++) {
    for (let sub = 0; sub < SUBSAMPLES; sub++) {
      const y = row + (sub + 0.5) / SUBSAMPLES;
      crossings.length = 0;
      for (const edge of edges) {
        const { x0, y0, x1, y1 } = edge;
        const low = Math.min(y0, y1);
        const high = Math.max(y0, y1);
        if (y < low || y >= high) continue;
        crossings.push({
          x: x0 + ((y - y0) * (x1 - x0)) / (y1 - y0),
          direction: y1 > y0 ? 1 : -1,
        });
      }
      if (crossings.length < 2) continue;
      crossings.sort((a, b) => a.x - b.x);
      let winding = 0;
      for (let i = 0; i + 1 < crossings.length; i++) {
        winding += crossings[i].direction;
        if (winding === 0) continue;
        addSpan(mask, row, crossings[i].x, crossings[i + 1].x, share);
      }
    }
  }
}

/** Adds a horizontal run of coverage to one row, each end counting only as far as it reaches. */
function addSpan(mask: Mask, row: number, from: number, to: number, share: number): void {
  const left = Math.max(0, from);
  const right = Math.min(mask.width, to);
  if (right <= left) return;
  const at = row * mask.width;
  for (let x = Math.floor(left); x < right; x++) {
    const covered = Math.min(x + 1, right) - Math.max(x, left);
    if (covered <= 0) continue;
    const i = at + x;
    mask.data[i] = Math.min(1, mask.data[i] + covered * share);
  }
}

/**
 * Writes `text` into the mask with its baseline at `baseline`, `x` being its left edge, right
 * edge or middle (`align`). Characters the font hasn't are skipped rather than drawn as a box.
 */
export function fillText(
  mask: Mask,
  text: string,
  x: number,
  baseline: number,
  size: number,
  align: TextAlign = 'left',
  font: Font = boldFont(),
): void {
  const width = textWidth(text, size, font);
  let pen = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
  const scale = size / font.unitsPerEm;
  // Enough steps that a curve is smooth at this size without flattening a whole name into
  // thousands of edges: a capital is about 0.7 em tall, so the size itself is a good measure.
  const steps = Math.max(3, Math.min(16, Math.round(size / 3)));
  const codes = codePointsOf(text);

  for (let i = 0; i < codes.length; i++) {
    const glyph = font.glyph(codes[i]);
    if (glyph.contours.length > 0) {
      const left = pen;
      const edges: Edge[] = [];
      const at = (gx: number, gy: number): [number, number] => [
        left + gx * scale,
        baseline - gy * scale,
      ];
      for (const contour of glyph.contours) flatten(contour, at, steps, edges);
      fillEdges(mask, edges);
    }
    pen += glyph.advance * scale;
    if (i + 1 < codes.length) pen += font.kerning(codes[i], codes[i + 1]) * scale;
  }
}
