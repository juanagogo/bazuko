import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Cambuche } from '../src/entities/Cambuche.js';
import { crearInterior } from '../src/entities/cambuche/interior.js';
import { apoyoCambuche } from '../src/entities/cambuche/apoyo.js';
import { PLAYER_RADIUS } from '../src/utils/constants.js';
import { modeloDelCambuche } from './helpers/modelo-cambuche.js';

test('una sola malla del interior, con atlas propio que se libera y sin azar de partida', t => {
  const doc = globalThis.document;
  t.after(() => {
    if (doc === undefined) delete globalThis.document;
    else globalThis.document = doc;
  });
  const letras = [];
  const ctx = new Proxy({ fillText: s => letras.push(s) }, {
    get: (obj, k) => obj[k] ?? (() => {})
  });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const azar = t.mock.method(Math, 'random');
  const m = crearInterior();
  assert.equal(azar.mock.callCount(), 0);
  assert.ok(m.isMesh && !m.children.length && !m.castShadow);
  assert.ok(!m.geometry.index && !m.geometry.userData.rainRanges);
  const { position, normal, uv, color } = m.geometry.attributes;
  assert.ok(position.count / 3 <= 3600);
  for (const a of [position, normal, uv, color]) {
    assert.equal(a.count, position.count);
    assert.ok(a.array.every(Number.isFinite));
  }
  assert.ok(uv.array.every(v => v > 0 && v < 1));
  const { interiorBajo, apoyoCambuche } = m.geometry.userData;
  const [[inicio, fin]] = interiorBajo;
  assert.equal(inicio, 0);
  assert.ok(fin > apoyoCambuche.at(-1)[1] && fin < position.count);
  for (let i = inicio; i < fin; i++) assert.ok(position.getY(i) < .42, 'ninguna pared queda protegida del recorte');
  const { map, emissiveMap } = m.material;
  assert.ok(map === emissiveMap && map.image.width * map.image.height <= 512 ** 2);
  assert.ok(letras.includes('PANELA') && letras.includes('LA TULIA'));
  const soltar = t.mock.method(map, 'dispose');
  m.geometry.dispose(); m.material.dispose();
  assert.equal(soltar.mock.callCount(), 1);
});

test('la puerta deja pasar y girar. El cajón de la vela se apoya fuera de la cama', () => {
  const m = crearInterior();
  const { attributes: { position }, userData: { apoyoCambuche: rangos } } = m.geometry;
  const pasillo = new THREE.Box3(new THREE.Vector3(.63 - PLAYER_RADIUS, .349, 0),
    new THREE.Vector3(.63 + PLAYER_RADIUS, 1.58, 1.2));
  const triangulo = new THREE.Triangle();
  for (let i = 0; i < position.count; i += 3) {
    triangulo.a.fromBufferAttribute(position, i);
    triangulo.b.fromBufferAttribute(position, i + 1);
    triangulo.c.fromBufferAttribute(position, i + 2);
    assert.ok(!pasillo.intersectsTriangle(triangulo));
  }
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  for (const x of [-1.08, -.61]) for (const z of [.172, .457]) {
    ray.ray.origin.set(x, .65, z);
    const [hit] = ray.intersectObject(m);
    assert.ok(Math.abs(hit.point.y - .34) < 1e-5);
    assert.ok(!rangos.some(([inicio, fin]) => hit.face.a >= inicio && hit.face.a < fin));
  }
  ray.ray.origin.set(-.877, .52, -.48);
  const [almohada] = ray.intersectObject(m);
  assert.ok(almohada.face.a < m.geometry.userData.interiorBajo[0][1]);
  assert.ok(almohada.face.a >= rangos[0][1], 'la almohada no eleva el apoyo de las botas');
  m.geometry.dispose(); m.material.dispose();
});

test('el forro recubre el relieve del GLB y el apoyo coincide al caminar y dormir', async t => {
  t.mock.method(GLTFLoader.prototype, 'loadAsync', modeloDelCambuche);
  const casa = new Cambuche(new THREE.Scene(), new THREE.Vector3(112.98, .06, 94.64));
  t.after(() => casa.dispose());
  await casa.preloadModel();
  const interior = casa.encima.getObjectByName('Cama y forro del cambuche');
  assert.ok(interior && !casa.encima.visible);
  casa.setBuilt({ base: true, techo: true, paredes: true, cama: true });
  assert.ok(casa.encima.visible);
  casa.group.updateWorldMatrix(true, true);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const origen = (x, z) => casa.group.localToWorld(new THREE.Vector3(x, .61, z));
  const altura = (malla) => ray.intersectObject(malla)[0]?.point.y - casa.position.y;
  const { position } = interior.geometry.attributes;
  const puntos = new Set();
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (y < 1.26) continue;
    const x = position.getX(i), z = position.getZ(i), clave = [x, y, z].join();
    if (puntos.has(clave)) continue;
    puntos.add(clave);
    ray.ray.origin.copy(origen(x, z)).setY(casa.position.y + 3);
    assert.ok(altura(casa.model) > y, 'un borde del forro asoma por encima de la lona en ' + clave);
  }
  assert.ok(puntos.size > 0);
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 8; j++) {
    const x = -1.07 + i * .125, z = -.91 + j * .122;
    ray.ray.origin.copy(origen(x, z));
    const funda = altura(interior), cama = altura(casa.model);
    assert.ok(funda > .293 && funda < .42 && (!Number.isFinite(cama) || funda > cama + .005), [x, z, funda, cama].join(' '));
  }
  const p = casa.sleepAnchor().position;
  const apoyo = apoyoCambuche(casa, p.x, p.z, casa.position.y);
  assert.ok(Math.abs(apoyo.height - p.y) < .012);
  ray.ray.origin.copy(p);
  ray.ray.origin.y += .22;
  assert.ok(Math.abs(apoyo.apoyoCambuche(p.x, p.z) - casa.position.y - altura(interior)) < .004);
  ray.ray.origin.copy(origen(-.87, -.48));
  assert.ok(altura(interior) > .34 && altura(interior) < .39);
  // La zona de giro queda sobre las solapas nuevas, no sobre el borde del
  // colchón o la sombra del viejo cartón fotografiado en el GLB.
  for (const [x, z] of [[.63, .81], [.63, .48], [.63, .23], [.63, .08], [.79, -.78], [-.24, .27]]) {
    const pie = origen(x, z);
    ray.ray.origin.copy(pie);
    const carton = altura(interior);
    assert.ok(carton > .06 && carton < .102 && altura(casa.model) < carton);
    const contacto = apoyoCambuche(casa, pie.x, pie.z, casa.position.y).apoyoCambuche(pie.x, pie.z);
    assert.ok(Math.abs(contacto - casa.position.y - carton) < .005);
  }
});
