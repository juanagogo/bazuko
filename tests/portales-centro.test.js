import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingVisibility, createBuildingShell } from '../src/world/bogota/BuildingVisibility.js';
import { addBuildingDetails } from '../src/world/bogota/BuildingDetails.js';
import { OFICIOS } from '../src/world/bogota/Locales.js';
import { vestirRelleno } from '../src/world/bogota/texturasAzotea.js';
import { sumarVolumen, VOLUMEN } from '../src/world/bogota/volumenFachada.js';

const caras = { 0: [1, 0], 1: [-1, 0], 4: [0, 1], 5: [0, -1] };
const material = new THREE.MeshStandardMaterial();
function solar({ face = 4, width = 4, id, estado = 'abierta', seed = 11 } = {}) {
  const opciones = { width, depth: width, height: 9, floors: 3, face, seed, residential: !id };
  const shell = createBuildingShell(new THREE.BoxGeometry(width, 9, width), Array(6).fill(material), {
    x: 12, z: 12, height: 9, facadeFace: face, interiorMaterial: material, wallInteriorMaterial: material, wallInteriorUV: [3, 3]
  });
  const wall = shell.walls.get(face), [dx, dz] = caras[face];
  const local = id && { ...OFICIOS.find(o => o.id === id), estado, conAviso: true };
  let aviso;
  if (local) {
    const ancho = Math.min(width * .85, 3.6);
    aviso = new THREE.Mesh(new THREE.PlaneGeometry(ancho, ancho / 4), material);
    aviso.rotation.y = Math.atan2(dx, dz);
    aviso.position.set(dx * (width / 2 + .06), 3.05, dz * (width / 2 + .06));
    wall.add(aviso);
  }
  addBuildingDetails({ shell, local, ...opciones });
  sumarVolumen({ shell, ...opciones });
  shell.root.updateMatrixWorld(true);
  const ver = (u, y) => {
    const x = 12 + dx * (width / 2 + 2) + dz * u, z = 12 + dz * (width / 2 + 2) - dx * u;
    return new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(-dx, 0, -dz)).intersectObject(wall, true)[0];
  };
  return { shell, wall, ver, aviso };
}

test('el aviso queda delante de su soporte y la persiana tapa la vitrina en las cuatro orientaciones', () => {
  for (const face of [0, 1, 4, 5]) {
    const opciones = { face, id: 'restaurante' };
    const { ver, aviso, shell } = solar(opciones);
    assert.equal(ver(.25, 3.05).object, aviso);
    assert.ok(Math.abs(ver(.25, 3.05).distance - 1.842) < 1e-4);
    assert.ok(ver(0, 1.63).distance > 3, 'la trastienda está detrás de ambos planos de la pared');
    for (const estado of ['cerrada', 'media']) {
      const tienda = solar({ ...opciones, estado });
      assert.ok(tienda.ver(0, 1.63).distance < 2, 'la lámina intercepta la vista');
    }
    assert.equal(new THREE.Box3().setFromObject(shell.base).max.y.toFixed(2), '0.65');
  }
});

test('las cajas de fruta quedan a distintas profundidades y el local estrecho deja sitio para atender', () => {
  const { ver, wall } = solar({ id: 'fruteria' });
  const repisas = [.815, 1.167, 1.519].map(y => ver(-.218, y));
  assert.ok(repisas.every(golpe => golpe.object.name === 'Fachada con vida'));
  assert.ok(repisas[2].distance - repisas[0].distance > .42);
  assert.ok(wall.children.find(h => h.name === 'Fachada con vida').geometry.index.count / 3 < 2400);
  const angosto = solar({ id: 'papeleria', width: 2, seed: 1 });
  assert.ok(angosto.ver(.171, 1.64).distance > 2.7);
});

test('la vivienda tiene umbral y rejas en relieve y deja libre el cristal del último piso', () => {
  const { ver, shell } = solar({ width: 8 });
  assert.ok(ver(.051, .078).distance < 1.8);
  assert.ok(ver(2.72, 1.08).distance < 1.93);
  assert.ok(9 - VOLUMEN.alero.bajoAzotea - VOLUMEN.alero.grueso > (2 + .54) * 3 + .72);
  assert.ok(!shell.root.getObjectByProperty('isLight', true));
});

test('vitrina y azotea de relleno comparten lote, conservan el acabado de cuatro bytes y reciben sombra', () => {
  const { shell } = solar({ id: 'papeleria', width: 6 });
  const visibilidad = new BuildingVisibility();
  visibilidad.register(shell);
  const relleno = createBuildingShell(new THREE.BoxGeometry(4, 6, 4), Array(6).fill(material),
    { height: 6, x: 21, z: 12, interiorMaterial: material });
  vestirRelleno({ shell: relleno, visibilidad, x: 10, z: 6, ancho: 4, fondo: 4, alto: 6, ruina: true,
    ladrillo: material, uv: { brick: [2.88, 2.88], slab: [4, 4] } });
  const lotes = visibilidad.buildClosedView().children.filter(l => l.material.name === 'Vida de fachadas y azoteas');
  assert.equal(lotes.length, 1);
  const { acabado, position } = lotes[0].geometry.attributes;
  assert.equal(acabado.count, position.count);
  assert.equal(acabado.array.byteLength, position.count * 4);
  assert.ok(acabado.normalized);
  const valores = new Set();
  for (let i = 0; i < position.count; i++) {
    const valor = acabado.array[i * 4 + 3];
    if (position.getX(i) > 18) assert.equal(valor, 128, 'la azotea no brilla');
    valores.add(valor);
  }
  assert.ok(Math.max(...valores) > 240 && Math.min(...valores) < 60, 'lámparas y metal en el mismo lote');
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  lotes[0].material.onBeforeCompile(shader);
  assert.ok(shader.uniforms.uSunField);
  assert.match(shader.vertexShader, /attribute vec4 acabado/);
});
