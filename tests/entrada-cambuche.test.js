import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CameraRig } from '../src/core/Camera.js';
import { Game } from '../src/core/game.js';
import { Cambuche } from '../src/entities/Cambuche.js';
import { Player } from '../src/entities/Player.js';
import { CollisionSystem } from '../src/systems/CollisionSystem.js';
import { modeloDelCambuche } from './helpers/modelo-cambuche.js';

const listo = { base: true, techo: true, paredes: true, cama: true, fogon: true, vela: true };

function parque(t) {
  const scene = new Scene(), collisions = new CollisionSystem();
  const cambuche = new Cambuche(scene, new Vector3(112.98, .06, 94.64));
  const input = {
    axis: { x: 0, z: 0 }, isRunning: false, jump: false,
    consumePress(key) {
      if (key !== 'Space' || !this.jump) return false;
      this.jump = false;
      return true;
    }
  };
  cambuche.bindCollisions(collisions);
  const player = new Player(scene, input);
  const game = player.game = Object.assign(Object.create(Game.prototype), {
    cambuche, player, input, collisions, cameraRig: { camera: null },
    world: { active: { getGroundHeight: () => cambuche.position.y } }
  });
  t.after(() => { player.dispose(); cambuche.dispose(); });
  const ang = cambuche.group.rotation.y;
  return {
    game, cambuche, player, input, collisions,
    situar(x, z) {
      player.resetGrounding();
      player.velocity.set(0, 0, 0);
      player.position.copy(cambuche.group.localToWorld(new Vector3(x, 0, z)));
      player.root.position.copy(player.position);
      player.root.rotation.y = ang + Math.PI;
    },
    andar(factor) {
      input.axis.x = Math.sin(ang) * factor;
      input.axis.z = Math.cos(ang) * factor;
    },
    paso(hz) {
      game._updatePlayerMovement(1 / hz);
      return cambuche.group.worldToLocal(player.position.clone());
    }
  };
}

test('se anticipa al borde, apoya los pies y sale sin saltar al soltar espacio dentro', async t => {
  const { cambuche, player, input, situar, andar, paso } = parque(t);
  t.mock.method(GLTFLoader.prototype, 'loadAsync', modeloDelCambuche);
  for (const completo of [false, true]) {
    if (completo) await cambuche.preloadModel();
    cambuche.setBuilt(completo ? listo : { base: true, techo: true });
    for (const hz of [30, 60, 120]) {
      situar(.63, 4.5);
      andar(-1);
      input.isRunning = true;
      let antes = false, dentro = false, max = 0;
      for (let f = 0; f < 4 * hz; f++) {
        const p = paso(hz), altura = cambuche.espacioLibre(...player.position.toArray());
        max = Math.max(max, player.speed);
        if (!Number.isFinite(altura) && player.movement.espacioLibre < 1.74) antes = true;
        if (Number.isFinite(altura)) {
          assert.ok(player.movement.espacioLibre <= altura + 1e-5);
          assert.ok(player.speed < 2.1, 'se frena antes de entrar');
        }
        if (p.z <= .15) {
          assert.ok(p.y > .045 && p.y < .20, 'la raíz deja el terreno y sube al cartón');
          assert.equal(typeof player.movement.apoyoCambuche, 'function');
          dentro = true;
          break;
        }
      }
      assert.ok(max > 5 && antes && dentro, JSON.stringify({ hz, completo, max, antes, dentro }));
      andar(0);
      input.jump = true;
      for (let f = 0; f < hz / 2; f++) {
        paso(hz);
        assert.ok(player.isGrounded);
        assert.equal(player._jumpBuffer, 0);
      }
      andar(1);
      let fuera;
      for (let f = 0; f < 3 * hz; f++) {
        fuera = paso(hz);
        if (fuera.z > 4) break;
      }
      assert.ok(fuera.z > 4);
      assert.equal(player.movement.espacioLibre, Infinity);
      assert.ok(!player.movement.apoyoCambuche);
      assert.ok(player.isGrounded);
      input.jump = true;
      paso(hz);
      assert.ok(!player.isGrounded);
    }
  }
});

test('un salto desde la calle conserva el arco sin atravesar la lona de lado', t => {
  const { cambuche, player, input, situar, andar, paso } = parque(t);
  cambuche.setBuilt({ base: true, techo: true });
  situar(.63, 2.4);
  andar(-1);
  input.isRunning = input.jump = true;
  let max = 0, freno = false;
  for (let f = 0; f < 120; f++) {
    const punto = paso(60);
    max = Math.max(max, punto.y);
    if (!player.isGrounded) {
      assert.equal(cambuche.espacioLibre(...player.position.toArray()), Infinity);
      if (punto.z < 1.95 && player.speed < .01) freno = true;
    }
  }
  assert.ok(max > .48 && freno, JSON.stringify({ max, freno }));
  assert.ok(player.isGrounded);
  assert.ok(cambuche.group.worldToLocal(player.position.clone()).z < 0, 'sigue caminando al aterrizar');
});

test('la cámara puede girar dentro, conserva los demás muros y libera la ventana al terminar el render', t => {
  const antes = globalThis.window;
  globalThis.window = { innerWidth: 1280, innerHeight: 800, addEventListener() {} };
  t.after(() => { if (antes === undefined) delete globalThis.window; else globalThis.window = antes; });
  const { game, cambuche, player, collisions, situar, paso } = parque(t);
  cambuche.setBuilt({ base: true, techo: true, paredes: true });
  situar(.63, 0);
  paso(60);
  const rig = game.cameraRig = new CameraRig(null, new EventTarget());
  const mirar = yaw => {
    rig.yaw = yaw;
    rig._snap = true;
    game.seguirConCamara(1 / 60, 0, false, player.movement);
  };
  for (let i = 0; i < 24; i++) {
    mirar(i * Math.PI / 12);
    assert.ok(rig._armDistance >= 2 && !rig.insideBody);
    cambuche.vista.enfocar(cambuche, rig.camera, player);
    assert.ok(cambuche.vista.foco.value.w > .7);
    cambuche.vista.cerrar();
    assert.equal(cambuche.vista.foco.value.w, 0);
  }
  const { x, z } = player.position;
  collisions.colliders.push({ box: new Box3(new Vector3(x - .6, 0, z + 1.3), new Vector3(x + .6, 3, z + 1.5)) });
  mirar(0);
  assert.ok(rig._armDistance < 1.2, 'un obstáculo ajeno a la casa sí acorta el brazo');
});
