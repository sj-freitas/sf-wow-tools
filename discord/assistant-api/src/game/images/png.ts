import { deflateSync, inflateSync } from 'node:zlib';

/**
 * Reading and writing PNG images, with nothing but Node's own zlib. The API draws a fight's map
 * with the tanks' names on it (`fight-map.ts`), which means decoding the map that ships with the
 * raid, painting on it and encoding the result for Discord. A drawing library would do it with a
 * native binary and a font file; this is a few hundred lines that run the same on a laptop and in
 * the Alpine container, and whose output a test can check byte for byte.
 *
 * Only what we need: 8 bits a channel, no interlacing, colour types 2 (RGB) and 6 (RGBA). A map
 * saved any other way is refused when the version's maps are read, with a reason, rather than
 * drawn wrongly.
 */

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A decoded image: `data` is width × height pixels, 4 bytes each (red, green, blue, alpha). */
export interface Bitmap {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export const isPng = (data: Buffer): boolean => data.subarray(0, 8).equals(SIGNATURE);

/** A new image, every pixel transparent black. */
export const blankBitmap = (width: number, height: number): Bitmap => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4),
});

/** The CRC-32 table PNG's chunks use, built once. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Paeth's predictor, as the spec writes it: the neighbour the gradient is closest to. */
function paeth(left: number, above: number, upperLeft: number): number {
  const p = left + above - upperLeft;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - above);
  const pc = Math.abs(p - upperLeft);
  if (pa <= pb && pa <= pc) return left;
  return pb <= pc ? above : upperLeft;
}

/**
 * The image in a PNG file, as RGBA pixels. Throws with what is wrong (a truncated file, 16 bits a
 * channel, a palette, interlacing): the maps are ours, so a bad one is a mistake to fix, not a
 * case to handle.
 */
export function decodePng(file: Buffer): Bitmap {
  if (!isPng(file)) throw new Error('not a PNG image');
  let width = 0;
  let height = 0;
  let channels = 0;
  const parts: Buffer[] = [];
  let offset = 8;
  let seenHeader = false;
  while (offset + 8 <= file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString('ascii', offset + 4, offset + 8);
    const start = offset + 8;
    if (start + length + 4 > file.length) throw new Error('the PNG ends in the middle of a chunk');
    const body = file.subarray(start, start + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8];
      const colourType = body[9];
      if (depth !== 8) throw new Error(`the PNG has ${String(depth)} bits a channel, not 8`);
      if (colourType !== 2 && colourType !== 6) {
        throw new Error(`the PNG is colour type ${String(colourType)}, not RGB (2) or RGBA (6)`);
      }
      if (body[12] !== 0) throw new Error('the PNG is interlaced');
      channels = colourType === 2 ? 3 : 4;
      seenHeader = true;
    } else if (type === 'IDAT') {
      parts.push(Buffer.from(body));
    } else if (type === 'IEND') {
      break;
    }
    offset = start + length + 4;
  }
  if (!seenHeader) throw new Error('the PNG has no header');
  if (width <= 0 || height <= 0) throw new Error('the PNG has no size');
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  if (raw.length < (stride + 1) * height) throw new Error('the PNG is missing pixels');

  // Undo the per-row filter, in place, one row at a time against the row above.
  const lines = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[from + x];
      const left = x >= channels ? lines[to + x - channels] : 0;
      const above = y > 0 ? lines[to - stride + x] : 0;
      const upperLeft = y > 0 && x >= channels ? lines[to - stride + x - channels] : 0;
      let out: number;
      switch (filter) {
        case 0:
          out = value;
          break;
        case 1:
          out = value + left;
          break;
        case 2:
          out = value + above;
          break;
        case 3:
          out = value + ((left + above) >> 1);
          break;
        case 4:
          out = value + paeth(left, above, upperLeft);
          break;
        default:
          throw new Error(`the PNG uses filter ${String(filter)}, which is not one of 0 to 4`);
      }
      lines[to + x] = out & 0xff;
    }
  }

  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    const q = i * channels;
    data[p] = lines[q]!;
    data[p + 1] = lines[q + 1]!;
    data[p + 2] = lines[q + 2]!;
    data[p + 3] = channels === 4 ? lines[q + 3] : 255;
  }
  return { width, height, data };
}

const chunk = (type: string, body: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
};

/**
 * The image as a PNG file. Opaque images are written as RGB (three channels), which is a quarter
 * smaller than RGBA and all a map needs; `alpha` keeps the fourth channel for one that has holes.
 * Each row is filtered with whichever of the five predictors leaves the smallest bytes, the
 * heuristic the spec suggests, so zlib has little left to do: a map comes out about the size the
 * same picture has on disk.
 */
export function encodePng({ width, height, data }: Bitmap, alpha = false): Buffer {
  const channels = alpha ? 4 : 3;
  const stride = width * channels;
  const lines = Buffer.alloc(stride * height);
  for (let i = 0, q = 0; i < width * height; i++, q += channels) {
    const p = i * 4;
    lines[q] = data[p]!;
    lines[q + 1] = data[p + 1]!;
    lines[q + 2] = data[p + 2]!;
    if (alpha) lines[q + 3] = data[p + 3]!;
  }

  const filtered = Buffer.alloc((stride + 1) * height);
  const attempt = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    let best = 0;
    let bestScore = Infinity;
    let bestBytes = Buffer.alloc(0);
    for (let filter = 0; filter <= 4; filter++) {
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const value = lines[row + x];
        const left = x >= channels ? lines[row + x - channels] : 0;
        const above = y > 0 ? lines[row - stride + x] : 0;
        const upperLeft = y > 0 && x >= channels ? lines[row - stride + x - channels] : 0;
        let out: number;
        switch (filter) {
          case 1:
            out = value - left;
            break;
          case 2:
            out = value - above;
            break;
          case 3:
            out = value - ((left + above) >> 1);
            break;
          case 4:
            out = value - paeth(left, above, upperLeft);
            break;
          default:
            out = value;
        }
        attempt[x] = out & 0xff;
        // Signed bytes: a small change either way is cheap, a big one is not.
        score += Math.min(attempt[x], 256 - attempt[x]);
      }
      if (score < bestScore) {
        bestScore = score;
        best = filter;
        bestBytes = Buffer.from(attempt);
      }
    }
    filtered[y * (stride + 1)] = best;
    bestBytes.copy(filtered, y * (stride + 1) + 1);
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(filtered, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
