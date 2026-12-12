import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Bogota, SHELTER_LOCATION, SHELTER_RESPAWN } from '../src/world/districts/Bogota.js';
import { Cambuche } from '../src/entities/Cambuche.js';
import { CAMBUCHE } from '../src/data/cambuche.js';
import { streetWetness } from '../src/character/streetMaterials.js';
import { buildGroundWear } from '../src/world/bogota/GroundDressing.js';
import { EAST_SEAM } from '../src/world/bogota/EastZones.js';
import { onLakeBridge } from '../src/world/bogota/LakePark.js';
import { onCalle72Landing } from '../src/world/bogota/Calle72Landing.js';
import { buildNearGrass } from '../src/world/bogota/PradoCercano.js';
import { createUrbanTree } from '../src/world/bogota/UrbanTrees.js';
import { buildParkVegetation } from '../src/world/bogota/ParkVegetation.js';
import { addMobiliarioDenso } from '../src/world/bogota/mobiliarioDenso.js';

const city = new Bogota();
city.map = city._layout();
city._buildPark();
city._buildLakePark();
const options = {
  map: city.map.map(row => [...row.slice(0, EAST_SEAM), 'wall']),
  shelter: SHELTER_LOCATION, spawn: SHELTER_RESPAWN, benches: city.benchSpots, vendors: [],
  groundHeight: (x, z) => city.getGroundHeight(x, z), wear: buildGroundWear(city.map).image,
  windTime: { value: 3.5 },
};
const forEachPlant = (mesh, visit) => {
  const { pradoRoot: roots, pradoForm: forms } = mesh.geometry.attributes;
  for (let i = 0; i < mesh.geometry.instanceCount; i++) {
    const x = roots.getX(i), y = roots.getY(i), z = roots.getZ(i), height = roots.getW(i);
    const width = Math.hypot(forms.getX(i), forms.getY(i));
    const radius = width * .927 + height * .108 * (y > .4 ? .32 : 1) + (y > .4 ? 0 : .035);
    visit({ x, y, z, height, radius, cell: forms.getZ(i) });
  }
};

test('el césped corto deja libre el cambuche desde los cartones hasta el último objeto del patio', () => {
  const grass = buildNearGrass(options), { x, z } = SHELTER_LOCATION;
  let clearance = Infinity, flowers = 0;
  forEachPlant(grass, plant => {
    clearance = Math.min(clearance, Math.hypot(plant.x - x, plant.z - z) - plant.radius);
    if (plant.cell >= 6) flowers++;
  });
  assert.ok(clearance < 4 && flowers > 0, 'hay flores y hierba al alcance del personaje');
  const home = new Cambuche(new THREE.Scene(), new THREE.Vector3(x, .06, z)), v = new THREE.Vector3();
  const built = {};
  for (const piece of [null, ...CAMBUCHE]) {
    if (piece) built[piece.id] = true;
    home.setBuilt(built);
    home.group.updateMatrixWorld(true);
    home.group.traverseVisible(node => {
      if (!node.isMesh) return;
      const vertices = node.geometry.attributes.position;
      for (let i = 0; i < vertices.count; i++) {
        v.fromBufferAttribute(vertices, i).applyMatrix4(node.matrixWorld);
        if (v.y < .4) assert.ok(Math.hypot(v.x - x, v.z - z) < clearance, piece?.id ?? 'anillo');
      }
    });
  }
  home.dispose();
});

test('raíces y puntas respetan los senderos, la llegada de Calle 72, las bancas, la ribera y el puente', () => {
  const grass = buildNearGrass(options);
  let bank = 0;
  for (const [x, z] of [[112, 98], [78, 99], [78, 110], [23, 260], [82, 308], [107, 240], [120, 287]]) {
    grass.userData.update({ x, z }, false);
    assert.ok(grass.geometry.instanceCount > 0);
    forEachPlant(grass, p => {
      assert.ok(Math.abs(p.y - city.getGroundHeight(p.x, p.z)) < .0001);
      if (p.y < .04) bank++;
      assert.ok(p.radius < .34 && p.height < .32);
      assert.ok(!onCalle72Landing(p.x, p.z, p.radius));
      for (const b of city.benchSpots) assert.ok(Math.hypot(p.x - b.x, p.z - b.z) - p.radius > 1);
      const gx = Math.round((p.x - 4) / 6) * 6 + 4, gz = Math.round((p.z - 4) / 6) * 6 + 4;
      if ([SHELTER_RESPAWN, SHELTER_LOCATION].every(c => Math.hypot(c.x - gx, c.z - gz) > 6)) {
        assert.ok(Math.hypot(p.x - gx, p.z - gz) - p.radius > .85 * 1.15, 'aura de la bolsa en su pulso máximo');
      }
      for (const dx of [-p.radius, p.radius]) for (const dz of [-p.radius, p.radius]) {
        const a = p.x + dx, b = p.z + dz;
        assert.equal(city.getGroundTypeAt(a, b), 'grass');
        assert.equal(city.getWaterInfo(a, b), null);
        assert.equal(onLakeBridge(a, b), false);
      }
    });
  }
  assert.ok(bank > 0, 'hay hierba en la pendiente por encima de la arena');
});

test('un lote recortado comparte la luz, el viento y la humedad, y baja reduce la hierba al caminar', () => {
  const grass = buildNearGrass(options), g = grass.geometry;
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  grass.material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.pradoTime, options.windTime);
  assert.equal(shader.uniforms.pradoWet, streetWetness);
  assert.match(shader.fragmentShader, /sunFieldLit/);
  assert.match(shader.vertexShader, /press/);
  assert.ok(grass.material.alphaTest > .3 && !grass.material.transparent && !grass.castShadow);
  assert.ok(g.isInstancedBufferGeometry && grass.userData.noMerge && g.index.count === 18);
  const { pradoRoot: roots, pradoForm: forms } = g.attributes;
  const patch = () => [roots, forms].map(a => a.array.slice(0, g.instanceCount * 4));
  const start = patch(), version = roots.version;
  const original = Math.random;
  try {
    Math.random = () => { throw new Error('la hierba no gasta azar del juego'); };
    grass.userData.update({ x: 112.5, y: .13, z: 98 });
    assert.equal(roots.version, version, 'el paso solo actualiza un uniforme');
    assert.equal(shader.uniforms.pradoWalker.value.y, .13);
    grass.userData.update({ x: 52, z: 310 }, false);
    const high = g.instanceCount;
    grass.userData.update({ x: 52, z: 310 }, true);
    assert.ok(g.instanceCount > 0 && g.instanceCount < high / 2 && g.instanceCount * 6 < 7000);
    assert.ok(g.boundingSphere.radius < 8);
    grass.userData.update({ x: 100, z: 272 }, true);
    assert.equal(grass.visible, false);
    grass.userData.update({ x: 74, z: 94 });
    grass.userData.update({ x: 125, z: 310 });
    grass.userData.update(SHELTER_RESPAWN);
    assert.deepEqual(patch(), start);
  } finally { Math.random = original; }
});

test('en La Candelaria las flores van dentro de cada matera, incluso con viento', () => {
  const grass = city.nearGrass = buildNearGrass(options), boxes = [];
  const set = grass.userData.setPlanters;
  grass.userData.setPlanters = added => { boxes.push(...added); set(added); };
  const street = { chunkSize: 32, chunks: { has: () => true }, box() {}, cylinder() {}, triangle() {}, decal() {} };
  const { piezas } = addMobiliarioDenso(street, city, new Proxy({}, { get: () => [0, 0, 1, 1] }), { free: () => true, add() {} });
  const planters = piezas.filter(p => p.clase === 'matera' && p.barrio === 'candelaria');
  assert.ok(planters.length > 5);
  const colors = new Set();
  for (const p of planters) {
    const box = boxes.find(b => b.x === p.x && b.z === p.z);
    assert.ok(box);
    grass.userData.update(p, true);
    let flowers = 0;
    forEachPlant(grass, plant => {
      const x = plant.x - box.x, z = plant.z - box.z;
      if (Math.hypot(x, z) > .7) return;
      assert.ok(Math.abs(plant.y - box.y) < .0001);
      assert.ok(Math.abs(x * box.c - z * box.s) + plant.radius <= box.largo / 2);
      assert.ok(Math.abs(x * box.s + z * box.c) + plant.radius <= .17);
      if (plant.cell > 8) { colors.add(plant.cell); flowers++; }
    });
    assert.ok(flowers >= 4);
  }
  assert.equal(colors.size, 3);
});

test('la lluvia llega a hojas, sombras y arbustos sin agregar texturas a los árboles', () => {
  const tree = createUrbanTree(1, { seed: 119 });
  const wood = tree.getObjectByName('Tronco y ramas'), canopy = tree.getObjectByName('Ramillas con hojas');
  assert.equal(wood.material.bumpMap, wood.material.map);
  const park = buildParkVegetation({ clusters: [{ x: 2, y: .06, z: 2, slopeX: 0, slopeZ: 0, height: .4,
    radius: .5, sector: '0,0', kind: 'shrub', seed: 41 }] });
  const color = { ...THREE.ShaderLib.standard, uniforms: {} }, bush = { ...THREE.ShaderLib.standard, uniforms: {} };
  const depth = { ...THREE.ShaderLib.depth, uniforms: {} };
  canopy.material.onBeforeCompile(color);
  canopy.customDepthMaterial.onBeforeCompile(depth);
  park.children[0].material.onBeforeCompile(bush);
  assert.equal(color.uniforms.foliageWet, streetWetness);
  assert.equal(depth.uniforms.foliageWet, streetWetness);
  assert.equal(bush.uniforms.parkWet, streetWetness);
  for (const pass of [color, depth]) assert.match(pass.vertexShader, /transformed\.y .*foliageWet/);
  assert.match(color.fragmentShader, /roughnessFactor .*foliageWet/);
  assert.match(bush.fragmentShader, /roughnessFactor .*parkWet/);
  park.userData.dispose();
});
