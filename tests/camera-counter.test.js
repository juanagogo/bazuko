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

test('el cocinero, la olla y la mano que empuja la bandeja caben junto al menú en PC', () => {
  const view = new CounterCamera(), origin = new Vector3(100, .06, 90);
  for (const [width, height] of [[960, 720], [1024, 600], [1280, 800], [1440, 900], [1920, 1080], [2560, 1080]]) {
    const right = Math.min(.43, 550 / width) + .03;
    const camera = view.shot(origin, width / height, right, 'comedor');
    const hands = [[-.455, 1.47, .05], [-.477, 1.62, .05], [-.06, 1.43, .09], [.21, 1.096, .247]];
    const meal = [[-.72, 1.436, .34], [.437, 1.093, .6]];
    for (const v of [...hands, ...meal, [-.15, 2.05, -.33], [.31, 1.02, .77]]) {
      const p = origin.clone().add(new Vector3(...v)).project(camera);
      assert.ok((p.x + 1) / 2 > right && p.x < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1, width + ' ' + v + ' ' + p.toArray());
      assert.ok(p.unproject(camera).distanceTo(origin.clone().add(new Vector3(...v))) < 1e-6);
    }
    view.shot(origin, width / height, right);
    assert.equal(camera.position.z, origin.z + 1.18, 'al cambiar de puesto recupera la cámara de la tienda');
  }
});
