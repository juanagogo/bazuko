import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildCityBackdrop } from '../src/world/bogota/CityBackdrop.js';
import { skylineLot } from '../src/world/bogota/BackdropFacades.js';
import { backdropStreetPlan } from '../src/world/bogota/BackdropStreets.js';
import { backdropCanopy, buildBackdropTerrain } from '../src/world/bogota/BackdropTerrain.js';
import { sunFieldUniforms } from '../src/world/bogota/SunFieldShader.js';

function compile(material) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.basic;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
}

test('las torres se escalonan en pisos completos y la cubierta nunca vuela fuera del cuerpo inferior', () => {
  for (const x of [-190, 120]) for (const roll of [.03, .48, .62, .95]) {
    const lot = { x, z: -243, w: 21, d: 28, h: 58, color: [.61, .555, .48] };
    const parts = skylineLot(lot, () => roll);
    assert.deepEqual(parts, skylineLot(lot, () => roll));
    let below = lot, level = -.05, floors = 0;
    for (const part of parts) {
      const [, count, base] = part.frontage;
      assert.ok(Number.isInteger(count) && count > 0);
      assert.equal(base, floors);
      assert.ok(Math.abs(part.y - level) < 1e-6);
      assert.ok(Math.abs(part.x - below.x) + part.w / 2 <= below.w / 2 + 1e-6);
      assert.ok(Math.abs(part.z - below.z) + part.d / 2 <= below.d / 2 + 1e-6);
      level += part.h;
      floors += count;
      below = part;
    }
    assert.ok(Math.abs(level - (lot.h - .05)) < 1e-6);
    assert.ok(below.d < lot.d && below.w < lot.w);
  }
});

test('los andenes de fondo siguen también las casas giradas y omiten las siluetas de torres jugables', () => {
  const body = { x: .75, z: .75, w: 12, d: 6, h: 12.8, rotation: Math.PI / 2 };
  const tower = { ...body, x: -25, closedOnly: true };
  const map = backdropStreetPlan([body, tower], 0, 0);
  const { data, width, height } = map.image;
  const read = (x, z, channel) => data[2 * ((height / 2 + z) * width + width / 2 + x) + channel];
  assert.equal(map.format, THREE.RGFormat);
  assert.equal(map.generateMipmaps, true);
  assert.ok(data.byteLength <= 1024 * 1024, 'el plano sin mipmaps cabe en un MiB');
  assert.equal(read(0, 3, 1), 51, 'el eje largo se giró a Z');
  assert.equal(read(3, 0, 1), 0);
  assert.ok(read(3, 0, 0) > 0 && read(3, 0, 0) < read(4, 0, 0));
  assert.equal(read(-17, 0, 0), 255);
  assert.equal(read(-17, 0, 1), 0);
  map.dispose();
});

test('el bosque se regenera idéntico con una muestra de un canal que filtra también a distancia', () => {
  const first = backdropCanopy(), other = backdropCanopy();
  assert.deepEqual(first.image.data, other.image.data);
  assert.ok(new Set(first.image.data).size > 100);
  assert.equal(first.image.data.byteLength, 64 * 1024);
  assert.equal(first.format, THREE.RedFormat);
  assert.equal(first.wrapS, THREE.RepeatWrapping);
  assert.equal(first.wrapT, THREE.RepeatWrapping);
  assert.equal(first.generateMipmaps, true);
  assert.equal(first.minFilter, THREE.LinearMipmapLinearFilter);
  first.dispose();
  other.dispose();
});

test('las dos líneas del teleférico dejan altura para las cabinas a lo largo de la nueva ladera', () => {
  const map = { width: 400, height: 322, corridors: [] };
  const { heightAt } = buildBackdropTerrain(map);
  const backdrop = buildCityBackdrop(map), lines = [];
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3(), size = new THREE.Vector3();
  for (const mesh of backdrop.children.filter(obj => obj.isInstancedMesh)) {
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      size.setFromMatrixScale(matrix);
      point.setFromMatrixPosition(matrix);
      if (point.x > map.width && size.x < 1 && size.y > 140) lines.push(matrix.clone());
    }
  }
  assert.equal(lines.length, 2);
  for (let i = 0; i <= 50; i++) {
    const [a, b] = lines.map(line => new THREE.Vector3(0, i / 50, 0).applyMatrix4(line));
    assert.ok(a.distanceTo(b) > 4);
    for (const p of [a, b]) {
      const ground = heightAt(p.x, p.z);
      assert.ok(ground !== null && p.y - ground > 5);
    }
  }
});

test('los árboles lejanos permanecen fuera del perímetro y de los corredores despejados', () => {
  const excluded = { x0: 46, z0: -130, x1: 122, z1: 0 };
  const corridor = { x0: 400, z0: 36, x1: 510, z1: 49, alongX: true, outward: 1 };
  const backdrop = buildCityBackdrop({ width: 400, height: 322, excluded: [excluded], corridors: [corridor] });
  const matrix = new THREE.Matrix4(), p = new THREE.Vector3();
  let crowns = 0;
  for (const mesh of backdrop.children.filter(obj => obj.isInstancedMesh)) {
    for (let i = 0; i < mesh.count; i++) {
      if (mesh.geometry.attributes.instanceFrontage.getX(i) !== 5) continue;
      mesh.getMatrixAt(i, matrix);
      p.setFromMatrixPosition(matrix);
      assert.ok(Math.max(-p.x, p.x - 400, -p.z, p.z - 322) > 30);
      for (const r of [excluded, corridor]) assert.ok(p.x < r.x0 || p.x > r.x1 || p.z < r.z0 || p.z > r.z1);
      crowns++;
    }
  }
  assert.ok(crowns > 30);
});

test('el terreno y las manzanas comparten el sol sin más pasadas, y cada material libera su textura', () => {
  const backdrop = buildCityBackdrop({ width: 400, height: 322 });
  const terrain = backdrop.getObjectByName('Suelo y cerros');
  const blocks = backdrop.children.filter(mesh => mesh.isInstancedMesh);
  assert.equal(terrain.geometry.groups.length, 2);
  assert.equal(blocks.length, 8);
  assert.equal(new Set(blocks.map(mesh => mesh.material)).size, 1);
  const profiles = new Set();
  for (const mesh of blocks) {
    const frontage = mesh.geometry.attributes.instanceFrontage;
    for (let i = 0; i < mesh.count; i++) if (frontage.getX(i) < 0) profiles.add(frontage.getX(i));
  }
  assert.equal(profiles.size, 4);
  const triangles = blocks.reduce((n, mesh) => n + mesh.count * mesh.geometry.index.count / 3, terrain.geometry.index.count / 3);
  assert.ok(triangles < 51000, `fondo sin cierres: ${triangles} triángulos`);
  for (const material of [...terrain.material, blocks[0].material]) {
    const { uniforms } = compile(material);
    assert.equal(uniforms.uSunFieldSun, sunFieldUniforms.uSunFieldSun);
    assert.equal(uniforms.uSunLitFloor, sunFieldUniforms.uSunLitFloor);
  }
  for (const [index, name] of ['uBackdropStreet', 'uBackdropCanopy'].entries()) {
    const material = terrain.material[index];
    const texture = compile(material).uniforms[name].value;
    assert.equal(compile(material).uniforms[name].value, texture);
    let released = 0;
    texture.addEventListener('dispose', () => released++);
    material.dispose();
    assert.equal(released, 1);
  }
});
