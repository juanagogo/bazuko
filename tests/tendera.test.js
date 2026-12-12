import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRealisticCharacter } from '../src/character/RealisticCharacter.js';
import { Shop } from '../src/entities/Shop.js';
import { SHOP_COUNTER } from '../src/entities/shopModel.js';
import { openShop } from '../src/ui/placeMenus.js';
import { InventorySystem } from '../src/systems/InventorySystem.js';

// Huesos, prendas y clips del juego. Solo se reemplazan la red y la decodificación de imágenes.
const publicDir = new URL('../public/', import.meta.url);
async function modelo(url) {
  const path = new URL(url.slice(1), publicDir);
  const loader = new GLTFLoader();
  if (url.endsWith('.glb')) {
    const data = readFileSync(path);
    return loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  }
  const gltf = JSON.parse(readFileSync(path));
  for (const buffer of gltf.buffers) {
    buffer.uri = 'data:application/octet-stream;base64,' + readFileSync(new URL(buffer.uri, path)).toString('base64');
  }
  for (const mesh of gltf.meshes) for (const part of mesh.primitives) delete part.material;
  return loader.parseAsync(JSON.stringify(gltf), '');
}

const lapiz = new Proxy({}, { get: () => () => {}, set: () => true });
const nodo = tag => ({
  tag, children: [], attributes: {}, getContext: () => lapiz,
  append(...args) { this.children.push(...args); },
  setAttribute(k, v) { this.attributes[k] = v; },
  addEventListener(k, fn) { this[k] = fn; }
});
test.before(() => {
  globalThis.ProgressEvent ??= class { constructor(type, data) { Object.assign(this, { type }, data); } };
  globalThis.document = { createElement: nodo };
  globalThis.window = new EventTarget();
});
test.after(() => { delete globalThis.document; delete globalThis.window; });

test('Doña Rosa atiende con su propia ropa, sin cambiar el azar, el reparto ni los recursos de la vecina', async t => {
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, ...args) => url === '/models/personaje/catalogo.json'
    ? Promise.resolve(new Response(readFileSync(new URL(url.slice(1), publicDir)))) : fetch(url, ...args));
  const cargas = t.mock.method(GLTFLoader.prototype, 'loadAsync', modelo);
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
  const look = { real: { sexo: 'mujer', edad: 'mayor', pelo: 'cola', ropa: 'saco', calzado: 'tenis' } };
  const lodChar = await createRealisticCharacter(look, { lod: true });
  const fullChar = await createRealisticCharacter(look);
  t.after(() => { lodChar.dispose(); fullChar.dispose(); });
  const recursos = cargas.mock.callCount(), npcs = [{ look, lodChar, fullChar }];
  const shop = new Shop(new THREE.Scene(), new THREE.Vector3(108, 0, 70), npcs);
  const cliente = new THREE.Vector3(108, .12, 76);
  const camera = { position: new THREE.Vector3(108, 1.66, 112) };
  const menu = { counter: null };
  const paso = (frames, active = true) => {
    for (let i = 0; i < frames; i++) shop.update(1 / 30, cliente, camera, active, menu);
  };
  const random = t.mock.method(Math, 'random', () => .412);
  paso(1);
  assert.ok(!shop.tendera, 'desde lejos ni siquiera se monta');
  camera.position.z = 82;
  paso(1);
  const rosa = shop.tendera;
  await rosa.ready;
  paso(1);
  assert.ok(rosa.full);
  assert.equal(rosa.body, rosa.lod);
  assert.equal(rosa.full.look.nombre, 'Doña Rosa');
  assert.equal(rosa.full.look.delantal, 'tinto');
  assert.equal(npcs.length, 1);
  assert.equal(look.real.tonos, undefined);
  assert.equal(cargas.mock.callCount(), recursos);
  const costo = () => {
    let mallas = 0, triangulos = 0;
    rosa.root.traverseVisible(o => {
      if (!o.isMesh) return;
      mallas++;
      triangulos += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
      assert.ok(!o.castShadow);
    });
    return { mallas, triangulos };
  };
  const lejos = costo();
  assert.ok(lejos.mallas <= 7 && lejos.triangulos < 7500);
  const reloj = rosa.time;
  paso(3);
  assert.equal(rosa.time, reloj, 'a doce metros no se actualizan huesos en cada fotograma');
  camera.position.set(107.62, 1.64, 71.18);
  paso(30);
  assert.equal(rosa.body, rosa.full);
  const cerca = costo();
  assert.ok(cerca.mallas <= 12 && cerca.triangulos < 31000 && cerca.triangulos > lejos.triangulos);
  const cabeza = rosa.full.eyePosition(new THREE.Vector3()).sub(shop.position);
  assert.ok(cabeza.y > 1.6 && cabeza.y < 1.95, cabeza.toArray().join());
  const bone = (body, name) => body.group.getObjectByName('mixamorig' + name);
  assert.notEqual(bone(rosa.full, 'Head'), bone(fullChar, 'Head'));
  const derecha = nombre => bone(rosa.full, 'RightHand' + nombre).getWorldPosition(new THREE.Vector3()).sub(shop.position);
  for (let i = 0; i < 180; i++) {
    paso(1);
    const punta = new THREE.Vector3(0, .056, 0).applyQuaternion(rosa.pen.quaternion).add(rosa.pen.position);
    const pinza = derecha('Index3').lerp(derecha('Thumb3'), .5);
    assert.ok(pinza.distanceTo(punta) < .004, 'el lápiz se mantiene entre el índice y el pulgar');
    const wrist = derecha('');
    assert.ok(Math.hypot(wrist.x + .44, wrist.z + .36) > .052, 'la mano no roza el marco del pan');
  }
  cliente.z = 71.45;
  paso(15);
  assert.ok(rosa.pose.movement.reply.smile);
  assert.ok(rosa.contact.left.y > 1.52);
  const quieta = rosa.time;
  paso(12, false);
  assert.equal(rosa.time, quieta, 'pausa ajena');
  menu.counter = shop;
  paso(12, false);
  assert.ok(rosa.pose.speaking);
  shop.entregar();
  paso(23, false);
  assert.ok(rosa.bag.position.z > -.09 && rosa.bag.position.y > SHOP_COUNTER + .08);
  for (const side of ['Left', 'Right']) {
    const punto = nombre => bone(rosa.full, side + nombre).getWorldPosition(new THREE.Vector3()).sub(shop.position);
    const pinza = punto('HandMiddle1').lerp(punto('HandMiddle2'), .34);
    const meta = rosa.contact[side.toLowerCase()].clone().sub(shop.position);
    assert.ok(pinza.distanceTo(meta) < .005, 'contacto ' + side + ' ' + pinza.toArray().join() + ' objetivo ' + meta.toArray().join());
    assert.ok(punto('ForeArm').z < -.4 || punto('ForeArm').y > SHOP_COUNTER + .05);
  }
  paso(45, false);
  assert.equal(rosa.bag.position.y, SHOP_COUNTER);
  menu.counter = null;
  camera.position.z = 68;
  paso(1);
  assert.ok(!rosa.root.visible);
  assert.equal(rosa.root.parent, null, 'desde atrás se evita la actualización de matrices');
  camera.position.z = 82;
  paso(1);
  assert.equal(rosa.root.parent, shop.group);
  assert.equal(rosa.body, rosa.lod);
  assert.ok(!rosa.detalle.visible && !rosa.pen.visible && !rosa.shadow.visible);
  assert.equal(random.mock.callCount(), 0);
  const liberado = t.mock.fn();
  fullChar.group.traverse(o => {
    o.geometry?.addEventListener('dispose', liberado);
    o.material?.addEventListener('dispose', liberado);
  });
  shop.dispose();
  assert.ok(!rosa.root.parent && !rosa.full.group.parent && !rosa.lod.group.parent);
  assert.equal(liberado.mock.callCount(), 0, 'la vecina conserva sus materiales y geometrías');
  const scene = new THREE.Scene();
  const otra = new Shop(scene, shop.position, npcs);
  otra.update(.1, cliente, camera, true);
  const pendiente = otra.tendera;
  otra.dispose();
  await pendiente.ready;
  assert.ok(!pendiente.root.parent && !pendiente.lod && !pendiente.full);
  assert.equal(scene.children.length, 0, 'cerrar durante la carga no deja cuerpos en la escena');
});

test('sin vecinas precargadas sigue atendiendo y el gesto no consume el azar del juego', async t => {
  const shop = new Shop(new THREE.Scene(), new THREE.Vector3());
  t.after(() => shop.dispose());
  const position = new THREE.Vector3(.3, 0, 1.45);
  const camera = { position: new THREE.Vector3(.3, 1.64, 2) };
  const random = t.mock.method(Math, 'random', () => .512);
  shop.update(.02, position, camera, true);
  await shop.tendera.ready;
  shop.entregar();
  for (let i = 0; i < 60; i++) shop.update(.1, position, camera, true);
  assert.ok(shop.tendera.root.visible);
  assert.equal(random.mock.callCount(), 0);
});

test('solo una compra efectiva en La Esquinita dispara la entrega, nunca las chazas', t => {
  const entregar = t.mock.fn();
  const game = { stats: { dinero: 0 }, inventory: new InventorySystem(100), audio: { play() {} },
    menu: { open(opts) { this.opts = opts; }, refresh() {} } };
  const tienda = { entregar };
  const boton = () => game.menu.opts.render().body.children[0].children.at(-1);
  openShop(game, tienda);
  assert.equal(game.menu.opts.counter, tienda);
  assert.ok('disabled' in boton().attributes);
  assert.equal(entregar.mock.callCount(), 0);
  game.stats.dinero = 100000;
  boton().click();
  assert.equal(entregar.mock.callCount(), 1);
  openShop(game, { items: ['papaCriolla'], entregar });
  assert.ok(!game.menu.opts.counter);
  boton().click();
  assert.equal(entregar.mock.callCount(), 1);
});
