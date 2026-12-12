import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { armarCarpaComedor } from '../src/entities/comedorCarpa.js';
import { addComedorCounter } from '../src/entities/comedorMostrador.js';

const v = (...xyz) => new THREE.Vector3(...xyz);
const cerca = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} difiere de ${b}`);
const carpa = new THREE.Group();
armarCarpaComedor(carpa, () => {});
carpa.updateMatrixWorld(true);
const piezas = carpa.getObjectsByProperty('isMesh', true);

function ver(desde, hasta, objeto = carpa) {
  const rumbo = hasta.clone().sub(desde);
  const distancia = rumbo.length();
  const rayo = new THREE.Raycaster(desde, rumbo.normalize(), 0, distancia + .0001);
  return rayo.intersectObject(objeto)[0];
}

test('el zócalo precede al mesón y el exterior conserva la secuencia de azar de la ciudad', t => {
  const grupo = new THREE.Group();
  const marcador = {};
  const original = Math.random;
  let tiradas = 0, llamadas = 0;
  t.mock.method(Math, 'random', () => { tiradas++; return original(); });
  const resultado = armarCarpaComedor(grupo, contenedor => {
    assert.equal(contenedor, grupo);
    assert.equal(++llamadas, 1);
    assert.equal(tiradas, 12);
    assert.equal(grupo.children.length, 1);
    assert.equal(grupo.children[0].name, 'Zócalo del comedor');
    return marcador;
  });
  assert.equal(resultado, marcador);
  assert.equal(tiradas, 188);
  tiradas = 0;
  const completo = new THREE.Group();
  armarCarpaComedor(completo, addComedorCounter);
  assert.equal(tiradas, 420);
  assert.equal(completo.getObjectsByProperty('isMesh', true).length, 33);
});

test('catorce mallas opacas como máximo, sin geometría inválida ni llamadas por submaterial', () => {
  let triangulos = 0;
  assert.ok(piezas.length <= 14);
  for (const { geometry, material, name } of piezas) {
    assert.ok(material.isMaterial && !material.transparent, name);
    for (const atributo of Object.values(geometry.attributes)) {
      assert.ok(atributo.array.every(Number.isFinite), name);
    }
    const p = geometry.attributes.position, indices = geometry.index.array;
    const a = v(), b = v(), c = v();
    for (let i = 0; i < indices.length; i += 3) {
      a.fromBufferAttribute(p, indices[i]);
      b.fromBufferAttribute(p, indices[i + 1]);
      c.fromBufferAttribute(p, indices[i + 2]);
      assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20, name);
    }
    triangulos += indices.length / 3;
  }
  assert.ok(triangulos < 6000, `${triangulos} triángulos`);
});

test('las patas y tensores quedan en la huella original y el cocinero apoya a 15 cm', () => {
  const caja = new THREE.Box3().setFromObject(carpa, true);
  cerca(caja.min.x, -1.6);
  cerca(caja.max.x, 1.6);
  cerca(caja.min.z, -1.1);
  cerca(caja.max.z, 1.1);
  cerca(caja.min.y, 0);
  const patas = piezas.filter(o => o.name === 'Poste del comedor');
  assert.equal(patas.length, 4);
  for (const pata of patas) cerca(new THREE.Box3().setFromObject(pata, true).min.y, .15);
  for (const x of [-.31, -.14, .03]) for (const z of [-.58, -.37, -.1]) {
    const piso = ver(v(x, 2, z), v(x, 0, z));
    assert.equal(piso.object.name, 'Zócalo del comedor');
    cerca(piso.point.y, .15);
  }
});

test('no hay piezas de la carpa dentro del espacio del menaje ni del cocinero', () => {
  const interior = new THREE.Box3(v(-1.32, .151, -.9), v(1.32, 1.99, .707));
  const triangulo = new THREE.Triangle();
  for (const parte of piezas) {
    const { attributes, index } = parte.geometry;
    for (let i = 0; i < index.count; i += 3) {
      triangulo.setFromAttributeAndIndices(attributes.position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
      for (const p of [triangulo.a, triangulo.b, triangulo.c]) p.applyMatrix4(parte.matrixWorld);
      assert.ok(!interior.intersectsTriangle(triangulo), parte.name);
    }
  }
  for (const ojo of [v(-1, 1.55, 1.65), v(0, 1.55, 1.65), v(1, 1.55, 1.65), v(-2, 2.46, 6), v(2, 2.46, 6)]) {
    for (const y of [1.48, 1.77, 1.99]) assert.equal(ver(ojo, v(-.14, y, -.08)), undefined);
    for (const x of [-.72, .61]) assert.equal(ver(ojo, v(x, 1.15, .41)), undefined);
  }
  const perfil = v(-1.69, 1.95, 1.29);
  for (const objetivo of [v(-.14, 1.755, -.21), v(-.14, 1.41, -.15), v(-.72, 1.44, .34), v(-.42, 1.49, .38)]) {
    assert.equal(ver(perfil, objetivo), undefined, 'el menú del día deja ver la cara y el cucharón al entrar por la izquierda');
  }
});

test('las ocho franjas de la cubierta continúan en el faldón y la caída mira a la calle', () => {
  const lona = carpa.getObjectByName('Lona a rayas');
  assert.equal(lona.material.side, THREE.DoubleSide);
  assert.ok(lona.material.map.isDataTexture);
  for (let i = 0; i < 8; i++) {
    const x = (i - 3.5) * 3.15 / 8;
    const fondo = ver(v(x, 3, -.94), v(x, 2, -.94), lona);
    const frente = ver(v(x, 3, .91), v(x, 2, .91), lona);
    const faldon = ver(v(x, 2.31, 1.5), v(x, 2.31, .74), lona);
    assert.ok(fondo.point.y - frente.point.y > .2);
    for (const toque of [fondo, frente, faldon]) {
      const color = new THREE.Color().fromBufferAttribute(lona.geometry.attributes.color, toque.face.a);
      assert.ok(color.r > color.b * 6);
      assert.equal(color.g > color.r / 2, i % 2 === 1);
    }
  }
});

test('se conservan el texto institucional y su lectura frontal desde la llegada del GPS', t => {
  const documento = globalThis.document;
  t.after(() => {
    if (documento === undefined) delete globalThis.document;
    else globalThis.document = documento;
  });
  const textos = [], brillo = [];
  const ctx = {
    fillRect() {}, strokeRect() {}, fillText(texto) { textos.push(texto); },
    createLinearGradient() { return { addColorStop: posicion => brillo.push(posicion) }; }
  };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const grupo = new THREE.Group();
  armarCarpaComedor(grupo, () => {});
  grupo.updateMatrixWorld(true);
  assert.deepEqual(textos, ['HOY', 'Sancocho', 'COMEDOR COMUNITARIO', 'ALCALDÍA MAYOR - INTEGRACIÓN SOCIAL']);
  assert.equal(brillo[0], 0);
  assert.equal(brillo.at(-1), 1);
  const letrero = grupo.getObjectByName('Letrero del Comedor Comunitario');
  assert.ok(letrero.material.map.isCanvasTexture);
  for (const ojo of [v(0, 1.55, 1.65), v(-2, 1.6, 7), v(2, 1.6, 7)]) {
    for (const x of [-1.26, 0, 1.26]) for (const y of [-.224, .075]) {
      const visto = ver(ojo, letrero.position.clone().add(v(x, y, 0)), grupo);
      assert.equal(visto?.object.name, letrero.name);
    }
    assert.equal(ver(ojo, v(-1.304, 1.29, .883), grupo)?.object.name, 'Menú del día');
  }
});

test('una única luz de trabajo bajo el tubo, sin sombras dinámicas ni alcance de farola', () => {
  const luces = carpa.getObjectsByProperty('isLight', true);
  assert.equal(luces.length, 1);
  const [luz] = luces;
  assert.ok(luz.isPointLight && !luz.castShadow);
  assert.ok(luz.intensity > 0 && luz.intensity < 2.8);
  assert.ok(luz.distance > 1 && luz.distance < 4);
  const tubo = carpa.getObjectByName('Tubo del mesón');
  assert.ok(tubo.material.isMeshBasicMaterial);
  const centro = new THREE.Box3().setFromObject(tubo, true).getCenter(v());
  assert.ok(luz.position.y < centro.y && luz.position.distanceTo(centro) < .2);
  assert.equal(ver(v(0, 1.55, 1.65), centro)?.object.name, tubo.name);
});
