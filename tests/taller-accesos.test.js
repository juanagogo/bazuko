import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Bogota, CollisionSystem, CAR_MODELS, PRIVATE_MIX, parkedCarOffset } from './helpers/traffic-world.js';
import { spreadPickupPositions } from '../src/systems/ShelterLoot.js';

// Se evalúan todas las ubicaciones posibles antes del sorteo, también las
// que podrían tocarle a una caneca, a un grupo de motos o a una reaparición.
function dejaPaso(x, z, hx, hz, finGiro) {
  assert.ok(x + hx <= 150 || x - hx >= 158 || z + hz <= 77 || z - hz >= 89, 'Calle 9 en ' + [x, z]);
  assert.ok(x + hx <= 163 || x - hx >= 172 || z + hz <= 103 || z - hz >= finGiro, 'Carrera 8 en ' + [x, z]);
}

test('las bolsas y las canecas mantienen el reparto y despejan ambos accesos de la gasolinera', async t => {
  const city = new Bogota(), scene = new THREE.Scene();
  city.build(scene, new CollisionSystem());
  t.after(() => city.dispose(scene));
  await Promise.all(city.npcs.map(npc => npc.ready));
  const grid = city.getSpawnGrid();
  assert.equal(new Set(grid.map(p => p.x + ',' + p.z)).size, grid.length);
  for (const { x, z } of grid) dejaPaso(x, z, .5, .5, 115);
  const anterior = grid.slice();
  for (const [x, z, nuevoZ] of [[154, 88, 91], [166, 106, 103], [166, 112, 109]]) {
    const i = grid.findIndex(p => p.x === 139 && p.z === nuevoZ);
    assert.ok(i >= 0 && city.isWalkableAt(139, nuevoZ));
    assert.ok(grid.every(p => p === grid[i] || p.distanceTo(grid[i]) >= 4));
    anterior[i] = new THREE.Vector3(x, 0, z);
  }
  const reparto = lista => spreadPickupPositions(lista, city.width * 2, city.height * 2).map(p => lista.indexOf(p));
  assert.deepEqual(reparto(grid), reparto(anterior));
});

test('los parqueados dejan libre la maniobra con todos los modelos, incluidos los dos taxis', () => {
  const city = new Bogota();
  city.map = city._layout();
  const marcas = city.getParkingSpots();
  assert.ok(marcas.length > 900);
  assert.equal(new Set(marcas.map(p => p.x + ',' + p.z)).size, marcas.length);
  assert.equal(marcas.filter(p => p.x === 167.6 && p.z >= 92 && p.z <= 136).length, 23);
  const modelos = new Set([...PRIVATE_MIX.map(([id]) => id), 'citadino', 'sedanPopular']);
  for (const p of marcas) {
    for (const modelo of modelos) {
      const { W, L } = CAR_MODELS[modelo];
      const corre = parkedCarOffset(p, W);
      const ancho = W / 2 + .15; // espejos
      dejaPaso(p.x + corre.x, p.z + corre.z, p.rot ? ancho : L / 2, p.rot ? L / 2 : ancho, 119);
    }
  }
});
