import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { Game } from '../src/core/game.js';
import { Player } from '../src/entities/Player.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { Bogota } from '../src/world/districts/Bogota.js';
import { buildColpatriaViaduct, viaductSurface } from '../src/world/bogota/ColpatriaViaduct.js';

const city = new Bogota();
city.map = city._layout();
const collisions = new CollisionSystem();
city._buildCollisions(city.map, collisions);
const bridge = buildColpatriaViaduct(city.map);
for (const box of bridge.userData.colliders) collisions.colliders.push({ box, layered: true });

function fixture(x, y, z) {
  const input = {
    axis: { x: 0, z: 0 }, isRunning: false, jump: false,
    consumePress(key) {
      if (key !== 'Space' || !this.jump) return false;
      this.jump = false;
      return true;
    }
  };
  const player = new Player(new THREE.Scene(), input);
  player.position.set(x, y, z);
  player.root.position.copy(player.position);
  const game = Object.assign(Object.create(Game.prototype), {
    player, input, collisions, world: { active: city }, cameraRig: { camera: null }
  });
  return { player, input, tick: (dt = 1 / 60) => game._updatePlayerMovement(dt) };
}

test('el bucle de movimiento conserva el salto y aterriza en la calle', () => {
  const ground = city.getGroundHeight(112.98, 97.84);
  const { player, input, tick } = fixture(112.98, ground, 97.84);
  input.jump = true;
  let peak = ground;
  for (let frame = 0; frame < 90; frame++) {
    tick();
    peak = Math.max(peak, player.position.y);
    assert.equal(player.root.position.y, player.position.y);
  }
  assert.ok(peak > ground + .6, `altura máxima: ${peak}`);
  assert.equal(player.position.y, ground);
  assert.equal(player.isGrounded, true);
});

test('la capa visual recibe la velocidad del giro real y vuelve a cero al detenerse', () => {
  const ground = city.getGroundHeight(112.98, 97.84);
  const { player, input, tick } = fixture(112.98, ground, 97.84);
  let turnRate;
  player.character.update = (_dt, { movement }) => { turnRate = movement.turnRate; };
  input.axis.x = 1;
  const previousYaw = player.root.rotation.y;
  tick();
  assert.ok(turnRate > 0);
  assert.ok(Math.abs(turnRate - (player.root.rotation.y - previousYaw) * 60) < 1e-9);
  input.axis.x = 0;
  tick();
  assert.equal(turnRate, 0);
});

for (const dt of [1 / 60, .1]) {
  test(`se sube y baja la rampa norte sin caer a la calle, dt=${dt}`, () => {
    const { player, input, tick } = fixture(75, .02, 14.5);
    input.axis.z = 1;
    for (let time = 0; time < 13; time += dt) {
      const before = player.position.y;
      tick(dt);
      assert.ok(player.position.y >= before - .12);
      assert.equal(player.isGrounded, true);
    }
    assert.ok(player.position.z > 50);
    assert.ok(Math.abs(player.position.y - 7.82) < 1e-7);
    input.axis.z = -1;
    for (let time = 0; time < 14; time += dt) {
      tick(dt);
      assert.equal(player.isGrounded, true);
    }
    assert.ok(player.position.z < 15.43);
    assert.ok(player.position.y < .2);
    assert.equal(player.groundSurface.layer, 'ground');
  });
}

test('la rampa sur permite llegar desde el parque al tablero y regresar', () => {
  const { player, input, tick } = fixture(75, .02, 319);
  input.axis.z = -1;
  for (let frame = 0; frame < 950; frame++) {
    tick();
    assert.equal(player.isGrounded, true);
  }
  assert.ok(player.position.z < 280);
  assert.ok(Math.abs(player.position.y - 7.82) < 1e-7);
  input.axis.z = 1;
  for (let frame = 0; frame < 960; frame++) {
    tick();
    assert.equal(player.isGrounded, true);
  }
  assert.ok(player.position.z > 318);
  assert.ok(player.position.y < .2);
});

test('un salto sobre el viaducto vuelve a su tablero, también al avanzar por la rampa', () => {
  for (const [x, z, moving] of [[75, 50, false], [75, 25, true]]) {
    const ground = viaductSurface(x, z);
    const { player, input, tick } = fixture(x, ground, z);
    tick(); // Reconoce la capa antes de despegar.
    input.jump = true;
    input.axis.z = moving ? 1 : 0;
    let peakAboveDeck = 0;
    for (let frame = 0; frame < 90; frame++) {
      tick();
      peakAboveDeck = Math.max(peakAboveDeck, player.position.y - viaductSurface(player.position.x, player.position.z));
    }
    assert.ok(peakAboveDeck > .3);
    assert.equal(player.isGrounded, true);
    assert.equal(player.groundSurface.layer, 'viaduct');
    assert.ok(Math.abs(player.position.y - viaductSurface(player.position.x, player.position.z)) < 1e-7);
  }
});

test('saltar bajo el tablero o una rampa no cambia a la capa superior', () => {
  for (const z of [50, 18.5]) {
    const ground = city.getMovementGroundHeight(75, z, .02);
    const { player, input, tick } = fixture(75, ground, z);
    input.jump = true;
    for (let frame = 0; frame < 90; frame++) {
      tick();
      assert.equal(player.groundSurface.layer, 'ground');
    }
    assert.equal(player.isGrounded, true);
    assert.equal(player.position.y, ground);
  }
});

test('la cabeza toca la losa visible y el cuerpo cae a la calle incluso soltando Espacio en un cuadro largo', () => {
  const x = 78.5, z = 23.5, floor = city.getMovementGroundHeight(x, z, .02);
  const ray = new THREE.Raycaster(new THREE.Vector3(x, floor, z), new THREE.Vector3(0, 1, 0));
  const ceiling = ray.intersectObjects(bridge.children.filter(mesh => mesh.name === 'Tablero de concreto'), false)[0].point.y;
  assert.ok(Math.abs(ceiling - 1.926) < .001);
  const head = new THREE.Box3();
  let heightAtTenth;
  for (const fps of [10, 30, 60, 120]) for (const held of [true, false]) {
    const { player, input, tick } = fixture(x, floor, z);
    player.setLook({});
    tick(1 / fps);
    input.isDown = () => held;
    input.jump = true;
    let peak = 0;
    for (let i = 0; i < fps; i++) {
      tick(1 / fps);
      player.root.updateMatrixWorld(true);
      peak = Math.max(peak, head.setFromObject(player.character.ragdollRig.head, true).max.y);
      assert.equal(player.groundSurface.layer, 'ground');
      if (i + 1 === fps / 10) {
        heightAtTenth ??= player.position.y;
        assert.ok(Math.abs(player.position.y - heightAtTenth) < 1e-7, `altura tras 0,1 s a ${fps} FPS`);
      }
    }
    assert.ok(peak <= ceiling + .002 && peak > ceiling - .025, `coronilla ${peak}, techo ${ceiling}`);
    assert.equal(player.isGrounded, true);
    assert.equal(player.position.y, floor);
  }
});

test('el cielo raso del Portal deja pasar el salto del cuerpo bajo y frena la talla que lo alcanza', () => {
  const x = 75, z = -29, floor = city.getGroundHeight(x, z);
  const { ceilingY } = city.getPlayerGroundSurface(x, z);
  assert.equal(floor, .92);
  assert.equal(ceilingY, 3.42);
  assert.equal(city.getPlayerGroundSurface(78.5, z).ceilingY, undefined);
  for (const scale of [1, 1.15]) {
    const { player, input, tick } = fixture(x, floor, z);
    player.character.group.scale.setScalar(scale);
    input.jump = true;
    let peak = 0;
    for (let i = 0; i < 100; i++) { tick(1 / 120); peak = Math.max(peak, player.position.y); }
    const expected = Math.min(floor + .7794, ceilingY - 1.605 * scale);
    assert.ok(Math.abs(peak - expected) < .001);
    assert.equal(player.isGrounded, true);
  }
});

test('la cuña frena al caminar y saltar hacia ella, admite retroceder y deja salir de una posición encajada', () => {
  const x = 78.5, floor = .02;
  for (const jump of [false, true]) {
    const { player, input, tick } = fixture(x, floor, 24.6);
    input.axis.z = -1; input.isRunning = true; input.jump = jump;
    for (let i = 0; i < 90; i++) {
      tick();
      const roof = city.getPlayerGroundSurface(player.position.x, player.position.z, { from: player.position }).ceilingY;
      assert.ok(player.position.y + 1.605 * player.character.group.scale.y <= roof + 1e-6);
      assert.equal(player.groundSurface.layer, 'ground');
    }
    assert.ok(player.position.z > 23 && player.position.z < 23.5);
    input.axis.z = 1;
    for (let i = 0; i < 60; i++) tick();
    assert.ok(player.position.z > 26);
    assert.equal(player.isGrounded, true);
  }
  const embedded = fixture(x, floor, 18.5);
  embedded.input.axis.z = 1;
  for (let i = 0; i < 180; i++) {
    embedded.tick();
    assert.equal(embedded.player.groundSurface.layer, 'ground');
  }
  assert.ok(embedded.player.position.z > 25);
});

for (const [name, startZ, uphill] of [['norte', 25, 1], ['sur', 300, -1]]) {
  for (const direction of [uphill, -uphill]) {
    for (const dt of [1 / 60, .1]) {
      test(`saltar corriendo en rampa ${name}, ${direction === uphill ? 'subida' : 'bajada'}, dt=${dt}, vuelve al tablero`, () => {
        const { player, input, tick } = fixture(75, viaductSurface(75, startZ), startZ);
        tick(dt);
        input.axis.z = direction;
        input.isRunning = true;
        input.jump = true;
        let leftGround = false;
        for (let time = 0; time < 1.5; time += dt) {
          tick(dt);
          leftGround ||= !player.isGrounded;
          assert.equal(player.groundSurface.layer, 'viaduct');
          assert.ok(player.position.y >= viaductSurface(player.position.x, player.position.z) - 1e-7);
        }
        assert.equal(leftGround, true);
        assert.equal(player.isGrounded, true);
        assert.equal(player.jumpVelocity, 0);
        assert.ok(Math.abs(player.position.y - viaductSurface(player.position.x, player.position.z)) < 1e-7);
      });
    }
  }
}

test('caer desde fuera y volver por debajo del tablero no teletransporta al jugador hacia arriba', () => {
  const { player, tick } = fixture(75, 7.82, 52);
  tick();
  // Un empujón externo sacó al jugador de la plataforma y después lo devuelve
  // bajo ella mientras conserva la capa del salto o caída anterior.
  player.position.x = 83;
  for (let frame = 0; frame < 25; frame++) tick();
  assert.ok(player.position.y < 7);
  player.position.x = 75;
  const before = player.position.y;
  tick();
  assert.ok(player.position.y < before);
  for (let frame = 0; frame < 100; frame++) tick();
  assert.equal(player.isGrounded, true);
  assert.equal(player.groundSurface.layer, 'ground');
  assert.ok(player.position.y < .2);
});

test('una posición fuera del tablero cae con gravedad en lugar de teletransportarse al suelo', () => {
  const { player, tick } = fixture(83, 7.82, 52);
  tick();
  assert.equal(player.isGrounded, false);
  assert.ok(player.position.y > 7.7 && player.position.y < 7.82);
  for (let frame = 0; frame < 120; frame++) tick();
  assert.equal(player.isGrounded, true);
  assert.ok(player.position.y < .2);
  assert.equal(player.groundSurface.layer, 'ground');
});

test('las barreras layered frenan sobre el puente y permiten pasar por debajo', () => {
  const above = fixture(75, 7.82, 52);
  above.input.axis.x = 1;
  for (let frame = 0; frame < 200; frame++) above.tick();
  assert.ok(above.player.position.x < 82);
  assert.ok(Math.abs(above.player.position.y - 7.82) < 1e-7);

  const below = fixture(66, city.getGroundHeight(66, 52), 52);
  below.input.axis.x = 1;
  for (let frame = 0; frame < 340; frame++) below.tick();
  assert.ok(below.player.position.x > 82);
  assert.ok(below.player.position.y < .2);
});

test('reiniciar el apoyo tras recuperar al jugador elimina el salto y la capa anteriores', () => {
  const { player, input, tick } = fixture(75, 7.82, 50);
  input.jump = true;
  tick();
  player.position.set(112.98, city.getGroundHeight(112.98, 97.84), 97.84);
  player.resetGrounding();
  tick();
  assert.equal(player.isGrounded, true);
  assert.equal(player.jumpVelocity, 0);
  assert.equal(player.groundSurface.layer, 'ground');
  assert.equal(player.position.y, city.getGroundHeight(112.98, 97.84));
});
