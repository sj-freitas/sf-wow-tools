import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { encodePng, blankBitmap } from './images/png';
import { fightMapFile } from './games';
import { mapBitmap, readMaps, MAPS_FOLDER } from './maps';

/** A version's folder with a maps/ folder in it, for one test. */
function versionWith(files: Record<string, Buffer | string>): string {
  const directory = mkdtempSync(join(tmpdir(), 'maps-'));
  mkdirSync(join(directory, MAPS_FOLDER));
  for (const [name, data] of Object.entries(files)) {
    writeFileSync(join(directory, MAPS_FOLDER, name), data);
  }
  return directory;
}

describe("a version's fight maps", () => {
  it('reads the .png files in its maps folder', () => {
    const { maps, problems } = readMaps(
      versionWith({
        'council-of-thorns.png': encodePng(blankBitmap(4, 4)),
        'README.md': '# Fight maps',
      }),
    );
    assert.deepEqual(problems, []);
    assert.deepEqual([...maps.keys()], ['council-of-thorns.png']);
  });

  it('has none when the version has no maps folder', () => {
    const { maps, problems } = readMaps(mkdtempSync(join(tmpdir(), 'maps-')));
    assert.equal(maps.size, 0);
    assert.deepEqual(problems, []);
  });

  it('says what is wrong with a file rather than failing on a raid night', () => {
    const { maps, problems } = readMaps(
      versionWith({
        'photo.jpg': Buffer.from('not a png'),
        'broken.png': Buffer.from('not a png either'),
      }),
    );
    assert.equal(maps.size, 0);
    assert.deepEqual(problems, [
      'maps/broken.png is not a PNG image',
      'maps/photo.jpg must be a .png',
    ]);
  });

  it('refuses one the drawing could not read', () => {
    // A palette PNG: a real file, but not one we can paint on.
    const palette = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from([0, 0, 0, 13]),
      Buffer.from('IHDR'),
      Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 3, 0, 0, 0]),
      Buffer.alloc(4),
    ]);
    const { problems } = readMaps(versionWith({ 'paletted.png': palette }));
    assert.deepEqual(problems, [
      'maps/paletted.png cannot be drawn on: the PNG is colour type 3, not RGB (2) or RGBA (6)',
    ]);
  });

  it('is Forever’s Council of Thorns map, decoded once and kept', () => {
    const map = fightMapFile('Forever', 'council-of-thorns.png');
    assert.ok(map, 'Forever should have the Council of Thorns map');
    assert.equal(fightMapFile('Forever', 'no-such-map.png'), null);
    const bitmap = mapBitmap(map);
    assert.equal(bitmap.width, 1200);
    assert.equal(bitmap.height, 675);
    assert.equal(mapBitmap(map), bitmap);
  });
});
