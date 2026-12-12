import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { CounterCamera } from '../src/core/CounterCamera.js';

test('la mirada y las manos quedan a la vista junto a la lista de compra sin cambiar de perspectiva', () => {
  const view = new CounterCamera(), shop = new Vector3(108, .12, 71);
  for (const [width, height] of [[1024, 640], [960, 900], [1366, 768], [1920, 1080], [2560, 1080]]) {
    const right = Math.min(.48, 640 / width) + .03;
    const camera = view.shot(shop, width / height, right);
    const aim = shop.clone().add(new Vector3(-.13, 1.55, -.56));
    const screen = aim.clone().project(camera);
    assert.ok(Math.abs(screen.x - right) < 1e-6 && Math.abs(screen.y) < 1e-6);
    assert.ok(screen.unproject(camera).distanceTo(aim) < 1e-6);
    for (const [x, y, z] of [[-.13, 1.76, -.7], [-.44, 1.31, -.18], [.16, 1.46, -.18]]) {
      const pos = shop.clone().add(new Vector3(x, y, z)).project(camera);
      assert.ok((pos.x + 1) / 2 > right && pos.x < 1 && Math.abs(pos.y) < 1 && Math.abs(pos.z) < 1);
    }
  }
});
