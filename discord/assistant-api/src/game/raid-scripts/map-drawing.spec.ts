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

  it("draws the Council's four tanks onto Forever's map", () => {
    const [plan] = thorns().maps;
    const png = drawPlannedMap('Forever', plan);
    assert.ok(png, 'the map should be drawn');
    const drawn = decodePng(png);
    assert.equal(drawn.width, 1200);
    assert.equal(drawn.height, 675);
    // Each spot is darkened by its plate, and the map away from them is left as it was.
    const rgb = (image: { data: Uint8ClampedArray }, x: number, y: number) => [
      ...image.data.slice((y * 1200 + x) * 4, (y * 1200 + x) * 4 + 3),
    ];
    for (const { x, y } of plan.labels) {
      const [red, green, blue] = rgb(drawn, x, y);
      assert.ok(
        red + green + blue < 500,
        `the plate at ${String(x)},${String(y)} should darken the map`,
      );
    }
    const map = mapBitmap(fightMapFile('Forever', 'council-of-thorns.png')!);
    assert.deepEqual(rgb(drawn, 1150, 350), rgb(map, 1150, 350));
  });

  it('is small enough to send to Discord, and the same every time', () => {
    const [plan] = thorns().maps;
    const once = drawPlannedMap('Forever', plan)!;
    assert.ok(once.length < 2 * 1024 * 1024, `${String(once.length)} bytes is too big for a post`);
    assert.ok(once.equals(drawPlannedMap('Forever', plan)!));
  });

  it('has nothing to draw for a map the version hasn’t', () => {
    assert.equal(drawPlannedMap('Forever', { image: 'nowhere.png', labels: [] }), null);
  });
});
