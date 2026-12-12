import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Vector2, Vector3 } from 'three';
import { DriverGaze } from '../src/character/DriverPose.js';
import { FacialMotion } from '../src/character/FacialMotion.js';
import { Car } from '../src/entities/Car.js';
import { CAR_MODEL_IDS } from '../src/world/bogota/carModels.js';
import { getCarBody } from '../src/world/bogota/VehicleBody.js';

const preference = { matches: false }, original = globalThis.matchMedia;
test.before(() => { globalThis.matchMedia = () => preference; });
test.after(() => {
  if (original) globalThis.matchMedia = original;
  else delete globalThis.matchMedia;
});
const vehicle = () => ({ group: { rotation: { y: 0 } }, _steering: 0 });

test('la mirada anticipa el giro, sigue el rumbo real al cruzar ±π y vuelve al frente en reposo', () => {
  for (const fps of [30, 60, 120, 144]) for (const sign of [-1, 1]) {
    const car = vehicle(), gaze = new DriverGaze(), h = 1 / fps;
    const face = new FacialMotion(0, { value: new Vector2() });
    const step = (speed, rate) => {
      const rotation = car.group.rotation, yaw = rotation.y + rate * h;
      rotation.y = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      gaze.update(h, car, speed);
      face.update(h, gaze);
    };
    car.group.rotation.y = sign * (Math.PI - .05);
    car._steering = sign * .31;
    step(6, 0);
    assert.ok(gaze.yaw * sign > 0 && Math.abs(gaze.yaw) < Math.abs(gaze.eyeYaw));
    assert.ok(face.iris.value.x * sign < -.009);
    car._steering = 0;
    for (let i = 0; i < fps / 2; i++) {
      step(6, sign * .8);
      assert.ok(gaze.yaw * sign > 0 && Math.abs(gaze.yaw) < .26);
    }
    assert.ok(Math.abs(gaze.yaw - sign * .24) < .005);
    car._steering = sign * .54;
    for (let i = 0; i < fps; i++) step(0, 0);
    assert.ok(Math.abs(gaze.yaw) < .001, 'las ruedas giradas no mantienen la cabeza de lado');
    step(6, 0);
    car._steering = 0;
    car.group.rotation.y += Math.PI;
    step(6, 0);
    assert.ok(Math.abs(gaze.rate) < .01, 'reubicar el carro no equivale a tomar una curva');
  }
});

test('en reversa comprueba el espejo de la maniobra y estabiliza la vista al enderezar', () => {
  for (const fps of [30, 60, 120]) for (const sign of [-1, 1]) {
    const car = vehicle(), gaze = new DriverGaze();
    car._steering = .27 * sign;
    for (let i = 0; i < fps / 2; i++) {
      car.group.rotation.y -= sign * .46 / fps;
      gaze.update(1 / fps, car, -2);
    }
    assert.ok(gaze.yaw * sign > .4 && gaze.eyePitch < 0);
    car._steering = 0;
    for (let i = 0; i < fps * 2; i++) gaze.update(1 / fps, car, -2);
    assert.ok(Math.abs(gaze.yaw) < .001 && gaze.eyePitch === 0);
    car._steering = -.25 * sign;
    for (let i = 0; i < fps / 2; i++) gaze.update(1 / fps, car, -2);
    assert.ok(gaze.yaw * sign < -.4);
    car._steering = 0;
    for (let i = 0; i < fps; i++) gaze.update(1 / fps, car, 0);
    assert.ok(Math.abs(gaze.yaw) < .001);
  }
});

test('un choque fuerte provoca un solo cierre de ojos y las cejas se recuperan al mismo ritmo a 30–144 Hz', () => {
  for (const fps of [30, 60, 120, 144]) {
    const gaze = new DriverGaze(), car = vehicle(), face = new FacialMotion();
    const hit = { t: 0, fuerza: 1 };
    face.time = 1;
    let count = 0, area = 0, down = 0, up = 0;
    for (let i = 0; i < fps; i++) {
      hit.t = i / fps;
      const before = face.lids;
      gaze.update(1 / fps, car, 0, hit.t < .6 ? hit : null);
      face.update(1 / fps, gaze);
      if (face.lids > .9 && before <= .9) count++;
      area += face.lids / fps;
      down = Math.min(down, face.brows);
      up = Math.max(up, face.brows);
    }
    assert.equal(count, 1);
    assert.ok(Math.abs(area - .1675) < .003);
    assert.ok(down < -.6 && up > .38);
    assert.equal(face.lids, 0);
    assert.equal(face.brows, 0);
    gaze.update(.05, car, 0, { t: .07, fuerza: .04 });
    assert.equal(gaze.blink, 0);
  }
});

test('con movimiento reducido conserva una señal visual sin el cabeceo completo', t => {
  preference.matches = true;
  t.after(() => { preference.matches = false; });
  const gaze = new DriverGaze(), car = vehicle();
  car._steering = .54;
  for (let i = 0; i < 30; i++) gaze.update(1 / 60, car, 6);
  gaze.update(1 / 60, car, 6, { t: .067, fuerza: 1 });
  assert.ok(gaze.yaw > .06 && gaze.yaw < .15 && gaze.pitch < .04);
  assert.ok(gaze.blink > .3 && gaze.blink < .7);
});

test('el conductor liviano gira solo la cabeza y los ojos al mirar el espejo con el volante quieto', () => {
  const car = new Car(new Scene(), new Vector3(), 0, { kind: 'carro', model: 'sedanDeportivo', variant: 3 });
  car.setPlayerDriver(true);
  const driver = { look: { cabeza: 'gorra' } };
  const update = (speed, hit) => car.updatePlayerDriver(driver, 1 / 60, speed, hit);
  update(0);
  const light = car._lightDriver, geometry = light.geometry;
  const { position, normal } = geometry.attributes;
  const rest = position.array.slice(), neck = light.end * 3;
  const eye = light.face.eyes[0];
  position.clearUpdateRanges();
  normal.clearUpdateRanges();
  for (let i = 0; i < 23; i++) update(-2);
  assert.equal(light.geometry, geometry);
  assert.deepEqual(position.array.subarray(0, neck), rest.subarray(0, neck));
  assert.ok(Math.abs(position.getZ(eye.iris) - rest[3 * eye.iris + 2]) > .03);
  for (const attribute of [position, normal]) {
    assert.equal(attribute.updateRanges.length, 1);
    assert.equal(attribute.updateRanges[0].start, neck);
  }
  for (let i = 0; i < 45; i++) update(0);
  update(0, { t: .08, fuerza: 1 });
  assert.ok(position.getX(eye.white) < rest[3 * eye.white] - .02, 'la parte blanca queda detrás del párpado');
  assert.ok(position.getY(eye.brow) < rest[3 * eye.brow + 1] - .005);
  for (let i = 0; i < 60; i++) update(0);
  for (let i = 0; i < rest.length; i++) assert.ok(Math.abs(position.array[i] - rest[i]) < .0002);
  car.dispose();
});

test('la vista del conductor liviano despeja el aro y el techo en las diez cabinas', () => {
  const point = new Vector3();
  for (const model of CAR_MODEL_IDS) {
    const car = new Car(new Scene(), new Vector3(), 0, { kind: model === 'buseta' ? 'buseta' : 'carro', model, variant: 4 });
    const body = getCarBody(model), { wheel } = car.driverCabin;
    car.setPlayerDriver(true);
    for (const cabeza of ['gorra', 'gorra-atras', 'sombrero', 'nada']) {
      const player = { look: { cabeza, pelo: 'crespo' } };
      for (const sign of [0, 1, -1]) {
        car._steering = sign * .54;
        for (let i = 0; i < 20; i++) car.updatePlayerDriver(player, 1 / 60, 8, null);
        const { end, geometry, mesh, face } = car._lightDriver;
        const { position } = geometry.attributes;
        const y = position.getY(face.eyes[0].iris) + mesh.position.y + mesh.parent.position.y;
        assert.ok(y - wheel.y - wheel.radius * Math.cos(wheel.tilt) > .02, model + ' ojos encima del aro');
        let gap = Infinity;
        for (let i = end; i < position.count; i++) {
          point.fromBufferAttribute(position, i).add(mesh.position).add(mesh.parent.position);
          gap = Math.min(gap, body.topY(point.x, point.z) - point.y, body.sideZ(point.x, point.y) - Math.abs(point.z));
        }
        assert.ok(gap > .014, model + ' ' + cabeza + ' techo o costado ' + gap);
      }
    }
    car.dispose();
  }
});
