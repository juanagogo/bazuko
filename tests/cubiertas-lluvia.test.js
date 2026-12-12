import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Cambuche } from '../src/entities/Cambuche.js';
import { armarCarpaComedor } from '../src/entities/comedorCarpa.js';
import { buildShopGeometry } from '../src/entities/shopModel.js';
import { SellPoint } from '../src/entities/SellPoint.js';
import { buildRainCover } from '../src/world/RainCover.js';
import { rng } from '../src/world/bogota/textures.js';
import { modeloDelCambuche } from './helpers/modelo-cambuche.js';

const { Bogota, CollisionSystem } = await import('./helpers/traffic-world.js');

test('quitar una lona conserva las otras capas y el alto original del tablero', () => {
  const slab = new THREE.Mesh(new THREE.BoxGeometry(6, .2, 6), new THREE.MeshBasicMaterial());
  slab.position.y = 1.9;
  slab.userData.rainCover = true;
  const taller = slab.clone();
  taller.position.set(7, 5.9, 0);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(3, 4), slab.material);
  wall.userData.rainCover = true;
  const rain = buildRainCover(slab, taller);
  try {
    assert.equal(rain.attach([wall]), null);
    const original = rain.heightAt(-.2, -.4);
    const roof = slab.clone();
    roof.position.y = 2.3;
    const detachLow = rain.attach([roof]);
    const low = rain.heightAt(-.2, -.4);
    assert.ok(low > original);
    roof.position.y = 3.2;
    const detachHigh = rain.attach([roof]);
    assert.ok(rain.heightAt(-.2, -.4) > low);
    assert.equal(rain.coversPoint(-.2, 3.2, -.4), true);
    detachHigh();
    assert.equal(rain.heightAt(-.2, -.4), low);
    assert.equal(rain.coversPoint(-.2, 3.2, -.4), false);
    assert.equal(rain.coversPoint(-.2, 2.3, -.4), true);
    detachLow();
    detachLow();
    assert.equal(rain.heightAt(-.2, -.4), original);
    assert.equal(rain.coversPoint(-.2, 2.3, -.4), false);
  } finally { rain.dispose(); }
});

test('cobertura de lluvia en las calles de Bogotá y al construir', async t => {
  const scene = new THREE.Scene(), city = new Bogota({ seed: 275 });
  const random = Math.random;
  try {
    Math.random = rng(275);
    city.build(scene, new CollisionSystem());
    await Promise.all(city.npcs.map(n => n.ready));
  } finally { Math.random = random; }
  const rain = city.rainCover, texture = rain.texture, pixels = texture.image.data;
  const check = (x, z, y, expected) => {
    assert.equal(city.coversRainAt(x, z, y), expected, `x=${x}, z=${z}, piso=${y}`);
    if (expected) assert.ok(rain.heightAt(x, z) > y, 'también corta las gotas');
  };
  const point = ({ x, z }) => new THREE.Vector3(x, 0, z);
  const home = new Cambuche(scene, point(city.reserved.bed));
  home.position.y = city.getGroundHeightUnder(home.group);
  const { x, y, z } = home.position;
  const sell = new SellPoint(scene, point(city.reserved.sell));
  const comedor = { group: new THREE.Group() };
  armarCarpaComedor(comedor.group, () => {});
  comedor.group.position.copy(point(city.reserved.comedor));
  comedor.group.position.y = city.getGroundHeightUnder(comedor.group);
  const shop = { group: new THREE.Mesh(buildShopGeometry([]), new THREE.MeshBasicMaterial()) };
  shop.group.position.copy(point(city.reserved.shop));
  t.after(() => {
    city.dispose(scene);
    home.dispose();
    sell.dispose();
    assert.equal(rain.heightAt(x, z), null);
    assert.equal(rain.heightAt(108, 71.8), null);
    assert.equal(rain.coversPoint(75, 1.6, 53), false);
  });

  await t.test('el tablero cubre a quien va por debajo y el Metro solo en sus tramos y andenes', () => {
    check(69.5, 53, .06, true);
    check(69.5, 53, 7.82, false);
    check(75, 53, 7.82, true);
    check(75, 53, 13.25, false);
    check(75, 95, 14.02, true); // vidrio curvo sobre la plataforma elevada
    check(67, 95, 0, true);
    check(66, 95, 0, false);
    check(75, 140, .06, false); // hueco entre tramos
    check(78, 205, .06, true);
    check(94, 112, .06, true);
    check(94, 112, 7.82, false);
    check(56.5, 8, .12, true); // pasarela
    check(56.5, 5, .12, false);
    for (const [z, piso, isla] of [[-55, .36, false], [-30, .92, true], [-5, .36, false]]) {
      check(75, z, piso, true);
      assert.equal(city.isRoofedAt(75, z, piso), isla, 'los vecinos distinguen la isla de las rampas');
    }
  });

  await t.test('los bordes de toldos, mercado y gasolinera se resuelven dentro del píxel', () => {
    check(337.14, 167.65, .12, true);
    check(337.14, 168.1, .12, false);
    check(154, 107.49, .12, true);
    check(154, 107.51, .12, false);
    check(81, 154.1, .12, true); // marquesina del acceso de Colpatria
    check(81, 153.8, .12, false);
    check(96.288, 56.342, .12, true);
    assert.ok(rain.heightAt(96.01, 56.3) > 2, 'las gotas toleran un margen junto a la lona');
    check(96.01, 56.3, .12, false);
  });

  await t.test('solo las lonas y chapas reales de los puestos, incluso al quitarlos', t => {
    const spy = t.mock.method(Math, 'random');
    try {
      city.bindRainCanopies(comedor, shop, sell);
      check(100, 90, .06, true);
      check(100, 91.65, .06, false);
      check(108, 71.8, .12, true);
      check(108, 72.45, .12, false);
      check(38.8, 92.15, .12, true);
      check(44, 93, .12, true);
      check(41, 92, .12, false); // abertura entre cubiertas, bajo el aviso
      city.bindRainCanopies();
      check(100, 90, .06, false);
      assert.equal(rain.heightAt(100, 90), null);
      city.bindRainCanopies(comedor, shop, sell);
      assert.equal(spy.mock.callCount(), 0);
    } finally { spy.mock.restore(); }
  });

  await t.test('el primer descanso, las mejoras y el ajuste al suelo conservan el azar y la textura', t => {
    const spy = t.mock.method(Math, 'random');
    try {
      city.bindRainShelter(home);
      home.setBuilt({ base: true });
      check(x, z, y, false);
      home.setBuilt({ base: true, paredes: true, cama: true });
      check(x, z, y, false);
      assert.equal(rain.heightAt(x, z), null);
      home.setBuilt({ base: true, techo: true });
      check(x, z, y, true);
      // Medir la separación de la cabeza a la pieza que quedó tras
      // levantar el lado de la cama y dejar la caída sobre la puerta.
      const altura = new THREE.Raycaster(new THREE.Vector3(x, y + 3, z), new THREE.Vector3(0, -1, 0))
        .intersectObject(home.pieces.techo)[0].point.y;
      const arriba = altura - 1.6 + .05;
      check(x, z, arriba, false);
      const esquina = home.group.localToWorld(new THREE.Vector3(1.42, .085, .84));
      check(esquina.x, esquina.z, esquina.y, false);
      const agachado = home.espacioLibre(esquina.x, esquina.y, esquina.z);
      assert.equal(city.coversRainAt(esquina.x, esquina.z, esquina.y, agachado), true);
      check(x, z + 3.2, y, false);
      const version = texture.version;
      home.setBuilt({ base: true, techo: true, paredes: true, cama: true, vela: true });
      home.refreshRainCover();
      assert.equal(texture.version, version, 'la vela, el colchón y las paredes no cambian el techo');
      home.position.y += .2;
      home.refreshRainCover();
      check(x, z, arriba, true);
      home.position.y = y;
      home.refreshRainCover();
      check(x, z, arriba, false);
      assert.equal(spy.mock.callCount(), 0);
    } finally { spy.mock.restore(); }
  });

  await t.test('el modelo terminado sustituye la lona según sus triángulos, huecos y alero', async t => {
    t.mock.method(GLTFLoader.prototype, 'loadAsync', modeloDelCambuche);
    city.bindRainCanopies(comedor, shop, sell);
    city.bindRainShelter(home);
    const built = { base: true, techo: true, paredes: true, cama: true };
    home.setBuilt(built);
    const local = (a, b) => home.group.localToWorld(new THREE.Vector3(a, 0, b));
    const esquina = local(1.63, -1.4);
    check(esquina.x, esquina.z, y, true);
    await home.preloadModel();
    assert.equal(home.model.visible, true);
    check(esquina.x, esquina.z, y, false);
    const entry = local(.65, .9);
    assert.equal(rain.heightAt(entry.x, entry.z), null, 'el piso del GLB no sirve de techo');
    const anchor = home.sleepAnchor().position;
    check(anchor.x, anchor.z, y, true);
    check(x, z + 3.2, y, false);
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
    for (const p of [local(0, 0), local(.65, .12), local(.3, -.7), anchor, local(-1, 1.25)]) {
      ray.ray.origin.set(p.x, 4, p.z);
      const hit = ray.intersectObjects([home.model, home.encima])[0];
      assert.ok(hit);
      check(p.x, p.z, hit.point.y - 1.6 - .002, true);
      check(p.x, p.z, hit.point.y - 1.6 + .002, false);
    }
    home.setBuilt({ base: true });
    check(x, z, y, false);
    assert.equal(rain.heightAt(x, z), null);
    home.setBuilt(built);
    city.bindRainShelter(null);
    check(x, z, y, false);
    check(108, 71.8, .12, true);
    city.bindRainShelter(home);
    check(x, z, y, true);
    assert.equal(rain.texture, texture);
    assert.equal(rain.texture.image.data, pixels);
  });
});
