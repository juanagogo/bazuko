import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { Car } from '../src/entities/Car.js';
import { DriverCamera } from '../src/core/DriverCamera.js';
import { CAR_MODEL_IDS } from '../src/world/bogota/carModels.js';
import { getCarBody } from '../src/world/bogota/VehicleBody.js';

function drawCount(root) {
  let count = 0;
  root.traverseVisible(o => { if (o.isMesh) count++; });
  return count;
}

test('las dos manos ligeras envuelven el volante de cada carro en todo el recorrido de la dirección', () => {
  for (const model of CAR_MODEL_IDS) {
    const car = new Car(new Scene(), new Vector3(21, .17, -14), .84, {
      kind: model === 'buseta' ? 'buseta' : 'carro', model, variant: 2, traffic: true
    });
    const body = getCarBody(model), { wheel } = car.driverCabin, traffic = car.driver.children[0].geometry;
    const calls = drawCount(car.group);
    car.setPlayerDriver(true);
    const mesh = car._playerDriver.children[0], shared = mesh.geometry;
    const point = new Vector3(), target = new Vector3();
    const player = { look: { piel: 4, arriba: 'chaqueta', arribaColor: 11 } };
    const camera = new PerspectiveCamera(75, 16 / 9, .05, 500);
    new DriverCamera().follow(camera, { car, speed: 0 }, 1 / 60, false, false);
    camera.updateMatrixWorld(true);
    for (const steering of [0, -.54, -.28, .28, .54]) {
      car._steering = steering;
      for (let frame = 0; frame < 18; frame++) car.updatePlayerDriver(player, 1 / 60, 8, null);
      const { position, normal } = mesh.geometry.attributes;
      assert.equal(drawCount(car.group), calls);
      assert.equal(car.driver.visible, false);
      assert.equal(car.driver.children[0].geometry, traffic);
      assert.equal(mesh.material, car.vehicle.trimMaterial);
      assert.ok(mesh.geometry.index.count / 3 <= 1400);
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).add(mesh.position).add(mesh.parent.position);
        assert.ok(body.topY(point.x, point.z) > point.y, model + ' techo');
        assert.ok(body.sideZ(point.x, point.y) > Math.abs(point.z), model + ' puerta');
        assert.ok(Math.abs(point.fromBufferAttribute(normal, i).length() - 1) < .001);
      }
      // Cuatro puntos distribuidos por el ancho de cada palma sobre el eje del aro de 32 mm.
      for (const side of [-1, 1]) for (const shift of [-.025, -.008, .008, .025]) {
        const a = side * .28 - car.steeringWheelTurn + shift / wheel.radius;
        const h = side * wheel.radius * Math.sin(a);
        target.set(wheel.x - h * Math.sin(wheel.tilt), wheel.y + h * Math.cos(wheel.tilt),
          wheel.z - side * wheel.radius * Math.cos(a)).sub(mesh.position).sub(mesh.parent.position);
        let gap = Infinity;
        for (let i = 0; i < position.count; i++) gap = Math.min(gap, point.fromBufferAttribute(position, i).distanceTo(target));
        assert.ok(gap < .016, `${model}, giro ${steering}, mano ${side}, distancia al eje ${gap} m`);
        if (!steering) {
          mesh.localToWorld(target).project(camera);
          assert.ok(Math.abs(target.x) < 1 && Math.abs(target.y) < 1, `${model}, agarre visible en primera persona`);
        }
      }
    }
    car.setPlayerDriver(false);
    assert.equal(mesh.geometry, shared);
    assert.equal(drawCount(car.group), calls);
    car.dispose();
  }
});

test('el conductor ligero se cambia de ropa sin tocar la flota y libera la geometría local al bajar', () => {
  const car = new Car(new Scene(), new Vector3(), 0, { kind: 'carro', model: 'pickup', variant: 4 });
  const player = { look: { piel: 1, peloColor: 1, arriba: 'camiseta', arribaColor: 0 } };
  const drive = () => car.updatePlayerDriver(player, 1 / 60, 0, null);
  const freed = [];
  const watch = g => g.addEventListener('dispose', () => freed.push(g));
  car.setPlayerDriver(true);
  const mesh = car._playerDriver.children[0], shared = mesh.geometry;
  watch(shared);
  drive();
  const local = mesh.geometry;
  watch(local);
  const version = local.attributes.position.version;
  for (let i = 0; i < 90; i++) drive();
  assert.equal(mesh.geometry, local);
  assert.equal(local.attributes.position.version, version);
  Object.assign(player.look, { piel: 5, peloColor: 3, arriba: 'buzo', arribaColor: 8 });
  drive();
  const dressed = mesh.geometry;
  watch(dressed);
  assert.notEqual(dressed, local);
  assert.notDeepEqual(dressed.attributes.color.array, local.attributes.color.array);
  assert.deepEqual(freed, [local]);
  car.setPlayerDriver(false);
  assert.equal(mesh.geometry, shared);
  assert.deepEqual(freed, [local, dressed]);
  car.setPlayerDriver(true);
  drive();
  const last = mesh.geometry;
  watch(last);
  car.dispose();
  assert.equal(mesh.geometry, shared);
  assert.deepEqual(freed, [local, dressed, last]);
});

test('la cabeza ligera conserva gorra, ojos, pelo y barba tras el vidrio y se aparta de la cámara interior', () => {
  const scene = new Scene(), point = new Vector3(), camera = new PerspectiveCamera(75, 1.6, .05, 500);
  for (const model of CAR_MODEL_IDS) {
    const car = new Car(scene, new Vector3(4, .12, -12), .91,
      { kind: model === 'buseta' ? 'buseta' : 'carro', model, variant: 2 });
    const body = getCarBody(model);
    const look = { piel: 2, arribaColor: 3, pelo: 'largo', peloColor: 1, ojos: 2, cabeza: 'gorra', cabezaColor: 0, barba: 'completa' };
    const drive = () => car.updatePlayerDriver({ look }, 1 / 60, 0, null);
    car.setPlayerDriver(true);
    const mesh = car._playerDriver.children[0], before = mesh.onBeforeRender, after = mesh.onAfterRender;
    drive();
    const checkView = () => {
      const g = mesh.geometry;
      const rig = new DriverCamera();
      rig.orbit(210, 40);
      rig.follow(camera, { car, speed: 0 }, 1 / 60, false, true);
      camera.updateMatrixWorld(true);
      scene.updateMatrixWorld(true);
      mesh.onBeforeRender(null, scene, camera, g, mesh.material, null);
      assert.ok(g.drawRange.count > 0 && g.drawRange.count < g.index.count, model + ' vista al volante');
      mesh.onAfterRender(null, scene, camera, g, mesh.material, null);
      camera.position.x += 3;
      camera.updateMatrixWorld(true);
      mesh.onBeforeRender(null, scene, camera, g, mesh.material, null);
      assert.ok(g.drawRange.count >= g.index.count, model + ' vista exterior');
      mesh.onAfterRender(null, scene, camera, g, mesh.material, null);
    };
    checkView();
    for (const [key, value] of [['piel', 5], ['ojos', 4], ['cabezaColor', 1], ['peloColor', 3]]) {
      const old = mesh.geometry;
      look[key] = value;
      drive();
      assert.notDeepEqual(mesh.geometry.attributes.color.array, old.attributes.color.array, model + ' ' + key);
      assert.deepEqual(mesh.geometry.attributes.position.array, old.attributes.position.array);
    }
    for (const cabeza of ['gorra-atras', 'sombrero', 'panoleta', 'nada']) {
      look.cabeza = cabeza;
      drive();
      const geometry = mesh.geometry;
      assert.ok(geometry.index.count / 3 <= 1400, model + ' ' + cabeza);
      for (let i = 0; i < geometry.attributes.position.count; i++) {
        point.fromBufferAttribute(geometry.attributes.position, i).add(mesh.position).add(mesh.parent.position);
        assert.ok(body.topY(point.x, point.z) > point.y && body.sideZ(point.x, point.y) > Math.abs(point.z),
          model + ' ' + cabeza + ' dentro de la cabina');
      }
    }
    const appearance = mesh.geometry.attributes.color.array;
    car.setPlayerDriver(false);
    assert.equal(mesh.onBeforeRender, before);
    assert.equal(mesh.onAfterRender, after);
    car.setPlayerDriver(true);
    drive();
    assert.deepEqual(mesh.geometry.attributes.color.array, appearance);
    checkView();
    car.dispose();
  }
});
