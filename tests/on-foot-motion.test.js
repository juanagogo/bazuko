import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, PerspectiveCamera, Scene, Vector3 } from 'three';
import { Player } from '../src/entities/Player.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { CHURCH, CHURCH_STEPS, churchFootSupport, churchStepHeight } from '../src/world/bogota/EastZones.js';

const flat = () => 0;
const rates = [20, 30, 60, 120, 144];
function runner(fps, { ground = flat, collisions = null, camera = null } = {}) {
  const input = {
    axis: { x: 0, z: 1 }, isRunning: true, presses: new Set(),
    consumePress(key) { return this.presses.delete(key); }
  };
  const p = new Player(new Scene(), input);
  p.position.set(0, 0, 0);
  p.root.position.copy(p.position);
  const tick = () => p.update(1 / fps, camera, collisions, ground);
  const advance = frames => { for (let i = 0; i < frames; i++) tick(); };
  return { p, input, tick, advance };
}

test('arranque, giro de 90° y frenada: idéntica trayectoria a 20, 30, 60, 120 y 144 Hz', () => {
  let reference;
  for (const fps of rates) {
    const { p, input, tick, advance } = runner(fps);
    tick();
    assert.ok(p.position.z > 0 && p.velocity.z < 2 && p.movement.stride.drive > 0, 'el primer cuadro responde sin salir a tope');
    advance(fps - 1);
    const start = p.position.z;
    assert.ok(start > 5.3 && start < 5.6 && p.velocity.z > 5.99);
    input.axis = { x: 1, z: 0 };
    let bank = 0;
    for (let j = 0; j < fps; j++) {
      tick();
      bank = Math.max(bank, -p.root.rotation.z);
      if (j === 0) assert.ok(p.velocity.z > 4 && p.velocity.x > 0, 'empieza a doblar en el primer cuadro sin borrar el impulso');
    }
    assert.ok(bank > .115 && bank < .13, `${fps} Hz, inclinación ${bank}`);
    const up = new Vector3(0, 1, 0).applyQuaternion(p.root.quaternion);
    assert.ok(up.x > .06 && Math.abs(up.z) < .001, 'se inclina sobre su nuevo rumbo');
    const turn = p.position.clone();
    input.axis.x = 0;
    tick();
    assert.ok(p.movement.stride.brake > .07);
    advance(fps - 1);
    const stop = p.position.x - turn.x;
    assert.equal(p.velocity.length(), 0);
    assert.ok(stop > .4 && stop < .47);
    reference ??= { start, turn, stop };
    assert.ok(Math.abs(start - reference.start) < 1e-6 && turn.distanceTo(reference.turn) < 1e-6 && Math.abs(stop - reference.stop) < 1e-6);
    p.dispose();
  }
});

test('frena más largo con piso mojado y costal lleno sin cambiar la velocidad de crucero', () => {
  const distance = (wetness, load) => {
    const { p, input, advance } = runner(60);
    p.game = { weather: { wetness } };
    p.load = load;
    advance(120);
    assert.ok(Math.abs(p.speed - 6) < 1e-5);
    const start = p.position.z;
    input.axis.z = 0;
    advance(60);
    const d = p.position.z - start;
    p.dispose();
    return d;
  };
  const dry = distance(0, 0), wet = distance(1, 0), full = distance(1, 1);
  assert.ok(dry < wet && wet < full && full < .7);
});

test('W sigue la cámara en tercera persona, en isométrica sigue el mapa y el cuerpo se inclina hacia donde avanza', () => {
  for (const [mode, x, z] of [['third-person', 1, 0], ['isometric', 0, -1]]) {
    const camera = new PerspectiveCamera();
    camera.rotation.y = -Math.PI / 2;
    camera.userData.cameraMode = mode;
    const { p, input, advance } = runner(60, { camera });
    input.axis.z = -1;
    advance(60);
    const heading = new Vector3(x, 0, z);
    assert.ok(p.position.dot(heading) > 5);
    assert.ok(new Vector3(0, 1, 0).applyQuaternion(p.root.quaternion).dot(heading) > .06);
    p.dispose();
  }
});

function barrier() {
  const collisions = new CollisionSystem();
  collisions.colliders.push({ box: new Box3(new Vector3(-100, -1, 6), new Vector3(100, 5, 8)) });
  return collisions;
}

test('al chocar frena, amortigua con las rodillas, recoge las manos una vez y puede retroceder enseguida', () => {
  for (const fps of rates) {
    const { p, input, tick } = runner(fps, { collisions: barrier() });
    const hips = p.character.ragdollRig.hips;
    const hands = ['leftHand', 'rightHand'].map(name => p.character.group.getObjectByName(name));
    const pos = new Vector3();
    let bumps = 0, active = false, dip = Infinity;
    for (let frame = 0; frame < 2 * fps; frame++) {
      tick();
      const { bump } = p.movement.stride;
      if (!active && bump > 0) bumps++;
      active = bump > 0;
      if (active) {
        assert.ok(hands.every(hand => hand.getWorldPosition(pos).z < 5.95), `${fps} Hz, la mano atraviesa el obstáculo`);
        dip = Math.min(dip, hips.getWorldPosition(pos).y);
      }
    }
    assert.equal(bumps, 1);
    assert.equal(p.movement.stride.bump, 0);
    assert.ok(hips.getWorldPosition(pos).y - dip > .05);
    assert.ok(Math.abs(p.position.z - (6 - p.radius)) < 1e-9);
    assert.equal(p.speed, 0);
    assert.ok(p.velocity.length() < 1e-8, 'ninguna velocidad ficticia en el controlador');
    assert.equal(p.isStunned, false);
    input.axis.z = -1;
    tick();
    assert.ok(p.position.z < 6 - p.radius && p.velocity.z < 0);
    p.dispose();
  }
});

test('al rozar una pared en diagonal conserva la componente tangencial sin rebotar', () => {
  const { p, input, advance } = runner(60, { collisions: barrier() });
  input.axis.x = 1;
  advance(120);
  assert.ok(p.velocity.x > 4.2 && Math.abs(p.velocity.z) < 1e-6);
  const last = p.position.clone();
  advance(30);
  assert.ok(p.position.x - last.x > 2.1 && p.position.z === last.z);
  p.dispose();
});

test('en las gradas de la iglesia la cadera sube y baja por tramos sin arrastrar la raíz física', () => {
  const edge = CHURCH.x0 * 2 - 1 - CHURCH_STEPS[0].depth;
  const ground = (x, z) => ({ height: churchStepHeight(x, z) ?? .12, layer: 'ground', footSupport: churchFootSupport(x, z) });
  for (const sign of [1, -1]) for (const running of [true, false]) {
    const { p, input, tick, advance } = runner(60, { ground });
    const x = edge - sign * 1.3, z = CHURCH.z0 + CHURCH.z1;
    p.position.set(x, ground(x, z).height, z);
    p.root.rotation.y = sign * Math.PI / 2;
    input.axis.z = 0;
    input.isRunning = running;
    advance(8);
    input.axis.x = sign;
    const hips = p.character.ragdollRig.hips, point = new Vector3();
    let last = hips.getWorldPosition(point).y, max = 0;
    for (let j = 0; j < 60 && (p.position.x - edge) * sign < .8; j++) {
      tick();
      const y = hips.getWorldPosition(point).y;
      if (Math.abs(p.position.x - edge) < .5) max = Math.max(max, Math.abs(y - last));
      last = y;
      assert.equal(p.position.y, ground(p.position.x, z).height);
      assert.ok(p.root.position.equals(p.position) && p.isGrounded);
    }
    assert.ok((p.position.x - edge) * sign > .7 && max < (running ? .08 : .04), `salto de cadera ${max}`);
    p.dispose();
  }
});

test('soltar la carrera en el aire conserva el impulso y el aliento al aterrizar, dormir y reubicar limpian la pose', () => {
  const { p, input, advance, tick } = runner(60);
  advance(240);
  assert.ok(p.movement.stride.exertion > .85);
  input.presses.add('Space');
  input.axis.z = 0;
  const launch = p.position.z;
  advance(18);
  assert.ok(!p.isGrounded && p.position.z - launch > 1.3);
  assert.equal(p.movement.stride, null);
  advance(50);
  assert.ok(p.isGrounded && p.movement.stride.exertion > .7, 'toma aire después de la carrera');
  advance(150);
  assert.ok(p.movement.stride.exertion < .4);
  p.settleForSleep();
  assert.equal(p.movement.stride, null);
  tick();
  assert.equal(p.movement.stride.exertion, 0);
  input.axis.z = 1;
  advance(4);
  p.resetGrounding();
  assert.equal(p.movement.stride, null);
  p.animateScripted(1 / 60, { speed: 1 });
  assert.equal(p.movement.stride, null);
  p.dispose();
});
