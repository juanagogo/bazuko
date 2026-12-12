import test from 'node:test';
import assert from 'node:assert/strict';
import { Mesh, MeshBasicMaterial, Raycaster, Scene, Vector3 } from 'three';
import { Car } from '../src/entities/Car.js';
import { CAR_MODEL_IDS } from '../src/world/bogota/carModels.js';
import { getCarBody, getDriverGeometry, getTrafficDriverGeometry } from '../src/world/bogota/VehicleBody.js';
import { reactTrafficDriver } from '../src/world/bogota/trafficDriver.js';

const preference = { matches: false }, original = globalThis.matchMedia;
test.before(() => { globalThis.matchMedia = () => preference; });
test.after(() => {
  if (original) globalThis.matchMedia = original;
  else delete globalThis.matchMedia;
});

function vehicle(t, model, kind = model === 'buseta' ? 'buseta' : 'carro', traffic = true) {
  const car = new Car(new Scene(), new Vector3(), 0, { model, kind, traffic, variant: 4 });
  t.after(() => car.dispose());
  return car;
}

test('una combinación sigue gastando los mismos UUID aunque aparezca primero en una patrulla', () => {
  const random = Math.random;
  let rolls = 0;
  Math.random = () => { rolls++; return random(); };
  try {
    for (const basicFirst of [false, true]) {
      const get = basicFirst ? getDriverGeometry : getTrafficDriverGeometry;
      const other = basicFirst ? getTrafficDriverGeometry : getDriverGeometry;
      const shirt = basicFirst ? '#abc123' : '#def456';
      rolls = 0;
      const g = get(shirt, '#c68a5e');
      assert.equal(rolls, 32);
      assert.ok(g === get(shirt, '#c68a5e'));
      assert.ok(g !== other(shirt, '#c68a5e'));
      assert.equal(rolls, 32);
    }
  } finally { Math.random = random; }
});

test('cuatro peinados mantienen la frente unida al pelo y los ojos visibles bajo las cejas', () => {
  const material = new MeshBasicMaterial(), ray = new Raycaster();
  const hair = new Set();
  for (const shirt of ['#2f6b45', '#2b4a8a', '#8a2b2b', '#e0e0e0']) {
    const g = getTrafficDriverGeometry(shirt, '#c68a5e');
    assert.ok(g.index.count / 3 <= 240);
    assert.ok(g.attributes.position.count <= 250);
    const mesh = new Mesh(g, material);
    function sample(y, z) {
      ray.set(new Vector3(.1, y, z), new Vector3(-1, 0, 0));
      const hit = ray.intersectObject(mesh)[0];
      assert.ok(hit, shirt + ' hueco en ' + [y, z]);
      return g.attributes.color.getX(hit.face.a);
    }
    for (const sign of [-1, 1]) {
      assert.ok(sample(.161, sign * .032) < .02, 'iris');
      assert.ok(sample(.161, sign * .044) > .47, 'ojo');
      assert.ok(sample(.18, sign * .032) < .12, 'ceja');
      // Desde la piel al pelo solo puede darse un cambio. Antes asomaban
      // pequeñas islas triangulares de piel por encima de la frente.
      for (const z of [.009, .032, .045, .055]) {
        let above = false;
        for (let i = 0; i < 27; i++) {
          const dark = sample(.188 + .002 * i, z * sign) < .14;
          if (above) assert.ok(dark, 'frente a través del pelo');
          above ||= dark;
        }
        assert.ok(above);
      }
    }
    hair.add(sample(.242, .005));
  }
  assert.equal(hair.size, 4);
  material.dispose();
});

test('en las diez cabinas los dos agarres rodean el aro incluso al sacudirse, sin tocar techo ni ventanilla', t => {
  const p = new Vector3(), ray = new Raycaster();
  const hand = .15 * Math.cos(.32);
  for (const model of CAR_MODEL_IDS) {
    const car = vehicle(t, model), mesh = car.driver.children[0], shell = getCarBody(model);
    assert.equal(car.driver.children.length, 1);
    assert.ok(mesh.material === car.vehicle.trimMaterial);
    const { wheel } = car.driverCabin;
    const s = Math.sin(wheel.tilt), c = Math.cos(wheel.tilt);
    const axis = new Vector3(c, s, 0), back = axis.clone().negate();
    const surface = mesh.geometry.attributes.position;
    const center = head(mesh);
    for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, -1], [0, 1], [.8, -.6]]) {
      reactTrafficDriver(mesh, { t: .072, cabeceo: .088 * a, ladeo: -.12 * b });
      car.group.updateMatrixWorld(true);
      const movement = head(mesh).sub(center);
      if (Math.abs(a) === 1) assert.ok(a * movement.x < -.025, model + ' cabeceo');
      if (Math.abs(b) === 1) assert.ok(b * movement.z < -.025, model + ' ladeo');
      for (const sign of [-1, 1]) {
        p.set(0, 0, sign * hand).applyMatrix4(mesh.matrixWorld);
        const x = p.x - wheel.x, y = p.y - wheel.y;
        const depth = c * x + s * y;
        const radial = Math.hypot(c * y - s * x, p.z - wheel.z) - wheel.radius;
        assert.ok(Math.hypot(depth, radial) < .006, model + ' agarre fuera del aro');
        ray.set(p.addScaledVector(axis, .1), back);
        const knuckles = ray.intersectObject(mesh)[0];
        assert.ok(knuckles && .1 - knuckles.distance + depth > .016, model + ' volante sobre la palma');
      }
      for (let i = 0; i < surface.count; i++) {
        p.fromBufferAttribute(surface, i).applyMatrix4(mesh.matrixWorld);
        assert.ok(shell.topY(p.x, Math.abs(p.z)) - .032 - p.y > .018, model + ' techo');
        assert.ok(shell.sideZ(p.x, p.y) - Math.abs(p.z) > .022, model + ' vidrio');
      }
      p.set(-.265, .161, 0).applyMatrix4(mesh.matrixWorld);
      assert.ok(p.y > wheel.y + c * wheel.radius + .025, model + ' ojos bajo el aro');
    }
    assert.equal(surface.version, 0, 'no se vuelve a subir la malla a la GPU');
  }
});

const rear = car => ({ u: -car.length / 2, v: 0, a: 1, b: 0, ancho: car.width });
const head = mesh => {
  mesh.updateMatrix();
  return new Vector3(-.352, .16, 0).applyMatrix4(mesh.matrix);
};

test('un alcance apoya al conductor en el espaldar, rebota y se asienta sin mover al vecino ni la raíz', t => {
  for (const hz of [30, 60, 120, 144]) {
    const car = vehicle(t, 'sedanPopular', 'taxi'), mesh = car.driver.children[0];
    const twin = mesh.clone(), rest = head(mesh), position = car.position.clone();
    const original = mesh.geometry.attributes.position.array.slice();
    car.recibirChoque(rear(car), .9);
    let min = 0, max = 0;
    for (let i = 0; i < hz; i++) {
      car.update(1 / hz);
      const delta = head(mesh).x - rest.x;
      min = Math.min(min, delta);
      max = Math.max(max, delta);
    }
    assert.ok(min < -.026 && min > -.04 && max > .006 && max < .015);
    assert.ok(head(mesh).equals(rest) && head(twin).equals(rest));
    assert.ok(position.equals(car.position));
    assert.deepEqual(mesh.geometry.attributes.position.array, original);
  }
});

test('se suelta la reacción al perder detalle, salir, reparar o cambiar de conductor', t => {
  const car = vehicle(t, 'citadino'), mesh = car.driver.children[0], rest = head(mesh);
  car.recibirChoque(rear(car), 1);
  car.update(.05);
  assert.ok(!head(mesh).equals(rest));
  car.updateLod(41 ** 2);
  assert.ok(!mesh.visible && head(mesh).equals(rest));
  car.updateLod(12 ** 2);
  car.update(.01);
  assert.ok(!head(mesh).equals(rest));
  car.setDriverInside(false);
  car.update(.01);
  assert.ok(!car.driver.visible && head(mesh).equals(rest));
  car.setDriverInside(true);
  car.setPlayerDriver(true);
  car.update(.01);
  assert.ok(head(mesh).equals(rest) && !car.driver.visible);
  assert.equal(car._playerDriver.children[0].pivot, null);
  car.setPlayerDriver(false);
  car.update(.01);
  assert.ok(head(mesh).equals(rest), 'la suspensión ya se reinició al bajar el jugador');
  car.recibirChoque(rear(car), 1);
  car.update(.05);
  assert.ok(!head(mesh).equals(rest));
  assert.ok(car.reparar() && head(mesh).equals(rest));
  assert.equal(vehicle(t, 'citadino', 'carro', false).driver, null);
  const police = vehicle(t, 'todoterrenoPatrulla', 'police');
  assert.equal(police.driver.children[0].pivot, null);
});

test('con movimiento reducido el conductor no suma otra sacudida a la de la carrocería', t => {
  preference.matches = true;
  t.after(() => { preference.matches = false; });
  const car = vehicle(t, 'pickup'), mesh = car.driver.children[0], rest = head(mesh);
  car.recibirChoque(rear(car), 1);
  car.update(.07);
  assert.ok(head(mesh).equals(rest));
});
