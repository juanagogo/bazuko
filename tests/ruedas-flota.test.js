import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { CAR_MODELS } from '../src/world/bogota/carModels.js';
import { ATLAS_HEIGHT, ATLAS_SIZE, RECT } from '../src/world/bogota/carAtlas.js';
import { getCarBody, getCarGeometry } from '../src/world/bogota/VehicleBody.js';
import { Batch, addWheelWells } from '../src/world/bogota/carParts.js';

test('las caras exteriores de los radios, el barril y los neumáticos se ven por el lado de sus normales', () => {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const id of Object.keys(CAR_MODELS)) {
    const { wheelLeft, wheelRight } = getCarGeometry(id);
    for (const wheel of [wheelLeft, wheelRight]) {
      const { position, normal } = wheel.attributes, index = wheel.index;
      for (let i = 0; i < index.count; i += 3) {
        const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2);
        a.fromBufferAttribute(position, ia);
        b.fromBufferAttribute(position, ib).sub(a);
        c.fromBufferAttribute(position, ic).sub(a);
        n.fromBufferAttribute(normal, ia).add(a.fromBufferAttribute(normal, ib)).add(a.fromBufferAttribute(normal, ic));
        assert.ok(b.cross(c).dot(n) >= -1e-8, `${id}, cara ${i / 3}`);
      }
    }
    const [x, y, w, h] = RECT.tire, rubberUV = new Set();
    for (let i = 0; i < wheelRight.attributes.uv.count; i++) {
      const mask = wheelRight.attributes.color.getW(i);
      if (mask > -1 || mask < -2.01) continue;
      const u = wheelRight.attributes.uv.getX(i), v = wheelRight.attributes.uv.getY(i);
      assert.equal(wheelLeft.attributes.uv.getX(i), u);
      assert.equal(wheelLeft.attributes.uv.getY(i), v);
      assert.ok(u * ATLAS_SIZE > x && u * ATLAS_SIZE < x + w);
      assert.ok((1 - v) * ATLAS_HEIGHT > y && (1 - v) * ATLAS_HEIGHT < y + h);
      rubberUV.add(`${u},${v}`);
    }
    assert.ok(rubberUV.size >= 10, `${id}: el flanco y la banda recorren la textura`);
  }
});

test('se ve el freno entre las pestañas del citadino y en cada bifurcación de las tapas del sedán', () => {
  for (const [id, count, sample, offset, start] of [
    ['citadino', 8, .69, Math.PI / 8, 0], ['sedanPopular', 7, .84, .13, Math.PI / 2],
  ]) {
    const { spec, wheelLeft, wheelRight } = getCarGeometry(id), r = spec.r * (spec.wheel.rimRatio ?? .66) * sample;
    for (const [geometry, side] of [[wheelLeft, -1], [wheelRight, 1]]) {
      const mesh = new THREE.Mesh(geometry), ray = new THREE.Raycaster();
      const depth = angle => {
        ray.set(new THREE.Vector3(r * Math.cos(angle), r * Math.sin(angle), side), new THREE.Vector3(0, 0, -side));
        const hit = ray.intersectObject(mesh)[0];
        assert.ok(hit, id);
        return side * hit.point.z;
      };
      for (let i = 0; i < count; i++) {
        const a = start + i * Math.PI * 2 / count;
        assert.ok(Math.min(depth(a - offset), depth(a + offset)) - depth(a) > .012, `${id}, abertura ${i}`);
      }
      mesh.material.dispose();
    }
  }
});

test('el forro cierra detrás de todo el arco, también entre los vértices de la chapa', () => {
  for (const id of ['citadino', 'sedanPopular', 'pickup', 'suv']) {
    const body = getCarBody(id), { axleF, axleR, archY, archR } = body.spec, batch = new Batch();
    addWheelWells(batch, body);
    const mesh = new THREE.Mesh(batch.toGeometry('Forro')), ray = new THREE.Raycaster();
    for (const axle of [axleF, axleR]) for (const side of [-1, 1]) for (let i = 1; i < 24; i++) {
      const a = i * Math.PI / 24, radius = archR - .001;
      ray.set(new THREE.Vector3(axle + Math.cos(a) * radius, archY + Math.sin(a) * radius, side * 2), new THREE.Vector3(0, 0, -side));
      const hit = ray.intersectObject(mesh)[0];
      assert.ok(hit && hit.point.z * side > 0, `${id}, lado ${side}, arco ${i}/24`);
    }
    mesh.geometry.dispose(); mesh.material.dispose();
  }
});
