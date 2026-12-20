import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fightMapFile, getGame } from '../games';
import { mapBitmap } from '../maps';
import { decodePng } from '../images/png';
import { drawPlannedMap } from './map-drawing';
import { planRaidAssignments, raidOf } from './raid-assignments';
import type { RaidPlayer } from './scripts';

const tank = (name: string, group: number): RaidPlayer => ({
  entryId: `id-${name}`,
  name,
  characterClass: 'Warrior',
  role: 'TANK',
  characterRoles: ['TANK'],
  group,
  slot: 0,
});

describe('drawing what a map assignment asked for', () => {
  const forever = getGame('Forever')!;
  const thorns = () => {
    const plan = planRaidAssignments(
      raidOf(forever.raids, 'Hyjal')!,
      ['Shivan Darkwhisp', 'Tearyn Moonbrook', 'Mírel Dawnsong', 'Wwolf Grimm'].map((name, i) =>
        tank(name, i + 1),
      ),
    );
    return plan.assignments.find((a) => a.scopeLabel === 'Council of Thorns')!;
  };

  // Drawing the whole 1200x675 map costs about a second, and the test files run side by side:
  // one drawing, read by every check here. That the drawing is the same every time, and what it
  // puts on a plate, are checked on a small picture in `images/images.spec.ts`.
  const png = drawPlannedMap('Forever', thorns().maps[0]);

  it("draws the Council's four tanks onto Forever's map", () => {
    assert.ok(png, 'the map should be drawn');
    const drawn = decodePng(png);
    assert.equal(drawn.width, 1200);
    assert.equal(drawn.height, 675);
    // Each spot is darkened by its plate, and the map away from them is left as it was. Read
    // just inside the plate's top edge: its middle is the marker's icon or a letter.
    const rgb = (image: { data: Uint8ClampedArray }, x: number, y: number) => [
      ...image.data.slice((y * 1200 + x) * 4, (y * 1200 + x) * 4 + 3),
    ];
    for (const { x, y } of thorns().maps[0].labels) {
      const [red, green, blue] = rgb(drawn, x, y - 18);
      assert.ok(
        red + green + blue < 500,
        `the plate at ${String(x)},${String(y)} should darken the map`,
      );
    }
    const map = mapBitmap(fightMapFile('Forever', 'council-of-thorns.png')!);
    assert.deepEqual(rgb(drawn, 1150, 350), rgb(map, 1150, 350));
  });

  it('is small enough to send to Discord', () => {
    assert.ok(png!.length < 2 * 1024 * 1024, `${String(png!.length)} bytes is too big for a post`);
  });

  it('has nothing to draw for a map the version hasn’t', () => {
    assert.equal(drawPlannedMap('Forever', { image: 'nowhere.png', labels: [] }), null);
  });
});
