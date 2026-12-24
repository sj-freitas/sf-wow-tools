import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deflateSync } from 'node:zlib';
import { drawImage, newMask, paint } from './draw';
import { drawFightMap } from './fight-map';
import { blankBitmap, decodePng, encodePng, isPng, type Bitmap } from './png';
import { fillText, textWidth } from './text';
import { boldFont } from './truetype';

/** A picture of `width` × `height` filled with one colour. */
const filled = (
  width: number,
  height: number,
  [red, green, blue]: [number, number, number],
): Bitmap => {
  const image = blankBitmap(width, height);
  for (let i = 0; i < image.data.length; i += 4) {
    image.data[i] = red;
    image.data[i + 1] = green;
    image.data[i + 2] = blue;
    image.data[i + 3] = 255;
  }
  return image;
};

const pixel = (image: Bitmap, x: number, y: number): number[] => [
  ...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4),
];

describe('PNG files', () => {
  it('writes a picture and reads back exactly what went in', () => {
    const image = blankBitmap(23, 17);
    for (let i = 0; i < image.data.length; i++) image.data[i] = (i * 37) % 256;
    // Opaque, so the three-channel form is the one that is written.
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
    const file = encodePng(image);
    assert.ok(isPng(file));
    const back = decodePng(file);
    assert.equal(back.width, 23);
    assert.equal(back.height, 17);
    assert.deepEqual([...back.data], [...image.data]);
  });

  it('keeps transparency when it is asked to', () => {
    const image = blankBitmap(4, 4);
    image.data[3] = 128;
    const back = decodePng(encodePng(image, true));
    assert.equal(back.data[3], 128);
    // Without it the picture is written opaque, three channels.
    assert.equal(decodePng(encodePng(image)).data[3], 255);
  });

  it('compresses rather than storing every pixel: one colour is a small file', () => {
    assert.ok(encodePng(filled(400, 400, [12, 34, 56])).length < 4000);
  });

  /** A PNG header with the fields we want to refuse, and nothing else in the file. */
  const header = (depth: number, colourType: number, interlace = 0): Buffer => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(2, 0);
    ihdr.writeUInt32BE(2, 4);
    ihdr[8] = depth;
    ihdr[9] = colourType;
    ihdr[12] = interlace;
    const chunk = (type: string, body: Buffer) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(body.length, 0);
      head.write(type, 4, 'ascii');
      return Buffer.concat([head, body, Buffer.alloc(4)]);
    };
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(Buffer.alloc(0))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  };

  it('says what it cannot read, rather than drawing nonsense', () => {
    assert.throws(() => decodePng(Buffer.from('not a picture')), /not a PNG/);
    assert.throws(() => decodePng(header(16, 2)), /16 bits a channel/);
    assert.throws(() => decodePng(header(8, 3)), /colour type 3/);
    assert.throws(() => decodePng(header(8, 6, 1)), /interlaced/);
    assert.throws(() => decodePng(header(8, 2)), /missing pixels/);
  });
});

describe('the font', () => {
  it('reads outlines out of the font file', () => {
    const font = boldFont();
    assert.ok(font.unitsPerEm > 0);
    const a = font.glyph('A'.codePointAt(0) ?? 0);
    assert.ok(a.advance > 0);
    assert.ok(a.contours.length > 0, 'A should have an outline');
    // The space has a width but nothing to draw.
    assert.equal(font.glyph(' '.codePointAt(0) ?? 0).contours.length, 0);
  });

  it('measures text, and a wider string is wider', () => {
    assert.ok(textWidth('Shivan Darkwhisp', 28) > textWidth('Shivan', 28));
    // Twice the size, twice the width.
    const small = textWidth('Shivan', 20);
    assert.ok(Math.abs(textWidth('Shivan', 40) - small * 2) < 0.001);
  });

  it('leaves out a character it hasn’t rather than drawing a box', () => {
    assert.equal(textWidth('A\u{1F600}A', 20), textWidth('AA', 20));
  });

  it('fills letters between the left edge and the baseline it is given', () => {
    const mask = newMask(120, 60);
    fillText(mask, 'AB', 10, 40, 30);
    const covered: [number, number][] = [];
    for (let y = 0; y < 60; y++) {
      for (let x = 0; x < 120; x++) if (mask.data[y * 120 + x] > 0.5) covered.push([x, y]);
    }
    assert.ok(covered.length > 0, 'something should be drawn');
    assert.ok(covered.every(([x]) => x >= 9));
    // Capitals sit on the baseline, nothing below it and nothing above the cap height.
    assert.ok(covered.every(([, y]) => y <= 40 && y >= 40 - 30));
  });

  it('writes to the right of x, to the left of it, or around it', () => {
    const width = textWidth('AB', 30);
    const middleOf = (align: 'left' | 'right' | 'center'): number => {
      const mask = newMask(200, 60);
      fillText(mask, 'AB', 100, 40, 30, align);
      let first = 200;
      let last = -1;
      for (let y = 0; y < 60; y++) {
        for (let x = 0; x < 200; x++) {
          if (mask.data[y * 200 + x] > 0.5) {
            first = Math.min(first, x);
            last = Math.max(last, x);
          }
        }
      }
      return (first + last) / 2;
    };
    assert.ok(Math.abs(middleOf('left') - (100 + width / 2)) < 3);
    assert.ok(Math.abs(middleOf('right') - (100 - width / 2)) < 3);
    assert.ok(Math.abs(middleOf('center') - 100) < 3);
  });
});

describe('drawing', () => {
  it('paints a colour through the mask, over what is there', () => {
    const image = filled(4, 1, [0, 0, 0]);
    const mask = newMask(4, 1);
    mask.data[1] = 1;
    mask.data[2] = 0.5;
    paint(image, mask, { colour: [200, 100, 50] });
    assert.deepEqual(pixel(image, 0, 0), [0, 0, 0, 255]);
    assert.deepEqual(pixel(image, 1, 0), [200, 100, 50, 255]);
    assert.deepEqual(pixel(image, 2, 0), [100, 50, 25, 255]);
  });

  it('draws one picture on another, scaled, with its transparency', () => {
    const image = filled(8, 8, [0, 0, 0]);
    const badge = filled(2, 2, [255, 255, 255]);
    // Half of it see-through: what is under it shows.
    badge.data[3] = 0;
    drawImage(image, badge, 0, 0, 8, 8);
    assert.equal(pixel(image, 6, 6)[0], 255);
    assert.equal(pixel(image, 0, 0)[0], 0);
  });
});

describe('a fight map', () => {
  const base = filled(300, 120, [40, 80, 40]);
  /** How many pixels of the drawn map are pale: the names and nothing else. */
  const paleIn = (drawn: Buffer): number => {
    const image = decodePng(drawn);
    let pale = 0;
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i] > 200) pale++;
    return pale;
  };

  it('writes a name on its spot and leaves the rest of the map alone', () => {
    const drawn = decodePng(
      drawFightMap({ base, spots: [{ x: 40, y: 60, names: ['Shivan'] }], size: 20 }),
    );
    assert.equal(drawn.width, 300);
    assert.equal(drawn.height, 120);
    assert.deepEqual(pixel(drawn, 2, 2), [40, 80, 40, 255]);
    // The name is pale, and it is written above its baseline and to the right of its spot.
    const row = [];
    for (let x = 40; x < 200; x++) row.push(pixel(drawn, x, 52)[0]);
    assert.ok(Math.max(...row) > 200, 'the name should be written pale');
    assert.deepEqual(pixel(drawn, 20, 52), [40, 80, 40, 255]);
  });

  it('stacks several names on one spot, one under the other', () => {
    const one = drawFightMap({ base, spots: [{ x: 40, y: 40, names: ['Shivan'] }], size: 20 });
    const three = drawFightMap({
      base,
      spots: [{ x: 40, y: 40, names: ['Shivan', 'Shivan', 'Shivan'] }],
      size: 20,
    });
    assert.ok(paleIn(three) > paleIn(one) * 2.5, 'three names should be about three times the ink');
  });

  it('writes a name that doesn’t fit its room smaller, rather than over the art', () => {
    const roomy = drawFightMap({
      base,
      spots: [{ x: 10, y: 60, names: ['Shivan Darkwhisp'], room: 280 }],
      size: 20,
    });
    const tight = drawFightMap({
      base,
      spots: [{ x: 10, y: 60, names: ['Shivan Darkwhisp'], room: 120 }],
      size: 20,
    });
    assert.ok(paleIn(tight) < paleIn(roomy), 'the tight spot should be written smaller');
    // And it stays inside the room it was given.
    const drawn = decodePng(tight);
    for (let y = 0; y < 120; y++) {
      for (let x = 134; x < 300; x++) {
        assert.ok(drawn.data[(y * 300 + x) * 4] < 200, `nothing should be written at ${String(x)}`);
      }
    }
  });

  it('writes dark names when the picture is light', () => {
    const light = filled(300, 120, [240, 240, 240]);
    const drawn = decodePng(
      drawFightMap({
        base: light,
        spots: [{ x: 40, y: 60, names: ['Shivan'] }],
        size: 20,
        ink: 'dark',
      }),
    );
    let dark = 0;
    for (let i = 0; i < drawn.data.length; i += 4) if (drawn.data[i] < 60) dark++;
    assert.ok(dark > 20, 'the name should be written dark');
  });

  it('draws the same picture every time', () => {
    const once = drawFightMap({ base, spots: [{ x: 150, y: 60, names: ['Shivan'] }] });
    const twice = drawFightMap({ base, spots: [{ x: 150, y: 60, names: ['Shivan'] }] });
    assert.ok(once.equals(twice));
  });
});
