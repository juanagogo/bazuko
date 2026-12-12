import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Box3, MeshStandardMaterial, Vector3 } from 'three';
import { CameraRig } from '../src/core/Camera.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { OrientedBox } from '../src/utils/OrientedBox.js';
import { Bogota } from '../src/world/districts/Bogota.js';
import { buildColpatriaViaduct, viaductSurface } from '../src/world/bogota/ColpatriaViaduct.js';
import { buildTransitTerminal, TERMINAL } from '../src/world/bogota/TransitTerminal.js';

beforeEach(() => {
  globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener() {} };
});

const rig = (yaw = 0, distance = 5.5, pitch = .22) => Object.assign(
  new CameraRig(null, new EventTarget()), { yaw, distance, pitch });
const rates = [30, 60, 144];
const wall = { box: new Box3(new Vector3(0, -1, 2), new Vector3(4, 10, 3)) };

test('al pasar de lado por una esquina se recoge antes de tocarla y desliza sin cambiar el rumbo', () => {
  const street = new CollisionSystem();
  street.colliders.push(wall);
  for (const hz of rates) for (const driving of [false, true]) {
    const speed = driving ? 15 : 3, distance = driving ? 8.5 : 5.5;
    const camera = rig(0, distance), pos = new Vector3(), car = driving ? { speed } : null;
    let previous = distance, peak = 0, shortest = distance;
    for (let i = 0; i <= hz * (16 / speed + 2); i++) {
      const x = -6 + speed * i / hz;
      camera.follow(pos.set(x, 0, 0), 1 / hz, street, speed, false, null, car);
      peak = Math.max(peak, Math.abs(camera._armDistance - previous) * hz);
      previous = camera._armDistance;
      shortest = Math.min(shortest, previous);
      assert.equal(camera.camera.position.x, x);
      if (x >= 0 && x <= 4) assert.ok(camera.camera.position.z < 1.8);
    }
    assert.ok(shortest > 1.7 && shortest < 1.9);
    assert.ok(peak < (driving ? 48 : 15), JSON.stringify({ hz, driving, peak }));
    assert.ok(Math.abs(camera._armDistance - distance) < 1e-6);
    assert.equal(camera.yaw, 0);
  }
});

test('al desaparecer una pared vuelve desde reposo y respeta un segundo obstáculo incluso en 100 ms', () => {
  const pos = new Vector3(1, 0, 0), starts = [], halfway = [];
  for (const hz of rates) {
    const camera = rig();
    camera.follow(pos, 0, { colliders: [wall] });
    const start = camera._armDistance;
    for (let i = 0; i < hz / 6; i++) {
      camera.follow(pos, 1 / hz);
      if (!i) starts.push(camera._armDistance - start);
    }
    halfway.push(camera._armDistance);
    camera.follow(pos, .1, { colliders: [wall] });
    assert.equal(camera._armDistance, start);
  }
  assert.ok(starts[1] > 0 && starts[1] < .09);
  assert.ok(Math.max(...halfway) - Math.min(...halfway) < 1e-8);
});

test('una baranda oblicua respeta el hueco de su caja mundial y detiene el rayo en su cara real', () => {
  const obb = new OrientedBox();
  obb.halfSize.set(.12, 1.8, 4);
  obb.setYaw(Math.PI / 4);
  obb.center.set(1, 1.75, -1);
  const street = { colliders: [{ box: obb.getBounds(new Box3()), obb }] };
  const pos = new Vector3(), camera = rig(Math.PI / 4);
  camera.follow(pos, 0, street);
  assert.ok(street.colliders[0].box.containsPoint(camera._look));
  assert.equal(camera._armDistance, 5.5);
  camera.yaw = 3 * Math.PI / 4;
  camera.follow(pos, .1, street);
  assert.ok(camera._armDistance > 1 && camera._armDistance < 1.1);
});

test('de espaldas a un techo mantiene la lente debajo hasta que también sale la cámara', () => {
  const street = new CollisionSystem(), pos = new Vector3(), p = new Vector3();
  street.addCameraCeiling(new Box3(new Vector3(-2, 0, -3.5), new Vector3(2, 3.45, 3.5)));
  for (const hz of rates) for (const dir of [1, -1]) {
    const camera = rig(dir > 0 ? 0 : Math.PI, 8.5, .65);
    let prior;
    for (let i = 0; i <= hz * 3; i++) {
      camera.follow(pos.set(0, 0, -dir * i * 5 / hz), 1 / hz, street);
      for (let j = 0; j <= 50; j++) {
        p.lerpVectors(camera._look, camera.camera.position, j / 50);
        if (Math.abs(p.z) <= 3.5) assert.ok(p.y < 3.25);
      }
      const y = camera.camera.position.y;
      if (prior !== undefined) assert.ok(Math.abs(y - prior) * hz < 22);
      prior = y;
    }
    assert.equal(camera.pitch, .65);
    assert.ok(Math.abs(prior - (1.5 + 8.5 * Math.sin(.65))) < 1e-7);
  }
});

test('sobre Colpatria y debajo, el brazo conserva su lado del tablero en las dos rampas al ir y volver', () => {
  const city = new Bogota(), street = new CollisionSystem();
  city.map = city._layout();
  city._buildCollisions(city.map, street);
  const bridge = buildColpatriaViaduct(city.map, { collisions: street });
  // Contraste con las cotas de las mallas visibles de ambos tramos rectos.
  const surface = new Map(), underside = new Map();
  for (const mesh of bridge.children) {
    const top = mesh.name === 'Superficie del puente';
    if (!top && mesh.name !== 'Tablero de concreto') continue;
    const v = mesh.geometry.attributes.position, i = top ? 0 : 4;
    (top ? surface : underside).set(Math.floor(mesh.userData.stationStart), {
      z: v.getZ(i), height: v.getY(i), slope: (v.getY(i + 2) - v.getY(i)) / (v.getZ(i + 2) - v.getZ(i))
    });
  }
  const pos = new Vector3(), point = new Vector3(), prior = new Vector3();
  for (const hz of rates) for (const driving of [false, true]) {
    for (const [z0, z1, yaw, top] of [[25, 34, Math.PI, false], [293, 301, 0, false],
      [17, 32, 0, true], [298, 313, Math.PI, true]]) {
      const camera = rig(yaw, driving ? 8.5 : 5.5, top ? .05 : .22);
      camera.world = { active: city };
      const car = driving ? { speed: 10 } : null;
      let gap = Infinity, peak = 0;
      for (let i = 0; i <= 2 * hz; i++) {
        const x = 78.5, z = z1 - (z1 - z0) * Math.abs(1 - i / hz);
        pos.set(x, top ? viaductSurface(x, z) : city._streetHeight(x, z), z);
        camera.yaw = yaw + .16 * Math.sin(2 * Math.PI * i / hz);
        camera.follow(pos, 1 / hz, street, 0, false, null, car);
        if (i) peak = Math.max(peak, prior.distanceTo(camera.camera.position) * hz);
        prior.copy(camera.camera.position);
        assert.ok(camera._armDistance > 2);
        for (let j = 0; j <= 32; j++) {
          point.lerpVectors(camera._look, camera.camera.position, j / 32);
          const face = (top ? surface : underside).get(Math.floor(point.z));
          const y = face.height + face.slope * (point.z - face.z);
          gap = Math.min(gap, top ? point.y - y : y - point.y);
        }
      }
      assert.ok(gap > .19 && peak < 20, JSON.stringify({ hz, driving, z0, top, gap, peak }));
    }
  }
});

test('al pasar por los cantos del viaducto el ángulo vuelve sin saltar ni perder el zoom elegido', () => {
  const city = new Bogota(), pos = new Vector3(), prior = new Vector3();
  for (const hz of rates) for (const dir of [-1, 1]) {
    const camera = rig(-dir * Math.PI / 2);
    camera.world = { active: city };
    for (let i = 0; i <= 10 * hz; i++) {
      pos.set(75 + dir * (3 * i / hz - 15), 0, 24.7);
      camera.follow(pos, 1 / hz);
      if (i) assert.ok(prior.distanceTo(camera.camera.position) * hz < 5);
      prior.copy(camera.camera.position);
      if (i === 5 * hz) assert.ok(prior.y < viaductSurface(75, pos.z) - .9);
    }
    assert.equal(camera.distance, 5.5);
    assert.ok(Math.abs(prior.y - 1.5 - 5.5 * Math.sin(.22)) < 1e-7);
  }
});

test('girar hacia la cuña del puente anticipa cuándo el brazo deja de caber y conserva el techo del sedán a la vista', () => {
  const city = new Bogota(), street = new CollisionSystem(), pos = new Vector3(), prior = new Vector3();
  city.map = city._layout();
  buildColpatriaViaduct(city.map, { collisions: street });
  for (const [x, z] of [[78.5, 25], [78.5, 301], [67, 22]]) for (const hz of rates) {
    const camera = rig(0, 8.5);
    camera.world = { active: city };
    pos.set(x, city._streetHeight(x, z), z);
    let peak = 0;
    for (let i = 0; i <= 6 * hz; i++) {
      camera.yaw = 2 * Math.PI * i / (6 * hz);
      camera.follow(pos, 1 / hz, street);
      if (i) peak = Math.max(peak, camera.camera.position.distanceTo(prior) * hz);
      prior.copy(camera.camera.position);
    }
    assert.ok(peak < 30, JSON.stringify({ x, z, hz, peak }));
  }
  const crossing = rig(-Math.PI / 2, 8.5);
  crossing.world = { active: city };
  crossing.follow(pos.set(75, .02, 23.5), 0, street, 0, false, null, { speed: 0 });
  const lens = crossing.camera.position;
  assert.ok(lens.x > 68 && lens.y > 1.65);
  assert.ok(lens.y < viaductSurface(lens.x, lens.z) - .9);
  assert.equal(crossing.distance, 8.5);
});

test('en el Portal se ve al jugador bajo los tres tableros LED en ambos sentidos', t => {
  const asphalt = new MeshStandardMaterial(), station = buildTransitTerminal({ asphalt });
  t.after(() => { station.userData.dispose(); asphalt.dispose(); });
  const street = new CollisionSystem(), pos = new Vector3();
  street.colliders.push(...station.userData.colliders);
  street.addCameraCeiling(station.userData.cameraCeiling);
  const signs = station.userData.signCeilings;
  assert.equal(signs.length, 3);
  for (const sign of signs) street.addCameraCeiling(sign);
  for (const hz of rates) for (const dir of [-1, 1]) {
    const camera = rig(dir === 1 ? 0 : Math.PI, 5.5, .64);
    const visible = new Set();
    for (let i = 0; i < 9 * hz; i++) {
      pos.set(TERMINAL.x, TERMINAL.platformY, -30 + dir * (-15 + 3.5 * i / hz));
      camera.follow(pos, 1 / hz, street, 3.5, true, { grounded: true });
      const from = camera._look, to = camera.camera.position;
      for (const sign of signs) {
        const z = dir > 0 ? sign.max.z : sign.min.z;
        const k = (z - from.z) / (to.z - from.z);
        if (k < 0 || k > 1) continue;
        visible.add(sign);
        assert.ok(from.y + k * (to.y - from.y) < sign.max.y - .2);
      }
      assert.ok(camera._armDistance > 5.4);
    }
    assert.equal(visible.size, 3);
  }
});

test('las consultas a la losa se reutilizan lejos del puente y cambian con el distrito, incluso en foto', () => {
  let count = 0;
  const camera = rig(Math.PI), pos = new Vector3(75, 0, 27);
  camera.world = { active: { getFallDeckTriangles() { count++; return new Set(); } } };
  for (let frame = 0; frame < 360; frame++) {
    camera.yaw = frame / 30;
    camera.follow(pos, 1 / 60);
  }
  assert.equal(count, 1);
  camera.world.active = new Bogota();
  camera.yaw = Math.PI;
  camera._snap = true;
  camera.follow(pos, 0);
  assert.ok(camera._armDistance < 4.3);
  camera.toggle();
  camera.follow(pos, 0);
  assert.ok(camera.camera.position.equals(pos.clone().add(camera.offset)));
  camera.toggle();
  camera.world.active = null;
  camera.follow(pos, 0);
  assert.equal(camera._armDistance, camera.distance);
});

test('movimiento reducido conserva el giro y el zoom sin cabeceo, inclinación lateral ni cambio de campo visual', () => {
  const camera = rig(), pos = new Vector3();
  camera.reducedMotion = false;
  camera.follow(pos, .1, null, 4, true);
  camera.orbit(32, 10);
  camera.zoom(70);
  camera.reducedMotion = true;
  for (let i = 0; i < 15; i++) {
    camera.follow(pos, 1 / 60, null, 4, true);
    assert.equal(camera._look.y, camera.lookOffset.y);
    assert.equal(camera.camera.fov, camera.baseFov);
    assert.equal(camera.roll, 0);
  }
  assert.equal(camera.yaw, -.16);
  assert.equal(camera.pitch, .27);
  assert.equal(camera.distance, 5.85);
});
