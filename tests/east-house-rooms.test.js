import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildColonialHouse, buildEnglishHouse, planEastLots } from '../src/world/bogota/EastBuildings.js';
import { BASE_CITY_WIDTH, paintEastCity } from '../src/world/bogota/EastZones.js';
import { CITY_HEIGHT } from '../src/world/bogota/CityLayout.js';
import { Batch, createZoneMaterials } from '../src/world/bogota/ZoneGeometry.js';
import { buildRainCover } from '../src/world/RainCover.js';
import { BuildingVisibility } from '../src/world/bogota/BuildingVisibility.js';
import { CLAY_PROFILE, CLAY_ROOF, WALL_SHEET } from '../src/world/bogota/ZoneTextures.js';
import { claySlope } from '../src/world/bogota/EastRoofTiles.js';

const map = paintEastCity(Array.from({ length: CITY_HEIGHT }, () => Array(BASE_CITY_WIDTH).fill('building')));
const homes = planEastLots(map).lots.filter(lot => !lot.commercial);
const m = createZoneMaterials();
const makeHouse = lot => (lot.zone === 'colonial' ? buildColonialHouse : buildEnglishHouse)(lot, m).shell;

test('a la altura de los ojos se ve el interior sin huecos hacia el resto de la casa', () => {
  const ray = new THREE.Raycaster(), axes = new Set();
  for (const lot of homes) {
    const colonial = lot.zone === 'colonial', width = lot.spanTiles * 2;
    if (colonial && width < 4.7) continue; // En la casa angosta solo cabe la puerta.
    const shell = makeHouse(lot), front = shell.walls.get(lot.face);
    for (const group of [front, shell.base]) for (const mesh of group.children) {
      assert.ok(mesh.geometry.attributes.uv.array.every(Number.isFinite), 'coordenadas UV válidas en ' + mesh.name);
    }
    const yard = lot.depthTiles >= 4 ? 2 : 1.2;
    const plane = lot.depthTiles + (colonial ? 0 : Math.min(1, yard - .35) - yard / 2);
    const frame = new Batch().frame(lot.face, plane);
    ray.ray.direction.set(...frame.P(0, 0, -1)).sub(new THREE.Vector3(...frame.P(0, 0, 0)));
    shell.root.updateMatrixWorld(true);
    let inside = 0;
    for (let u = -width / 2 + .17; u < width / 2; u += .17) {
      ray.ray.origin.set(...frame.P(u, 1.625, 2)).add(shell.root.position);
      const [hit] = ray.intersectObject(front);
      assert.ok(hit && hit.distance < 3.13, 'la pared o el respaldo del salón cierran la vista');
      if (hit.distance > 2.35 && hit.object.material === m.detail) inside++;
    }
    assert.ok(inside, 'ventana con profundidad en ' + lot.x0 + ',' + lot.z0);
    axes.add(lot.zone + lot.face);
  }
  assert.equal(axes.size, 8);
});

test('el corte del vano conserva la escala del pañete, el atlas de noche y los lotes isométricos', () => {
  const visibility = new BuildingVisibility();
  for (const face of [0, 1, 4, 5]) {
    const lot = homes.find(l => l.face === face && l.spanTiles >= 3 && l.zone === 'colonial');
    const shell = makeHouse(lot), wall = shell.walls.get(face).children[0];
    const { uv, position } = wall.geometry.attributes;
    const frame = new Batch().frame(face);
    const axis = new THREE.Vector3(...frame.P(1, 0, 0));
    const along = i => position.getX(i) * axis.x + position.getZ(i) * axis.z;
    for (let i = 0; i < position.count; i++) {
      const x = (uv.getX(i) - uv.getX(0)) * WALL_SHEET.uMeters;
      const y = (uv.getY(i) - uv.getY(0)) * WALL_SHEET.stripMeters * WALL_SHEET.strips;
      assert.ok(Math.abs(along(i) - along(0) - x) < 1e-5);
      assert.ok(Math.abs(position.getY(i) - position.getY(0) - y) < 1e-5);
    }
    visibility.register(shell);
    visibility.register(makeHouse(homes.find(l => l.face === face && l.zone === 'ladrillo')));
  }
  const closed = visibility.buildClosedView();
  assert.ok(closed.children.some(mesh => mesh.material.emissiveMap === m.detail.emissiveMap));
  for (const mesh of closed.children) {
    assert.ok(mesh.geometry.index);
    assert.equal(mesh.material.transparent, false);
    assert.deepEqual(Object.keys(mesh.geometry.attributes).sort(), ['normal', 'position', 'uv']);
    if (mesh.material.emissiveMap) {
      assert.equal(mesh.material.emissiveMap, m.detail.emissiveMap);
      assert.equal(mesh.material.emissiveIntensity, 0);
    }
  }
  visibility.dispose();
});

test('el canto de cada teja conserva el área de la sección y da al exterior en ambas aguas', () => {
  const area = CLAY_PROFILE.slice(1).reduce((total, [x, y], i) => {
    const [prevX, prevY] = CLAY_PROFILE[i];
    return total + (x - prevX) * ((y + prevY) / 2 + .033) * CLAY_ROOF.meters;
  }, 0);
  for (const side of [-1, 1]) {
    const batch = new Batch();
    claySlope(batch.frame(4), m.clay, { left: 0, right: CLAY_ROOF.meters, n: side, y: 1, ridgeN: 0, ridgeY: 2, phase: 1 });
    const { position, normal, index } = batch.groups.get(m.clay);
    let cover = 0;
    for (let i = 0; i < index.length; i += 3) {
      if (normal[3 * index[i] + 1] > 0) continue;
      const [a, b, c] = index.slice(i, i + 3).map(id => new THREE.Vector3().fromArray(position, 3 * id));
      const signed = b.sub(a).cross(c.sub(a)).z * side / 2;
      assert.ok(signed > 0);
      cover += signed;
    }
    assert.ok(Math.abs(cover - area) < 1e-7);
    assert.equal(index.length / 3, 13 * CLAY_ROOF.columns);
  }
});

test('los toldos de los talleres dan abrigo exactamente donde se ve la lona', () => {
  const awnings = homes.filter(lot => lot.zone === 'colonial').flatMap(lot => buildColonialHouse(lot, m).awnings);
  assert.ok(awnings.length > 0);
  const cover = buildRainCover(awnings);
  for (const [front, , opposite, back] of awnings) {
    const center = front.clone().lerp(opposite, .5);
    assert.ok(Math.abs(cover.heightAt(center.x, center.z) - center.y) < .06);
    const outside = front.clone().lerp(back, -.5);
    assert.equal(cover.heightAt(outside.x, outside.z), null);
  }
  cover.dispose();
});
