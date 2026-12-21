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
  // one drawing, read by every check here. That the drawing is the same every time, and how a
  // name is written, are checked on a small picture in `images/images.spec.ts`.
  const png = drawPlannedMap('Forever', thorns().maps[0]);

  it("writes the Council's four tanks onto Forever's map", () => {
    assert.ok(png, 'the map should be drawn');
    const drawn = decodePng(png);
    assert.equal(drawn.width, 1200);
    assert.equal(drawn.height, 675);
    // Each spot has a name written at it: pale letters in the line above its baseline, which
    // the stone of the Council's floor never is.
    const paleAround = (x: number, y: number): number => {
      let pale = 0;
      for (let row = Math.max(0, y - 22); row <= y; row++) {
        for (let column = Math.max(0, x - 260); column <= Math.min(1199, x + 260); column++) {
          if (drawn.data[(row * 1200 + column) * 4] > 200) pale++;
        }
      }
      return pale;
    };
    for (const { x, y } of thorns().maps[0].spots) {
      assert.ok(paleAround(x, y) > 50, `a name should be written at ${String(x)},${String(y)}`);
    }
    // And the map away from the spots is left exactly as it was.
    const map = mapBitmap(fightMapFile('Forever', 'council-of-thorns.png')!);
    const rgb = (image: { data: Uint8ClampedArray }, x: number, y: number) => [
      ...image.data.slice((y * 1200 + x) * 4, (y * 1200 + x) * 4 + 3),
    ];
    assert.deepEqual(rgb(drawn, 1150, 650), rgb(map, 1150, 650));
  });

  it('is small enough to send to Discord', () => {
    assert.ok(png!.length < 4 * 1024 * 1024, `${String(png!.length)} bytes is too big for a post`);
  });

  it('has nothing to draw for a map the version hasn’t', () => {
    assert.equal(drawPlannedMap('Forever', { image: 'nowhere.png', spots: [] }), null);
  });
});
