import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BackSide, Raycaster, Vector3 } from 'three';
import { GotasCabina } from '../src/world/bogota/GotasCabina.js';
import { CAR_MODELS } from '../src/world/bogota/carModels.js';
import { makeVehicle } from '../src/world/bogota/vehicles.js';

const modelos = Object.keys(CAR_MODELS);
function juegoConLluvia(t, model = 'sedanPopular', parked = false) {
  const tipo = model === 'buseta' ? 'buseta' : model === 'todoterrenoPatrulla' ? 'police' : 'carro';
  const vehicle = makeVehicle(tipo, 2, { beams: false, model, parked });
  const gotas = new GotasCabina();
  t.after(() => { gotas.dispose(); vehicle.dispose(); });
  return {
    gotas, cameraRig: { mode: 'driver', _driver: { rear: false } },
    carjack: { driving: true, speed: 0, car: { vehicle, _wiperPhase: 0 } },
    weather: { isRaining: true, rainIntensity: .72, wind: { x: 0, y: 0 } },
    world: { active: {} },
  };
}

function mismoVidrio(s) {
  const { position } = s.soporte.geometry.attributes, copia = s.malla.geometry.attributes.position;
  assert.notEqual(position, copia);
  s.vidrio.vertices.forEach((i, j) => {
    assert.equal(copia.getX(j), position.getX(i));
    assert.equal(copia.getY(j), position.getY(i));
    assert.equal(copia.getZ(j), position.getZ(i));
  });
}

test('una sola malla con los triángulos delanteros de cada vidrio, visible desde los ojos', t => {
  for (const id of modelos) {
    const j = juegoConLluvia(t, id), v = j.carjack.car.vehicle;
    const original = v.glassMesh.geometry, hijos = v.glassMesh.children.length;
    j.gotas.update(0, j);
    const s = j.gotas.actual;
    assert.ok(s, id);
    assert.equal(v.glassMesh.geometry, original);
    assert.equal(v.glassMesh.children.length, hijos + 1);
    const { geometry, material } = s.malla;
    assert.equal(material.depthWrite, false);
    assert.equal(material.side, BackSide);
    assert.ok(s.datos.byteLength <= 600 * 1024);
    assert.ok(geometry.attributes.lamina.array.every(x => x >= -1e-6 && x <= 1 + 1e-6));
    mismoVidrio(s);
    const indices = Array.from(original.index.array).filter(i => original.attributes.uv.getX(i) >= 1);
    assert.deepEqual(Array.from(geometry.index.array, i => s.vidrio.vertices[i]), indices, id);
    const { driver: d } = CAR_MODELS[id];
    const ojos = new Vector3(d.x + .12, d.h - .15, d.z);
    const rayo = new Raycaster(ojos, new Vector3(1, 0, 0));
    assert.equal(rayo.intersectObject(s.malla, false).length, 1, id);
    rayo.ray.direction.x = -1;
    assert.equal(rayo.intersectObject(s.malla, false).length, 0, id);
  }
});

function vaciar(j) {
  j.weather.isRaining = false;
  for (const g of j.gotas.actual.gotas) g.vida = 0;
  for (const r of j.gotas.actual.rastros) r.vida = 0;
}

// Proyectar un punto de la goma realmente dibujada a mitad de recorrido,
// independientemente de la prueba de radio y ángulo de GotasCabina.
function enBrazo(s, pivote, fraccion, g) {
  const { restAngle, sweepAngle } = pivote.userData;
  const { max } = pivote.children[0].geometry.boundingBox;
  const punto = new Vector3(0, max.y * fraccion, max.z);
  punto.applyAxisAngle(new Vector3(0, 0, 1), restAngle + sweepAngle * .5).applyMatrix4(pivote.parent.matrix);
  const { dx, dy, x0, y0 } = s.vidrio;
  Object.assign(g, { x: punto.z - x0, y: punto.x * dx + punto.y * dy - y0, r: .0017, vida: 1 });
}

test('cada plumilla barre solo su arco entre dos cuadros, deja seco el surco y respeta el pie del brazo', t => {
  for (const id of modelos) {
    const j = juegoConLluvia(t, id);
    j.gotas.update(0, j);
    vaciar(j);
    const s = j.gotas.actual, { wipers } = j.carjack.car.vehicle;
    for (let k = 0; k < 2; k++) {
      enBrazo(s, wipers[k], .78, s.gotas[k]);
      enBrazo(s, wipers[k], .62, s.rastros[k]);
      enBrazo(s, wipers[k], .1, s.gotas[k + 2]);
    }
    const presencia = () => s.gotas.slice(0, 4).map(g => g.vida > 0);
    j.gotas.update(.1, j);
    assert.deepEqual(presencia(), [true, true, true, true], id);
    wipers[0].rotation.z += wipers[0].userData.sweepAngle;
    j.gotas.update(.1, j);
    assert.deepEqual(presencia(), [false, true, true, true], id);
    assert.equal(s.rastros[0].vida, 0);
    assert.ok(s.rastros[1].vida > 0);
    wipers[1].rotation.z += wipers[1].userData.sweepAngle;
    j.gotas.update(.1, j);
    assert.deepEqual(presencia(), [false, false, true, true], id);
    assert.equal(s.rastros[1].vida, 0);
    enBrazo(s, wipers[0], .65, s.gotas[0]);
    wipers[0].rotation.z = wipers[0].userData.restAngle;
    j.gotas.update(.1, j);
    assert.equal(s.gotas[0].vida, 0, id);
  }
});

test('la gravedad baja las gotas grandes, el viento tuerce el hilo y las pequeñas quedan adheridas', t => {
  const j = juegoConLluvia(t);
  j.gotas.update(0, j);
  vaciar(j);
  const { gotas, rastros, vidrio } = j.gotas.actual;
  const x = vidrio.ancho * .53, y = vidrio.largo * .78;
  const avance = (viento, velocidad) => {
    Object.assign(gotas[0], { x, y, r: .0045, vida: 1 });
    Object.assign(gotas[1], { x, y: y / 2, r: .0012, vida: 1 });
    j.weather.wind.y = viento;
    j.carjack.speed = velocidad;
    j.gotas.update(.1, j);
    assert.equal(gotas[1].x, x);
    assert.equal(gotas[1].y, y / 2);
    return { ...gotas[0] };
  };
  const der = avance(6, 0), izq = avance(-6, 0), andando = avance(0, 18);
  assert.ok(der.y < y && izq.y < y);
  assert.ok(der.x > x && izq.x < x);
  assert.ok(andando.y > der.y);
  assert.ok(rastros.some(r => r.vida > 0 && r.y > der.y && r.r < der.r));
});

test('el sensor sigue el vidrio de la carrocería y el agua escurre sin renovarse bajo una cubierta', t => {
  const j = juegoConLluvia(t, 'buseta'), v = j.carjack.car.vehicle;
  v.group.position.set(13, 1, -8);
  v.group.rotation.y = Math.PI / 2;
  v.bodyVisual.rotation.z = .12;
  let techo = 7;
  const punto = new Vector3();
  j.world.active.rainCover = { heightAt(x, z) { punto.set(x, 0, z); return techo; } };
  j.gotas.update(0, j);
  const s = j.gotas.actual, esperado = s.vidrio.centro.clone().applyMatrix4(v.glassMesh.matrixWorld);
  assert.ok(Math.abs(punto.x - esperado.x) < 1e-6);
  assert.ok(Math.abs(punto.z - esperado.z) < 1e-6);
  assert.ok(Math.abs(punto.z - v.group.position.z) > 3);
  assert.equal(s.malla.visible, false);
  assert.equal(s.siguiente, 0);
  j.gotas.update(0, j);
  assert.equal(s.malla.visible, false);
  techo = .6;
  for (let i = 0; i < 18; i++) j.gotas.update(.05, j);
  const n = s.siguiente;
  assert.ok(n > 0 && s.malla.visible);
  techo = 7;
  for (let i = 0; i < 40; i++) j.gotas.update(.1, j);
  assert.equal(s.siguiente, n);
  assert.equal(s.malla.visible, false);
  assert.ok(s.gotas.every(g => g.vida <= 0), 'el vidrio seco no vuelve a mostrar gotas antiguas al salir del puente');
  assert.ok(s.rastros.every(r => r.vida <= 0));
  techo = null;
  j.gotas.update(.1, j);
  assert.ok(s.malla.visible && s.siguiente > n);
  j.weather.isRaining = false;
  for (let i = 0; i < 40; i++) j.gotas.update(.1, j);
  assert.equal(j.gotas.actual, null);
  assert.equal(s.malla.parent, null);
});

test('no gasta el azar del juego, respeta la pausa y reutiliza las gotas, la geometría y el mapa', t => {
  const j = juegoConLluvia(t), { car } = j.carjack;
  const random = Math.random;
  let consumidos = 0;
  Math.random = () => { consumidos++; return .5; };
  try {
    j.gotas.update(0, j);
    const { malla, gotas, datos, rastros } = j.gotas.actual;
    const { geometry, material } = malla, mapa = material.uniforms.agua.value;
    const inicial = datos.slice(), version = mapa.version;
    j.gotas.update(0, j);
    assert.equal(mapa.version, version);
    assert.deepEqual(inicial, datos);
    j.weather.rainIntensity = 1;
    j.carjack.speed = 23;
    for (let i = 0; i < 420; i++) {
      car._wiperPhase = (i / (120 * 1.15)) % 1;
      for (const p of car.vehicle.wipers) {
        p.rotation.z = p.userData.restAngle + p.userData.sweepAngle * (.5 - .5 * Math.cos(car._wiperPhase * Math.PI * 2));
      }
      j.gotas.update(1 / 120, j);
    }
    assert.notDeepEqual(datos, inicial);
    assert.equal(mapa.version - version, 210, 'a 120 Hz hay dos cuadros por subida');
    assert.equal(j.gotas.actual.malla.geometry, geometry);
    assert.equal(j.gotas.actual.malla.material, material);
    assert.equal(j.gotas.actual.gotas, gotas);
    assert.equal(j.gotas.actual.rastros, rastros);
    assert.equal(mapa.image.data, datos);
    const mojado = datos.reduce((a, b) => a + (b > 5), 0) / datos.length;
    assert.ok(mojado > .003 && mojado < .075, 'sigue despejado el camino');
    j.gotas.dispose();
    assert.equal(consumidos, 0);
  } finally {
    Math.random = random;
  }
});

test('se omiten parqueados, vehículos sin panorámico o plumillas, fotos y transiciones', t => {
  const j = juegoConLluvia(t, 'citadino', true), v = j.carjack.car.vehicle;
  const ausente = () => { j.gotas.update(.05, j); assert.equal(j.gotas.actual, null); };
  ausente();
  v.separarRuedas(true);
  const original = v.glassMesh.geometry;
  v.glassMesh.geometry = v.trimMesh.geometry;
  ausente();
  v.glassMesh.geometry = original;
  j.carjack.transition = {};
  ausente();
  j.carjack.transition = null;
  j.photoMode = { active: true };
  ausente();
  j.photoMode.active = false;
  j.weather.isRaining = false;
  ausente();
  j.weather.isRaining = true;
  j.gotas.update(.05, j);
  assert.ok(j.gotas.actual);
  v.separarRuedas(false);
  ausente();
  assert.equal(v.glassMesh.children.length, 0);
});

test('la lluvia convive con las fisuras y con la reparación, sin escribir en los modelos compartidos', t => {
  const j = juegoConLluvia(t), v = j.carjack.car.vehicle;
  const vecino = juegoConLluvia(t).carjack.car.vehicle, compartida = vecino.glassMesh.geometry;
  const vertices = compartida.attributes.position.array.slice();
  j.gotas.update(0, j);
  const s = j.gotas.actual;
  v.abollar({ u: v.length / 2, v: 0, a: -1, b: 0, ancho: v.width }, 1);
  v.animarAbolladuras(.025);
  j.gotas.update(.025, j);
  assert.equal(j.gotas.actual, s);
  assert.ok(v.glassMesh.getObjectByName('Fisuras del vidrio'));
  mismoVidrio(s);
  assert.ok(v.reparar());
  j.gotas.update(0, j);
  assert.equal(v.glassMesh.children.length, 1);
  assert.equal(v.glassMesh.children[0], s.malla);
  assert.equal(vecino.glassMesh.children.length, 0);
  assert.equal(v.glassMesh.geometry, compartida);
  assert.deepEqual(compartida.attributes.position.array, vertices);
});

test('Shift oculta la lámina y salir o cambiar de carro libera una sola vez sus recursos privados', t => {
  const j = juegoConLluvia(t), otro = juegoConLluvia(t, 'furgon');
  j.gotas.update(0, j);
  const { malla, soporte } = j.gotas.actual, mapa = malla.material.uniforms.agua.value;
  const privados = [malla.geometry, malla.material, mapa];
  const liberados = [];
  for (const recurso of privados) recurso.addEventListener('dispose', () => liberados.push(recurso));
  j.cameraRig._driver.rear = true;
  j.gotas.update(.1, j);
  assert.equal(malla.visible, false);
  assert.equal(liberados.length, 0);
  j.cameraRig._driver.rear = false;
  j.gotas.update(.1, j);
  assert.equal(malla.visible, true);
  j.carjack = otro.carjack;
  j.gotas.update(.1, j);
  assert.equal(liberados.length, 3);
  for (const r of privados) assert.ok(liberados.includes(r));
  assert.equal(soporte.children.length, 0);
  const segundo = j.gotas.actual;
  assert.equal(segundo.soporte, j.carjack.car.vehicle.glassMesh);
  j.cameraRig.mode = 'third-person';
  j.gotas.update(0, j);
  assert.equal(segundo.malla.parent, null);
  assert.equal(j.gotas.actual, null);
  j.gotas.dispose();
  j.gotas.dispose();
  assert.equal(liberados.length, 3);
});
