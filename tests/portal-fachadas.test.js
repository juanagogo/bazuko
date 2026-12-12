import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Bogota } from '../src/world/districts/Bogota.js';
import { TERMINAL } from '../src/world/bogota/TransitTerminal.js';
import { buildCityBackdrop } from '../src/world/bogota/CityBackdrop.js';
import { lotesDelPortal, fachadaPortal } from '../src/world/bogota/BarrioPortal.js';

const reserve = { x0: 22, x1: 128, z0: -106, z1: 3 };
// Huellas y alturas de Bogota._buildBorder antes de vestir el fondo.
const ring = [
  [29.5, -95, 15, 22, 17], [27.5, -69, 11, 18, 16], [26.5, -42, 9, 20, 11], [26.5, -19, 9, 18, 26],
  [120.5, -97, 15, 18, 17], [120.5, -74, 15, 16, 16], [120.5, -50, 15, 16, 11],
  [123.5, -25, 9, 22, 26], [120.5, -5, 15, 10, 21],
  [47, -98.5, 18, 15, 17], [72, -101.5, 24, 9, 16], [98, -100.5, 16, 11, 11]
].map(([x, z, w, d, h]) => ({ x, z, w, d, h, color: [.54, .34, .26] }));
const eps = .0001;
const bounds = ({ x, z, w, d }) => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
const inside = (p, b) => p.x0 >= b.x0 - eps && p.z0 >= b.z0 - eps && p.x1 <= b.x1 + eps && p.z1 <= b.z1 + eps;
const overlap = (a, b) => a.x0 + eps < b.x1 && b.x0 + eps < a.x1 && a.z0 + eps < b.z1 && b.z0 + eps < a.z1;

test('el Portal real conserva las calles y las dos salidas, sin solapes ni piezas fuera del predio', () => {
  const city = new Bogota();
  city.group = new THREE.Group();
  city.zoneMaterials = { detail: new THREE.MeshBasicMaterial() };
  city._buildBorder(city._layout());
  const lots = [...lotesDelPortal([...ring, ...city.edge.blocks], [reserve]).values()];
  assert.equal(lots.length, 16);
  for (const [i, lot] of lots.entries()) {
    assert.ok(!overlap(bounds(lot), TERMINAL));
    assert.ok(!lots.slice(0, i).some(other => overlap(bounds(lot), bounds(other))));
  }
  const sectors = city.cerros.children.filter(obj => obj.isInstancedMesh);
  assert.equal(sectors.length, 9);
  assert.equal(city.cerros.userData.blockCount, sectors.reduce((sum, mesh) => sum + mesh.count, 0));
  assert.equal(new Set(sectors.map(mesh => mesh.material)).size, 1);
  const matrix = new THREE.Matrix4(), bodies = [], occupied = new Set(), types = new Set();
  const assignment = new Map(), pieces = [];
  let count = 0;
  for (const mesh of sectors) {
    const profile = mesh.geometry.attributes.instanceFrontage;
    for (let i = 0; i < mesh.count; i++) {
      const type = profile.getX(i);
      if (type > -6) continue;
      count++;
      types.add(type);
      mesh.getMatrixAt(i, matrix);
      const { min, max } = new THREE.Box3(new THREE.Vector3(-.5, 0, -.5), new THREE.Vector3(.5, 1, .5)).applyMatrix4(matrix);
      const box = { x0: min.x, x1: max.x, z0: min.z, z1: max.z };
      const lot = lots.find(l => inside(box, bounds(l)));
      assert.ok(lot, 'aleros y balcones se mantienen dentro de la huella');
      if (!assignment.has(lot)) assignment.set(lot, mesh);
      assert.equal(assignment.get(lot), mesh, 'los balcones y las viseras siguen al sector de su edificio');
      pieces.push({ mesh, bounds: new THREE.Box3(min, max) });
      assert.ok(min.y >= -.05 - eps && max.y <= lot.h + 2.91);
      if (type <= -10) continue;
      occupied.add(lot);
      const pitch = (max.y - min.y - .28) / profile.getY(i);
      assert.ok(pitch > 2.8 && pitch < 3.65);
      assert.ok(Math.abs(min.y + .05) < eps && max.y <= lot.h);
      assert.ok(!bodies.some(other => overlap(box, other)));
      bodies.push(box);
    }
  }
  assert.equal(occupied.size, 16);
  assert.deepEqual(types, new Set([-6, -7, -8, -9, -10, -11, -12, -13]));
  assert.ok(count < 360, 'las fachadas reutilizan la caja de diez triángulos');

  const terrain = city.cerros.getObjectByName('Suelo y cerros');
  const camera = new THREE.PerspectiveCamera(55, 1.6, .1, 180);
  const frustum = new THREE.Frustum();
  let hidden = false;
  for (const [x, y, z] of [[88, 1.7, -29], [61, 1.65, -3], [240, 14, 63], [305, 37, 200]]) {
    camera.position.set(x, y, z);
    for (let i = 0; i < 60; i++) {
      const angle = i * Math.PI / 30;
      camera.lookAt(x + 43 * Math.cos(angle), 1.65, z + 43 * Math.sin(angle));
      camera.updateMatrixWorld();
      terrain.onBeforeRender(null, null, camera);
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const piece of pieces) if (!piece.mesh.visible) {
        hidden = true;
        assert.ok(!frustum.intersectsBox(piece.bounds), 'ningún detalle visible se oculta al girar');
      }
    }
  }
  assert.ok(hidden, 'el giro llegó a ocultar el sector');
});

test('sólo se visten los predios del Portal, sin consumir azar ni variar altura con el orden de las instancias', () => {
  const extra = [{ ...ring[0], closedOnly: true }, { ...ring[0], y: 4 }, { ...ring[0], x: 12 }];
  const all = [...ring, ...extra];
  assert.equal(lotesDelPortal(all, []).size, 0);
  const lots = lotesDelPortal(all, [reserve]);
  const reversed = lotesDelPortal(all.toReversed(), [reserve]);
  assert.equal(lots.size, ring.length);
  for (const lot of ring) {
    const attic = 2.539;
    const parts = fachadaPortal({ ...lots.get(lot), attic });
    assert.deepEqual(parts, fachadaPortal({ ...reversed.get(lot), attic }));
    assert.ok(Math.abs(Math.max(...parts.map(p => p.h + p.y)) - lot.h - attic + .05) < eps);
    assert.ok(parts.every(p => p.h > 0 && p.w > 0 && p.d > 0));
  }
  const random = Math.random;
  const options = { width: 400, height: 322, blocks: ring, excluded: [reserve] };
  let draws = 0, dressed;
  try {
    Math.random = () => { draws++; return random(); };
    dressed = buildCityBackdrop(options);
  } finally {
    Math.random = random;
  }
  assert.equal(draws, 56);

  // Un giro explícito reserva cada caja tal cual. La distancia a la acera y la
  // altura de la sombra se deben conservar en ambos canales, incluso en las esquinas.
  const plain = buildCityBackdrop({ ...options, blocks: ring.map(b => ({ ...b, rotation: 0 })) });
  const street = backdrop => {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.basic;
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    backdrop.getObjectByName('Suelo y cerros').material[0].onBeforeCompile(shader);
    return shader.uniforms.uBackdropStreet.value.image.data;
  };
  assert.deepEqual(street(dressed), street(plain));
  assert.deepEqual(dressed.userData.peak, plain.userData.peak);
  assert.deepEqual(dressed.userData.figurePeak, plain.userData.figurePeak);
});
