import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Raycaster, Scene, ShaderLib, Vector3 } from 'three';
import { Car } from '../src/entities/Car.js';
import { CAR_MODELS } from '../src/world/bogota/carModels.js';
import { DetalleCabina } from '../src/world/bogota/DetalleCabina.js';
import { GLIFOS } from '../src/world/bogota/atlasCabina.js';
import { getCarGeometry } from '../src/world/bogota/VehicleBody.js';

const flota = Object.keys(CAR_MODELS);
function coche(t, model, kind = model === 'buseta' ? 'buseta' : model === 'todoterrenoPatrulla' ? 'police' : 'carro') {
  const car = new Car(new Scene(), new Vector3(), 0, { model, kind, variant: 3 });
  t.after(() => car.dispose());
  return car;
}
function escena(t, id = 'sedanPopular', kind) {
  const detalle = new DetalleCabina(), car = coche(t, id, kind);
  t.after(() => detalle.dispose());
  return { detalle, carjack: { car, driving: true }, cameraRig: { mode: 'driver', _driver: { rear: false } },
    clock: { hour: 9.25, isNight: false }, radio: { isOn: false, frequency: 540 } };
}

test('solo el carro visto desde el asiento recibe una malla y sigue despejada la vista del camino', t => {
  for (const id of [...flota, 'taxi']) {
    const j = id === 'taxi' ? escena(t, 'citadino', id) : escena(t, id);
    const { detalle: d } = j, car = j.carjack.car, v = car.vehicle;
    const hijos = v.bodyVisual.children.length;
    const original = v.trimMesh.geometry, indices = original.index.array.slice(), p = original.attributes.position.array.slice();
    j.cameraRig.mode = 'iso';
    d.update(j);
    assert.equal(d.recursos, null);
    assert.equal(d.actual, null);
    assert.equal(v.bodyVisual.children.length, hijos);
    j.cameraRig.mode = 'driver';
    d.update(j);
    const { malla } = d.actual;
    assert.equal(malla.parent, v.bodyVisual, id);
    assert.equal(v.bodyVisual.children.length, hijos + 1);
    assert.equal(malla.castShadow, false);
    assert.equal(malla.material.userData.sunFieldChained, true);
    const g = malla.geometry;
    assert.equal(g.groups.length, 0);
    assert.ok(g.index.count <= 1600 * 3, id);
    for (const [name, attr] of Object.entries(g.attributes)) {
      assert.ok(attr.array.every(Number.isFinite), id + ' ' + name);
      assert.equal(attr.count, g.attributes.position.count);
    }
    assert.ok(g.index.array.every(i => i < g.attributes.position.count));
    assert.ok(g.attributes.uv.array.every(n => 0 <= n && n <= 1));
    for (let i = 0; i < g.attributes.normal.count; i++) {
      const norma = new Vector3().fromBufferAttribute(g.attributes.normal, i).length();
      assert.ok(Math.abs(norma - 1) < 1e-5, id + ' normal ' + i);
    }
    const { driver } = car.driverCabin;
    const vista = new Raycaster(new Vector3(driver.x + .12, driver.h - .15, driver.z), new Vector3(1, 0, 0));
    assert.equal(vista.intersectObject(malla, false).length, 0, id);
    assert.equal(v.trimMesh.geometry, original);
    assert.deepEqual(original.index.array, indices);
    assert.deepEqual(original.attributes.position.array, p);
  }
});

test('la consola continua y los radios alabeados del volante cubren sus botones de baja resolución', t => {
  for (const id of flota) {
    const j = escena(t, id), car = j.carjack.car, v = car.vehicle;
    j.detalle.update(j);
    const { malla } = j.detalle.actual, { index, attributes } = malla.geometry;
    const { driver } = car.driverCabin;
    const ojos = new Vector3(driver.x + .12, driver.h - .15, driver.z);
    const rayo = new Raycaster(), punto = new Vector3(), vertice = new Vector3();
    for (let i = 0; i < index.count; i += 3) {
      if (![2, 3, 7, 9].includes(attributes.lamp.getX(index.getX(i)))) continue;
      punto.set(0, 0, 0);
      for (let k = 0; k < 3; k++) punto.add(vertice.fromBufferAttribute(attributes.position, index.getX(i + k)));
      punto.multiplyScalar(1 / 3);
      rayo.far = ojos.distanceTo(punto) + .0001;
      rayo.set(ojos, punto.sub(ojos).normalize());
      const [primero] = rayo.intersectObjects([malla, v.trimMesh], false);
      assert.ok(primero?.object === malla, id + ' triángulo ' + i / 3);
    }
  }
});

test('la pantalla alterna hora local y sintonía, sin repintar el atlas ni subir datos cada cuadro', t => {
  const j = escena(t), d = j.detalle;
  d.update(j);
  const { malla, pantalla } = d.actual;
  const { uv, position } = malla.geometry.attributes, mapa = malla.material.map, version = mapa.version;
  const texto = () => Array.from({ length: 6 }, (_, i) => {
    const x = uv.getX(pantalla + i * 4) * 1536;
    return GLIFOS[Math.floor((x - 1024) / 32)];
  }).join('');
  assert.equal(texto(), 'BOG09:15');
  const inicial = uv.version;
  for (let i = 0; i < 60; i++) {
    j.clock.hour += .0001;
    d.update(j);
  }
  assert.equal(uv.version, inicial);
  j.clock.hour = 23.999;
  d.update(j);
  assert.equal(texto(), 'BOG23:59');
  j.clock.hour = 0;
  d.update(j);
  assert.equal(texto(), 'BOG00:00');
  j.radio.isOn = true;
  for (const [frecuencia, esperado] of [[540, 'AM540'], [1040, 'AM1040'], [97.4, 'FM97,4'], [100.4, 'FM100,4']]) {
    j.radio.frequency = frecuencia;
    d.update(j);
    assert.equal(texto(), esperado);
    const previa = uv.version;
    j.clock.hour += .25;
    d.update(j);
    assert.equal(uv.version, previa);
  }
  j.radio.isOn = false;
  d.update(j);
  assert.equal(texto(), 'BOG01:00');
  assert.equal(mapa.version, version);
  assert.equal(position.version, 0);
  assert.deepEqual(uv.updateRanges, [{ start: pantalla * 2, count: 48 }]);
});

test('la funda gira alrededor del eje de las manos y la punta iluminada sigue la aguja tras golpes y reparación', t => {
  for (const id of flota) {
    const j = escena(t, id), d = j.detalle, c = j.carjack.car, v = c.vehicle;
    d.update(j);
    const { giroCabina, centroAro } = d.recursos.uniformes;
    const { aguja, malla } = d.actual, p = malla.geometry.attributes.position;
    const { start, end } = getCarGeometry(id).batches.trim.wheel;
    const referencia = new Vector3().fromBufferAttribute(v.trimMesh.geometry.attributes.position, start);
    const comprobar = () => {
      d.update(j);
      const actual = v.trimMesh.geometry.attributes.position;
      const punto = referencia.clone().sub(centroAro.value).applyMatrix3(giroCabina.value).add(centroAro.value);
      assert.ok(punto.distanceTo(new Vector3().fromBufferAttribute(actual, start)) < 1e-6, id);
      for (let i = 0; i < 4; i++) {
        assert.equal(p.getZ(aguja.primera + i), actual.getZ(end + i));
        assert.equal(p.getY(aguja.primera + i), actual.getY(end + i));
        assert.ok(Math.abs(p.getX(aguja.primera + i) + .00045 - actual.getX(end + i)) < 1e-6);
      }
      const anterior = p.version;
      d.update(j);
      assert.equal(p.version, anterior);
    };
    c._driverTurn = { x: .49 };
    v.girarVolante(c.steeringWheelTurn, 21);
    comprobar();
    c.recibirChoque({ u: c.length / 2, v: .27, a: -1, b: -.15, ancho: .6 }, .8);
    comprobar();
    v.reparar();
    comprobar();
    c._driverTurn.x = 0;
    v.girarVolante(0);
    comprobar();
    assert.deepEqual(p.updateRanges, [{ start: aguja.primera * 3, count: 12 }]);
  }
});

test('las direccionales y la luz nocturna llegan al material sin reemplazar el sombreado de la calle', t => {
  const j = escena(t), d = j.detalle, v = j.carjack.car.vehicle;
  d.update(j);
  const { material } = d.actual.malla;
  const shader = { ...ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /giroCabina \* \(transformed - centroAro\)/);
  assert.match(shader.vertexShader, /vSunFieldPos/);
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= luzCabina/);
  const { testigos } = shader.uniforms;
  for (const [i, q] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    v.signalMaterials.left.emissiveIntensity = i ? 2.5 : .12;
    v.signalMaterials.right.emissiveIntensity = q ? 2.5 : .12;
    d.update(j);
    assert.deepEqual(testigos.value.toArray(), [i, q, 0]);
  }
  j.carjack.car.traffic = true;
  for (const [noche, lluvia, niebla] of [[true, false, false], [false, true, false], [false, false, true], [false, false, false]]) {
    j.carjack.car.setNight(noche, lluvia, niebla);
    d.update(j);
    assert.equal(testigos.value.z, noche || lluvia || niebla ? 1 : 0);
  }
  assert.match(shader.fragmentShader, /float nocheCabina = saturate\(\(uSunSkyFloor/);
  assert.match(shader.fragmentShader, /reflectedLight.directDiffuse \*= pasoDirecto/);
});

test('mirar atrás, foto, isométrica y salidas por ambas hojas no dejan una puerta fija ni consumen azar', t => {
  const j = escena(t), d = j.detalle, car = j.carjack.car;
  const otro = coche(t, 'cajaSetentera');
  const azar = Math.random;
  let usos = 0;
  try {
    Math.random = () => { usos++; return .33; };
    d.update(j);
    const { malla } = d.actual;
    j.cameraRig._driver.rear = true;
    d.update(j);
    assert.equal(malla.visible, false);
    j.cameraRig._driver.rear = false;
    j.photoMode = { active: true };
    d.update(j);
    assert.equal(malla.visible, false);
    j.photoMode.active = false;
    j.cameraRig.mode = 'iso';
    d.update(j);
    assert.equal(malla.visible, false);
    j.cameraRig.mode = 'driver';
    d.update(j);
    assert.equal(malla.visible, true);
    const bajas = [];
    const registrar = recurso => recurso.addEventListener('dispose', () => bajas.push(recurso));
    registrar(malla.material);
    registrar(malla.material.map);
    let bajasGeometria = 0;
    for (const lado of [-1, 1]) {
      const previa = d.actual.malla;
      registrar(previa.geometry);
      const puerta = car.abrirPuerta(lado);
      puerta.mover(.95);
      d.update(j);
      assert.equal(d.actual, null);
      assert.equal(previa.parent, null);
      assert.equal(bajas.length, ++bajasGeometria);
      car.cerrarPuerta();
      j.carjack.transition = { puerta };
      d.update(j);
      assert.equal(d.actual, null);
      j.carjack.transition = null;
      d.update(j);
      assert.equal(d.actual.malla.material, malla.material);
    }
    registrar(d.actual.malla.geometry);
    j.carjack.car = otro;
    d.update(j);
    assert.equal(bajas.length, ++bajasGeometria);
    assert.equal(d.actual.malla.parent, otro.vehicle.bodyVisual);
    assert.equal(d.actual.malla.material, malla.material);
    registrar(d.actual.malla.geometry);
    j.carjack.driving = false;
    d.update(j);
    assert.equal(d.actual, null);
    assert.equal(bajas.length, ++bajasGeometria);
    d.dispose();
    d.dispose();
    assert.equal(bajas.length, bajasGeometria + 2);
    assert.equal(new Set(bajas).size, bajas.length);
  } finally { Math.random = azar; }
  assert.equal(usos, 0);
});
