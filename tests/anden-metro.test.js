import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DoubleSide, Scene, Texture, TextureLoader, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRealisticCharacter } from '../src/character/RealisticCharacter.js';
import { crearAndenMetro } from '../src/world/bogota/AndenMetro.js';
import { METRO } from '../src/world/bogota/MetroBogota.js';
import { TRANSIT_ANCHORS } from '../src/world/bogota/streetLifePlaces.js';
import { TRIP_SECONDS, rideFrame, transitPath } from '../src/core/TransitPath.js';

// Clips y piezas locales. El coste de la toma debe limitarse a instancias
// de lo que ya se cargó al entrar a Bogotá.
const publicDir = new URL('../public/', import.meta.url);
async function leerGltf(url) {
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

async function vecino(t, real) {
  const look = { real };
  const lodChar = await createRealisticCharacter(look, { lod: true });
  const fullChar = await createRealisticCharacter(look);
  t.after(() => { lodChar.dispose(); fullChar.dispose(); });
  return { look, fullChar, lodChar };
}

test('Las dos ventanas pasan frente a viajeros propios, con recursos precargados y sin tocar la partida', async t => {
  globalThis.ProgressEvent ??= class { constructor(type, data) { Object.assign(this, { type }, data); } };
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, ...args) => url === '/models/personaje/catalogo.json'
    ? Promise.resolve(new Response(readFileSync(new URL(url.slice(1), publicDir)))) : fetch(url, ...args));
  const cargas = t.mock.method(GLTFLoader.prototype, 'loadAsync', leerGltf);
  t.mock.method(TextureLoader.prototype, 'loadAsync', async () => new Texture());
  const npcs = [
    await vecino(t, { sexo: 'mujer', edad: 'adulto', pelo: 'cola', ropa: 'saco', calzado: 'descalzo' }),
    await vecino(t, { sexo: 'mujer', edad: 'adulto', pelo: 'cola', ropa: 'saco', calzado: 'tenis' }),
    await vecino(t, { sexo: 'hombre', edad: 'adulto', pelo: 'corto', barba: 'bigote', ropa: 'chaqueta', calzado: 'zapatos' })
  ];
  const game = { world: { active: { npcs } } };
  const cantidad = cargas.mock.callCount(), scene = new Scene();
  const antes = npcs.map(n => n.fullChar.motionState());
  const random = t.mock.method(Math, 'random', () => .312);
  for (const sentido of [1, -1]) {
    const norte = TRANSIT_ANCHORS.find(a => a.id === 'metro72');
    const sur = TRANSIT_ANCHORS.find(a => a.id === 'metro26');
    const ruta = sentido > 0 ? transitPath(norte, sur) : transitPath(sur, norte);
    const inicio = performance.now();
    const anden = crearAndenMetro(game, sentido);
    scene.add(anden.group);
    await anden.ready;
    t.diagnostic('Preparación en ms ' + (performance.now() - inicio).toFixed(2));
    const gente = anden.group.children.filter(c => c.name.startsWith('Viajero'));
    const sombras = anden.group.children.find(c => c.isInstancedMesh);
    const vistos = new Set(), pasos = new Map();
    assert.equal(gente.length, 14);
    assert.equal(gente.filter(g => g.position.z < 150).length, 7);
    assert.equal(gente.filter(g => g.getObjectByName('prop-celular')).length, 3);
    for (const g of gente) {
      const piezas = g.getObjectsByProperty('isSkinnedMesh', true);
      assert.ok(piezas.some(m => m.material.userData.streetSurface === 'shoes'));
    }
    const temp = new Vector3();
    let max = 0, maxPersonas = 0;
    for (let i = 0; i <= TRIP_SECONDS * 30; i++) {
      const tiempo = i / 30, camara = rideFrame(ruta, tiempo);
      anden.update(tiempo, camara.speed, i % 2, i % 3 / 2, sentido);
      let mallas = 0, personas = 0;
      anden.group.traverseVisible(o => {
        if (!o.isMesh) return;
        assert.ok(!o.castShadow);
        mallas += o.material.transparent && o.material.side === DoubleSide && !o.material.forceSinglePass ? 2 : 1;
      });
      for (const viajero of gente) {
        const { x, y, z } = viajero.position;
        const lateral = sentido * (x - METRO.x);
        assert.ok(lateral >= 4.95 && lateral < 6.84);
        assert.equal(y, METRO.trackHeight + .77);
        assert.ok(z >= 58 && z < 112.4 || z > 188.7 && z < 190.5 || z > 195.6 && z < 219);
        if (!viajero.visible) continue;
        assert.ok(Math.abs(z - camara.z) < 5.25);
        const primeraVez = !vistos.has(viajero);
        vistos.add(viajero);
        personas++;
        const cabeza = viajero.getObjectByName('mixamorigHead');
        cabeza.getWorldPosition(temp);
        assert.ok(temp.y > y + .95 && temp.y < y + 2, 'altura de la cabeza ' + (temp.y - y));
        if (viajero.getObjectByName('prop-bolsa') || viajero.getObjectByName('prop-maletin')) {
          if (!primeraVez) assert.ok((z - pasos.get(viajero)) * sentido < 0);
          pasos.set(viajero, z);
        }
      }
      assert.ok(sombras.count >= 2 * personas && sombras.count <= 3 * personas, 'sombra corporal y suela de apoyo');
      max = Math.max(mallas, max);
      maxPersonas = Math.max(personas, maxPersonas);
    }
    t.diagnostic('Pico de mallas ' + max + ' con ' + maxPersonas + ' viajeros');
    assert.ok(max <= 35);
    assert.equal(vistos.size, gente.length);
    assert.equal(pasos.size, 2);
    anden.dispose();
    anden.dispose();
    assert.equal(scene.children.length, 0);
    assert.equal(anden.group.children.length, 0);
    const interrumpido = crearAndenMetro(game, sentido);
    interrumpido.dispose();
    await interrumpido.ready;
    assert.equal(interrumpido.group.children.length, 0);
  }
  assert.equal(cargas.mock.callCount(), cantidad);
  assert.equal(random.mock.callCount(), 0);
  assert.deepEqual(npcs.map(n => n.fullChar.motionState()), antes);
});

test('Si no se cargaron los vecinos, el andén conserva la señalización y el mobiliario', async t => {
  const carga = t.mock.method(GLTFLoader.prototype, 'loadAsync');
  const anden = crearAndenMetro({ world: { active: {} } }, -1);
  await anden.ready;
  anden.update(1.91, 11.6, .3, .7);
  assert.equal(carga.mock.callCount(), 0);
  assert.equal(anden.group.getObjectByName('Mobiliario del andén').children.length, 3);
  anden.dispose();
});
