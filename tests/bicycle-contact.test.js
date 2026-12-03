import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Box3, Scene, Vector3 } from 'three';
import { Bicycle } from '../src/entities/Bicycle.js';
import { Cart } from '../src/entities/Cart.js';
import { Player } from '../src/entities/Player.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { Bogota } from '../src/world/districts/Bogota.js';
import { TrafficSignals } from '../src/world/bogota/TrafficSignals.js';
import { SIGNAL_POLE } from '../src/world/bogota/SignalModel.js';

beforeEach(() => { globalThis.window = new EventTarget(); });

function streetRide(t, x, z, yaw) {
  const city = new Bogota(), collisions = new CollisionSystem(), scene = new Scene();
  city.map = city._layout();
  city._buildCollisions(city.map, collisions);
  city.signals = new TrafficSignals();
  city._noteFallRoom(collisions);
  const input = { axis: { x: 0, z: 0 }, isRunning: true, consumePress: () => false };
  const player = new Player(scene, input);
  player.position.set(x, city.getGroundHeight(x, z), z);
  player.root.rotation.y = yaw;
  const bike = new Bicycle(scene, player.position, yaw, { locked: false, groundHeight: city.getMovementGroundHeight.bind(city) });
  bike.mount(player);
  t.after(() => { player.dispose(); bike.dispose(); });
  const step = dt => {
    player.update(dt, null, collisions, city.getPlayerGroundSurface.bind(city));
    bike.update(dt, player);
    bike.group.updateMatrixWorld(true);
  };
  return { bike, player, input, step, scene, collisions, city };
}

test('la llanta se detiene en la fachada de Bogotá a 30, 60 y 120 Hz y puede virar sobre el andén', t => {
  const bounds = new Box3();
  for (const hz of [30, 60, 120]) {
    const { bike, player, input, step } = streetRide(t, 56, 58.15, -Math.PI / 2);
    input.axis.x = -1;
    for (let i = 0; i < hz; i++) {
      step(1 / hz);
      assert.ok(bounds.setFromObject(bike.frontTire, true).min.x >= 53, 'la banda de caucho entra en la fachada');
    }
    assert.ok(bounds.min.x < 53.012, 'la rueda se detiene a distancia visible de la pared');
    const stopped = bike.wheelRotation;
    for (let i = 0; i < 12; i++) step(1 / hz);
    assert.equal(bike.wheelRotation, stopped, 'la rueda sigue girando contra el muro');
    input.axis.x = 0;
    input.axis.z = 1;
    for (let i = 0; i < Math.ceil(.18 * hz); i++) {
      step(1 / hz);
      for (const part of [bike.frontTire, bike.rearTire, ...bike.grips]) {
        assert.ok(bounds.setFromObject(part, true).min.x >= 53, 'alguna pieza atraviesa la fachada al virar');
      }
    }
    assert.ok(player.position.z > 59.55, 'sale rodando por la tangente de la pared');
    assert.equal(player.movement.cartBacking, false);
  }
});

test('la bicicleta frena en el fuste real del semáforo y rueda para apartarse', t => {
  const { bike, player, input, step } = streetRide(t, 118.3, 85.5, Math.PI / 2);
  const poleX = 120.5, poleZ = 85.5, point = new Vector3();
  input.axis.x = 1;
  let closest = Infinity;
  for (let i = 0; i < 60; i++) {
    step(1 / 60);
    const tread = bike.frontTire.geometry.attributes.position;
    for (let j = 0; j < tread.count; j++) {
      point.fromBufferAttribute(tread, j).applyMatrix4(bike.frontTire.matrixWorld);
      closest = Math.min(closest, Math.hypot(point.x - poleX, point.z - poleZ) - SIGNAL_POLE.radius);
    }
  }
  assert.ok(closest >= 0 && closest < .014, `holgura del semáforo: ${closest} m`);
  const before = player.position.x;
  input.axis.x = -1;
  for (let i = 0; i < 30; i++) step(1 / 60);
  assert.ok(player.position.x < before - 1, 'se puede retroceder desde el semáforo');
});

test('al volver a montar junto a la fachada, los puños conservan la holgura mientras se endereza la dirección', t => {
  const { bike, player, input, step } = streetRide(t, 56, 58.15, -Math.PI / 2);
  input.isRunning = false;
  input.axis.x = -1;
  for (let i = 0; i < 75; i++) step(1 / 60);
  input.axis.x = 1;
  for (let i = 0; i < 24; i++) step(1 / 60);
  input.axis.x = 0;
  input.consumePress = key => key === 'KeyE';
  step(1 / 60);
  input.consumePress = () => false;
  assert.equal(player.ridingBike, null);

  player.clearVehicleImpact();
  player.resetGrounding();
  player.position.set(53.39, .12, 58.15);
  player.root.position.copy(player.position);
  player.root.rotation.set(0, 0, 0);
  bike.position.copy(player.position);
  bike.rotationY = 0;
  bike.mount(player);
  bike.update(1 / 60, player);
  input.axis.x = -1;
  const bounds = new Box3();
  let closest = Infinity;
  for (let i = 0; i < 75; i++) {
    step(1 / 60);
    for (const grip of bike.grips) closest = Math.min(closest, bounds.setFromObject(grip, true).min.x - 53);
  }
  assert.ok(Math.abs(bike.steerAngle) < .001, 'la horquilla terminó de enderezarse');
  assert.ok(closest >= 0 && closest < .012, `holgura mínima del puño: ${closest} m`);
});

test('el barrido distingue las dos ruedas, el ancho del manubrio y la altura del obstáculo', t => {
  const from = new Vector3(), to = new Vector3();
  const bike = new Bicycle(new Scene(), from, 0, { locked: false });
  bike.bikeBody.rotation.z = 0;
  t.after(() => bike.dispose());
  const box = new Box3(new Vector3(.22, .80, 1), new Vector3(.25, 1.03, 1.03));
  const collisions = new CollisionSystem();
  collisions.colliders.push({ box });
  const move = z => {
    to.set(0, 0, z);
    bike.limitPlayerMove(from, to, 0, 0, collisions, 1 / 30);
    return to.z;
  };
  assert.ok(move(2) > .53 && to.z < .57, 'el puño alcanza el poste fino entre dos cuadros');
  box.min.y = .22; box.max.y = .70;
  assert.equal(move(2), 2, 'la rueda estrecha pasa junto al mismo poste cuando queda bajo el puño');
  box.min.x = -.015; box.max.x = .015;
  assert.ok(move(2) > .095 && to.z < .108, 'la punta de la llanta delantera detiene el barrido largo');
  box.min.z = -1.03; box.max.z = -1; collisions.invalidateStaticIndex();
  assert.ok(move(-2) < -.115 && to.z > -.135, 'también se barre la rueda trasera');
  box.min.y = 1.4; box.max.y = 1.7;
  assert.equal(move(-2), -2, 'un obstáculo de otra altura queda libre para la bicicleta');
});

test('al retroceder con la zorra enganchada se protege la rueda trasera en el rumbo real del conjunto', t => {
  const { bike, player, input, step, scene, collisions, city } = streetRide(t, 56, 58.15, Math.PI / 2);
  const cart = new Cart(scene, player.position.clone().add(new Vector3(1.4, 0, 0)), {
    collisions, groundHeight: city.getMovementGroundHeight.bind(city)
  });
  t.after(() => cart.dispose());
  player.game = { cart };
  cart.toggleGrab(player, null, false);
  cart.placeWithCarrier(player);
  input.axis.x = -1;
  const bounds = new Box3();
  for (let i = 0; i < 60; i++) {
    step(1 / 60);
    cart.update(1 / 60, player);
    assert.ok(bounds.setFromObject(bike.rearTire, true).min.x >= 53);
  }
  assert.ok(bounds.min.x < 53.025, `banda trasera al retroceder: x=${bounds.min.x}, rumbo=${player.root.rotation.y}`);
  assert.equal(player.ridingBike, bike);
  assert.ok(player.hasCart && cart.isAttached);
  assert.ok(Math.abs(player.root.rotation.y - Math.PI / 2) < 1e-7, 'el tirador conserva el rumbo en reversa');
  assert.ok(Math.abs(cart.position.x - player.position.x - 1.4) < 1e-7, 'el enganche sigue a su alcance');
  input.axis.x = 1;
  const stopped = player.position.x;
  for (let i = 0; i < 30; i++) { step(1 / 60); cart.update(1 / 60, player); }
  assert.ok(player.position.x > stopped + 1, 'la bici y la zorra se retiran juntas');
});
