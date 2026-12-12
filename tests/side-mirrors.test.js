import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Scene, Vector3, Vector4 } from 'three';
import { Car } from '../src/entities/Car.js';
import { SideMirrors } from '../src/core/SideMirrors.js';
import { FrustumCulling } from '../src/core/FrustumCulling.js';

function road(t) {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.5, .04, 500);
  const car = new Car(scene, new Vector3(13, .2, -7), .5, { kind: 'carro', model: 'sedanPopular', variant: 3 });
  const view = new SideMirrors();
  t.after(() => { view.dispose(); car.dispose(); });
  scene.updateMatrixWorld(true);
  const rig = { mode: 'driver', _driver: { rear: false } }, driving = { driving: true, car };
  camera.position.set(.2, 1.3, -.34).applyMatrix4(car.group.matrixWorld);
  const look = index => camera.lookAt(car.mirrors[index].getWorldPosition(new Vector3()));
  look(0);
  const copies = [], culling = new FrustumCulling();
  culling.register(car.group, { dynamic: true });
  const renderer = {
    isWebGLRenderer: true, domElement: { width: 2560, height: 1600 },
    getRenderTarget: () => null, getPixelRatio: () => 2,
    viewport: new Vector4(1, 0, 1280, 800), scissor: new Vector4(4, 8, 600, 700), cropped: false,
    getViewport(v) { return v.copy(this.viewport); }, getScissor(v) { return v.copy(this.scissor); },
    setViewport(...args) { args.length === 1 ? this.viewport.copy(args[0]) : this.viewport.set(...args); },
    setScissor(...args) { args.length === 1 ? this.scissor.copy(args[0]) : this.scissor.set(...args); },
    setScissorTest(v) { this.cropped = v; }, getScissorTest() { return this.cropped; },
    shadowMap: { needsUpdate: true, autoUpdate: true },
    render(s, cam) {
      assert.equal(s, scene);
      assert.ok(cam.userData.sideMirror && this.cropped && !this.shadowMap.autoUpdate && !this.shadowMap.needsUpdate);
      assert.ok(view.entries.every(e => !e.face.visible));
      assert.deepEqual(this.viewport.toArray(), [0, 0, 80, 48]);
      assert.ok(this.scissor.equals(this.viewport));
    },
    copyFramebufferToTexture(texture) { copies.push(texture); }
  };
  function frame(dt = 1 / 60, quality = 'alta') {
    const active = view.update(dt, driving, rig);
    scene.updateMatrixWorld();
    active?.paint(renderer, culling, scene, camera, quality);
  }
  return { frame, look, rig, car, camera, view, copies, renderer, driving, culling };
}

test('cada retrovisor mira a su carril, conserva el costado y limita los dibujos en cabina', t => {
  const { frame, look, car, view, copies } = road(t);
  for (let i = 0; i < 60; i++) frame();
  assert.equal(copies.length, 20);
  assert.ok(copies.every(texture => texture === view.entries[0].texture));
  const direction = () => view.camera.getWorldDirection(new Vector3()).transformDirection(car.group.matrixWorld.clone().invert());
  assert.ok(direction().x < -.9 && direction().z < -.15 && direction().y < 0);
  look(1);
  frame();
  assert.equal(copies.length, 21);
  assert.equal(copies.at(-1), view.entries[1].texture);
  assert.ok(direction().x < -.9 && direction().z > .15);
  for (let i = 0; i < 60; i++) frame(1 / 60, 'baja');
  assert.equal(copies.length, 31);
  for (let i = 0; i < 15; i++) frame(0);
  assert.equal(copies.length, 31);
});

test('mirar por el baúl, cambiar de cámara y perder los espejos suspenden el reflejo, bajar libera los recursos', t => {
  const { frame, rig, car, view, copies, driving } = road(t);
  const before = car.mirrors.map(m => m.children.length);
  frame();
  let disposed = 0;
  for (const e of view.entries) {
    for (const resource of [e.face.geometry, e.face.material, e.texture]) resource.addEventListener('dispose', () => disposed++);
  }
  rig._driver.rear = true;
  frame(1);
  assert.ok(view.entries.every(e => !e.face.visible));
  rig._driver.rear = false;
  rig.mode = 'isometric';
  frame(1);
  rig.mode = 'driver';
  car.mirrors[0].visible = false;
  frame(1);
  assert.equal(copies.length, 1);
  car.mirrors[0].visible = true;
  frame();
  assert.equal(copies.length, 2);
  driving.driving = false;
  frame();
  assert.equal(view.car, null);
  assert.equal(disposed, 6);
  assert.deepEqual(car.mirrors.map(m => m.children.length), before);
});

test('un fallo al pintar no deja el cuadro recortado ni altera las sombras o el azar de la partida', t => {
  const { frame, renderer, culling } = road(t);
  renderer.render = () => { Math.random(); throw Error('prueba'); };
  let calls = 0;
  const previous = Math.random;
  Math.random = () => { calls++; return .5; };
  try { assert.throws(() => frame(), /prueba/); } finally { Math.random = previous; }
  assert.equal(calls, 0);
  assert.deepEqual(renderer.viewport.toArray(), [1, 0, 1280, 800]);
  assert.deepEqual(renderer.scissor.toArray(), [4, 8, 600, 700]);
  assert.deepEqual(renderer.shadowMap, { needsUpdate: true, autoUpdate: true });
  assert.equal(renderer.cropped, false);
  assert.equal(culling.hidden.length, 0);
});
