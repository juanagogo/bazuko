import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { Vec3 } from 'cannon-es';
import { Player } from '../src/entities/Player.js';
import { VIADUCT, viaductSurface } from '../src/world/bogota/ColpatriaViaduct.js';
import { Bogota, CollisionSystem } from './helpers/traffic-world.js';

const scene = new Scene(), city = new Bogota(), collisions = new CollisionSystem();
before(async () => {
  globalThis.window = new EventTarget();
  city.build(scene, collisions);
  await Promise.all(city.npcs.map(npc => npc.ready));
});
after(() => city.dispose(scene));

function fall(t, hz, { x, z, layer = 'ground', airborne = 0, fatal = false, direction, speed }, observe) {
  const height = layer === 'viaduct' ? viaductSurface(x, z) : city.getMovementGroundHeight(x, z, 0);
  const player = new Player(scene, { axis: { x: 0, z: 0 }, isRunning: false }, { salud: fatal ? 0 : 100, energia: 100 });
  t.after(() => player.dispose());
  player.game = { world: { active: city } };
  player.position.set(x, height + airborne, z); player.root.position.copy(player.position);
  player.groundSurface = { height, layer };
  if (airborne) { player.isGrounded = false; player.jumpVelocity = 4; }
  player.receiveVehicleImpact(new Vector3(...direction), speed, { collisions });
  const ragdoll = player.ragdoll;
  if (observe) ragdoll.world.addEventListener('postStep', () => observe(ragdoll));
  let time = 0;
  while (ragdoll.active && time < 6) {
    player.update(1 / hz, null, collisions);
    time += 1 / hz;
  }
  assert.ok(time > 2 && time < 5.5, `fin de la caída a ${time} segundos (${hz} Hz)`);
  assert.equal(ragdoll.world, null);
  assert.equal(ragdoll.ground, null);
  assert.equal(ragdoll.environment.size, 0);
  return player;
}

for (const hz of [30, 60, 144]) {
  test(`el cuerpo aterriza sobre la rampa del lago al subir o bajar (${hz} Hz)`, t => {
    for (const [start, direction] of [[287, 1], [305, -1]]) {
      let hipClearance;
      const player = fall(t, hz, { x: 78.5, z: start, layer: 'viaduct', direction: [0, 0, direction], speed: 8 }, ragdoll => {
        const p = ragdoll.parts[0].body.position;
        hipClearance = p.y - viaductSurface(p.x, p.z);
      });
      const { x, y, z } = player.position;
      assert.ok((z - start) * direction > 4);
      assert.ok(hipClearance > 0 && hipClearance < .45, `cadera en reposo a ${hipClearance} m del tablero`);
      assert.ok(Math.abs(y - viaductSurface(x, z)) < .02);
      assert.equal(player.groundSurface.layer, 'viaduct');
      assert.equal(player.isGrounded, true);
    }
  });

  test(`la banca del parque junto al cambuche detiene las piezas del cuerpo (${hz} Hz)`, t => {
    const bench = collisions.queryFallObstacles(104, 98, 104, 98).find(e => e.box.containsPoint(new Vector3(104, .4, 98)));
    assert.ok(bench);
    let hit = false;
    const player = fall(t, hz, { x: 100, z: 98, direction: [1, 0, 0], speed: 5 }, ragdoll => {
      const solid = ragdoll.environment.get(bench);
      if (solid) hit ||= ragdoll.world.contacts.some(c => c.bi === solid || c.bj === solid);
      for (const { body } of ragdoll.parts) assert.ok(!bench.box.containsPoint(body.position), 'segmento dentro de la banca');
    });
    assert.ok(hit);
    assert.ok(player.position.x < bench.box.min.x, 'se levanta por el lado del golpe');
  });

  test(`la cara inferior de la rampa limita a menos de 1,2 cm la penetración de las piezas (${hz} Hz)`, t => {
    let top = -Infinity;
    const vertex = new Vec3();
    const player = fall(t, hz, { x: 71.5, z: 24.5, direction: [1, 0, 0], speed: 8 }, ragdoll => {
      for (const { body } of ragdoll.parts) {
        const h = body.shapes[0].halfExtents;
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          vertex.set(sx * h.x, sy * h.y, sz * h.z);
          body.pointToWorldFrame(vertex, vertex);
          const deck = viaductSurface(vertex.x, vertex.z);
          if (deck !== null) top = Math.max(top, vertex.y - (deck - VIADUCT.pavementDepth - VIADUCT.thickness));
        }
      }
    });
    assert.ok(top > -.03 && top < .012, `contacto con la losa a ${top} m`);
    assert.equal(player.groundSurface.layer, 'ground');
    assert.ok(player.position.y < .2);
  });
}

test('si la pelvis queda sobre la banca, el jugador pone los pies en un lado libre para levantarse', t => {
  const bench = collisions.queryFallObstacles(104, 98, 104, 98).find(e => e.box.containsPoint(new Vector3(104, .4, 98)));
  let onBench = false;
  const player = fall(t, 60, { x: 102.5, z: 98.55, direction: [1, 0, 0], speed: 3 }, ragdoll => {
    const p = ragdoll.parts[0].body.position, { min, max } = bench.box;
    onBench ||= p.x >= min.x && p.x <= max.x && p.z >= min.z && p.z <= max.z && p.y >= max.y;
  });
  assert.ok(onBench);
  assert.ok(bench.box.distanceToPoint(player.position) >= player.radius, 'cabe de pie al terminar la recuperación');
  assert.ok(player.position.distanceTo(bench.box.getCenter(new Vector3())) < 1.5, 'se incorporó junto al asiento');
});

test('al salir despedido del viaducto se puede caer hasta la calle, incluso después de un golpe mortal', t => {
  const player = fall(t, 60, { x: 79, z: 55, layer: 'viaduct', direction: [1, 0, 0], speed: 12, fatal: true });
  const head = player.character.ragdollRig.head;
  assert.ok(player.position.x > 85 && player.position.y < .4);
  assert.ok(head.getWorldPosition(new Vector3()).y < 1, 'permanece tendido hasta la recuperación explícita');
  player.clearVehicleImpact();
  assert.equal(player.ragdoll.saved.length, 0);
});

test('un atropello durante un salto termina a la altura de la calle y consume la velocidad vertical anterior', t => {
  const player = fall(t, 60, { x: 110, z: 78, airborne: 1.2, direction: [0, 0, 1], speed: 5 });
  const { x, y, z } = player.position;
  assert.ok(Math.abs(y - city.getMovementGroundHeight(x, z, 0)) < .02);
  assert.equal(player.isGrounded, true);
  assert.equal(player.jumpVelocity, 0);
});
