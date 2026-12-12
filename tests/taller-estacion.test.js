import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Car } from '../src/entities/Car.js';
import { Bogota } from '../src/world/districts/Bogota.js';
import { CAR_MODELS } from '../src/world/bogota/carModels.js';
import { GAS_OBSTACLES, GAS_STATION, buildGasStation, underGasCanopy } from '../src/world/bogota/GasStation.js';
import { ISLAS } from '../src/world/bogota/gasolineraPiezas.js';
import { crearTallerEstacion, TECNICO_TALLER, MESON_TALLER } from '../src/world/bogota/TallerEstacion.js';
import { COSTO_TALLER } from '../src/systems/TallerCarro.js';

test('hay espacio tras el mesón y se ve al técnico desde el carro y desde el patio', () => {
  const estacion = buildGasStation({ createSign: () => new THREE.Texture() });
  estacion.updateMatrixWorld(true);
  const malla = estacion.getObjectByName('Taller de latonería');
  const { x, y, z } = TECNICO_TALLER;
  const puesto = new THREE.Box3(new THREE.Vector3(x - .89, y + .012, z - .526), new THREE.Vector3(x + .89, y + 2.1, z + 1.59));
  const mesa = MESON_TALLER;
  const tienda = GAS_OBSTACLES[0];
  assert.equal(mesa.z - mesa.d / 2, tienda.z - tienda.d / 2);
  const rayo = new THREE.Raycaster();
  for (const [px, pz, altura] of [[154, 102, 1.42], [150, 108.4, 1.68], [151.9, 110.15, 1.65]]) {
    const ojo = new THREE.Vector3(px, altura, pz);
    const hasta = new THREE.Vector3(x, y + 1.48, z).sub(ojo);
    rayo.far = hasta.length();
    rayo.set(ojo, hasta.normalize());
    assert.equal(rayo.intersectObject(estacion, true).length, 0);
  }
  rayo.far = 4;
  for (const [pz, h] of [[z, y], [mesa.z, mesa.y]]) {
    rayo.set(new THREE.Vector3(x, 2, pz), new THREE.Vector3(0, -1, 0));
    const hit = rayo.intersectObject(malla)[0];
    assert.ok(Math.abs(hit.point.y - h) < .0001);
  }
  const { index, attributes: { position } } = malla.geometry;
  const cara = new THREE.Triangle();
  for (let i = 0; i < index.count; i += 3) {
    cara.a.fromBufferAttribute(position, index.getX(i));
    cara.b.fromBufferAttribute(position, index.getX(i + 1));
    cara.c.fromBufferAttribute(position, index.getX(i + 2));
    assert.ok(!puesto.intersectsTriangle(cara), 'queda libre el espacio de atención');
  }
});

test('el rótulo cobra el mismo precio que el taller y se ilumina con un único atlas', t => {
  const anterior = globalThis.document;
  t.after(() => {
    if (anterior === undefined) delete globalThis.document;
    else globalThis.document = anterior;
  });
  const textos = [];
  const ctx = new Proxy({ fillText: s => textos.push(s) }, {
    get(obj, k) { return obj[k] ?? (() => {}); }
  });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const original = Math.random;
  let taller;
  try {
    Math.random = () => { throw new Error('el taller no consume la secuencia de la calle'); };
    taller = crearTallerEstacion();
  } finally { Math.random = original; }
  assert.ok(textos.includes('1 CHATARRA  O  ' + COSTO_TALLER));
  assert.ok(textos.includes('TALLER'));
  assert.ok(taller.isMesh && !taller.children.length && !Array.isArray(taller.material));
  const mat = taller.material;
  assert.ok(mat.map?.isTexture && mat.map === mat.emissiveMap);
  assert.ok(mat.map.image.width * mat.map.image.height <= 1024 * 512);
  mat.onBeforeRender(null, { userData: { environmentDay: 1 } });
  const dia = mat.emissiveIntensity;
  mat.onBeforeRender(null, { userData: { environmentDay: 0 } });
  assert.ok(mat.emissiveIntensity > dia);
});

// Barrido del rectángulo circunscrito al modelo, incluidos ambos retrovisores.
// Su radio se refiere al eje posterior y no simula el agarre ni el acelerador.
function separado(px, pz, dx, dz, largo, ancho, obstaculo) {
  const { x, z, w, d } = obstaculo, rx = x - px, rz = z - pz;
  const a = Math.abs(dx), b = Math.abs(dz);
  return Math.max(
    Math.abs(rx) - a * largo - b * ancho - w / 2,
    Math.abs(rz) - b * largo - a * ancho - d / 2,
    Math.abs(rx * dx + rz * dz) - largo - (a * w + b * d) / 2,
    Math.abs(rx * dz - rz * dx) - ancho - (b * w + a * d) / 2
  );
}

test('la entrada por Calle 9 y la salida hacia Carrera 8 admiten sedanes, SUV y los dos taxis', () => {
  const ciudad = new Bogota();
  ciudad.map = ciudad._layout();
  const puestos = ciudad.getParkingSpots().filter(p => p.x >= 143 && p.x <= 180 && p.z >= 70 && p.z <= 127);
  const obstaculos = [
    ...GAS_OBSTACLES,
    ...ISLAS.map(x => ({ x, z: 100, w: 2.1, d: 10.6 })),
    ...puestos.map(({ x, z, rot }) => ({ x, z, w: rot ? 2.8 : 5.4, d: rot ? 5.4 : 2.8 })),
    { x: 154, z: 111.915, w: 13, d: .17 } // incluye el tirador y los alféizares
  ];
  const { x, z } = GAS_STATION;
  assert.ok(underGasCanopy(x, z));
  for (const model of ['sedanNoventero', 'sedanDeportivo', 'suv', 'citadino', 'sedanPopular']) {
    const kind = model === 'citadino' || model === 'sedanPopular' ? 'taxi' : 'carro';
    const car = new Car(new THREE.Scene(), new THREE.Vector3(), 0, { kind, model, variant: 25 });
    car.group.updateMatrixWorld(true);
    const box = new THREE.Box3();
    car.group.traverseVisible(o => { if (o.isMesh) box.union(new THREE.Box3().setFromObject(o, true)); });
    const largo = Math.max(-box.min.x, box.max.x), ancho = Math.max(-box.min.z, box.max.z);
    assert.ok(ancho * 2 > car.width);
    const radio = 4.8, eje = CAR_MODELS[model].axleR;
    let margen = Infinity;
    for (let i = -100; i <= 244; i++) {
      const a = Math.min(180, Math.max(0, i)) * Math.PI / 360;
      const dx = Math.sin(a), dz = Math.cos(a);
      const px = x + radio * (1 - dz) - eje * dx + Math.max(0, i - 180) * .1;
      const pz = 108.6 - radio * (1 - dx) - eje * dz + Math.min(0, i) * .25;
      for (const o of obstaculos) margen = Math.min(margen, separado(px, pz, dx, dz, largo, ancho, o));
    }
    // Enlaza la recta del patio con el carril de la Carrera 8 que avanza en +Z.
    for (let i = 0; i <= 180; i++) {
      const a = i * Math.PI / 360, dx = Math.cos(a), dz = Math.sin(a);
      const px = 170 - radio * (1 - dz) - eje * dx;
      const pz = 108.6 + radio * (1 - dx) - eje * dz;
      for (const o of obstaculos) margen = Math.min(margen, separado(px, pz, dx, dz, largo, ancho, o));
    }
    assert.ok(margen > 1, model + ' conserva un metro libre al girar');
    car.dispose();
  }
});
