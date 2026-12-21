import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Enough of a TrueType font to draw a name: the tables that say which glyph a character is
 * (`cmap`), how wide it is (`hmtx`), what it looks like (`glyf`, `loca`) and how a pair of them
 * sits together (`kern`). Quadratic outlines in font units; `text.ts` scales and fills them.
 *
 * There is no image library here and the container is musl, so everything the fight maps are
 * drawn with is ours (`png.ts`, `draw.ts`, this). The font is **Liberation Sans Bold**, SIL Open
 * Font License 1.1 (`fonts/OFL.txt`), metric-compatible with Arial: Sérgio, 2026-12-21, "Just use
 * a free font, sorry, it doesn't matter that much like ariel".
 */

/** A point of an outline, in font units. Off-curve points are a quadratic curve's control. */
export interface GlyphPoint {
  x: number;
  y: number;
  onCurve: boolean;
}

/** One closed contour of a glyph. A glyph is drawn by filling all of them, non-zero winding. */
export type Contour = GlyphPoint[];

export interface Glyph {
  contours: Contour[];
  /** How far the pen moves after it, in font units. */
  advance: number;
}

export interface Font {
  /** Font units in an em: every measure below is in these. */
  unitsPerEm: number;
  /** The glyph for a code point, or the missing-glyph box for one the font hasn't. */
  glyph: (codePoint: number) => Glyph;
  /** What to add between two code points, in font units (0 when the font says nothing). */
  kerning: (left: number, right: number) => number;
}

const tag = (data: Buffer, at: number): string => data.toString('latin1', at, at + 4);

/** The font's tables by their four-letter tag. */
function tables(data: Buffer): Map<string, { offset: number; length: number }> {
  const found = new Map<string, { offset: number; length: number }>();
  if (data.length < 12) throw new Error('not a font file');
  const count = data.readUInt16BE(4);
  if (12 + count * 16 > data.length) throw new Error('the font’s table list is cut short');
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    found.set(tag(data, at), {
      offset: data.readUInt32BE(at + 8),
      length: data.readUInt32BE(at + 12),
    });
  }
  return found;
}

/** Glyph ids by code point, from a `cmap` subtable the font has in a format we read. */
function readCmap(data: Buffer, start: number): Map<number, number> {
  const count = data.readUInt16BE(start + 2);
  let best = -1;
  let bestScore = -1;
  for (let i = 0; i < count; i++) {
    const at = start + 4 + i * 8;
    const platform = data.readUInt16BE(at);
    const encoding = data.readUInt16BE(at + 2);
    const offset = data.readUInt32BE(at + 4);
    // Windows Unicode first (3/1 and 3/10), then any Unicode platform (0/x).
    const score =
      platform === 3 && encoding === 10
        ? 4
        : platform === 3 && encoding === 1
          ? 3
          : platform === 0
            ? 2
            : 0;
    if (score > bestScore) {
      bestScore = score;
      best = start + offset;
    }
  }
  if (best < 0) throw new Error('the font has no character map');

  const map = new Map<number, number>();
  const format = data.readUInt16BE(best);
  if (format === 4) {
    const segments = data.readUInt16BE(best + 6) / 2;
    const ends = best + 14;
    const starts = ends + segments * 2 + 2;
    const deltas = starts + segments * 2;
    const ranges = deltas + segments * 2;
    for (let s = 0; s < segments; s++) {
      const end = data.readUInt16BE(ends + s * 2);
      const from = data.readUInt16BE(starts + s * 2);
      const delta = data.readInt16BE(deltas + s * 2);
      const rangeOffset = data.readUInt16BE(ranges + s * 2);
      if (from > end) continue;
      for (let code = from; code <= end && code !== 0xffff; code++) {
        let glyphId: number;
        if (rangeOffset === 0) glyphId = (code + delta) & 0xffff;
        else {
          const at = ranges + s * 2 + rangeOffset + (code - from) * 2;
          if (at + 1 >= data.length) continue;
          const found = data.readUInt16BE(at);
          glyphId = found === 0 ? 0 : (found + delta) & 0xffff;
        }
        if (glyphId !== 0) map.set(code, glyphId);
      }
    }
  } else if (format === 12) {
    const groups = data.readUInt32BE(best + 12);
    for (let g = 0; g < groups; g++) {
      const at = best + 16 + g * 12;
      const from = data.readUInt32BE(at);
      const end = data.readUInt32BE(at + 4);
      const first = data.readUInt32BE(at + 8);
      for (let code = from; code <= end && code - from < 0x10000; code++) {
        map.set(code, first + (code - from));
      }
    }
  } else {
    throw new Error(`the font’s character map is in format ${format}, which isn’t read here`);
  }
  return map;
}

/** Pair kerning (`kern` format 0), by left and right glyph id; empty when the font has none. */
function readKern(data: Buffer, start: number | undefined): Map<number, number> {
  const pairs = new Map<number, number>();
  if (start === undefined) return pairs;
  const subtables = data.readUInt16BE(start + 2);
  let at = start + 4;
  for (let i = 0; i < subtables; i++) {
    const length = data.readUInt16BE(at + 2);
    const coverage = data.readUInt16BE(at + 4);
    // Bit 0 set and bits 1–2 clear: horizontal kerning values, format 0 in the high byte.
    if ((coverage & 0x0001) !== 0 && (coverage & 0x0006) === 0 && coverage >> 8 === 0) {
      const count = data.readUInt16BE(at + 6);
      for (let p = 0; p < count; p++) {
        const pair = at + 14 + p * 6;
        if (pair + 6 > data.length) break;
        pairs.set(
          (data.readUInt16BE(pair) << 16) | data.readUInt16BE(pair + 2),
          data.readInt16BE(pair + 4),
        );
      }
    }
    if (length <= 0) break;
    at += length;
  }
  return pairs;
}

/** A simple glyph's contours, straight out of `glyf`. */
function simpleGlyph(data: Buffer, at: number, contourCount: number): Contour[] {
  const ends: number[] = [];
  let p = at + 10;
  for (let i = 0; i < contourCount; i++) {
    ends.push(data.readUInt16BE(p));
    p += 2;
  }
  const points = (ends[ends.length - 1] ?? -1) + 1;
  p += 2 + data.readUInt16BE(p); // the hinting instructions, which we don't run

  const flags: number[] = [];
  while (flags.length < points) {
    const flag = data.readUInt8(p++);
    flags.push(flag);
    if ((flag & 0x08) !== 0) {
      let repeat = data.readUInt8(p++);
      while (repeat-- > 0 && flags.length < points) flags.push(flag);
    }
  }

  const read = (shortBit: number, sameBit: number): number[] => {
    const values: number[] = [];
    let value = 0;
    for (const flag of flags) {
      if ((flag & shortBit) !== 0) {
        const step = data.readUInt8(p++);
        value += (flag & sameBit) !== 0 ? step : -step;
      } else if ((flag & sameBit) === 0) {
        value += data.readInt16BE(p);
        p += 2;
      }
      values.push(value);
    }
    return values;
  };
  const xs = read(0x02, 0x10);
  const ys = read(0x04, 0x20);

  const contours: Contour[] = [];
  let from = 0;
  for (const end of ends) {
    const contour: Contour = [];
    for (let i = from; i <= end && i < points; i++) {
      contour.push({ x: xs[i], y: ys[i], onCurve: (flags[i] & 0x01) !== 0 });
    }
    if (contour.length > 1) contours.push(contour);
    from = end + 1;
  }
  return contours;
}

const MISSING: Glyph = { contours: [], advance: 0 };

/** Reads a TrueType font. Throws with a reason when it is one we can't draw from. */
export function readFont(data: Buffer): Font {
  const found = tables(data);
  const need = (name: string): { offset: number; length: number } => {
    const table = found.get(name);
    if (!table) throw new Error(`the font has no ${name} table`);
    return table;
  };

  const head = need('head').offset;
  const unitsPerEm = data.readUInt16BE(head + 18);
  const longLoca = data.readInt16BE(head + 50) === 1;
  const glyphCount = data.readUInt16BE(need('maxp').offset + 4);
  const metricCount = data.readUInt16BE(need('hhea').offset + 34);
  const hmtx = need('hmtx').offset;
  const loca = need('loca').offset;
  const glyf = need('glyf').offset;
  const codes = readCmap(data, need('cmap').offset);
  const pairs = readKern(data, found.get('kern')?.offset);

  const advanceOf = (glyphId: number): number =>
    data.readUInt16BE(hmtx + Math.min(glyphId, metricCount - 1) * 4);

  const offsetOf = (glyphId: number): number =>
    longLoca ? data.readUInt32BE(loca + glyphId * 4) : data.readUInt16BE(loca + glyphId * 2) * 2;

  /** `depth` stops a composite glyph that points at itself from looping for ever. */
  const contoursOf = (glyphId: number, depth = 0): Contour[] => {
    if (glyphId >= glyphCount || depth > 4) return [];
    const from = offsetOf(glyphId);
    const to = offsetOf(glyphId + 1);
    if (to <= from) return []; // an empty glyph, such as the space
    const at = glyf + from;
    const contourCount = data.readInt16BE(at);
    if (contourCount >= 0) return simpleGlyph(data, at, contourCount);

    // A composite glyph: other glyphs, each moved (and sometimes scaled) into place.
    const contours: Contour[] = [];
    let p = at + 10;
    for (;;) {
      const flags = data.readUInt16BE(p);
      const component = data.readUInt16BE(p + 2);
      p += 4;
      let dx: number;
      let dy: number;
      if ((flags & 0x0001) !== 0) {
        dx = data.readInt16BE(p);
        dy = data.readInt16BE(p + 2);
        p += 4;
      } else {
        dx = data.readInt8(p);
        dy = data.readInt8(p + 1);
        p += 2;
      }
      const f2dot14 = (): number => {
        const value = data.readInt16BE(p) / 16384;
        p += 2;
        return value;
      };
      let a = 1;
      let b = 0;
      let c = 0;
      let d = 1;
      if ((flags & 0x0008) !== 0) a = d = f2dot14();
      else if ((flags & 0x0040) !== 0) {
        a = f2dot14();
        d = f2dot14();
      } else if ((flags & 0x0080) !== 0) {
        a = f2dot14();
        b = f2dot14();
        c = f2dot14();
        d = f2dot14();
      }
      // ARGS_ARE_XY_VALUES clear means the arguments are point numbers, which no font we draw
      // with uses; treating them as an offset of nothing is better than drawing the piece wrong.
      const moved = (flags & 0x0002) !== 0 ? { dx, dy } : { dx: 0, dy: 0 };
      for (const contour of contoursOf(component, depth + 1)) {
        contours.push(
          contour.map((point) => ({
            x: a * point.x + c * point.y + moved.dx,
            y: b * point.x + d * point.y + moved.dy,
            onCurve: point.onCurve,
          })),
        );
      }
      if ((flags & 0x0020) === 0) break;
    }
    return contours;
  };

  const cache = new Map<number, Glyph>();
  const glyphIdOf = (codePoint: number): number => codes.get(codePoint) ?? 0;

  return {
    unitsPerEm,
    glyph: (codePoint) => {
      const glyphId = glyphIdOf(codePoint);
      if (glyphId === 0 && codePoint !== 0) return MISSING;
      const had = cache.get(glyphId);
      if (had) return had;
      const glyph = { contours: contoursOf(glyphId), advance: advanceOf(glyphId) };
      cache.set(glyphId, glyph);
      return glyph;
    },
    kerning: (left, right) => pairs.get((glyphIdOf(left) << 16) | glyphIdOf(right)) ?? 0,
  };
}

/** The font the fight maps are drawn with, read once. */
let bold: Font | null = null;

export const boldFont = (): Font =>
  (bold ??= readFont(readFileSync(join(__dirname, 'fonts', 'LiberationSans-Bold.ttf'))));
