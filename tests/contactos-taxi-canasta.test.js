import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Group, Scene, Vector3 } from 'three';
import { Player } from '../src/entities/Player.js';
import { Car } from '../src/entities/Car.js';
import { ComedorComunitario } from '../src/entities/ComedorComunitario.js';
import { CarjackSystem } from '../src/systems/CarjackSystem.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { BASKET_GRIP_HEIGHT, BASKET_GRIP_X } from '../src/character/favorBasket.js';

beforeEach(() => { globalThis.window = new EventTarget(); });

const hand = (p, side) => p.character.anclaGolpe(side).getWorldPosition(new Vector3());
const step = p => p.update(1 / 60, null, null, () => 0);
function fixture() {
  const scene = new Scene(), input = { axis: { x: 0, z: 0 }, isDown: () => false, consumePress: () => false };
  const p = new Player(scene, input, { salud: 100, higiene: 100 });
  p.position.set(0, 0, 0); p.root.position.copy(p.position);
  return { scene, input, p };
}

test('la mano derecha alcanza las manijas de ambos taxis con rumbo e inclinación del sardinel', () => {
  for (const model of ['citadino', 'sedanPopular']) {
    const { scene, input, p } = fixture();
    const car = new Car(scene, new Vector3(4, .06, 7), .78, { kind: 'taxi', model, variant: 3 });
    car.vehicle.group.rotation.x = .07;
    car.vehicle.bodyVisual.position.y = .03;
    const carjack = new CarjackSystem({ player: p, cars: [car], world: { active: { getMovementGroundHeight: () => .12 } } });
    p.position.copy(car.driverDoor()); p.root.position.copy(p.position);
    carjack.enter({ car });
    let frames = 0;
    for (let i = 0; i < 130 && carjack.transition; i++) {
      carjack.update(1 / 60, input);
      const tr = carjack.transition;
      if (tr?.phase !== 'grab' || tr.contact.weight < .999) continue;
      assert.ok(hand(p, 'R').distanceTo(car.driverDoorHandle()) < .02, model);
      frames++;
    }
    assert.ok(frames >= 8);
    assert.equal(p.root.visible, false);
    carjack.reset();
    p.dispose(); car.dispose();
  }
});

test('la talla más baja entrega con ambas manos en la balda y cierra la transacción una vez a 24 y 60 FPS', () => {
  for (const fps of [24, 60]) {
    const { p } = fixture(), group = new Group(), collisions = new CollisionSystem();
    group.position.y = .12;
    const comedor = Object.assign(Object.create(ComedorComunitario.prototype), { group });
    collisions.add(group, new Vector3(3.2, 2.2, 2.2), new Vector3(0, 1.1, 0));
    const anchor = comedor.basketBase;
    anchor.y += BASKET_GRIP_HEIGHT;
    p.setLook({ v: 2, estatura: .92 });
    p.position.set(0, .06, 2.08); p.root.position.copy(p.position); p.root.rotation.y = Math.PI;
    p.setBasketCarry(true);
    let count = 0, frameOfContact = false;
    const transfer = () => { p.setBasketCarry(false); count++; };
    assert.ok(p.playBasketContact('dropoff', anchor, transfer, Math.PI));
    assert.equal(p.playBasketContact('dropoff', anchor, transfer, Math.PI), false);
    for (let i = 0; i < fps * 3; i++) {
      p.update(1 / fps, null, collisions, () => .06);
      if (!count || frameOfContact) continue;
      frameOfContact = true;
      assert.ok(p.position.z >= 1.5, 'los pies quedan fuera de la caja del comedor');
      assert.equal(p._basket.prop.visible, false);
      for (const [side, dx] of [['L', -BASKET_GRIP_X], ['R', BASKET_GRIP_X]]) {
        assert.ok(hand(p, side).distanceTo(anchor.clone().add(new Vector3(dx, 0, 0))) < .055);
      }
    }
    assert.equal(count, 1); assert.equal(p._basket.gesture, null);
    p.dispose();
  }
});

test('WASD durante el gesto devuelve el control y conserva únicamente el traspaso que alcanzó las asas', () => {
  const { p, input } = fixture(), anchor = new Vector3(0, .98, .33);
  let count = 0;
  const transfer = () => { count++; p.setBasketCarry(true); };
  assert.ok(p.playBasketContact('pickup', anchor, transfer, 0));
  for (let i = 0; i < 23; i++) step(p);
  const before = hand(p, 'R');
  input.axis.x = 1; step(p);
  assert.equal(count, 0); assert.equal(p._basket.gesture, null);
  assert.ok(hand(p, 'R').distanceTo(before) < .065);
  for (let i = 0; i < 20; i++) step(p);
  assert.ok(p.position.x > .4);
  input.axis.x = 0;
  p.position.set(0, 0, 0); p.root.position.copy(p.position); p.root.rotation.y = 0;
  assert.ok(p.playBasketContact('pickup', anchor, transfer, 0));
  for (let i = 0; i < 34; i++) step(p);
  assert.equal(count, 1);
  const propBefore = p._basket.prop.getWorldPosition(new Vector3());
  input.axis.x = 1; step(p);
  assert.ok(p._basket.prop.getWorldPosition(new Vector3()).distanceTo(propBefore) < .025);
  assert.equal(p._basket.prop.visible, true);
  p.stowBasket(); assert.equal(p._basket.prop.visible, false);
  p.atWheel = true; step(p); assert.equal(p._basket.prop.visible, false);
  p.atWheel = false; step(p); assert.equal(p._basket.prop.visible, true);
  p.setBasketCarry(false); step(p); assert.equal(p._basket.prop.visible, false);
  assert.equal(count, 1);
  p.dispose();
});
