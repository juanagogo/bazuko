import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Group, Vector3 } from 'three';
import { CameraRig } from '../src/core/Camera.js';
import { hasCabin } from '../src/core/DriverCamera.js';

beforeEach(() => {
  globalThis.window = { innerWidth: 1280, innerHeight: 800, addEventListener() {} };
  const storage = new Map();
  globalThis.localStorage = { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) };
});

const makeRig = () => new CameraRig(null, new EventTarget());
const near = (a, b, epsilon = 1e-6) => assert.ok(Math.abs(a - b) < epsilon, a + ' ≠ ' + b);

function escenario() {
  const rig = makeRig(), camera = rig.camera;
  const group = new Group(), model = new Group(), bodyVisual = new Group();
  group.add(model); model.add(bodyVisual);
  group.position.set(8, .1, 21);
  model.position.y = .07;
  bodyVisual.position.y = .02;
  const cab = { driver: { x: .13, h: 1.38, z: -.37 }, wheel: { x: .52, y: .94 } };
  const car = { group, position: group.position, vehicle: { group: model, bodyVisual },
    length: 4.26, driverCabin: cab, localDriverEyes: target => target.set(.09, 1.21, -.37) };
  const manejo = { car, driving: true, speed: 0, velocidadLateral: 0 };
  const follow = (dt = 1 / 60) => rig.follow(group.position, dt, null, 0, false, null, manejo);
  const direction = () => camera.getWorldDirection(new Vector3());
  rig.toggle(0, hasCabin(manejo));
  follow();
  return { car, manejo, rig, camera, follow, direction };
}

test('la cabina se ofrece solo al terminar de subir y conserva la preferencia a pie', () => {
  const { car, manejo, rig, camera, follow } = escenario();
  assert.equal(hasCabin(null), false);
  assert.equal(hasCabin({ ...manejo, transition: { phase: 'slip' } }), false);
  assert.equal(hasCabin({ ...manejo, car: { ...car, driverCabin: null } }), false);
  assert.equal(rig.mode, 'driver');
  assert.equal(camera.userData.cameraMode, 'driver');
  assert.equal(makeRig().mode, 'third-person');
  assert.ok(camera.near < .06 && camera.fov > rig.baseFov);
  assert.equal(rig.toggle(0, true), 'isometric');
  follow(0);
  near(camera.near, .1);
  near(camera.fov, rig.baseFov);
  assert.equal(makeRig().mode, 'isometric');
  assert.equal(rig.toggle(0, true), 'third-person');
  assert.equal(makeRig().mode, 'third-person');
});

test('el ojo usa la pose dibujada, con dirección de marcha y suspensión, sin mover ni rotar el carro', () => {
  const { car, manejo, camera, follow, direction } = escenario();
  near(camera.position.x, 8.128);
  near(camera.position.y, 1.4);
  near(camera.position.z, 20.63);
  assert.ok(direction().x > .9);
  manejo.posicionVisual = new Vector3(7, .32, 22);
  manejo.rumboVisual = Math.PI / 2;
  manejo.alturaVisualModelo = .06;
  follow();
  near(camera.position.x, 7 - .37);
  near(camera.position.y, .32 + .06 + .02 + 1.21);
  near(camera.position.z, 22 - .128);
  assert.ok(direction().z < -.9);
  assert.deepEqual(car.position.toArray(), [8, .1, 21]);
  near(car.group.rotation.y, 0);
  near(car.vehicle.group.position.y, .07);
  // El respaldo ligero sigue siendo un ocupante, aunque el personaje de pie esté oculto.
  car.localDriverEyes = () => null;
  follow();
  near(camera.position.y, .32 + .06 + .02 + 1.38 - .14);
});

test('mirar a los costados y acercar el tablero no alteran la órbita ni el brazo exterior al bajar', () => {
  const { manejo, camera, rig, follow, direction } = escenario();
  const { distance, pitch } = rig;
  rig.orbit(400, 190);
  rig.zoom(-500);
  follow();
  assert.ok(direction().z > .65);
  assert.ok(camera.near > .15 && camera.fov < 70);
  near(rig.distance, distance);
  near(rig.pitch, pitch);
  manejo.driving = false;
  follow();
  assert.equal(rig.mode, 'third-person');
  assert.equal(camera.userData.cameraMode, 'third-person');
  near(camera.near, .1);
  near(camera.fov, rig.baseFov);
  near(camera.position.distanceTo(rig._look), distance);
});

test('Shift muestra la calzada tras la cola y al soltarlo se vuelve al puesto del conductor', () => {
  const { car, camera, rig, follow, direction } = escenario();
  const position = camera.position.clone();
  for (const key of ['ShiftLeft', 'ShiftRight']) {
    rig.updateControls(.02, { isDown: k => k === key });
    follow();
    assert.ok(direction().x < -.9 && camera.position.x < car.position.x - 1.6);
    rig.updateControls(.02, { isDown: () => false });
    follow();
    near(camera.position.distanceTo(position), 0);
    assert.ok(direction().x > .9);
  }
});

test('el retorno de la mirada coincide a 30, 60 y 144 Hz y la velocidad respeta movimiento reducido', () => {
  const panAt = hz => {
    const { camera, manejo, rig, follow, direction } = escenario();
    rig.orbit(171, 40);
    rig.reducedMotion = true;
    manejo.speed = 25;
    const fov = camera.fov;
    for (let i = 0; i < hz; i++) follow(1 / hz);
    assert.equal(camera.fov, fov);
    const view = direction();
    assert.ok(view.x > .9 && view.z > 0 && view.z < .2);
    return view;
  };
  near(panAt(30).distanceTo(panAt(60)), 0);
  near(panAt(60).distanceTo(panAt(144)), 0);
});
