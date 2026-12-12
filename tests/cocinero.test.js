import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group, Matrix4, Texture, TextureLoader, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRealisticCharacter } from '../src/character/RealisticCharacter.js';
import { Cocinero } from '../src/entities/Cocinero.js';
import { addComedorCounter } from '../src/entities/comedorMostrador.js';
import { ServicioAlmuerzo } from '../src/entities/ServicioAlmuerzo.js';

// Se ejercitan los esqueletos, la ropa y los clips del juego sin red ni GPU.
const publicDir = new URL('../public/', import.meta.url);
async function cargar(url) {
  const path = new URL(url.slice(1), publicDir);
  if (url.endsWith('.glb')) {
    const data = readFileSync(path);
    return this.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  }
  const gltf = JSON.parse(readFileSync(path));
  for (const b of gltf.buffers) {
    b.uri = 'data:application/octet-stream;base64,' + readFileSync(new URL(b.uri, path)).toString('base64');
  }
  for (const mesh of gltf.meshes) for (const part of mesh.primitives) delete part.material;
  return this.parseAsync(JSON.stringify(gltf), '');
}

async function residente(t) {
  const fetch = globalThis.fetch;
  globalThis.ProgressEvent ??= class {};
  t.mock.method(globalThis, 'fetch', (url, ...args) => url === '/models/personaje/catalogo.json'
    ? Promise.resolve(new Response(readFileSync(new URL(url.slice(1), publicDir)))) : fetch(url, ...args));
  const gltf = t.mock.method(GLTFLoader.prototype, 'loadAsync', cargar);
  const imagen = t.mock.method(TextureLoader.prototype, 'loadAsync', async () => new Texture());
  const look = { real: { sexo: 'hombre', edad: 'mayor', pelo: 'rapado', barba: 'bigote', ropa: 'camisa', calzado: 'zapatos' } };
  const fullChar = await createRealisticCharacter(look);
  const lodChar = await createRealisticCharacter(look, { lod: true });
  t.after(() => { lodChar.dispose(); fullChar.dispose(); });
  return { vecino: { fullChar, lodChar, look }, cargas: () => gltf.mock.callCount() + imagen.mock.callCount() };
}

function estado() {
  const puesto = new Group();
  addComedorCounter(puesto);
  const servicio = new ServicioAlmuerzo(puesto);
  return { active: true, open: false, near: false, distance: 3, viewer: new Vector3(.25, 1.67, 1.8),
    servicio, pose: servicio.pose };
}

const local = (puesto, hueso) => puesto.worldToLocal(hueso.getWorldPosition(new Vector3()));
function contacto(cocinero, pose) {
  const { body, group } = cocinero;
  for (const brazo of body.manos.brazos) {
    const punto = group.worldToLocal(brazo.mano.localToWorld(brazo.centro.clone()));
    const error = punto.distanceTo(pose[brazo.lado]);
    assert.ok(error < .002, brazo.lado + ' a ' + error + ' m del asa');
    const codo = local(group, brazo.abajo), muneca = local(group, brazo.mano);
    assert.ok(codo.y > 1.09);
    const antebrazo = muneca.clone().sub(codo);
    assert.ok(antebrazo.angleTo(local(group, brazo.arriba).sub(codo)) > .55, 'espacio para doblar el codo');
    assert.ok(antebrazo.angleTo(punto.sub(muneca)) < 1.01, 'flexión de la muñeca');
  }
}

// Comprueba las superficies visibles de las prendas y los dedos sobre la
// trayectoria real, también cuando el puesto está girado en el barrio.
function espacio({ group, body }, pose) {
  group.updateMatrixWorld(true);
  const punto = new Vector3(), matriz = new Matrix4();
  const inversa = group.matrixWorld.clone().invert();
  const yemas = new Map(), delta = new Vector3();
  let suela = Infinity, olla = Infinity, mesa = Infinity, bandeja = Infinity, estante = Infinity;
  body.group.traverseVisible(m => {
    if (!m.isMesh) return;
    matriz.multiplyMatrices(inversa, m.matrixWorld);
    const { index, attributes } = m.geometry;
    const visibles = index ? new Set(index.array) : Array.from({ length: attributes.position.count }, (_, i) => i);
    for (const i of visibles) {
      const { x, y, z } = m.getVertexPosition(i, punto).applyMatrix4(matriz);
      if (m.material.userData.streetSurface === 'skin' && punto.distanceToSquared(pose.right) < .09 ** 2) {
        const nombre = m.skeleton.bones[attributes.skinIndex.getX(i)].name;
        if (/RightHand\w+3$/.test(nombre)) {
          delta.subVectors(punto, pose.right);
          const radio = delta.addScaledVector(pose.grip, -delta.dot(pose.grip)).length();
          yemas.set(nombre, Math.min(yemas.get(nombre) ?? Infinity, radio));
        }
      }
      suela = Math.min(suela, y);
      estante = Math.min(estante, z);
      if (z < -.08) continue;
      mesa = Math.min(mesa, y);
      olla = Math.min(olla, Math.max(Math.hypot(x + .72, z - .34) - .323, y - 1.442));
      if (x > .08 && z > pose.left.z + .01) bandeja = Math.min(bandeja, y);
    }
  });
  assert.ok(Math.abs(suela - .15) < .012, 'suela a ' + suela);
  assert.ok(estante > -.63);
  assert.ok(olla > .01, 'borde de la olla a ' + olla);
  assert.ok(mesa > 1.02);
  assert.ok(bandeja > 1.037);
  if (body.manos.brazos[0].dedos.length) {
    assert.equal(yemas.size, 5);
    for (const [dedo, radio] of yemas) assert.ok(Math.abs(radio - .013) < .004, dedo + ' a ' + radio);
  }
}

function servir(cocinero, ctx) {
  const { pose, servicio } = ctx;
  ctx.open = true;
  ctx.active = false;
  assert.ok(servicio.serve());
  for (let i = 0; i <= 96; i++) {
    servicio.update(1 / 30, ctx);
    cocinero.update(1 / 30, ctx);
    contacto(cocinero, pose);
    if ([0, 4, 16, 44, 74, 95].includes(i)) espacio(cocinero, pose);
    if (i === 44) assert.ok(cocinero.pose.conversationEye.distanceTo(cocinero.root.localToWorld(pose.focus.clone())) < .001);
  }
  assert.ok(cocinero.pose.movement.reply.smile && cocinero.pose.speaking);
  assert.ok(cocinero.pose.conversationEye.distanceTo(cocinero.root.localToWorld(ctx.viewer.clone())) < .002);
  servicio.dispose();
}

test('Don Álvaro sirve con dos niveles de la misma ropa y no altera la partida ni el catálogo', async t => {
  const { vecino, cargas } = await residente(t);
  const puesto = new Group();
  puesto.position.set(251, .062, -183);
  puesto.rotation.y = -1.78;
  const ctx = estado(), recursos = cargas();
  const azar = t.mock.method(Math, 'random', () => .47);
  const cocinero = new Cocinero(puesto);
  const listo = cocinero.preparar([vecino]);
  assert.equal(cocinero.preparar([]), listo);
  await listo;
  const { full, lod } = cocinero;
  assert.equal(full.look.nombre, 'Don Álvaro');
  assert.equal(full.look.real.edad, 'mayor');
  assert.equal(full.look.real.barba, 'bigote');
  const bigote = c => c.group.getObjectsByProperty('isMesh', true)
    .find(m => m.material.userData.streetSurface === 'beard').geometry;
  assert.notEqual(bigote(full), bigote(vecino.fullChar));
  assert.notEqual(full.manos.cabeza, vecino.fullChar.group.getObjectByName('mixamorigHead'));
  assert.equal(vecino.look.delantal, undefined);
  const gorro = c => c.manos.cabeza.getObjectByName('Gorro de cocina');
  assert.equal(gorro(lod).geometry, gorro(full).geometry);
  for (const [cuerpo, referencia] of [[full, vecino.fullChar], [lod, vecino.lodChar]]) {
    let mallas = 0, triangulos = 0, delantal = false;
    cuerpo.group.traverse(o => {
      if (!o.isMesh) return;
      mallas++;
      triangulos += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
      assert.ok(!o.castShadow);
      if (o.material.userData.delantal === 'fritanga') delantal = true;
    });
    assert.ok(delantal);
    assert.ok(mallas <= (cuerpo === full ? 12 : 9));
    const costeBase = referencia.group.getObjectsByProperty('isMesh', true)
      .reduce((total, m) => total + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0);
    assert.ok(triangulos <= costeBase + 800);
  }
  ctx.near = true;
  for (let i = 0; i < 15; i++) cocinero.update(1 / 30, ctx);
  assert.equal(cocinero.body, full);
  assert.ok(cocinero.pose.movement.reply.smile);
  const cabeza = local(puesto, full.manos.cabeza);
  assert.ok(cabeza.y > 1.6 && cabeza.y < 1.9 && cabeza.z > -.33);
  servir(cocinero, ctx);
  ctx.open = false;
  ctx.near = false;
  const tiempo = cocinero.time;
  cocinero.update(.1, ctx);
  assert.equal(cocinero.time, tiempo);
  ctx.active = true;
  ctx.distance = 11;
  cocinero.update(.05, ctx);
  assert.equal(cocinero.body, lod);
  contacto(cocinero, ctx.pose);
  const lejos = cocinero.time;
  cocinero.update(.1, ctx);
  assert.equal(cocinero.time, lejos);
  ctx.distance = 30;
  cocinero.update(.1, ctx);
  assert.equal(cocinero.root.parent, null);
  ctx.distance = 3;
  cocinero.update(.1, ctx);
  assert.equal(cocinero.root.parent, puesto);
  assert.equal(cocinero.body, full);
  const liberado = t.mock.fn();
  vecino.fullChar.group.traverse(o => o.geometry?.addEventListener('dispose', liberado));
  cocinero.dispose();
  cocinero.dispose();
  const pendiente = new Cocinero(puesto);
  pendiente.preparar([vecino]);
  pendiente.dispose();
  await pendiente.ready;
  assert.ok(!pendiente.full && !pendiente.lod);
  assert.equal(puesto.children.length, 0);
  assert.equal(liberado.mock.callCount(), 0);
  assert.equal(cargas(), recursos);
  assert.equal(azar.mock.callCount(), 0);
});

test('sin modelos precargados el cocinero ligero también agarra ambas asas', async t => {
  const group = new Group();
  const ctx = estado();
  const azar = t.mock.method(Math, 'random', () => .41);
  const ligero = new Cocinero(group);
  await ligero.preparar([]);
  servir(ligero, ctx);
  assert.equal(ligero.body, ligero.lod);
  assert.ok(ligero.body.group.getObjectByName('Delantal'));
  assert.ok(ligero.body.manos.cabeza.getObjectByName('Gorro de cocina'));
  let triangulos = 0;
  const materiales = new Set();
  ligero.body.group.traverse(o => {
    if (!o.isMesh) return;
    materiales.add(o.material);
    triangulos += o.geometry.index.count / 3;
    assert.ok(o.geometry.attributes.color.array.every(Number.isFinite));
  });
  assert.ok(triangulos < 5000);
  assert.equal(materiales.size, 1);
  ligero.dispose();
  assert.equal(group.children.length, 0);
  assert.equal(azar.mock.callCount(), 0);
});
