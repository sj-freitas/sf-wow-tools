import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deflateSync } from 'node:zlib';
import { drawImage, fillRoundedRect, newMask, paint, strokePolyline } from './draw';
import { drawFightMap } from './fight-map';
import { blankBitmap, decodePng, encodePng, isPng, type Bitmap } from './png';
import { layOut, plainCapitals, textWidth } from './stroke-font';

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

describe('the stroke font', () => {
  it('folds a name to capitals without its accents', () => {
    assert.equal(plainCapitals('Mírel Dawnsong'), 'MIREL DAWNSONG');
    assert.equal(plainCapitals('  wwolf   grimm '), 'WWOLF GRIMM');
    assert.equal(plainCapitals('O’Shea—Bright'), "O'SHEA-BRIGHT");
  });

  it('grows with the text and with the size', () => {
    assert.ok(textWidth('MM', 20) > textWidth('M', 20));
    assert.equal(Math.round(textWidth('ABC', 40)), Math.round(textWidth('ABC', 20) * 2));
    assert.equal(textWidth('', 20), 0);
  });

  it('draws between the left edge and the baseline it is given', () => {
    const { strokes, width } = layOut('AB', 100, 200, 10);
    const points = strokes.flat();
    assert.ok(points.length > 0);
    assert.ok(points.every(([x]) => x >= 100 - 0.01 && x <= 100 + width + 0.01));
    // The capitals sit on the baseline, nothing above the cap height.
    assert.ok(points.every(([, y]) => y >= 190 - 0.01 && y <= 200 + 0.01));
  });

  it('leaves out a letter it hasn’t rather than drawing a box', () => {
    assert.equal(textWidth('A☃A', 20), textWidth('AA', 20));
  });
});

describe('drawing', () => {
  it('covers the line it is given and nothing far from it', () => {
    const mask = newMask(20, 20);
    strokePolyline(
      mask,
      [
        [2, 10],
        [18, 10],
      ],
      4,
    );
    assert.equal(mask.data[10 * 20 + 10], 1);
    assert.equal(mask.data[2 * 20 + 10], 0);
  });

  it('covers a stroke once, however many times it crosses itself', () => {
    const mask = newMask(20, 20);
    strokePolyline(
      mask,
      [
        [2, 10],
        [18, 10],
      ],
      4,
    );
    strokePolyline(
      mask,
      [
        [10, 2],
        [10, 18],
      ],
      4,
    );
    assert.equal(mask.data[10 * 20 + 10], 1);
  });

  it('fills a rounded box, corners and all', () => {
    const mask = newMask(40, 20);
    fillRoundedRect(mask, 4, 4, 32, 12, 6);
    assert.equal(mask.data[10 * 40 + 20], 1);
    // The corner is rounded off, the edge outside is empty.
    assert.equal(mask.data[4 * 40 + 4], 0);
    assert.equal(mask.data[10 * 40 + 1], 0);
  });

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
  const marker = encodePng(filled(8, 8, [255, 0, 0]));

  it('writes a name on its spot and leaves the rest of the map alone', () => {
    const drawn = decodePng(
      drawFightMap({ base, labels: [{ x: 150, y: 60, name: 'Shivan' }], size: 20 }),
    );
    assert.equal(drawn.width, 300);
    assert.equal(drawn.height, 120);
    // The corner is the map as it was; the middle is the plate, and the name on it is pale.
    assert.deepEqual(pixel(drawn, 2, 2), [40, 80, 40, 255]);
    // Just inside the plate's top edge, above the letters.
    const plateOnly = pixel(drawn, 150, 41);
    assert.ok(plateOnly[1] < 60, `the plate should darken the map, got ${plateOnly.join()}`);
    const plate = [];
    for (let x = 60; x < 240; x++) plate.push(pixel(drawn, x, 60)[0]);
    assert.ok(Math.max(...plate) > 200, 'the name should be drawn pale on the plate');
  });

  it('puts the marker’s icon before the name, and its name when it has no icon', () => {
    const withIcon = drawFightMap({
      base,
      labels: [{ x: 150, y: 60, name: 'Shivan', markerIcon: marker }],
      size: 20,
    });
    // The icon is red, which nothing else on this map is.
    const drawn = decodePng(withIcon);
    let red = 0;
    for (let i = 0; i < drawn.data.length; i += 4) {
      if (drawn.data[i] > 200 && drawn.data[i + 1] < 60) red++;
    }
    assert.ok(red > 100, `the marker should be drawn, found ${String(red)} of its pixels`);
    // Without an icon the marker is said in words, so the plate is wider.
    const named = drawFightMap({
      base,
      labels: [{ x: 150, y: 60, name: 'Shivan', markerLabel: 'Circle' }],
      size: 20,
    });
    assert.ok(named.length !== withIcon.length);
  });

  it('keeps a plate inside the picture when its spot is at the edge', () => {
    const drawn = decodePng(
      drawFightMap({ base, labels: [{ x: 0, y: 0, name: 'Edge' }], size: 20 }),
    );
    // Nudged in: the top left corner is the plate, and the far corner is untouched.
    assert.ok(pixel(drawn, 10, 10)[1] < 80);
    assert.deepEqual(pixel(drawn, 299, 119), [40, 80, 40, 255]);
  });

  it('draws the same picture every time', () => {
    const once = drawFightMap({ base, labels: [{ x: 150, y: 60, name: 'Shivan' }] });
    const twice = drawFightMap({ base, labels: [{ x: 150, y: 60, name: 'Shivan' }] });
    assert.ok(once.equals(twice));
  });
});
